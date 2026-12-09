// 대시보드 프록시가 브라우저의 끊김을 허브 쪽으로 넘기나(2026-10-22 · 옛 vite 프록시는 ../hub-tls-config.ts 의 closeUpstreamWithClient).
// 운영 서버(../ui-server.ts · 11-26 옛 vite preview 자리 · https 페이지 = HTTP/2 · allowHTTP1) + 열린 요청을 세는 가짜 상류(https · 시험 인증서).
// (11-26 진짜 vite 에서 이 서버로 겨눔 — 뜻 · 판정은 그대로)
//   ① HTTP/2 스트림만 취소(대시보드 es.close() 의 모양) → 상류 닫힘 — 10-22 고치기 전엔 남았다(writableFinished 만 보면 그렇다)
//   ② HTTP/2 세션째 닫기 → 상류 닫힘
//   ③ HTTP/1.1 소켓째 끊기 → 상류 닫힘(예전부터 됐다)
//   ④ 정상 응답은 본문이 끝까지 온다(큰 본문 · 두 번 · HTTP/2 와 HTTP/1.1) — 끝난 응답은 건드리지 않는다
// 시험마다 "연 뒤 +1 · 끊은 뒤 원래 수"로 본다(앞 시험이 남긴 것에 휘둘리지 않게).
// 참고: 운영 서버도 옛 http-proxy-3 처럼 agent 없이 요청마다 새 상류 연결을 쓴다 — 그래서 "keep-alive 소켓을 끊는다"는 걱정은 지금 없다.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import https from 'node:https'
import http2 from 'node:http2'
import net from 'node:net'
import { startUiServer, type UiServer } from '../ui-server'
import { fixtureTlsDir } from '../../test/tls-fixture'

const fx = (f: string) => readFileSync(join(fixtureTlsDir(), f))
const files = { cert: fx('hub.pem'), key: fx('hub.key'), ca: fx('ca.pem') }
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer()
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => resolve(p))
    })
  })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(ok: () => boolean, ms = 3000) {
  for (const t = Date.now(); !ok() && Date.now() - t < ms; ) await sleep(25)
  return ok()
}

let open = 0 // 상류에서 아직 안 닫힌 SSE 응답
const BIG = 'x'.repeat(512 * 1024) // 정상 응답 — 여러 프레임에 걸치는 크기
let upstream: https.Server
let ui: UiServer
let VP = 0

before(async () => {
  upstream = https.createServer({ cert: files.cert, key: files.key }, (req, res) => {
    if (req.url?.startsWith('/sse/monitor')) {
      open++
      res.on('close', () => open--)
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write(': connected\n\n')
      return
    }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(BIG)
  })
  const UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  const dist = join(mkdtempSync(join(tmpdir(), 'proxy-close-')), 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>x</title>')
  // 라이브와 같은 꼴 — HTTPS 페이지(HTTP/2 + HTTP/1.1) · /api 프록시는 CA 로 확인하는 https(ui-server.ts 의 uiServerConfig 가 주는 값)
  ui = await startUiServer({ distDir: dist, port: 0, host: '127.0.0.1', page: files, hub: files, apiPort: UP, log: () => {}, warn: () => {} })
  VP = ui.port
})
after(async () => {
  await ui?.close()
  upstream?.closeAllConnections()
  upstream?.close()
})

const h2 = () => http2.connect(`https://localhost:${VP}`, { ca: files.ca })
const firstData = (s: http2.ClientHttp2Stream) => new Promise<void>((r) => s.once('data', () => r()))

test('① HTTP/2 스트림만 취소(세션 유지) — 상류 SSE 가 닫힌다', async () => {
  const s = h2()
  try {
    const before = open
    const st = s.request({ ':path': '/api/sse/monitor' })
    await firstData(st)
    assert.equal(open, before + 1, '열렸다')
    st.close(http2.constants.NGHTTP2_CANCEL)
    assert.ok(await waitFor(() => open === before), `스트림을 취소했는데 상류가 안 닫혔다(open=${open} · 전 ${before})`)
  } finally {
    s.destroy()
  }
})

test('② HTTP/2 세션째 닫기 — 상류 SSE 가 닫힌다', async () => {
  const s = h2()
  const before = open
  const st = s.request({ ':path': '/api/sse/monitor' })
  await firstData(st)
  assert.equal(open, before + 1)
  s.destroy()
  assert.ok(await waitFor(() => open === before), `세션을 닫았는데 상류가 안 닫혔다(open=${open} · 전 ${before})`)
})

test('③ HTTP/1.1 소켓째 끊기 — 상류 SSE 가 닫힌다', async () => {
  const before = open
  const req = https.get({ host: '127.0.0.1', port: VP, path: '/api/sse/monitor', ca: files.ca, servername: 'localhost', agent: false })
  await new Promise<void>((r) => req.on('response', (res) => res.once('data', () => r())))
  assert.equal(open, before + 1)
  req.destroy()
  assert.ok(await waitFor(() => open === before), `소켓을 끊었는데 상류가 안 닫혔다(open=${open} · 전 ${before})`)
})

test('④ 정상 응답은 본문이 끝까지 온다 — 큰 본문 · 두 번 · HTTP/2 와 HTTP/1.1', async () => {
  const s = h2()
  try {
    const viaH2 = () =>
      new Promise<string>((resolve) => {
        const st = s.request({ ':path': '/api/big' })
        let body = ''
        st.setEncoding('utf8')
        st.on('data', (c: string) => (body += c))
        st.on('end', () => resolve(body))
      })
    const viaH1 = () =>
      new Promise<string>((resolve) => {
        https.get({ host: '127.0.0.1', port: VP, path: '/api/big', ca: files.ca, servername: 'localhost', agent: false }, (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (c: string) => (body += c))
          res.on('end', () => resolve(body))
        })
      })
    for (const b of [await viaH2(), await viaH2(), await viaH1()]) assert.equal(b, BIG, `본문 ${b.length}자 — 잘렸다`)
  } finally {
    s.destroy()
  }
})
