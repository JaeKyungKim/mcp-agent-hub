// 대시보드 프록시가 브라우저 주소를 허브에 넘기나(`/api` xfwd · 2026-10-23 · docs/DESIGN-rest-lock.md §2-1 · 운영 = ../ui-server.ts 의 upstreamHeaders).
// 허브 4001 쪽 소켓은 이 프록시(루프백)라, 이것 없이는 `[HTTP] Clients(5m)` 가 대시보드를 늘 127.0.0.1 로만 본다.
// 운영 서버(11-26 옛 vite preview 자리 · https 페이지 = HTTP/2 · allowHTTP1) + 받은 헤더를 돌려주는 가짜 상류(https · 시험 인증서).
// (11-26 진짜 vite 에서 이 서버로 겨눔 — 뜻 · 판정은 그대로 · ⑤ 를 더함)
//   ① HTTP/2(라이브 대시보드의 모양) · HTTP/1.1 둘 다 — 상류가 받은 X-Forwarded-For 끝 = 프록시가 본 브라우저 소켓 주소
//   ② 브라우저가 먼저 써 넣은 값은 **앞에** 남고 프록시가 본 주소가 끝에 붙는다(허브는 오른쪽 끝을 자기신고로 센다)
//   ③ 옛 /sse-agent 는 허브로 가지 않는다(10-28 걷음 — 표시 없이 넘기던 길)
//   ④ 본문 · 경로 바꾸기는 그대로(rewrite)
//   ⑤ 나머지 표시 — X-Forwarded-Proto = https · Port = 대시보드 포트 · Host = 브라우저가 연 주소 · Host 머리도 그 주소(옛 http-proxy-3 과 같은 꼴)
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

interface Seen {
  url?: string
  xff?: string
  proto?: string
  port?: string
  fwdHost?: string
  host?: string
}
let upstream: https.Server
let upstreamHits = 0
let ui: UiServer
let VP = 0

before(async () => {
  upstream = https.createServer({ cert: files.cert, key: files.key }, (req, res) => {
    upstreamHits++
    const h = req.headers
    const seen: Seen = {
      url: req.url,
      xff: h['x-forwarded-for'] as string | undefined,
      proto: h['x-forwarded-proto'] as string | undefined,
      port: h['x-forwarded-port'] as string | undefined,
      fwdHost: h['x-forwarded-host'] as string | undefined,
      host: h.host,
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(seen))
  })
  const UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  const dist = join(mkdtempSync(join(tmpdir(), 'proxy-xfwd-')), 'dist')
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

function viaH2(path: string, headers: Record<string, string> = {}): Promise<Seen> {
  return new Promise((resolve, reject) => {
    const s = http2.connect(`https://localhost:${VP}`, { ca: files.ca })
    s.on('error', reject)
    const r = s.request({ ':path': path, ...headers })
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

function viaH1(path: string, headers: Record<string, string> = {}): Promise<Seen> {
  return new Promise((resolve, reject) => {
    const r = https.get({ host: 'localhost', port: VP, path, ca: files.ca, headers, agent: false }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (body += c))
      res.on('end', () => resolve(JSON.parse(body) as Seen))
    })
    r.on('error', reject)
  })
}

// 시험 클라이언트는 루프백으로 붙는다 — vite 가 본 소켓 주소(IPv4 · 또는 IPv4-mapped IPv6)
const isLoopback = (v: string | undefined) => v === '127.0.0.1' || v === '::ffff:127.0.0.1'

test('① HTTP/2 · HTTP/1.1 — 상류가 받은 X-Forwarded-For 끝 = 프록시가 본 브라우저 주소', async () => {
  for (const [name, get] of [
    ['HTTP/2', viaH2],
    ['HTTP/1.1', viaH1],
  ] as const) {
    const seen = await get('/api/agents?workspace=w')
    assert.ok(isLoopback(seen.xff), `${name}: x-forwarded-for=${seen.xff}`)
  }
})

test('② 브라우저가 먼저 써 넣은 값은 앞에 남고 프록시가 본 주소가 끝에 붙는다', async () => {
  for (const [name, get] of [
    ['HTTP/2', viaH2],
    ['HTTP/1.1', viaH1],
  ] as const) {
    const seen = await get('/api/agents', { 'x-forwarded-for': '10.9.9.9' })
    const hops = (seen.xff ?? '').split(',').map((h) => h.trim())
    assert.equal(hops.length, 2, `${name}: ${seen.xff}`)
    assert.equal(hops[0], '10.9.9.9')
    assert.ok(isLoopback(hops[1]), `${name}: 끝은 프록시가 본 소켓 주소여야 한다 (${seen.xff})`)
  }
})

test('③ 옛 /sse-agent 는 허브(상류)로 가지 않는다 — 표시 없이 넘기던 길을 걷었다(10-28)', async () => {
  const before = upstreamHits
  const status = await new Promise<number>((resolve, reject) => {
    const r = https.get({ host: 'localhost', port: VP, path: '/sse-agent?agent_id=a', ca: files.ca, agent: false }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode ?? 0))
    })
    r.on('error', reject)
  })
  assert.ok(status > 0, '응답이 없다')
  assert.equal(upstreamHits, before, `/sse-agent 가 상류로 넘어갔다(응답 ${status})`)
})

test('④ 경로 바꾸기는 그대로 — /api 를 떼고 상류로', async () => {
  const seen = await viaH2('/api/agents/x/inbox')
  assert.equal(seen.url, '/agents/x/inbox')
})

test('⑤ 나머지 표시 — Proto = https · Port = 대시보드 포트 · Host = 브라우저가 연 주소(HTTP/2 는 :authority) · 먼저 써 넣은 것은 앞에', async () => {
  for (const [name, get] of [
    ['HTTP/2', viaH2],
    ['HTTP/1.1', viaH1],
  ] as const) {
    const seen = await get('/api/x')
    assert.equal(seen.proto, 'https', `${name}: proto`)
    assert.equal(seen.port, String(VP), `${name}: port`)
    assert.equal(seen.fwdHost, `localhost:${VP}`, `${name}: x-forwarded-host`)
    assert.equal(seen.host, `localhost:${VP}`, `${name}: Host 는 브라우저가 연 주소 그대로(changeOrigin 없음)`)
    const again = await get('/api/x', { 'x-forwarded-proto': 'http', 'x-forwarded-host': 'claimed.example' })
    assert.equal(again.proto, 'http,https', `${name}: proto 는 뒤에 붙는다`)
    assert.equal(again.fwdHost, 'claimed.example', `${name}: host 는 있던 값 그대로(옛 http-proxy-3 과 같다)`)
  }
})
