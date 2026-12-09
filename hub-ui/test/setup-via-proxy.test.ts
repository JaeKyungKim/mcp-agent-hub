// 첫 등록 게이트 — 진짜 대시보드 프록시를 거친 요청은 "허브 PC 에서 직접"이 아니다(사람 로그인 1단계 ⑤ · docs/DESIGN-hub-auth.md 0-2 · 0-3 C1).
// 허브의 판정 함수(../../src/auth/hub-pc.ts 의 hubPcDirect — /setup 이 부르는 것)를 상류에 그대로 두고, 운영 서버(../ui-server.ts ·
// 11-26 옛 vite preview 자리 · HTTP/2 · HTTP/1.1)로 `/api/setup` 을 부른다(11-26 진짜 vite 에서 이 서버로 겨눔 — 뜻 · 판정은 그대로):
//   ① 프록시를 거치면 루프백 브라우저(허브 PC 자신의 대시보드)라도 직접이 아니다 — 다른 PC 의 대시보드는 말할 것도 없다
//   ② 브라우저가 프록시 표시를 지우려 해도(빈 X-Forwarded-For) 프록시가 붙인다
//   ③ 대조군 — 같은 상류에 루프백으로 바로 붙으면 직접이다(시험이 늘 거짓을 내는 것이 아님)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import https from 'node:https'
import http2 from 'node:http2'
import net from 'node:net'
import { startUiServer, type UiServer } from '../ui-server'
import { hubPcDirect } from '../../src/auth/hub-pc'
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

interface Seen {
  url?: string
  direct?: boolean
}
let upstream: https.Server
let ui: UiServer
let VP = 0
let UP = 0

before(async () => {
  upstream = https.createServer({ cert: files.cert, key: files.key }, (req, res) => {
    const seen: Seen = { url: req.url, direct: hubPcDirect(req) }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(seen))
  })
  UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  const dist = join(mkdtempSync(join(tmpdir(), 'setup-via-proxy-')), 'dist')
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

function viaH2(port: number, path: string, headers: Record<string, string> = {}): Promise<Seen> {
  return new Promise((resolve, reject) => {
    const s = http2.connect(`https://localhost:${port}`, { ca: files.ca })
    s.on('error', reject)
    const r = s.request({ ':path': path, ':method': 'GET', ...headers })
    let body = ''
    r.setEncoding('utf8')
    r.on('data', (c: string) => (body += c))
    r.on('end', () => {
      s.close()
      resolve(JSON.parse(body) as Seen)
    })
    r.on('error', reject)
  })
}

function viaH1(port: number, path: string, headers: Record<string, string> = {}): Promise<Seen> {
  return new Promise((resolve, reject) => {
    const r = https.get({ host: 'localhost', port, path, ca: files.ca, headers, agent: false }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (body += c))
      res.on('end', () => resolve(JSON.parse(body) as Seen))
    })
    r.on('error', reject)
  })
}

test('① 대시보드 프록시를 거친 /api/setup 은 직접이 아니다(HTTP/2 · HTTP/1.1 · 허브 PC 의 브라우저라도)', async () => {
  for (const [name, get] of [
    ['HTTP/2', (p: string) => viaH2(VP, p)],
    ['HTTP/1.1', (p: string) => viaH1(VP, p)],
  ] as const) {
    const seen = await get('/api/setup')
    assert.equal(seen.url, '/setup', `${name}: 프록시가 /api 를 떼고 허브의 /setup 으로 간다`)
    assert.equal(seen.direct, false, `${name}: 프록시 경유가 직접으로 보였다`)
  }
})

test('② 브라우저가 표시를 지우려 해도(빈 X-Forwarded-For) 프록시가 붙인다', async () => {
  const seen = await viaH1(VP, '/api/setup', { 'x-forwarded-for': '' })
  assert.equal(seen.direct, false)
})

test('③ 대조군 — 같은 상류에 루프백으로 바로 붙으면 직접이다', async () => {
  const seen = await viaH1(UP, '/setup')
  assert.equal(seen.direct, true)
})
