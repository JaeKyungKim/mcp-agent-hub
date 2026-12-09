// 에이전트 ID ↔ 기기 경고(S1 · 2a-2 ④ · docs/DESIGN-auth-2a-2.md 8 절 · Q5) — 세션 POST 길(src/index.ts)이 호출자(callerOf)마다 부른다.
//
// 기록 = agent-devices.ts noteAgentDevice(짝(에이전트, 기기 키) · 분에 한 번) · 경고 = 그 짝이 **깨어날 때**(처음 · 24시간 넘게 쉬었다가)
//   같은 에이전트의 **다른** 기기 키가 24시간 안에 보였으면 auth_events `agent_two_devices` + 경고 줄(같은 에이전트는 묶음) —
//   두 짝이 계속 보이는 동안은 다시 안 낸다(겹친 동안 한 번). 막지 않는다(막기는 경고가 실제로 쌓이면 — 기획 #1964 §05).
// 기기 키 = OAuth 클라이언트 · 기기 토큰 · 스크립트 토큰은 그 가족의 클라이언트(session-auth.ts deviceKeyOf).
// 안 세는 것: 인증 없음 · 운영(기기 키가 없다) · 같은 클라이언트의 새 가족(다시 로그인 = 같은 키 — 11-06 17:03 → 18:37 교대 = 0).
// 세션의 로그인은 신원 해석기로만 읽는다(principal.ts — session-auth.ts 를 직접 읽지 않는다 · 정적 게이트).
// ⛔ 이 길은 툴 호출마다 돈다 — 무엇이 던져도 요청을 깨지 않는다(error 줄 하나 · 그 호출은 그대로).
// ⛔ 기기 이름(클라이언트 이름 · 짝짓기 이름)은 자기신고 · 사람이 붙인 것이라 제어 문자를 지우고 60자로 줄여 싣는다(줄 위조 막기).
import { inArray } from 'drizzle-orm';
import { db } from '../db';
import { deviceTokens, oauthClients } from '../db/schema';
import { deviceKeyOf } from '../mcp/session-auth';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { noteAgentDevice, type DeviceKey } from './agent-devices';
import { clientText, deviceText, noticeText, raiseNotice } from './notices';
import { inHubLang, tr } from '../i18n';
import { resolvePrincipal } from './principal';
import { recordAuthEvent } from './users';

const NAME_MAX = 60;

/** 자기신고 글 → 한 줄(제어 문자 → 빈칸 · 상한) */
const oneLine = (s: string, max: number) => s.replace(/\p{Cc}+/gu, ' ').slice(0, max);

/** 기기 키 → 등록한 이름 그대로(클라이언트 이름 · 기기 토큰 이름 · 저장 값) — 없으면 빈 칸 · 줄이기는 쓰는 쪽이(줄 · 기록 = labelOf · 알림 글 = noticeLabels) */
function namesOf(keys: ReadonlyArray<DeviceKey>): Map<string, string> {
  const out = new Map<string, string>();
  const clients = keys.filter((k) => k.kind === 'client').map((k) => k.ref);
  const devices = keys.filter((k) => k.kind === 'device').map((k) => k.ref);
  if (clients.length) {
    const rows = db.select({ id: oauthClients.clientId, name: oauthClients.clientName }).from(oauthClients).where(inArray(oauthClients.clientId, clients)).all();
    for (const r of rows) if (r.name) out.set(`client:${r.id}`, r.name);
  }
  if (devices.length) {
    const rows = db.select({ id: deviceTokens.id, name: deviceTokens.name }).from(deviceTokens).where(inArray(deviceTokens.id, devices)).all();
    for (const r of rows) out.set(`device:${r.id}`, r.name);
  }
  return out;
}

/** 줄 · 기록에 싣는 기기 — `client:<id 앞 12>(이름)` · `device:dvt_…(이름)`(기계가 읽는 꼴 · 11-14 후속 ② 뒤에도 그대로) */
function labelOf(k: DeviceKey, names: Map<string, string>): string {
  const raw = names.get(`${k.kind}:${k.ref}`);
  const name = raw === undefined ? '' : oneLine(raw, NAME_MAX);
  return `${k.kind}:${k.kind === 'client' ? k.ref.slice(0, 12) : k.ref}${name ? `(${name})` : ''}`;
}

/**
 * 경고판 · 알림 글에 싣는 기기(11-14 후속 ② — 옛 글은 줄의 꼴 `client:<id 앞 12>(이름)(.115)` 이었다: 사람이 알아볼 이름이 아니고 대시보드엔 그 id 가 없다) —
 * 다른 알림과 같은 꼴(notices.ts clientText · deviceText: 알려진 다리 이름 · 자기신고 이름 + 주소 끝자리) · 주소 = 그 기기가 이 에이전트 ID 로 보인 주소.
 * 같은 글이 둘 이상이면(같은 이름 · 같은 주소 끝자리 — 한 머신의 앱 · 터미널 등) 그 글들 뒤에 `등록 <id 앞 8>`(허용 화면의 "등록"과 같은 값)로 가른다.
 */
function noticeLabels(items: ReadonlyArray<{ k: DeviceKey; ip: string | null | undefined }>, names: Map<string, string>): string[] {
  const base = items.map(({ k, ip }) => (k.kind === 'client' ? clientText(k.ref, names.get(`client:${k.ref}`), ip) : deviceText(k.ref, names.get(`device:${k.ref}`), ip)));
  return base.map((s, i) => (base.indexOf(s) === base.lastIndexOf(s) ? s : tr`${s} 등록 ${items[i].k.ref.slice(0, 8)}`));
}

/**
 * 호출자 하나를 본다 — 이 세션의 기기 키로 짝을 적고, 깨어났는데 같은 에이전트의 다른 기기가 24시간 안에 보였으면 경고.
 * 경고를 냈으면 true(시험용). 세션 · 호출자 · 기기 키가 없으면 아무것도 안 한다.
 */
export function noteAgentCaller(sid: string | undefined, agentId: string | undefined, now = new Date()): boolean {
  if (!sid || !agentId) return false;
  try {
    const login = resolvePrincipal({ sessionId: sid }).login;
    const key = deviceKeyOf(login);
    if (!login || !key) return false;
    const seen = noteAgentDevice({ agentId, key, familyId: login.familyId ?? null, ip: login.ip }, now);
    if (!seen.woke || seen.others.length === 0) return false;
    const others = seen.others.map((o) => ({ kind: o.kind as DeviceKey['kind'], ref: o.ref, lastIp: o.lastIp }));
    const names = namesOf([key, ...others]);
    const agent = oneLine(agentId, 200);
    const device = labelOf(key, names);
    const before = others.map((o) => `${labelOf(o, names)} ip=${o.lastIp ?? '-'}`).join(', ');
    recordAuthEvent(
      { kind: 'agent_two_devices', userId: login.userId ?? null, sessionRef: sid.slice(0, 12), ip: login.ip, detail: `agent=${agent} now=${device} before=${before}` },
      now,
    );
    log(EV.auth.agentTwoDevices, { agent, device, ip: login.ip, others: before }, { group: agent });
    // 경고판 · 에이전트 경유 알림(2a-2 ⑤ · 9-2 표 넷째 줄) — 대상 = 그 에이전트 ID · 글에는 주소 끝자리만 · 풀림 없음(사람이 확인)
    //   글은 허브 언어(notices.ts "다국어 2단계" — 저장되는 글 · 리포트 #2374)
    const [nowText, ...beforeTexts] = inHubLang(() => noticeLabels([{ k: key, ip: login.ip }, ...others.map((o) => ({ k: o, ip: o.lastIp }))], names));
    const shortBefore = beforeTexts.join(', ');
    raiseNotice({ kind: 'agent_two_devices', target: { kind: 'agent', ref: agent }, text: noticeText.agentTwoDevices(agent, nowText, shortBefore) }, now);
    return true;
  } catch (e) {
    log(EV.auth.agentSeenFailed, { agent: oneLine(agentId, 200), message: errorMessage(e) });
    return false;
  }
}
