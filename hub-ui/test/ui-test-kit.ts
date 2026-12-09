// 대시보드 운영 서버(../ui-server.ts) 시험의 공용 도구 — 진짜 소켓 · 시험 인증서(../../test/tls-fixture.ts 가 그때 만든다) · 임시 dist.
// 시험 파일이 아니다(이름에 .test 없음 — package.json 의 목록에도 없다).
import http from 'node:http'
import https from 'node:https'
import http2 from 'node:http2'
import net from 'node:net'
import tls from 'node:tls'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startUiServer, type UiServer, type UiServerOptions } from '../ui-server'
import { fixtureTlsDir } from '../../test/tls-fixture'
import type { HubTlsFiles } from '../hub-tls-config'

export const fx = (f: string) => readFileSync(join(fixtureTlsDir(), f))
export const files: HubTlsFiles = { cert: fx('hub.pem'), key: fx('hub.key'), ca: fx('ca.pem') }

export const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer()
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => resolve(p))
    })
  })

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export async function waitFor(ok: () => boolean, ms = 3000) {
  for (const t = Date.now(); !ok() && Date.now() - t < ms; ) await sleep(25)
  return ok()
}
/** 약속이 ms 안에 안 끝나면 그 이름으로 던진다(멈추지 않고 실패하게) */
export function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${ms}ms 안에 안 끝났다: ${what}`)), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}

export const INDEX_HTML = '<!doctype html><html lang="ko"><title>hub</title><script type="module" crossorigin src="/assets/index-abc123.js"></script></html>'
export const APP_JS = 'export const x = 1;\n'.repeat(200) // 압축 문턱(1KB)보다 크다

// 만든 임시 뿌리는 프로세스가 끝날 때 지운다(바로가기는 따라가지 않고 그것만 지운다 — 안에 든 정션도 이 뿌리 안을 가리킨다)
const roots: string[] = []
process.on('exit', () => {
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})

/** 임시 뿌리 — dist(빌드 흉내) + dist 밖의 비밀 파일 · 이름이 dist 로 시작하는 옆 폴더 */
export function tempDist(): { root: string; dist: string } {
  const root = mkdtempSync(join(tmpdir(), 'ui-server-'))
  roots.push(root)
  const dist = join(root, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), INDEX_HTML)
  writeFileSync(join(dist, 'assets', 'index-abc123.js'), APP_JS)
  writeFileSync(join(dist, 'assets', 'small.js'), 'export {}\n')
  writeFileSync(join(dist, 'assets', 'style-x.css'), 'body{color:red}\n'.repeat(100))
  writeFileSync(join(dist, 'assets', 'data.json'), '{"a":1}')
  writeFileSync(join(dist, 'assets', 'font.woff2'), Buffer.alloc(4096, 7))
  writeFileSync(join(dist, 'assets', 'blob.qqq'), 'x')
  writeFileSync(join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(join(dist, '.hidden'), 'HIDDEN-DOTFILE')
  writeFileSync(join(root, 'secret.txt'), 'TOP-SECRET-OUTSIDE-DIST')
  mkdirSync(join(root, 'dist-evil'))
  writeFileSync(join(root, 'dist-evil', 'x.txt'), 'TOP-SECRET-SIBLING')
  return { root, dist }
}

export interface Started {
  ui: UiServer
  port: number
  logs: string[]
  warns: string[]
}

/** 운영 서버 하나 — 기본 = HTTPS 페이지(시험 인증서) · 프록시도 https + CA · 127.0.0.1 · 포트 0 */
export async function startUi(o: Partial<UiServerOptions> & { apiPort: number }): Promise<Started> {
  const logs: string[] = []
  const warns: string[] = []
  const ui = await startUiServer({
    distDir: o.distDir ?? tempDist().dist,
    port: 0,
    host: '127.0.0.1',
    page: files,
    hub: files,
    log: (l) => logs.push(l),
    warn: (l) => warns.push(l),
    ...o,
  })
  return { ui, port: ui.port, logs, warns }
}

export interface Got {
  status: number
  message: string
  headers: http.IncomingHttpHeaders
  body: Buffer
}

/** HTTP/1.1 요청 하나(https 기본 · agent 없음) */
export function h1(
  port: number,
  path: string,
  o: { method?: string; headers?: Record<string, string>; body?: Buffer | string; secure?: boolean; host?: string } = {},
): Promise<Got> {
  return new Promise((resolve, reject) => {
    const mod = o.secure === false ? http : https
    const r = mod.request(
      { host: o.host ?? '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers, ca: files.ca, servername: 'localhost', agent: false },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, message: res.statusMessage ?? '', headers: res.headers, body: Buffer.concat(chunks) }),
        )
        res.on('error', reject)
      },
    )
    r.on('error', reject)
    r.end(o.body)
  })
}

/** HTTP/2 요청 하나(세션째 닫는다) */
export function h2(port: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: Buffer | string } = {}): Promise<Got> {
  return new Promise((resolve, reject) => {
    const s = http2.connect(`https://localhost:${port}`, { ca: files.ca })
    s.on('error', reject)
    const st = s.request({ ':path': path, ':method': o.method ?? 'GET', ...o.headers })
    let head: http2.IncomingHttpHeaders & http2.IncomingHttpStatusHeader = {}
    const chunks: Buffer[] = []
    st.on('response', (h) => (head = h))
    st.on('data', (c: Buffer) => chunks.push(c))
    st.on('end', () => {
      s.close()
      const { ':status': status, ...rest } = head
      resolve({ status: Number(status ?? 0), message: '', headers: rest as http.IncomingHttpHeaders, body: Buffer.concat(chunks) })
    })
    st.on('error', (e) => {
      s.destroy()
      reject(e)
    })
    st.end(o.body)
  })
}

/** 날것 요청(주소를 손대지 않는다) — 첫 줄 상태 코드 · 머리 · 본문 글 */
export function raw(port: number, text: string, secure = true): Promise<{ status: number; head: string; body: string }> {
  return new Promise((resolve, reject) => {
    const sock = secure ? tls.connect({ host: '127.0.0.1', port, ca: files.ca, servername: 'localhost' }) : net.connect({ host: '127.0.0.1', port })
    let out = ''
    sock.setEncoding('latin1')
    sock.on(secure ? 'secureConnect' : 'connect', () => sock.write(text))
    sock.on('data', (c: string) => (out += c))
    sock.on('error', reject)
    sock.on('close', () => {
      const i = out.indexOf('\r\n\r\n')
      const head = i < 0 ? out : out.slice(0, i)
      resolve({ status: Number(/^HTTP\/1\.\d (\d{3})/.exec(out)?.[1] ?? 0), head, body: i < 0 ? '' : out.slice(i + 4) })
    })
  })
}
