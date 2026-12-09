// 2a-1 새 브라우저 번호 맞추기(P8 · docs/DESIGN-auth-2a-1.md 5 절 ②) — 메모리만(P2 · 재기동이면 "처음부터 다시").
//
// 승인 화면에 로그인했지만 승인된 기기가 아닌 브라우저 = 두 자리 번호를 보여 주고 기다린다(5초마다 다시 그림) ⇄
// 사람이 **다른 승인된 기기**의 대시보드에서 그 요청에 번호를 넣고 [허용](+ TOTP 다시 — 그 검사는 ⑤ REST 가 한다).
// 번호가 틀리면 그 요청은 끝(P8 · 고르기가 아니라 넣기). 허용된 요청은 **그 세션의 그 브라우저만** 받아 간다(진행 id 만 아는 쪽은 못 받는다).
// 번호는 그때 기다리는 요청끼리 겹치지 않게(00 ~ 99). 상한 = 승인 진행(pending.ts)과 같은 50 · 10분.
// ⛔ 결과(허용 · 거절)는 부르는 쪽이 auth_events 에 — 여기는 기록하지 않는다(pending.ts 와 같은 결).
// 생기고 · 정해지고 · 받아 가고 · 지워질 때 대시보드에 알린다(auth-changes.ts — 머리 띠 · 탭 배지 · 브라우저 알림 · ⑤).
import { newId } from './secret';
import { decideByNumber, freeNumber } from './number-match';
import { MAX_PENDING, PENDING_MS } from './pending';
import { notifyAuthChanged } from '../auth-changes';
import { ALL, noticeText, raiseNotice } from '../notices';

export type BrowserRequestState = 'waiting' | 'approved' | 'denied';

export interface BrowserRequest {
  id: string;
  /** 승인 진행(PendingAuth.id) — 진행 · 세션마다 요청 하나 */
  pendingId: string;
  /** 기다리는 브라우저의 세션(hub_sessions.id) — 허용을 받아 갈 수 있는 쪽 */
  sessionId: string;
  userId: string;
  /** 두 자리 '00' ~ '99' */
  number: string;
  ip: string;
  ua: string | null;
  createdAt: number;
  state: BrowserRequestState;
  /** 허용 · 거절한 대시보드 세션(앞 12자) */
  decidedBy: string | null;
}

const requests = new Map<string, BrowserRequest>();

function prune(now: number): void {
  for (const [k, r] of requests) if (now - r.createdAt >= PENDING_MS) requests.delete(k);
}

export interface NewBrowserRequest {
  pendingId: string;
  sessionId: string;
  userId: string;
  ip: string;
  ua: string | null;
}

/** 그 진행 · 그 세션의 요청 — 없으면 새로(다른 세션은 제 요청 · 제 번호 — 남의 허용을 지우지도 받지도 못한다) · 상한을 넘으면 null */
export function browserRequestFor(n: NewBrowserRequest, now = Date.now()): BrowserRequest | null {
  prune(now);
  for (const r of requests.values()) if (r.pendingId === n.pendingId && r.sessionId === n.sessionId) return r;
  if (requests.size >= MAX_PENDING) return null;
  const row: BrowserRequest = { ...n, id: newId('br_'), number: freeNumber(requests.values()), createdAt: now, state: 'waiting', decidedBy: null };
  requests.set(row.id, row);
  // 경고판 · 에이전트 경유 알림(2a-2 ⑤) — 새 기기 요청은 전체 대상 하나(풀림 = notice-sweep.ts 가 기다리는 요청 0 을 볼 때) ·
  // 알림을 새로 열면 raiseNotice 가 대시보드에 이미 알렸다 → 요청 하나에 알림 한 번 · 사람이 확인한 뒤의 새 요청 = 새 사건이라 여기서 새로 열린다
  // (확인한 알림은 열린 것이 아니다 — 쓸기는 확인 전에 생긴 요청만 남았으면 다시 안 연다 · notice-sweep.ts 머리 "확인한 알림")
  if (!raiseNotice({ kind: 'new_device', target: ALL, text: noticeText.newDevice() }, new Date(now))) notifyAuthChanged();
  return row;
}

/** 기다리는 새 브라우저 요청이 생긴 때(ms)들 — 모든 사람(알림 쓸기 · notice-sweep.ts — 확인 뒤 생긴 요청이 있나) */
export function waitingBrowserTimes(now = Date.now()): number[] {
  prune(now);
  const out: number[] = [];
  for (const r of requests.values()) if (r.state === 'waiting') out.push(r.createdAt);
  return out;
}

export type BrowserDecision = 'approved' | 'denied' | 'wrong_number' | 'not_found' | 'not_yours' | 'decided';

/** 대시보드 쪽 결정(⑤ REST 가 부른다 — 세션 + 승인된 기기 + TOTP 다시는 거기서) · 번호가 틀리면 그 요청 끝(P8) */
export function decideBrowserRequest(
  id: string,
  d: { number: unknown; allow: boolean; userId: string; bySessionRef: string },
  now = Date.now(),
): BrowserDecision {
  prune(now);
  const r = requests.get(id);
  if (!r) return 'not_found';
  if (r.userId !== d.userId) return 'not_yours';
  return decideByNumber(r, d); // 번호 맞추기 규칙 하나(number-match.ts — 짝짓기와 같다)
}

/** 그 사람의 기다리는 요청(대시보드 목록 · ⑤) — 번호는 싣지 않는다(새 브라우저 화면에만) */
export function waitingBrowserRequests(userId: string, now = Date.now()): Array<Omit<BrowserRequest, 'number' | 'sessionId'>> {
  prune(now);
  const out: Array<Omit<BrowserRequest, 'number' | 'sessionId'>> = [];
  for (const r of requests.values()) {
    if (r.userId !== userId || r.state !== 'waiting') continue;
    const { number: _n, sessionId: _s, ...rest } = r;
    out.push(rest);
  }
  return out;
}

/** 허용된 요청을 받아 간다 — 한 번(지운다) · 아니면 undefined.
 *  "그 세션의 브라우저만"은 browserRequestFor 가 진행 + **세션**으로 찾는 것 한 곳이 지킨다(id 는 그 결과에서만 온다). */
export function takeApprovedBrowser(id: string): BrowserRequest | undefined {
  const r = requests.get(id);
  if (!r || r.state !== 'approved') return undefined;
  requests.delete(id);
  notifyAuthChanged();
  return r;
}

/** 진행이 끝났을 때(허용 · 거절 · 처음부터) 그 진행의 요청을 지운다 */
export function dropBrowserRequests(pendingId: string): void {
  let dropped = 0;
  for (const [k, r] of requests)
    if (r.pendingId === pendingId) {
      requests.delete(k);
      dropped++;
    }
  if (dropped > 0) notifyAuthChanged();
}

/** 시험용 */
export function clearBrowserRequestsForTest(): void {
  requests.clear();
}
