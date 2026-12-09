// 허브가 받는 주소(바인딩) — 2026-10-29 소유자 요청 "기본 바인딩을 127.0.0.1 로 · 루프백이 아닌 주소로 열려면 명시적 설정".
//
// `HUB_HOST` 가 없으면 **127.0.0.1**(이 PC 안에서만). 다른 PC 가 붙게 하려면 밝혀 준다 — 허브 PC(LAN 허브)는 실행 폴더 `.env` 에
// `HUB_HOST=0.0.0.0`(ecosystem.config.js 가 넘긴다 · scripts/deploy-live.sh 가 없으면 멈춘다). 4000(MCP) · 4001(REST) ·
// 대시보드(hub-ui/vite.config.ts 의 dev · preview)가 같은 값을 쓴다.
// 루프백이 아니면 기동 때 경고 한 줄 — 인증이 없어(사람 로그인 전 · 리포트 hub-auth-login-plan) 같은 LAN 의 누구나 붙는다.
// 막지는 않는다: LAN 허브가 이 허브의 쓰임이다(지금도 다른 기계 셋이 붙는다) — 인증이 들어오면 "루프백 밖 + 인증 없음 = 거부"로 올린다.
// ⛔ listen 주소를 다른 데서 글자로 쓰지 마라 — test/bind-host.test.ts 가 src 를 훑는다.

import { isIP } from 'node:net';

/** 밝히지 않았을 때 — 이 PC 안에서만 */
export const DEFAULT_BIND_HOST = '127.0.0.1';

/** `HUB_HOST`(앞뒤 공백 제거) · 없거나 비었으면 127.0.0.1 */
export function hubBindHost(env: NodeJS.ProcessEnv = process.env): string {
  return env.HUB_HOST?.trim() || DEFAULT_BIND_HOST;
}

/**
 * "모든 주소"(IPv4 0.0.0.0 · IPv6 :: — 모든 자리가 0 인 IP)인가 — 그때 다른 PC 가 붙는 주소는 기본 경로의 주소다(src/util/hub-tls.ts 의
 * 인증서 SAN 대조). 대괄호 꼴([::])도 받는다. 글자 비교가 아니라 IP 로 읽어 가른다(위 ⛔ — listen 주소를 글자로 쓰지 않는다).
 */
export function isAnyHost(host: string): boolean {
  const h = host.trim().replace(/^\[|\]$/g, '');
  const v = isIP(h);
  if (v === 4) return h.split('.').every((x) => Number(x) === 0);
  if (v === 6) return /^[0:]+$/.test(h);
  return false;
}

/** 이 PC 안에서만 받는 주소인가 — 127.x · ::1 · localhost */
export function isLoopbackHost(host: string): boolean {
  const h = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h === '::1' ||
    h === '0:0:0:0:0:0:0:1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)
  );
}
