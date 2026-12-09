// 대시보드(vite dev · preview)의 HTTPS 와 /api 프록시 — 무엇을 HTTPS 로 띄우고 어디로 붙나(순수 · vite.config.ts 가 쓴다).
//
// 허브 HTTPS(../src/util/hub-tls.ts · 소유자 10-20 "https 로 바로 전환, http 를 닫고") — 허브와 **같은 인증서 자리**
// (HUB_TLS_DIR · 없으면 저장소 옆 mcphub-tls/)에 hub.pem · hub.key · ca.pem 이 있으면 대시보드도 HTTPS 로 뜨고, /api 프록시도
// https://localhost:<REST> 로 붙는다(CA 로 확인 — 서버 인증서 SAN 에 localhost 가 있다). 없으면 예전 그대로 HTTP.
//
// 스위치 둘(10-21 · 소유자 "페이지만 http 로 띄우는 HUB_UI_TLS=off(프록시는 https 그대로)"):
//   · HUB_TLS=off    = 허브 쪽 HTTPS 를 끈 시험 · 격리 허브 — 페이지도 프록시도 평문(예전 그대로)
//   · HUB_UI_TLS=off = **페이지만** 평문 — 프록시는 그대로 CA 로 확인하는 https(라이브 허브에 붙어 http 로 개발 시험).
//     그 전엔 페이지를 http 로 띄우려면 HUB_TLS=off 뿐이었고, 그러면 프록시도 http://localhost:4001 로 가서 HTTPS 허브의
//     426 안내만 받았다(데이터 0).
// ⚠️ 설정은 기동 때 읽는다 — 인증서를 바꾸면 hub-ui 프로세스를 다시 띄워야 한다(배포는 UI 빌드만 하고 이 프로세스는 안 건드린다).
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http'

export interface HubTlsFiles {
  cert: Buffer
  key: Buffer
  ca: Buffer
}

export interface UiTls {
  /** 허브 인증서(프록시가 CA 로 확인) — 없으면 프록시도 평문. */
  hub: HubTlsFiles | undefined
  /** 대시보드 페이지를 HTTPS 로 띄울 인증서 — HUB_UI_TLS=off 면 없다(프록시는 hub 그대로). */
  page: HubTlsFiles | undefined
}

const off = (v: string | undefined) => (v ?? '').trim().toLowerCase() === 'off'

/** `read` = 인증서 셋을 읽는다(하나라도 없으면 undefined) — 시험은 파일 없이 넣는다. */
export function resolveUiTls(env: Record<string, string | undefined>, read: () => HubTlsFiles | undefined): UiTls {
  const hub = off(env.HUB_TLS) ? undefined : read()
  return { hub, page: hub && !off(env.HUB_UI_TLS) ? hub : undefined }
}

/** 프록시 서버(vite 8 = http-proxy-3)에서 여기서 쓰는 사건만 */
interface ProxyEvents {
  on(event: 'proxyReq', listener: (proxyReq: ClientRequest, req: IncomingMessage, res: ServerResponse) => void): unknown
}

/**
 * 브라우저 쪽 응답이 **끝나기 전에** 닫히면 허브 쪽 요청도 끊는다(2026-10-22).
 * 왜: vite 8 은 https 페이지를 HTTP/2(createSecureServer · allowHTTP1)로 띄운다 — 대시보드가 EventSource 를 닫으면(es.close())
 * 브라우저는 TCP 가 아니라 그 스트림만 취소하는데, Node 의 Http2ServerResponse 는 그때 writableFinished=true ·
 * writableEnded=false 로 닫힌다(격리 실측). http-proxy-3 은 `res.on('close', () => { if (!res.writableFinished) proxyReq.destroy() })`
 * 라 "끝났다"고 보고 허브 쪽 요청을 남긴다 → 허브의 /sse/monitor 연결이 재기동 때까지 쌓였다(10-20 HTTPS 전환부터 ·
 * 연결/끊김 10-22 29/0 · 동시 최대 24). HTTP/1.1 은 그 값이 false 라 잘 끊겼다.
 * 정상으로 끝난 응답은 writableEnded=true 라 건드리지 않는다(keep-alive 소켓 그대로).
 */
export function closeUpstreamWithClient(proxy: ProxyEvents): void {
  proxy.on('proxyReq', (proxyReq, _req, res) => {
    res.on('close', () => {
      if (!res.writableEnded && !proxyReq.destroyed) proxyReq.destroy()
    })
  })
}

/**
 * /api → REST 하나 — 허브 인증서가 있으면 CA 로 확인하는 https(페이지가 평문이어도).
 * `/api` 의 xfwd(2026-10-23) = 브라우저 소켓 주소를 X-Forwarded-For 끝에 붙인다 — 허브 쪽 소켓은 이 프록시(루프백)라 그것 없이는
 * 누가 어디서 대시보드를 여는지 안 보인다(docs/DESIGN-rest-lock.md §2-1). 허브는 HUB_TRUSTED_PROXIES 에 없으면 **판정에 안 쓰고**
 * `[HTTP] Clients(5m)` 에 자기신고로만 센다(src/api/req-log.ts). X-Forwarded-Proto · Port · Host 도 같이 붙는다 — 허브 REST 는 셋 다 안 읽는다.
 * 옛 `/sse-agent`(→ 4000 `/sse` · xfwd 없음)는 2026-10-28 걷었다 — 4000 `/sse` 가 G7(10-26)로 닫혀 쓸모가 없었고, **표시 없이 허브에
 * 넘기는 길**이라 사람 로그인의 첫 계정 판정(루프백 소켓 + 프록시 표시 없음 · docs/DESIGN-hub-auth.md 0-2)을 무너뜨린다.
 * ⛔ 허브로 가는 길을 더하면 `xfwd: true` — test/hub-tls-config.test.ts ⑥ 이 모든 항목에 건다.
 */
export function hubProxy(hub: HubTlsFiles | undefined, apiPort: number) {
  const target = (port: number) =>
    hub ? { protocol: 'https:', host: 'localhost', port, ca: hub.ca } : `http://localhost:${port}`
  return {
    '/api': {
      target: target(apiPort),
      rewrite: (path: string) => path.replace(/^\/api/, ''),
      configure: closeUpstreamWithClient,
      xfwd: true,
    },
  }
}

/**
 * 대시보드 CSP(사람 로그인 1단계 ⑨ · 10-30 C2 · docs/DESIGN-hub-auth.md 0-3) — 로그인한 대시보드의 XSS 는 곧 소유자 권한(확정 · 삭제 · 회수)이다.
 * 화면은 에이전트가 쓴 글(리포트 · 메시지 · mermaid SVG)을 그린다 → 스크립트는 우리 묶음(self)만 · 남의 틀 · <base> · 플러그인 0.
 * style 은 'unsafe-inline' — mermaid 가 그림마다 <style> 을 넣고 React style 속성을 쓴다(스크립트가 아니라 모양만).
 * 이미지 = self(리포트 image 블록 /api/images) · data:(아이콘) · blob:(내려받기 미리보기). 빌드에 인라인 스크립트 · eval 0(10-30 확인 · test/csp.test.ts).
 * 운영 서버(ui-server.ts — 11-26 옛 vite preview 자리)에만 건다 — dev 서버는 React 새로 고침 스크립트가 인라인이라.
 */
export const DASHBOARD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

/**
 * 운영 서버(ui-server.ts)가 정적 응답(페이지 · 조각 · 404)에 거는 머리 넷 — 옛 vite.config.ts 의 `preview.headers` 와 같은 값(11-26 옮김).
 * CSP 위 · 남의 틀 막기 · 형식 추측 막기 · 다른 출처로 주소를 안 흘림. `/api` 응답에는 안 건다 — 허브가 준 머리 그대로(옛 preview 와 같다).
 */
export const DASHBOARD_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': DASHBOARD_CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
})
