// 기능 가이드 동기화(POST /workspaces/:ws/feature-guide-repo/sync)의 실패 사유 — 순수(시험 test/guide-sync.test.ts · 돌연변이 audit3-i).
//
// 서버(src/api/routes/feature-guides.ts)는 동기화 실패를 **502 { ok:false, error }** 로 준다 → axios 는 2xx 가 아니면 던진다.
// 옛 화면(Guides 머리 [동기화] · repo 관리의 묶음마다 [sync])은 try 안의 `data.ok === false` 갈래로 사유를 보이려 했지만 그 갈래는 닿지 않았고,
// catch 가 "동기화 요청 실패"만 그려 git 이 준 사유(인증 · 없는 원격 · 망)를 버렸다(11-14 리포트 #2211 대시보드-4).

/** 실패 응답 본문의 사유 글 — 사람 글(message)을 먼저(관문 거절 { error: 코드, message }) · 없으면 error(동기화 실패의 git 사유).
 *  본문이 없거나(허브 부재 = 프록시 502 · 연결 끊김) 글이 아니면 null — 부르는 쪽이 "요청 실패"로 그린다. */
export function failReason(e: unknown): string | null {
  const d = (e as { response?: { data?: unknown } } | null | undefined)?.response?.data;
  if (!d || typeof d !== 'object') return null;
  const { message, error } = d as { message?: unknown; error?: unknown };
  for (const v of [message, error]) if (typeof v === 'string' && v.trim()) return v.trim();
  return null;
}

/** A register whose first clone failed (502 { registered: true, branch, branchWarning? }) still leaves a row — with the branch that was chosen. The
 *  panel re-reads its list then, and shows the branch warning next to the reason. Anything else (refused, reverted, no answer) left nothing. */
export function keptRegistration(e: unknown): { branchWarning: string } | null {
  const d = (e as { response?: { data?: unknown } } | null | undefined)?.response?.data;
  if (!d || typeof d !== 'object') return null;
  const { registered, branchWarning } = d as { registered?: unknown; branchWarning?: unknown };
  return registered === true ? { branchWarning: typeof branchWarning === 'string' ? branchWarning : '' } : null;
}
