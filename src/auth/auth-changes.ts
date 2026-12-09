// 2a-1 ⑤ 대시보드에 "인증 쪽이 바뀌었다"를 알린다(docs/DESIGN-auth-2a-1.md 3 · 8 절) — `/sse/monitor` 의 `changed { tables: ['auth'] }`.
//
// 왜 write_gen 이 아닌가: 접속 기기 탭의 인증 목록은 메모리(기다리는 요청 · 열린 세션)와 표가 섞여 변경 토큰을 걸 수 없다(`/devices` 와 같은 결) —
//   그래서 표를 감시하지 않고 **바뀌는 자리에서** 부른다: 새 브라우저 요청이 생기거나 풀릴 때 · 로그인(가족)이 생기거나 끝날 때 ·
//   기기 · 기기 토큰 승인 · 연장 · 회수(짝짓기는 ⑥). 대시보드는 `auth` 를 듣고 다시 읽는다 — 머리 띠 · 배지 = `GET /auth/attention`(수 둘 · 11-14 #2211 인증-6) ·
//   접속 기기 탭 = `GET /auth/overview`(+ 탭이 열려 있을 때 15초).
// 'auth' 는 표 이름이 아니다 — WATCHED_TABLES 에 넣지 않는다(change-watch 는 write_gen 만 본다).
// ⛔ 내용은 싣지 않는다(위치만 — monitor.ts 머리). 받는 쪽이 0 이면 아무것도 안 한다.
import { monitorBroadcast } from '../sse/monitor';

export const AUTH_CHANGE_LABEL = 'auth';

let sent = 0;

export function notifyAuthChanged(): void {
  sent++;
  monitorBroadcast('changed', { tables: [AUTH_CHANGE_LABEL] });
}

/** 시험 · 진단 — 이 프로세스에서 알린 수 */
export const authChangesSent = (): number => sent;
