// 번호 맞추기(P8) — 새 브라우저(new-browser.ts)와 짝짓기(pairing.ts)가 같이 쓰는 두 자리 번호의 규칙 하나(메모리만 · 순수에 가깝다).
//
// 리포트 #2211 §05 · 묶음 G3 — 두 모듈이 빈 번호 고르기와 결정 12줄을 손으로 베꼈다. 규칙(docs/DESIGN-auth-2a-1.md 5 절 ② · 7 절):
//   번호 = '00' ~ '99' · 그때 기다리는 요청끼리 겹치지 않게 · 결정은 기다리는 요청에만(아니면 decided) · 누가 정했는지 남기고
//   대시보드에 알린 뒤 · 거절이면 denied · 번호가 틀리면 그 요청 끝(denied — 고르기가 아니라 넣기) · 맞으면 approved.
// 각 모듈만의 것(새 브라우저 = 그 사람의 요청인가 · 짝짓기 = 허용한 사람)은 부르는 쪽에.
import { randomInt } from 'node:crypto';
import { notifyAuthChanged } from '../auth-changes';

/** 기다리는 요청끼리 겹치지 않는 두 자리 번호 */
export function freeNumber(requests: Iterable<{ state: string; number: string }>): string {
  const used = new Set<string>();
  for (const r of requests) if (r.state === 'waiting') used.add(r.number);
  for (;;) {
    const n = String(randomInt(100)).padStart(2, '0');
    if (!used.has(n)) return n;
  }
}

export type NumberDecision = 'approved' | 'denied' | 'wrong_number' | 'decided';

/** 대시보드 쪽 결정 — 요청을 그 자리에서 바꾼다(state · decidedBy) · 기다리는 요청이 아니면 아무것도 안 바꾸고 decided */
export function decideByNumber(
  r: {
    state: 'waiting' | 'approved' | 'denied' | 'delivered';
    number: string;
    decidedBy: string | null;
  },
  d: { number: unknown; allow: boolean; bySessionRef: string },
): NumberDecision {
  if (r.state !== 'waiting') return 'decided';
  r.decidedBy = d.bySessionRef;
  notifyAuthChanged();
  if (!d.allow) {
    r.state = 'denied';
    return 'denied';
  }
  if (typeof d.number !== 'string' || d.number.trim() !== r.number) {
    r.state = 'denied';
    return 'wrong_number';
  }
  r.state = 'approved';
  return 'approved';
}
