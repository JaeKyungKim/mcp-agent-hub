// 대시보드(5173)도 한 포트에서 HTTPS 와 평문을 가른다 — 평문 쪽 안내 페이지(B2 · 2026-10-21 · 소유자 "(가) 안내 페이지").
//
// 왜: 허브 4000 · 4001 은 첫 바이트로 갈라 옛 http 주소로 온 요청에 안내를 준다(../src/util/dual-port.ts). 대시보드가 HTTPS 서버 하나면
// 평문 요청은 TLS 악수에 실패하고 **응답 없이 끊긴다**(curl 52 · 브라우저 "빈 응답") — 10-20 HTTPS 전환 전 북마크(http://…:5173)로 온
// 사람은 무엇을 해야 하는지 알 길이 없었다.
// 어떻게: 운영 서버(ui-server.ts · 11-26 옛 vite preview 자리)가 허브와 같은 listenDual 로 연다 — 첫 바이트 0x16 → 대시보드(HTTPS) ·
// 그 밖 → 이 파일의 dashboardGuide. (파일 이름은 vite preview 플러그인 시절 그대로다 — 그 플러그인 attachDualPort · previewDualPort 는 11-26 걷었다.)
// ⛔ 평문 쪽은 대시보드를 주지 않는다 — 426 + 안내 HTML(https 주소 · 허브 CA 를 믿게 하는 법 · 지문)만. 경고를 넘기는
// 습관을 들이지 않게 바로 넘기지(308) 않는다(소유자 10-21).
// 언어(다국어 1단계): Accept-Language 로 고른다(허브와 같은 ../src/util/accept-language.ts · 머리가 없으면 한국어) · Vary 를 단다.
// ⛔ import 는 node:* 와 이 저장소 파일만(운영 서버가 싣는다 — test/ui-server.test.ts ⑪).
import type { RequestListener } from 'node:http'
import { DEFAULT_PORT_UI } from '../src/util/ports'
import { pickLang } from '../src/util/accept-language'

export interface DashboardGuideInfo {
  /** 허브 REST 포트 — 평문 갈래가 CA(/tls/ca.pem)를 내준다. */
  apiPort: number
  /** 허브 CA 의 SHA-256 지문(사용자가 허브 PC 의 값과 대조) · 모르면 null. */
  caFingerprint: string | null
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** Host 헤더에서 이름(또는 [IPv6])만 — 포트 · 그 밖은 버린다. 모양이 아니면 localhost. */
export function hostOnly(header: string | undefined): string {
  const m = /^(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)/.exec(String(header ?? ''))
  return m ? m[0] : 'localhost'
}

/** 평문으로 온 요청에 줄 안내 — 426 + HTML · 첫 요청만 IP 마다 한 줄 로그(허브 평문 갈래와 같은 꼴). */
export function dashboardGuide(info: DashboardGuideInfo, log: (line: string) => void = console.log): RequestListener {
  const seen = new Set<string>()
  return (req, res) => {
    const ip = (req.socket.remoteAddress ?? '?').replace(/^::ffff:/, '')
    const path = String(req.url ?? '/').split('?')[0]
    if (!seen.has(ip)) {
      seen.add(ip)
      log(`[TLS] 옛 http 주소로 온 대시보드 → 안내만 (ip=${ip}, ${req.method} ${path})`)
    }
    const host = hostOnly(req.headers.host)
    const https = `https://${host}:${req.socket.localPort ?? DEFAULT_PORT_UI}${path.startsWith('/') ? path : '/'}`
    const ca = `http://${host}:${info.apiPort}/tls/ca.pem`
    const lang = pickLang(req.headers['accept-language'])
    res.writeHead(426, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      upgrade: 'TLS/1.2, HTTP/1.1',
      connection: 'close',
      vary: 'Accept-Language',
    })
    if (lang === 'en') {
      res.end(guideEn(https, ca, info.caFingerprint))
      return
    }
    const fp = info.caFingerprint
      ? `<p>CA 지문(SHA-256) — 허브 PC 의 값과 같은지 확인한 뒤 등록하세요:<br><code>${esc(info.caFingerprint)}</code></p>`
      : ''
    res.end(
      `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<title>대시보드는 HTTPS 로 옮겼습니다</title>` +
        `<body style="font-family:system-ui,sans-serif;max-width:44rem;margin:3rem auto;padding:0 1rem;line-height:1.6">` +
        `<h1 style="font-size:1.4rem">MCP Agent Hub 대시보드는 HTTPS 로 옮겼습니다</h1>` +
        `<p>이 주소(http)로는 대시보드를 열 수 없습니다. 이리로 가세요: <a href="${esc(https)}">${esc(https)}</a></p>` +
        `<h2 style="font-size:1.1rem">브라우저가 "안전하지 않음" 경고를 내면</h2>` +
        `<p>이 PC 가 허브 인증서(CA)를 아직 믿지 않는 것입니다 — 경고를 그냥 넘기지 말고 CA 를 한 번 등록하세요.</p>` +
        `<ol><li>CA 받기: <a href="${esc(ca)}">${esc(ca)}</a></li>` +
        `<li>Windows(PowerShell · 관리자 아님): <code>certutil -user -addstore Root ca.pem</code></li>` +
        `<li>macOS: <code>security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db ca.pem</code></li>` +
        `<li>브라우저를 다시 열고 위 https 주소로</li></ol>${fp}</body></html>`,
    )
  }
}

/** 영어 판 — 같은 모양 · 같은 안내(한국어 판이 정본) */
function guideEn(https: string, ca: string, caFingerprint: string | null): string {
  const fp = caFingerprint
    ? `<p>CA fingerprint (SHA-256) — check that it matches the value on the hub PC before adding it:<br><code>${esc(caFingerprint)}</code></p>`
    : ''
  return (
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>The dashboard has moved to HTTPS</title>` +
    `<body style="font-family:system-ui,sans-serif;max-width:44rem;margin:3rem auto;padding:0 1rem;line-height:1.6">` +
    `<h1 style="font-size:1.4rem">The MCP Agent Hub dashboard has moved to HTTPS</h1>` +
    `<p>The dashboard cannot be opened at this (http) address. Go here instead: <a href="${esc(https)}">${esc(https)}</a></p>` +
    `<h2 style="font-size:1.1rem">If the browser warns "Not secure"</h2>` +
    `<p>This PC does not trust the hub certificate (CA) yet — do not just click past the warning; add the CA once.</p>` +
    `<ol><li>Get the CA: <a href="${esc(ca)}">${esc(ca)}</a></li>` +
    `<li>Windows (PowerShell · not as administrator): <code>certutil -user -addstore Root ca.pem</code></li>` +
    `<li>macOS: <code>security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db ca.pem</code></li>` +
    `<li>Reopen the browser and go to the https address above</li></ol>${fp}</body></html>`
  )
}
