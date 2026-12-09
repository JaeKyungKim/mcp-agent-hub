// 허브 포트 기본값 — 한곳(리포트 #2211 §06 · 묶음 G2 · 2026-11-13). MCP 4000 · REST 4001 · 대시보드 5173.
//
// 왜: 같은 기본값을 허브(src/index.ts · src/api/index.ts · 루트 색인 · 로그인 안내 · 첫 등록 · 파일 보관소) · 스크립트(auth-reset ·
//   make-hub-tls · bench · verify) · 대시보드 설정(vite.config · preview-dual-port)이 저마다 글자로 적었다 — 하나만 바꾸면 허브는 새
//   포트로 뜨는데 안내 · 주소는 옛 포트를 가리킨다(make-hub-tls 는 `??` 꼴이라 PORT_API 가 빈 값이면 폐기 목록 주소가 :0 이었다).
// 읽는 꼴 = 옛 `Number(env.X) || 기본` 그대로 — env 가 없거나 · 비었거나 · 숫자가 아니거나 · 0 이면 기본값.
// ⛔ 기본 포트를 다른 파일에서 글자로 쓰지 마라 — test/ports.test.ts 가 src · scripts(.ts) · 대시보드 설정을 훑는다.
//   CommonJS 넷(scripts/dev.cjs · scripts/hub-env.cjs = 의존성 없이 돈다 · hub-ui/start-ui.cjs · ecosystem.config.js = pm2 가 그대로
//   require 한다)은 TS 를 못 불러 같은 값을 한 벌 더 둔다 — 갈라지면 같은 시험이 그 넷을 읽어 보고 빨개진다.

/** MCP(Streamable HTTP `/mcp`) */
export const DEFAULT_PORT_MCP = 4000;
/** REST(Fastify) — 대시보드 `/api` 프록시 · 스크립트 · 평문 안내 · 폐기 목록 주소 */
export const DEFAULT_PORT_API = 4001;
/** 대시보드(vite dev · preview) */
export const DEFAULT_PORT_UI = 5173;

/** `PORT_MCP` · 없으면 4000 */
export function hubMcpPort(env: NodeJS.ProcessEnv = process.env): number {
  return Number(env.PORT_MCP) || DEFAULT_PORT_MCP;
}

/** `PORT_API` · 없으면 4001 */
export function hubApiPort(env: NodeJS.ProcessEnv = process.env): number {
  return Number(env.PORT_API) || DEFAULT_PORT_API;
}

/** `PORT_UI` · 없으면 5173 */
export function hubUiPort(env: NodeJS.ProcessEnv = process.env): number {
  return Number(env.PORT_UI) || DEFAULT_PORT_UI;
}
