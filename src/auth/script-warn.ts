// 스크립트 토큰을 받아 간 주소 밖에서 쓰면 기록 + 경고(2a-2 · docs/DESIGN-auth-2a-2.md 5-4 — 막지 않는다 · S4).
// 왜 막지 않나: 스크립트 토큰은 주소에 안 묶는다(맥 · 우분투가 같은 .115 로 보이고 · 받는 쪽과 쓰는 쪽이 같은 머신이 아닐 수 있다) —
//   그래도 받아 간 주소와 다른 곳에서 쓰이면 유출일 수 있어 사람이 보게 남긴다.
// 같은 토큰 · 같은 주소는 프로세스당 한 번(요청마다 외치지 않는다 · 재기동이면 다시 한 번) — 기억은 메모리 · 상한이면 비운다.
// 부르는 곳 = /mcp 문(mcp-gate.ts gateMcp) · 셸 쓰기 기록(③ shell-auth.ts) — ⛔ 둘 다 그 가족의 clientId 를 넘긴다: 기억(seen)은 알림보다
//   먼저 채워지므로 clientId 없이 한 번 불리면 그 토큰 · 주소의 알림은 재기동 전까지 다시 안 열린다(11-13 리포트 #2211 중-8 — 옛 셸 길).
// ⛔ 토큰 원문은 싣지 않는다(토큰 id 만).
import { normalizeIp } from '../util/client-ip';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { recordAuthEvent } from './users';
import { clientLabel, noticeText, raiseNotice } from './notices';

const MAX_SEEN = 10_000;
const seen = new Set<string>();

/** 받아 간 주소와 다르면 기록 + 경고(같은 토큰 · 주소는 한 번) — 남겼으면 true · clientId = 그 가족의 클라이언트(알림 대상 · 2a-2 ⑤) */
export function noteScriptOtherIp(
  t: { tokenId: string; issuedIp: string | null; clientId?: string },
  ip: string,
  ua: string | null,
  now = new Date(),
): boolean {
  if (!t.issuedIp || !ip || normalizeIp(t.issuedIp) === normalizeIp(ip)) return false;
  const k = `${t.tokenId}|${normalizeIp(ip)}`;
  if (seen.has(k)) return false;
  if (seen.size >= MAX_SEEN) seen.clear();
  seen.add(k);
  recordAuthEvent({ kind: 'script_token_other_ip', ip, ua, detail: `${t.tokenId} issued=${t.issuedIp}` }, now);
  log(EV.auth.scriptTokenOtherIp, { token: t.tokenId, issued: t.issuedIp, ip });
  // 경고판 · 에이전트 경유 알림 — 대상 = 그 머신의 클라이언트(스크립트 토큰은 그 가족의 것) · 클라이언트를 모르면 안 낸다
  if (t.clientId)
    raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: t.clientId }, text: noticeText.scriptOtherIp(clientLabel(t.clientId), t.issuedIp, ip) }, now);
  return true;
}

/** 모두 잊는다 — 재기동과 같은 상태(시험) */
export function forgetScriptOtherIp(): void {
  seen.clear();
}
