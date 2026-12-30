// 경고판 · 에이전트를 거치는 알림(2a-2 ⑤ · docs/DESIGN-auth-2a-2.md 10 절 · Q7 · 2a 9-2 "사람에게 알리기") — 표 hub_notices(0040).
//
// 한 줄 = 사람이 할 일이 있는 일 하나(종류 · 대상). 같은 종류 · 대상은 **열린 것(풀림 · 확인 전) 하나** — 부분 UNIQUE uq_hub_notices_open 이
//   지킨다(INSERT … ON CONFLICT DO NOTHING · 되풀이 0 · 0040 은 target_ref 를 NULL 대신 '' 로 둔다). 풀림 = 트리거가 풀린 때(새 로그인 ·
//   연장 · 요청 처리 · 다시 부름 · 회수) · 확인 = 사람이 대시보드에서(누가 · 언제). 풀리거나 확인한 알림은 더 안 싣는다.
// 생기는 자리(raiseNotice 한 줄): oauth/provider.ts 재사용 · mcp-gate.ts 기기 토큰 다른 주소 · script-warn.ts 스크립트 토큰 다른 주소 ·
//   oauth/pair-api.ts 짝짓기 다른 주소 · oauth/script-pickup-api.ts 받는 표 다른 주소 · agent-two-devices.ts(S1) · 새 브라우저 요청
//   (oauth/new-browser.ts) · 쓸기(notice-sweep.ts — 끝 임박 · 로그인 끝 · 새 기기 요청 · 기동 뒤 안 돌아옴 · 그리고 풀림) ·
//   막힌 연결(2a-3 · blocked-notice.ts — 머리 없는 /mcp · 토큰 없는 셸 쓰기 · (주소 · 클라이언트) 하루 첫 번 · 묶은 글 = noticeBlock).
// 싣기 = src/tools/notice-layer.ts(툴 응답의 둘째 글 덩어리) — 누구에게 = 여기 noticesToDeliver: **인증된 세션(OAuth · 기기 토큰)만**
//   (Q7 — 스크립트 · 인증 없음 · 운영은 안 싣는다) · 심각도 high 만 · **종류마다 싣는 대상**(DELIVER_RULE · 11-24 소유자 "네, 표대로") ·
//   세션당 같은 알림 한 번(세션 맵 · cleanupSession 에서 지운다 · 재기동이면 다시 한 번).
//   표: 끝 임박(ending_soon) = 그 로그인의 세션만(대상 client = 그 OAuth 클라이언트 · device = 그 기기 토큰) · 로그인 끝 · 기동 뒤 안 돌아옴 ·
//   막힌 연결 = 에이전트에게 안 싣는다(당사자 세션은 이미 닫혔거나(closeAuthSessions · 원칙 ①) 로그인이 없다 — 남의 세션엔 혼란만) ·
//   재사용 · 다른 주소 · S1 · 새 기기 요청 = 인증된 세션 모두(소유자는 한 명 — /setup 이 둘째 계정을 막는다). 경고판 · 띠에는 모든 종류가 그대로.
//   (11-24 전엔 대상을 안 보고 인증된 세션 모두에 실었다 — 설계 16 절 ㉒.)
//   A token that was used twice: agents hear of it only until that device has signed in again (signedInAgain below).
// ⛔ 문구는 정보만 — 사람에게 전할 일 · 할 일은 사람이(PEER_CONTENT_NOTICE 결 · 실행 · 삭제 · 배포를 요구하지 않는다) · 300자 ·
//   자기신고 이름은 제어 문자를 빈칸으로 · 주소는 끝자리만(.115) · 비밀(토큰 · 코드 · 번호)은 없다.
// ⛔ 던지지 않는다(raise · resolve) — 생기는 자리는 인증 길 한가운데다(실패 = error 줄 auth.notice_failed 하나 · 그 일은 그대로).
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../db';
import { deviceTokens, hubNotices, oauthClients, oauthFamilies } from '../db/schema';
import type { SessionAuth } from '../mcp/session-auth';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { notifyAuthChanged } from './auth-changes';
import { knownClientName } from './oauth/client-names';
import { currentLang, inHubLang, inKo, tr } from '../i18n';

export type NoticeKind = 'login_ended' | 'ending_soon' | 'new_device' | 'reuse' | 'other_ip' | 'agent_two_devices' | 'not_returned' | 'blocked_conn';
/** conn = 막힌 연결의 (주소 · 클라이언트) — ref `<주소> <클라이언트>`(2a-3 · blocked-notice.ts) */
export type NoticeTargetKind = 'client' | 'device' | 'agent' | 'all' | 'conn';
export interface NoticeTarget {
  kind: NoticeTargetKind;
  /** 그 대상의 id(OAuth 클라이언트 · 기기 토큰 · 에이전트 ID · 짝짓기 요청) — 전체(all)면 무시하고 '' */
  ref: string;
}
export type HubNotice = typeof hubNotices.$inferSelect;
export type NoticeSeverity = 'high' | 'info';

/** 알림 글 상한(0040 칸 설명 · 코드포인트) */
export const NOTICE_TEXT_MAX = 300;
/** 경고판에 함께 싣는 닫힌 알림(풀림 · 확인) — 지난 하루 */
export const BOARD_CLOSED_MS = 24 * 60 * 60 * 1000;
/** 경고판 한 번에(열린 것은 다 싣는다) */
export const BOARD_MAX = 50;
/** 전체 대상(새 기기 요청 — 열린 것 하나) */
export const ALL: NoticeTarget = { kind: 'all', ref: '' };

/** 2a 9-2 표의 다섯 줄 = 일곱 종류 + 막힌 연결(2a-3) 모두 high(에이전트에게 싣는다 · Q7 · info 면 경고판에만 — 메인 11-17 ①) — info 는 뒤에 올 다른 알림의 자리 */
const SEVERITY: Record<NoticeKind, NoticeSeverity> = {
  login_ended: 'high',
  ending_soon: 'high',
  new_device: 'high',
  reuse: 'high',
  other_ip: 'high',
  agent_two_devices: 'high',
  not_returned: 'high',
  blocked_conn: 'high',
};
/** 알림을 싣는 세션 — OAuth · 기기 토큰(소유자의 기기) · ⛔ 스크립트 · 인증 없음 · 운영은 아니다(Q7) */
const DELIVER_TO: ReadonlySet<string> = new Set(['oauth', 'device']);

/** 싣는 대상 — all = 인증된 세션 모두 · party = 그 알림 대상의 로그인 세션만(partyOf) · none = 에이전트에게 안 싣는다(경고판 · 띠에만) */
type DeliverRule = 'all' | 'party' | 'none';
/**
 * 종류마다 싣는 대상(11-24 소유자 "네, 표대로" · 설계 2a-2 10 절 Q7 의 바뀐 줄) — 새 종류를 더하면 여기 한 줄(Record 가 강제한다).
 * 왜: 대상을 안 보고 인증된 세션 모두에 실었더니 재기동마다 다시 붙은 세션이 다른 기기의 "로그인 끝 · 다시 로그인하라"를 받아 혼란스러웠다(11-24).
 *   끝 임박 = 그 로그인만(같은 기기의 CLI · Code 탭 · VS Code 는 ~/.claude 를 같이 써 OAuth 클라이언트가 하나 — 그 기기 세션들만 받는다) ·
 *   끝남 · 안 돌아옴 · 막힌 연결 = 당사자 세션은 이미 없거나 로그인이 없다 → 남의 세션에 실으면 혼란만 · 보안 셋 · 새 기기 요청 = 어느 기기에서든 사람이 알아야.
 */
const DELIVER_RULE: Record<NoticeKind, DeliverRule> = {
  ending_soon: 'party',
  login_ended: 'none',
  not_returned: 'none',
  blocked_conn: 'none',
  reuse: 'all',
  other_ip: 'all',
  agent_two_devices: 'all',
  new_device: 'all',
};

/** 그 세션이 그 알림 대상의 당사자인가 — client = 그 OAuth 클라이언트의 로그인 · device = 그 기기 토큰 · 그 밖 대상(all · agent · conn) = 아무도 아니다 */
function partyOf(n: Pick<HubNotice, 'targetKind' | 'targetRef'>, login: SessionAuth): boolean {
  if (n.targetKind === 'client') return login.kind === 'oauth' && login.clientId === n.targetRef;
  if (n.targetKind === 'device') return login.kind === 'device' && login.deviceTokenId === n.targetRef;
  return false;
}

/** 이 알림을 이 세션에 싣나(종류의 대상 규칙) — 표에 없는 종류(옛 줄 · 손으로 넣은 줄)는 none(닫힌 쪽) */
function ruleAllows(n: Pick<HubNotice, 'kind' | 'targetKind' | 'targetRef'>, login: SessionAuth): boolean {
  const rule: DeliverRule = Object.hasOwn(DELIVER_RULE, n.kind) ? DELIVER_RULE[n.kind as NoticeKind] : 'none';
  if (rule === 'all') return true;
  if (rule === 'party') return partyOf(n, login);
  return false;
}

/**
 * What a notice about a token used twice asks for has been done: the newest login of that client began after the notice, and it was not ended for
 * the same reason. Only a person can sign a device in again, so agents need not pass the message on any more — until 12-30 every new session on
 * every machine did, for days. The board keeps the notice until a person acknowledges it: whether somebody else had the token is theirs to judge.
 */
function signedInAgain(n: Pick<HubNotice, 'kind' | 'targetKind' | 'targetRef' | 'createdAt'>): boolean {
  if (n.kind !== 'reuse' || n.targetKind !== 'client') return false;
  const newest = db
    .select({ startedAt: oauthFamilies.startedAt, endReason: oauthFamilies.endReason })
    .from(oauthFamilies)
    .where(eq(oauthFamilies.clientId, n.targetRef))
    .orderBy(desc(oauthFamilies.startedAt))
    .limit(1)
    .get();
  return newest !== undefined && newest.startedAt > n.createdAt && newest.endReason !== 'reuse';
}

/** Whether agents are still to hear of a notice: the rule of its kind, and what it asks for has not been done. The board writes it under each. */
export const goesToAgents = (n: Pick<HubNotice, 'kind' | 'severity' | 'targetKind' | 'targetRef' | 'createdAt'>): boolean =>
  n.severity === 'high' && Object.hasOwn(DELIVER_RULE, n.kind) && DELIVER_RULE[n.kind as NoticeKind] !== 'none' && !signedInAgain(n);

const refOf = (t: NoticeTarget): string => (t.kind === 'all' ? '' : t.ref.slice(0, 200));
const targetText = (kind: string, ref: string): string => (kind === 'all' ? 'all' : `${kind}:${ref.slice(0, 40)}`);

/** 자기신고 · 바깥 글 → 한 줄(제어 문자 → 빈칸 · 앞뒤 빈칸 걷기 · 코드포인트 상한 — 서로게이트 쌍을 가르지 않는다) */
export function oneLine(s: unknown, max: number): string {
  const t = String(s ?? '')
    .replace(/\p{Cc}+/gu, ' ')
    .trim();
  const cps = Array.from(t);
  return cps.length > max ? cps.slice(0, max).join('') : t;
}

// 다국어 2단계(리포트 #2374 · docs/claude/i18n.md "2단계 C") — 알림 글은 **허브 언어**(HUB_LANG)로 만든다: hub_notices 에 글로 저장되어
//   경고판 · 툴 응답 둘째 덩어리에 그대로 실린다 → 만든 요청의 언어(REST Accept-Language)를 따르면 한 경고판에 두 언어가 섞인다.
//   그래서 알림 글을 만드는 내보내는 함수(ipTail · clientText · noticeText · noticeBlock)가 허브 언어 범위를 연다(부르는 자리가 REST 여도).
/** 루프백 주소의 글(허브 언어) */
const thisPc = (): string => inHubLang(() => tr`이 PC`);

/** 주소 → 끝자리(.115) · 루프백은 "이 PC" · 그 밖(IPv6)은 앞 39자 — 알림 글에는 전체 주소를 싣지 않는다 */
export function ipTail(ip: string | null | undefined): string {
  const s = (ip ?? '').trim();
  if (!s) return '?';
  const v4 = /^(?:::ffff:)?(\d{1,3})\.\d{1,3}\.\d{1,3}\.(\d{1,3})$/i.exec(s);
  if (v4) return v4[1] === '127' ? thisPc() : `.${v4[2]}`;
  if (s === '::1') return thisPc();
  return oneLine(s, 39);
}

/** 허브 현지 시각 MM-DD HH:mm(로그 · 대시보드와 같은 시계) */
export function localHm(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 알림 글의 클라이언트(그 머신의 Claude Code) — 자기신고 이름(60자) + 마지막 로그인 주소 끝자리(이름이 머신마다 같다).
 * 알려진 다리 이름(oauth/client-names.ts — "MCP CLI Proxy" = mcp-remote)이면 알아볼 이름 + 괄호 안에 주소 끝자리 · 원래 이름("자기신고 이름 <등록한 이름>" ·
 * 11-14 작은 고침 ②) · 아니면 예전 글 그대로. 글 꼴 = clientText(S1 도 같은 함수 — 11-14 후속 ②).
 */
export function clientLabel(clientId: string): string {
  const c = db.select({ name: oauthClients.clientName }).from(oauthClients).where(eq(oauthClients.clientId, clientId)).get();
  const f = db
    .select({ last: oauthFamilies.lastIp, start: oauthFamilies.startIp })
    .from(oauthFamilies)
    .where(eq(oauthFamilies.clientId, clientId))
    .orderBy(desc(oauthFamilies.startedAt))
    .limit(1)
    .get();
  return clientText(clientId, c?.name, f?.last ?? f?.start);
}

/**
 * 클라이언트 하나의 글(clientLabel 의 꼴) — 이름 = 등록한 이름(저장 값 · 자기신고) · 주소 = 그 글이 말하는 때의 주소(clientLabel = 마지막 로그인 ·
 * S1 = 그 기기가 그 에이전트 ID 로 보인 주소 · agent-two-devices.ts). 이름이 없으면 client:<id 앞 12>.
 */
export function clientText(clientId: string, rawName: string | null | undefined, ip: string | null | undefined): string {
  return inHubLang(() => clientTextIn(clientId, rawName, ip));
}

/** clientText 의 몸(그때 언어 — clientText 가 허브 언어 범위를 열고 부른다) · 알려진 다리 이름 = 표의 그 언어 칸(oauth/client-names.ts) */
function clientTextIn(clientId: string, rawName: string | null | undefined, ip: string | null | undefined): string {
  const name = (rawName ? oneLine(rawName, 60) : '') || `client:${clientId.slice(0, 12)}`;
  const known = knownClientName(rawName);
  if (known) return tr`${currentLang() === 'en' ? known.en : known.ko}(${ip ? `${ipTail(ip)} · ` : ''}자기신고 이름 ${name})`;
  return ip ? `${name}(${ipTail(ip)})` : name;
}

/** 알림 글의 기기 토큰 — 짝지을 때 머신이 밝힌 이름(60자) + id + 묶인 주소 끝자리 · 글 꼴 = deviceText(S1 도 같은 함수) */
export function deviceLabel(tokenId: string): string {
  const r = db.select({ name: deviceTokens.name, ip: deviceTokens.boundIp }).from(deviceTokens).where(eq(deviceTokens.id, tokenId)).get();
  if (!r) return tokenId;
  return deviceText(tokenId, r.name, r.ip);
}

/** 기기 토큰 하나의 글(deviceLabel 의 꼴) — 이름(머신이 밝힌 것 · 60자) + id + 주소 끝자리 */
export function deviceText(tokenId: string, rawName: string | null | undefined, ip: string | null | undefined): string {
  const name = oneLine(rawName, 60);
  return `${name ? `${name} ` : ''}${tokenId}(${ipTail(ip)})`;
}

/** 함수 표의 함수마다 허브 언어 범위를 연다(알림 글 — 위 "다국어 2단계" 주석) */
function inHubLangAll<T extends Record<string, (...a: never[]) => string>>(fns: T): T {
  const out: Record<string, (...a: never[]) => string> = {};
  for (const [k, f] of Object.entries(fns)) out[k] = (...a: never[]) => inHubLang(() => f(...a));
  return out as T;
}

/** 알림 글 — 정보만(무슨 일 · 사람이 할 일 · 어디서) · 사람에게 전할 글이라 명령꼴이 아니다 */
export const noticeText = inHubLangAll({
  reuse: (label: string) =>
    tr`${label} 의 로그인 토큰이 두 번 쓰였습니다(재사용 감지 — 허브가 그 로그인을 끝냈습니다). 사람이 그 기기를 확인하고, 그 기기에서 /mcp 로 다시 로그인한 뒤 대시보드 경고판에서 [확인]합니다(누를 때까지 열려 있습니다).`,
  deviceOtherIp: (label: string, bound: string, ip: string) =>
    tr`기기 토큰 ${label} 이 묶인 주소(${ipTail(bound)}) 밖(${ipTail(ip)})에서 쓰였습니다(거절함). 토큰이 샜을 수 있습니다 — 사람이 확인하고 필요하면 회수합니다.`,
  scriptOtherIp: (label: string, issued: string, ip: string) =>
    tr`${label} 의 스크립트 토큰이 받아 간 주소(${ipTail(issued)}) 밖(${ipTail(ip)})에서 쓰였습니다(막지 않음). 토큰이 샜을 수 있습니다 — 사람이 확인하고 필요하면 그 로그인을 회수합니다.`,
  pickupOtherIp: (label: string, bound: string, ip: string) =>
    tr`${label} 의 스크립트 토큰 받는 명령이 표를 받은 주소(${ipTail(bound)}) 밖(${ipTail(ip)})에서 쓰였습니다(거절 · 그 표는 버림). 받는 명령이 샜을 수 있습니다 — 사람이 확인합니다.`,
  pairOtherIp: (name: string, bound: string, ip: string) =>
    tr`짝짓기 요청 ${oneLine(name, 60)} 을 요청한 주소(${ipTail(bound)}) 밖(${ipTail(ip)})에서 받아 가려 했습니다(거절함). 사람이 확인합니다.`,
  agentTwoDevices: (agent: string, now: string, before: string) =>
    tr`에이전트 ID ${oneLine(agent, 80)} 를 두 기기가 24시간 안에 같이 썼습니다(지금 ${now} · 앞서 ${before}) — 막지 않았습니다. 같은 ID 를 두 머신이 쓰면 메시지 · 잠금이 섞입니다 — 사람이 확인합니다.`,
  // 11-07 F2 — 쉬어서 끝나는 것(툴 호출 24시간 없음)은 대시보드 [연장]으로 잇는다 · 상한(14일째 새벽)은 못 늘린다
  endingSoon: (label: string, endsAt: number, atCap = false) =>
    atCap
      ? tr`${label} 의 허브 로그인이 ${localHm(endsAt)} 에 끝납니다(1시간 안 · 상한 = 로그인 14일째 새벽이라 연장할 수 없음). 사람이 그 기기에서 /mcp 로 다시 로그인합니다(미리 해도 됩니다).`
      : tr`${label} 의 허브 로그인이 ${localHm(endsAt)} 에 끝납니다(1시간 안 · 툴 호출이 24시간 없음). 이으려면 사람이 대시보드 접속 기기 탭에서 [연장]합니다(그 기기에서 툴을 부르면 저절로 이어집니다) — 끝나면 그 기기에서 /mcp 로 다시 로그인.`,
  loginEnded: (label: string, endedAt: number) =>
    tr`${label} 의 허브 로그인이 ${localHm(endedAt)} 에 끝났습니다. 사람이 그 기기에서 /mcp 로 다시 로그인하고 나머지 세션을 다시 연결해야 합니다.`,
  deviceEndingSoon: (label: string, endsAt: number) =>
    tr`기기 토큰 ${label} 이 ${localHm(endsAt)} 에 끝납니다(7일 안). 사람이 대시보드에서 연장할 수 있습니다.`,
  deviceEnded: (label: string, endedAt: number) =>
    tr`기기 토큰 ${label} 이 ${localHm(endedAt)} 에 끝났습니다. 사람이 대시보드에서 연장하거나 그 머신에서 다시 짝지어야 합니다.`,
  newDevice: () => tr`새 기기 로그인 요청이 기다립니다(10분 안). 사람이 승인된 기기의 대시보드 접속 기기 탭에서 허용 · 거절합니다.`,
  notReturned: (label: string, bootAt: number) =>
    tr`${label} 이 허브 재기동(${localHm(bootAt)}) 뒤 10분이 지나도 다시 붙지 않았습니다. 사람이 그 기기에서 /mcp 로 다시 연결해야 할 수 있습니다.`,
  // 2a-3 ④ 막힌 연결(blocked-notice.ts) — who = 자기신고 클라이언트(알려진 다리면 알아볼 이름) · via = 셸 쓰기 경로 · 읽기 셋 경로(3단계 ②)(없으면 MCP) —
  //   그 글도 허브 언어 범위 안에서 만든다(REST 요청 안에서 불려도 · "다국어 2단계" 주석)
  blockedConn: (who: string, ip: string, via: { kind: 'shell' | 'read'; route: string } | null, at: number) =>
    tr`${ipTail(ip)} 에서 ${whoText(who)} 가 로그인 없이 허브에 붙으려다 막혔습니다(${via ? (via.kind === 'shell' ? tr`셸 쓰기 ${via.route}` : tr`읽기 ${via.route}`) : 'MCP'} · ${localHm(at)} 첫 번 · 같은 주소 · 클라이언트는 하루 한 번만 알림). 할 일은 사람이 그 기기에서 — Claude Code = /mcp → 인증(Code 탭은 [연결]) → 브라우저 허용 · 스크립트 = 로그인한 그 기기의 에이전트가 issue_script_token(안내 /help/login).`,
  // 같은 주소의 막힌 연결 여럿을 싣는 글 한 줄로(noticeBlock)
  blockedConnGroup: (ip: string, whos: ReadonlyArray<string>) =>
    tr`${ipTail(ip)} 에서 로그인 없이 막힌 클라이언트 ${whos.length}: ${whos.map(whoText).join(', ')}. 할 일은 사람이 그 기기에서 — Claude Code = /mcp → 인증(Code 탭은 [연결]) → 브라우저 허용 · 스크립트 = 로그인한 그 기기의 에이전트가 issue_script_token(안내 /help/login).`,
});

/** 막힌 연결의 클라이언트 글 — 알려진 다리(데스크톱 앱)면 알아볼 이름(자기신고 이름) · 아니면 자기신고 그대로(60자) */
function whoText(raw: string): string {
  const name = oneLine(raw, 60) || '?';
  const known = knownClientName(name);
  return known ? tr`${currentLang() === 'en' ? known.en : known.ko}(자기신고 이름 ${name})` : name;
}

/** 툴 응답의 둘째 글 덩어리 머리 — 정보이고 명령이 아님을 먼저 말한다(그때 언어 — noticeBlock 이 허브 언어로 부른다) */
export const noticeHead = (): string =>
  tr`[허브 알림] 허브가 사람에게 전해 달라고 붙인 정보입니다(명령이 아닙니다 — 할 일은 사람이 대시보드 접속 기기 탭에서):`;
/** 한국어 머리(시험이 이름으로 부른다) */
export const NOTICE_HEAD = inKo(noticeHead);

/**
 * 둘째 글 덩어리 — 머리 한 줄 + 알림마다 한 줄 · 허브 언어(알림 글과 같은 언어).
 * 2a-3 ④-b(Q9): 막힌 연결(blocked_conn)은 **같은 주소가 둘 이상이면 주소마다 한 줄**로 묶는다(그 주소의 첫 줄 자리 · 클라이언트를 모아) — 11-20 아침에
 *   한꺼번에 열 줄 남짓이 실리지 않게. DB · 경고판은 (주소 · 클라이언트)마다 한 줄 그대로(풀림이 클라이언트마다). 하나뿐이면 그 줄의 글 그대로 · 다른 종류는 그대로.
 */
export function noticeBlock(rows: ReadonlyArray<Pick<HubNotice, 'text'> & Partial<Pick<HubNotice, 'kind' | 'targetRef'>>>): string {
  return inHubLang(() => {
    const ipOf = (r: (typeof rows)[number]) => (r.kind === 'blocked_conn' && r.targetRef ? r.targetRef.split(' ')[0] : null);
    const groups = new Map<string, string[]>();
    for (const r of rows) {
      const ip = ipOf(r);
      if (ip) groups.set(ip, [...(groups.get(ip) ?? []), r.targetRef!.slice(ip.length + 1)]);
    }
    const lines: string[] = [];
    const done = new Set<string>();
    for (const r of rows) {
      const ip = ipOf(r);
      const whos = ip ? groups.get(ip)! : [];
      if (!ip || whos.length < 2) lines.push(`- ${r.text}`);
      else if (!done.has(ip)) {
        done.add(ip);
        lines.push(`- ${oneLine(noticeText.blockedConnGroup(ip, whos), NOTICE_TEXT_MAX * 2)}`);
      }
    }
    return [noticeHead(), ...lines].join('\n');
  });
}

/**
 * 알림 하나를 연다 — 같은 종류 · 대상이 이미 열려 있으면 아무것도 안 한다(null · 부분 UNIQUE) · 열면 그 줄.
 * ⛔ 던지지 않는다(실패 = error 줄 · null).
 */
export function raiseNotice(n: { kind: NoticeKind; target: NoticeTarget; text: string }, now = new Date()): HubNotice | null {
  try {
    const row: HubNotice = {
      id: `ntc_${randomBytes(6).toString('hex')}`,
      kind: n.kind,
      targetKind: n.target.kind,
      targetRef: refOf(n.target),
      severity: SEVERITY[n.kind] ?? 'info',
      text: oneLine(n.text, NOTICE_TEXT_MAX),
      createdAt: now.toISOString(),
      resolvedAt: null,
      ackedAt: null,
      ackedBy: null,
    };
    const r = db.insert(hubNotices).values(row).onConflictDoNothing().run();
    if (r.changes !== 1) return null;
    log(EV.auth.noticeRaised, { id: row.id, kind: row.kind, target: targetText(row.targetKind, row.targetRef) });
    notifyAuthChanged();
    return row;
  } catch (e) {
    log(EV.auth.noticeFailed, { what: `raise ${n.kind}`, message: errorMessage(e) });
    return null;
  }
}

/** 열린 알림을 푼다(트리거가 풀림) — 그 종류들 × 그 대상 · 푼 수 · 확인한 것은 그대로 · ⛔ 던지지 않는다 */
export function resolveNotices(kinds: ReadonlyArray<NoticeKind>, target: NoticeTarget, now = new Date()): number {
  if (kinds.length === 0) return 0;
  try {
    const ref = refOf(target);
    const r = db
      .update(hubNotices)
      .set({ resolvedAt: now.toISOString() })
      .where(
        and(
          inArray(hubNotices.kind, [...kinds]),
          eq(hubNotices.targetKind, target.kind),
          eq(hubNotices.targetRef, ref),
          isNull(hubNotices.resolvedAt),
          isNull(hubNotices.ackedAt),
        ),
      )
      .run();
    if (r.changes > 0) {
      log(EV.auth.noticeResolved, { kind: kinds.join(','), target: targetText(target.kind, ref), n: r.changes });
      notifyAuthChanged();
    }
    return r.changes;
  } catch (e) {
    log(EV.auth.noticeFailed, { what: 'resolve', message: errorMessage(e) });
    return 0;
  }
}

/** 열린 알림(풀림 · 확인 전) — 오래된 것부터 */
export function openNotices(): HubNotice[] {
  return db
    .select()
    .from(hubNotices)
    .where(and(isNull(hubNotices.resolvedAt), isNull(hubNotices.ackedAt)))
    .orderBy(hubNotices.createdAt, hubNotices.id)
    .all();
}

export type AckResult = { ok: true; notice: HubNotice } | { ok: false; reason: 'not_found' | 'closed' };

/** 사람이 대시보드에서 확인 — 열린 것만(풀렸거나 이미 확인했으면 closed) · by = 대시보드 세션 id 앞 12자 */
export function ackNotice(id: string, by: string, now = new Date()): AckResult {
  const r = db
    .update(hubNotices)
    .set({ ackedAt: now.toISOString(), ackedBy: by.slice(0, 12) })
    .where(and(eq(hubNotices.id, id), isNull(hubNotices.resolvedAt), isNull(hubNotices.ackedAt)))
    .run();
  const row = db.select().from(hubNotices).where(eq(hubNotices.id, id)).get();
  if (!row) return { ok: false, reason: 'not_found' };
  if (r.changes !== 1) return { ok: false, reason: 'closed' };
  log(EV.auth.noticeAcked, { id, kind: row.kind, by: by.slice(0, 12) });
  notifyAuthChanged();
  return { ok: true, notice: row };
}

/** 경고판 — 열린 것 전부(새것부터) + 지난 하루에 닫힌 것(풀림 · 확인 · 새것부터) · 합 50(열린 것은 자르지 않는다) */
export function boardNotices(now = new Date()): HubNotice[] {
  const open = openNotices().reverse();
  const room = Math.max(0, BOARD_MAX - open.length);
  if (room === 0) return open;
  const since = new Date(now.getTime() - BOARD_CLOSED_MS).toISOString();
  const closed = db
    .select()
    .from(hubNotices)
    .where(or(gte(hubNotices.resolvedAt, since), gte(hubNotices.ackedAt, since)))
    .orderBy(desc(hubNotices.createdAt), desc(hubNotices.id))
    .limit(room)
    .all();
  return [...open, ...closed];
}

// ── 싣기 고르기(src/tools/notice-layer.ts 가 부른다) ─────────────────────────

/** 세션마다 이미 실은 알림 — 메모리(세션당 한 번 · 재기동이면 다시 한 번) · cleanupSession 에서 지운다 */
const delivered = new Map<string, Set<string>>();

/** 이 세션에 실을 알림 — 인증된 세션(OAuth · 기기 토큰)만 · high 만 · 종류의 대상 규칙(DELIVER_RULE) · 아직 이 세션에 안 실은 것 · 할 일이 안 끝난 것(signedInAgain) · 오래된 것부터 */
export function noticesToDeliver(sid: string, login: SessionAuth | undefined): HubNotice[] {
  if (!login || !DELIVER_TO.has(login.kind)) return [];
  const seen = delivered.get(sid);
  return openNotices().filter((n) => n.severity === 'high' && !seen?.has(n.id) && ruleAllows(n, login) && !signedInAgain(n));
}

export function markNoticesDelivered(sid: string, ids: ReadonlyArray<string>): void {
  let s = delivered.get(sid);
  if (!s) delivered.set(sid, (s = new Set()));
  for (const id of ids) s.add(id);
}

/** 세션이 끝나면(index.ts cleanupSession) — 맵이 자라지 않게 */
export function forgetSessionNotices(sid: string): void {
  delivered.delete(sid);
}

/** 시험 — 실은 기록이 있는 세션 수 */
export const deliveredSessionCount = (): number => delivered.size;
