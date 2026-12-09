// 대시보드 운영 서버(5173) — 옛 vite preview 자리(ADR-005 #3171 D8 · 11-26 · 소유자 "B안").
//
// 왜: 설치 꾸러미(③)에 vite preview 를 넣으면 rolldown 21MB · lightningcss 9.1MB · tailwind oxide 3.1MB 네이티브가 늘고 OS 마다 판이
//   다르다 · vite 문서도 preview 를 운영 서버로 권하지 않는다. 그래서 Node 기본 모듈만 쓰는 이 작은 서버가 hub-ui/dist 를 내주고 /api 를
//   허브 REST 로 넘긴다. 개발(vite dev)과 빌드(vite build)는 그대로 vite 다.
// 지키는 계약 다섯(옛 vite preview 가 하던 일 · ADR-005 05c):
//   ① 받는 주소 HUB_HOST · 포트 PORT_UI · HTTPS = 허브 인증서(resolveUiTls — HUB_TLS=off · HUB_UI_TLS=off) · 포트가 차 있으면 다른
//      포트로 옮기지 않고 실패(옛 --strictPort — 대시보드 주소가 바뀌면 북마크 · 안내가 모두 틀린다 · pm2 가 다시 띄운다)
//   ② 페이지가 HTTPS 면 같은 포트로 온 평문 요청에 426 안내(dashboardGuide · 허브의 listenDual 이 첫 바이트로 가른다 · IP 마다 한 줄)
//   ③ dist 정적 파일 + 기본 페이지(`/` 하나 — 화면 이동은 `#/` 해시) · 경로 밖 거절 · 알맞은 Content-Type · ETag · gzip ·
//      **요청마다 디스크에서 읽는다**(배포는 이 프로세스를 다시 띄우지 않고 dist 만 다시 빌드한다 — 그 즉시 새 판이 나간다)
//   ④ 머리 넷(DASHBOARD_HEADERS) — 정적 응답에만(옛 preview.headers 가 sirv 에만 걸렸다 · /api 는 허브가 준 머리 그대로)
//   ⑤ /api → 허브 REST(localhost · 허브 인증서가 있으면 CA 로 확인하는 https) — `/api` 떼기 · xfwd(X-Forwarded-*) · 흘려보내기(SSE ·
//      내려받기 · 올리기) · 브라우저가 끊으면 허브 쪽도(closeUpstreamWithClient 와 같은 판정) · 허브가 중간에 끊으면 브라우저 쪽도 ·
//      허브에 못 닿으면 502 · hop-by-hop 머리 빼기 · Set-Cookie 그대로
// 페이지가 평문이면(HUB_TLS=off · HUB_UI_TLS=off · 인증서 없음) Host 를 본다 — 허브 4000 · 4001 과 같은 규칙(src/util/host-check.ts ·
//   옛 vite preview 도 평문일 때만 봤다 · DNS rebinding 막기). HTTPS 면 브라우저가 인증서 이름으로 막는다.
// 옛 vite preview 와 일부러 다른 것: CORS 머리 없음(같은 출처 화면이다) · 없는 경로는 index.html 이 아니라 404(옛 SPA 되받기 —
//   없는 조각 주소에 200 text/html 이 가서 동적 import 가 "MIME 형식" 오류로 났다 · frame/newBuild.ts 는 둘 다 알아챈다) ·
//   index.html 에 Cache-Control: no-cache(새 빌드가 짐작 캐시에 묻히지 않게) · 허브가 응답 중간에 끊으면 브라우저 쪽도 끊는다(옛 프록시는
//   SSE 를 연 채 두어 대시보드가 75초 감시로만 알았다 — live/changes.ts).
// ⛔ import 는 Node 기본 모듈(node:*)과 이 저장소의 파일만 — 꾸러미에 의존성 없이 실린다(test/ui-server.test.ts ⑪ 가 import 를 훑는다).
// ⛔ import.meta · __dirname 을 쓰지 않는다 — 자리는 부르는 쪽(serve-ui.cjs)이 준다(꾸러미가 허브처럼 한 파일로 묶을 수 있게).
// ⚠️ 이 파일(과 부르는 파일)은 hub-ui 프로세스가 뜰 때만 읽힌다 — 배포는 UI 빌드만 하니 바꾸면 hub-ui 를 다시 띄운다(docs/claude/deploy.md).
import http from 'node:http'
import http2 from 'node:http2'
import https from 'node:https'
import zlib from 'node:zlib'
import { X509Certificate } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import type net from 'node:net'
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders, RequestListener, ServerResponse } from 'node:http'
import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2'
import { listenDual, keepAliveOnConnection } from '../src/util/dual-port'
import { hostAllowed, hostPolicy, type HostPolicy } from '../src/util/host-check'
import { hubTlsDir } from '../src/util/data-dir'
import { hubBindHost } from '../src/util/bind-host'
import { hubApiPort, hubUiPort } from '../src/util/ports'
import { DASHBOARD_HEADERS, resolveUiTls, type HubTlsFiles } from './hub-tls-config'
import { dashboardGuide } from './preview-dual-port'

type Req = IncomingMessage | Http2ServerRequest
type Res = ServerResponse | Http2ServerResponse

export interface UiServerOptions {
  /** 내줄 빌드 폴더(hub-ui/dist) — 요청마다 읽는다 */
  distDir: string
  port: number
  host: string
  /** 페이지를 HTTPS 로 띄울 인증서 — 없으면 평문 HTTP/1.1 */
  page?: HubTlsFiles
  /** 허브 인증서(/api 프록시가 CA 로 확인) — 없으면 프록시도 평문 */
  hub?: HubTlsFiles
  /** 허브 REST 포트 */
  apiPort: number
  /** 허브 REST 이름(기본 localhost — 서버 인증서 SAN 에 있다) */
  apiHost?: string
  /** 같은 포트로 온 평문 요청(page 가 있을 때만) — 기본 = dashboardGuide(허브 CA 지문) */
  plainGuide?: RequestListener
  /** 평문 페이지가 받는 Host — 기본 = 허브와 같은 규칙(hostPolicy · HUB_HOST · HUB_ALLOWED_HOSTS) · HTTPS 면 보지 않는다 */
  hostPolicy?: HostPolicy | null
  log?: (line: string) => void
  warn?: (line: string) => void
}

export interface UiServer {
  /** 실제로 연 포트 */
  port: number
  /** 듣기 · 열린 연결을 모두 닫는다(SSE 를 기다리지 않는다) */
  close(): Promise<void>
}

// ─── ③ 정적 파일 ───────────────────────────────────────

/** 확장자 → Content-Type(빌드가 내는 것 · 모르면 octet-stream — nosniff 라 형식을 짐작하지 않는다) */
export const MIME: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
})
const OCTET = 'application/octet-stream'
/** 줄여 보낼 형식(옛 vite preview 의 압축과 같은 결 — 글 · JS · JSON · XML · SVG) · 이보다 작으면 그대로 */
const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|xml)|image\/svg\+xml)/
const GZIP_MIN = 1024

/** 요청 주소 → dist 안의 파일 · 아니면 상태(400 = 꼴이 틀림 · 404 = 없음/밖) — 순수(파일을 보지 않는다) */
export function staticTarget(distDir: string, rawUrl: string): { file: string; index: boolean } | { status: 400 | 404 } {
  const cut = rawUrl.search(/[?#]/)
  const raw = cut < 0 ? rawUrl : rawUrl.slice(0, cut)
  if (!raw.startsWith('/')) return { status: 400 } // 절대 주소 꼴(GET http://…) · 별표
  let p: string
  try {
    p = decodeURIComponent(raw)
  } catch {
    return { status: 400 }
  }
  if (p === '/') return { file: join(distDir, 'index.html'), index: true }
  // NUL · 역슬래시(Windows 의 구분자 — `..\`) · 콜론(드라이브 `C:` · 대체 스트림 `::$DATA`)은 빌드 결과 이름에 없다
  if (/[\0\\:]/.test(p)) return { status: 400 }
  const segs = p.slice(1).split('/')
  // 빈 칸(`//` · 끝 `/` = 폴더) · `.` · `..` · 점 파일은 내주지 않는다
  if (segs.some((s) => s === '' || s.startsWith('.'))) return { status: 404 }
  const root = resolve(distDir)
  const file = resolve(root, ...segs)
  if (!inside(root, file)) return { status: 404 }
  return { file, index: relative(root, file) === 'index.html' }
}

/** file 이 root 안(root 자신은 아님)인가 */
function inside(root: string, file: string): boolean {
  const rel = relative(root, file)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** 판 표시 — sirv(옛 vite preview)와 같은 꼴 W/"크기-바뀐 시각" */
const etagOf = (size: number, mtimeMs: number) => `W/"${size}-${Math.floor(mtimeMs)}"`

const matches = (header: string | string[] | undefined, etag: string) =>
  String(header ?? '')
    .split(',')
    .some((t) => {
      const v = t.trim()
      return v === etag || v === '*'
    })

const gzip = promisify(zlib.gzip)
/** 줄인 바이트 — 파일 자리마다 마지막 판 하나(dist 는 100개 안팎 · 새 빌드면 판 표시가 바뀌어 다시 줄인다) */
const gzCache = new Map<string, { etag: string; body: Buffer }>()
const GZ_CACHE_MAX = 256

async function gzipped(file: string, etag: string): Promise<Buffer> {
  const hit = gzCache.get(file)
  if (hit && hit.etag === etag) return hit.body
  const body = await gzip(await readFile(file))
  gzCache.delete(file)
  gzCache.set(file, { etag, body })
  if (gzCache.size > GZ_CACHE_MAX) gzCache.delete(gzCache.keys().next().value as string)
  return body
}

function withHeaders(res: Res, status: number, headers: OutgoingHttpHeaders): void {
  for (const [k, v] of Object.entries(DASHBOARD_HEADERS)) res.setHeader(k, v)
  for (const [k, v] of Object.entries(headers)) if (v !== undefined) res.setHeader(k, v)
  res.statusCode = status
}

function plain(res: Res, status: number, text: string, extra: OutgoingHttpHeaders = {}): void {
  const body = Buffer.from(text, 'utf8')
  withHeaders(res, status, { 'content-type': 'text/plain; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store', ...extra })
  if ((res as { req?: { method?: string } }).req?.method === 'HEAD') res.end()
  else res.end(body)
}

/** 아직 빌드가 없을 때 `/` — pm2 가 먼저 떠도 빌드 뒤 새로 고치면 바로 된다(요청마다 읽는다) */
export const NOT_BUILT =
  '대시보드 빌드가 없습니다(hub-ui/dist) — npm --prefix hub-ui run build 뒤 새로 고침 · ' +
  'The dashboard is not built yet (hub-ui/dist) — run npm --prefix hub-ui run build, then reload'

async function serveStatic(distDir: string, req: Req, res: Res): Promise<void> {
  const method = req.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') return plain(res, 405, 'Method Not Allowed', { allow: 'GET, HEAD' })
  const t = staticTarget(distDir, req.url ?? '/')
  if ('status' in t) return plain(res, t.status, t.status === 400 ? 'Bad Request' : 'Not Found')
  let st: Awaited<ReturnType<typeof stat>>
  try {
    st = await stat(t.file)
  } catch {
    if (t.index) return plain(res, 503, NOT_BUILT)
    return plain(res, 404, 'Not Found')
  }
  if (!st.isFile()) return plain(res, 404, 'Not Found')
  // 바로가기(심볼릭 링크 · Windows 정션)를 따라 dist 밖으로 나가지 않는다 — 실제 자리로 한 번 더 본다
  const [real, realRoot] = await Promise.all([realpath(t.file), realpath(distDir)])
  if (!inside(realRoot, real)) return plain(res, 404, 'Not Found')
  const type = MIME[extname(t.file).toLowerCase()] ?? OCTET
  const etag = etagOf(st.size, st.mtimeMs)
  const zip = COMPRESSIBLE.test(type) && st.size >= GZIP_MIN
  const base: OutgoingHttpHeaders = {
    'content-type': type,
    etag,
    'last-modified': st.mtime.toUTCString(),
    ...(t.index ? { 'cache-control': 'no-cache' } : {}),
    ...(zip ? { vary: 'Accept-Encoding' } : {}),
  }
  if (matches(req.headers['if-none-match'], etag)) {
    withHeaders(res, 304, base)
    res.end()
    return
  }
  if (zip && method === 'GET' && /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''))) {
    const body = await gzipped(t.file, etag)
    withHeaders(res, 200, { ...base, 'content-encoding': 'gzip', 'content-length': body.length })
    res.end(body)
    return
  }
  withHeaders(res, 200, { ...base, 'content-length': st.size })
  if (method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(t.file)
  stream.on('error', (err) => res.destroy(err))
  stream.pipe(res as NodeJS.WritableStream)
}

// ─── ⑤ /api → 허브 REST ───────────────────────────────────────

/** `/api` 하나 · `/api/…` · `/api?…` 만 허브로(옛 vite 는 `/apix` 도 넘겼다) */
export function apiPath(url: string): string | null {
  if (url !== '/api' && !url.startsWith('/api/') && !url.startsWith('/api?')) return null
  const rest = url.slice(4)
  return rest.startsWith('/') ? rest : `/${rest}`
}

/**
 * 한 홉에서만 뜻이 있는 머리(RFC 9110 7.6.1) — 넘기지 않는다. HTTP/2 는 이것들을 머리에 두면 응답 자체를 거절한다.
 * `Connection:` 에 적힌 이름도 같이 뺀다. expect = 이 서버가 브라우저에 100 Continue 를 이미 줬다.
 */
export const HOP_BY_HOP: readonly string[] = [
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'http2-settings',
]

function dropSet(headers: IncomingHttpHeaders, extra: string[] = []): Set<string> {
  const drop = new Set([...HOP_BY_HOP, ...extra])
  for (const t of String(headers.connection ?? '').split(',')) {
    const n = t.trim().toLowerCase()
    if (n) drop.add(n)
  }
  return drop
}

/**
 * 허브로 보낼 머리 — 브라우저 머리(가짜 머리 `:path` 등 · hop-by-hop 빼고) + Host(HTTP/2 는 :authority) + xfwd.
 * xfwd 는 옛 http-proxy-3(xfwd: true)과 같은 꼴: for · port · proto 는 있던 값 뒤에 쉼표로 붙이고(빈 값이면 새로) host 는 없을 때만.
 * ⛔ for 를 덮어쓰지 마라 — 허브는 오른쪽 끝(이 서버가 본 소켓 주소)을 자기신고로 센다 · 사람 로그인 첫 계정 판정(src/auth/hub-pc.ts)은
 *    이 표시가 늘 있다는 데 기댄다(브라우저가 빈 값을 보내도 붙는다).
 */
export function upstreamHeaders(req: Req, secure: boolean): OutgoingHttpHeaders {
  const src = req.headers
  const drop = dropSet(src, ['expect', 'host'])
  const out: OutgoingHttpHeaders = {}
  for (const [k, v] of Object.entries(src)) if (v !== undefined && !k.startsWith(':') && !drop.has(k)) out[k] = v
  const authority = (src[':authority'] as string | undefined) || src.host
  if (authority) out.host = authority
  const append = (k: string, v: string) => {
    const cur = out[k]
    out[k] = cur ? `${String(cur)},${v}` : v
  }
  append('x-forwarded-for', req.socket?.remoteAddress ?? '')
  append('x-forwarded-port', /:(\d+)$/.exec(authority ?? '')?.[1] ?? (secure ? '443' : '80'))
  append('x-forwarded-proto', secure ? 'https' : 'http')
  out['x-forwarded-host'] = out['x-forwarded-host'] || authority || ''
  return out
}

interface ProxyCtx {
  hub: HubTlsFiles | undefined
  apiHost: string
  apiPort: number
  secure: boolean
  failed: (err: Error, method: string, path: string) => void
  reached: () => void
}

function proxyToHub(ctx: ProxyCtx, req: Req, res: Res, path: string): void {
  const method = req.method ?? 'GET'
  const mod = ctx.hub ? https : http
  // agent 없이 요청마다 새 연결(옛 http-proxy-3 과 같다 · keep-alive 소켓을 끊는 걱정이 없다)
  const up = mod.request({
    host: ctx.apiHost,
    port: ctx.apiPort,
    method,
    path,
    headers: upstreamHeaders(req, ctx.secure),
    agent: false,
    ...(ctx.hub ? { ca: ctx.hub.ca } : {}),
  })
  let clientGone = false
  // 브라우저 쪽이 끝나기 전에 닫히면(EventSource 닫기 · HTTP/2 스트림 취소 · 탭 닫기) 허브 쪽도 끊는다.
  // ⛔ writableFinished 로 보지 마라 — HTTP/2 스트림 취소 때 Http2ServerResponse 는 writableFinished=true · writableEnded=false 로
  //    닫혀 허브 /sse/monitor 가 쌓였다(10-22 · hub-tls-config.ts closeUpstreamWithClient · test/proxy-close.test.ts ①).
  res.on('close', () => {
    if (!res.writableEnded) {
      clientGone = true
      if (!up.destroyed) up.destroy()
    }
  })
  up.on('response', (ur) => {
    ur.on('error', () => {}) // 중간에 끊김 — 아래 close 가 처리한다
    if (clientGone || res.writableEnded) {
      ur.destroy()
      return
    }
    ctx.reached()
    const drop = dropSet(ur.headers)
    res.statusCode = ur.statusCode ?? 502
    if (req.httpVersionMajor < 2 && ur.statusMessage) (res as ServerResponse).statusMessage = ur.statusMessage
    for (const [k, v] of Object.entries(ur.headers)) {
      if (v === undefined || drop.has(k)) continue
      try {
        res.setHeader(k, v) // set-cookie = 배열 그대로
      } catch {
        // 이 판(HTTP/2)이 못 싣는 머리 — 목록 밖의 연결 머리 · 꼴이 틀린 값. 던지면 응답이 안 나가고 요청이 멈춘다(돌연변이 P7 이 드러냄)
      }
    }
    ;(res as ServerResponse).flushHeaders() // SSE — 첫 이벤트 전에 머리부터(EventSource 의 open) · Http2ServerResponse 에도 있다(타입에만 없다)
    // 허브가 응답을 다 주기 전에 끊으면(재기동 · 죽음) 브라우저 쪽도 끊는다 — 잘린 내려받기가 끝난 것처럼 보이지 않게 · SSE 가 곧바로 다시 붙게
    // ⚠️ 오류를 실어 끊는다 — 그냥 destroy() 면 HTTP/2 는 RST_STREAM(NO_ERROR)이라 브라우저가 잘린 것을 끝난 것으로 본다
    ur.on('close', () => {
      if (!ur.complete) res.destroy(new Error('hub closed the response early'))
    })
    ur.pipe(res as NodeJS.WritableStream)
  })
  up.on('error', (err) => {
    if (clientGone) return
    ctx.failed(err, method, path.split('?')[0])
    if (!res.headersSent) {
      ;(res as ServerResponse).writeHead(502, { 'content-type': 'text/plain' }) // 옛 vite 프록시와 같은 꼴(본문 없음)
      res.end()
    } else res.destroy(err)
  })
  // 올리기 — 받는 대로 흘려보낸다(모으지 않는다) · 브라우저가 중간에 끊으면 위 close 가 허브 쪽을 끊는다
  req.on('error', () => {
    if (!up.destroyed) up.destroy()
  })
  ;(req as NodeJS.ReadableStream).pipe(up)
}

// ─── 서버 ───────────────────────────────────────

/** 같은 까닭으로 이어지는 실패는 한 줄만 — 다시 닿으면 그동안의 수와 함께 한 줄 */
function hubReachLog(target: string, log: (l: string) => void, warn: (l: string) => void) {
  let down: { code: string; n: number } | null = null
  return {
    failed(err: Error, method: string, path: string) {
      const code = (err as NodeJS.ErrnoException).code ?? err.message
      if (down && down.code === code) {
        down.n++
        return
      }
      down = { code, n: 1 }
      warn(`[UI] 허브 REST(${target})에 못 닿음 → 502 (code=${code} · ${method} ${path}) — 같은 까닭은 다시 닿을 때까지 이 한 줄만`)
    },
    reached() {
      if (!down) return
      log(`[UI] 허브 REST 에 다시 닿음 — 그동안 502 ${down.n}번(code=${down.code})`)
      down = null
    },
  }
}

export async function startUiServer(o: UiServerOptions): Promise<UiServer> {
  const log = o.log ?? ((l: string) => console.log(l))
  const warn = o.warn ?? ((l: string) => console.error(l))
  const secure = o.page !== undefined
  const apiHost = o.apiHost ?? 'localhost'
  const policy = secure ? null : o.hostPolicy !== undefined ? o.hostPolicy : hostPolicy({ tls: false, bindHost: o.host })
  const reach = hubReachLog(`${o.hub ? 'https' : 'http'}://${apiHost}:${o.apiPort}`, log, warn)
  const ctx: ProxyCtx = { hub: o.hub, apiHost, apiPort: o.apiPort, secure, ...reach }

  const handler = (req: Req, res: Res) => {
    res.on('error', () => {}) // 끊긴 응답에 쓰다 난 오류로 프로세스가 죽지 않게(아래 destroy(err) 도)
    if (policy && !hostAllowed(req.headers.host, policy)) {
      // 받은 Host 를 되싣지 않는다(src/util/host-check.ts 와 같다)
      return plain(res, 403, 'Blocked request: this Host is not allowed (DNS rebinding guard · HUB_ALLOWED_HOSTS)')
    }
    const api = apiPath(req.url ?? '/')
    if (api !== null) return proxyToHub(ctx, req, res, api)
    serveStatic(o.distDir, req, res).catch((err: Error) => {
      if (!res.headersSent) plain(res, 500, 'Internal Server Error')
      else res.destroy(err)
    })
  }

  const sockets = new Set<net.Socket>()
  const track = (s: net.Socket) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  }

  if (o.page) {
    // HTTPS 페이지 = HTTP/2(+ HTTP/1.1) — 옛 vite preview 와 같은 서버 꼴 · 같은 값(많은 탭의 SSE 가 연결 하나를 나눈다)
    const tlsServer = http2.createSecureServer(
      { maxSessionMemory: 1000, streamResetBurst: 1e5, streamResetRate: 33, cert: o.page.cert, key: o.page.key, allowHTTP1: true },
      handler as unknown as (req: Http2ServerRequest, res: Http2ServerResponse) => void,
    )
    const guide = o.plainGuide ?? dashboardGuide({ apiPort: o.apiPort, caFingerprint: fingerprint(o.page.ca) }, log)
    const plainServer = http.createServer(guide)
    // listenDual 은 TLS 연결을 emit('connection') 으로 넘길 뿐이라 tls.Server(http2 보안 서버의 부모)면 된다 · 포트가 차 있으면 거절
    const front = await listenDual({ port: o.port, host: o.host, tls: tlsServer as unknown as https.Server, plain: plainServer })
    front.on('connection', track)
    return {
      port: (front.address() as net.AddressInfo).port,
      close: () =>
        new Promise<void>((done) => {
          front.close(() => done())
          for (const s of sockets) s.destroy()
          plainServer.close()
        }),
    }
  }

  const server = http.createServer(handler as RequestListener)
  keepAliveOnConnection(server)
  server.on('connection', track)
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(o.port, o.host, () => {
      server.off('error', fail)
      ok()
    })
  })
  return {
    port: (server.address() as net.AddressInfo).port,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        for (const s of sockets) s.destroy()
      }),
  }
}

function fingerprint(ca: Buffer): string | null {
  try {
    return new X509Certificate(ca).fingerprint256
  } catch {
    return null
  }
}

// ─── 운영 입구(serve-ui.cjs 가 부른다) ───────────────────────────────────────

/** env → 서버 설정 — 옛 vite.config.ts 와 같은 읽기(인증서 자리 = 허브와 같은 규칙 · 스위치 = resolveUiTls) */
export function uiServerConfig(distDir: string, env: NodeJS.ProcessEnv = process.env): UiServerOptions {
  const tlsDir = hubTlsDir(env)
  const [certPath, keyPath, caPath] = ['hub.pem', 'hub.key', 'ca.pem'].map((f) => join(tlsDir, f))
  const { hub, page } = resolveUiTls(env, () =>
    existsSync(certPath) && existsSync(keyPath) && existsSync(caPath)
      ? { cert: readFileSync(certPath), key: readFileSync(keyPath), ca: readFileSync(caPath) }
      : undefined,
  )
  const host = hubBindHost(env)
  return {
    distDir,
    port: hubUiPort(env),
    host,
    page,
    hub,
    apiPort: hubApiPort(env),
    hostPolicy: page ? null : hostPolicy({ tls: false, bindHost: host, env }),
  }
}

/** pm2 의 hub-ui — 띄우고 기동 줄 하나 · 포트가 차 있으면 1 로 끝낸다(pm2 가 다시 띄운다 · 다른 포트로 옮기지 않는다) */
export async function runFromEnv(o: { distDir: string; env?: NodeJS.ProcessEnv }): Promise<UiServer | undefined> {
  const cfg = uiServerConfig(o.distDir, o.env ?? process.env)
  const scheme = cfg.page ? 'https' : 'http'
  let server: UiServer
  try {
    server = await startUiServer(cfg)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    console.error(
      code === 'EADDRINUSE'
        ? `[UI] 포트 ${cfg.port}(${cfg.host})를 이미 누가 쓴다 — 다른 포트로 옮기지 않고 끝낸다(대시보드 주소가 바뀌면 북마크 · 안내가 틀린다 · PORT_UI) code=ui.port_busy`
        : `[UI] 대시보드 서버를 못 띄웠다 — ${(err as Error).message} code=ui.start_failed`,
    )
    process.exitCode = 1
    return undefined
  }
  const built = existsSync(join(cfg.distDir, 'index.html')) ? '' : ' · ⚠️ 빌드 없음(npm --prefix hub-ui run build)'
  console.log(
    `[UI] 대시보드 ${scheme}://${cfg.host}:${server.port}${cfg.page ? ' · 같은 포트 평문 = 426 안내' : ' · Host 검사'} · ` +
      `/api → ${cfg.hub ? 'https' : 'http'}://localhost:${cfg.apiPort}${cfg.hub ? '(CA 확인)' : ''} · dist=${cfg.distDir}${built}`,
  )
  const stop = () => {
    void server.close().finally(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  return server
}
