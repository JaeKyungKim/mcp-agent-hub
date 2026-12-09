// `Authorization: Bearer <값>` 에서 값 하나 — 형식이 아니면 null(순수).
//
// 정본 하나(리포트 #2211 §05 · 묶음 G3) — /mcp 문(mcp-gate.ts) · 셸 쪽 인증(principal.ts shellAuthOf) · 짝짓기 확인(oauth/pair-api.ts) ·
// 스크립트 토큰 받기(oauth/script-pickup-api.ts)가 같은 정규식을 손으로 베꼈다. 대소문자 무시 · 사이 공백 하나 이상 · 끝 공백 허용 ·
// 값에 공백이 있으면 형식 아님 · 같은 머리가 여럿(배열)이면 형식 아님.
export function bearerOf(h: string | string[] | undefined): string | null {
  const m = typeof h === 'string' ? /^Bearer +([^\s]+) *$/i.exec(h) : null;
  return m ? m[1] : null;
}
