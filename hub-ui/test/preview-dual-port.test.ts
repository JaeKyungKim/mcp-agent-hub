// 대시보드 한 포트 가르기(B2) — 운영 서버(../ui-server.ts · 11-26 옛 vite preview 자리)를 진짜 소켓으로 본다
// (시험 인증서 = ../../test/tls-fixture.ts 가 그때 만든다 · 평문 안내 = ../preview-dual-port.ts 의 dashboardGuide).
//   ① TLS 연결은 대시보드(HTTPS 서버)로 · 평문은 426 안내 HTML(https 주소 · 경로 유지 · CA 받는 곳 · 허브 CA 의 진짜 지문 · 등록 명령)
//   ② Host 헤더는 이름만 · HTML 은 이스케이프(주입이 안내 페이지에 안 실린다)
//   ③ 평문 접속 로그는 IP 마다 한 번
//   ④ 연 포트 = 실제로 연 소켓 · close() 하면 그 포트가 닫힌다
//   ⑤ 가르기는 페이지가 HTTPS 일 때만(HUB_UI_TLS=off · HUB_TLS=off · 인증서 없음 = 평문 대시보드 그대로)
//   ⑥ 포트가 차 있으면 다른 포트로 옮겨 뜨지 않고 실패한다(옛 --strictPort — 대시보드 주소가 바뀌면 북마크 · 안내가 모두 틀린다)
//   ⑦ 운영 입구(serve-ui.cjs)는 셸 · 자식 없이 tsx 로 ui-server.ts 를 싣는다 · 진짜로 띄우면 env(PORT_UI · HUB_HOST · HUB_TLS_DIR ·
//      PORT_API)대로 HTTPS · 평문 426 · 머리 · /api 가 돈다 · 같은 포트로 하나 더 띄우면 1 로 끝난다
//   ⑧ 운영 입구는 vite 를 싣지 않는다(옛 --configLoader bundle · native 로더 경고는 vite 와 함께 없어졌다)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { X509Certificate } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dashboardGuide, hostOnly } from '../preview-dual-port'
import { startUiServer } from '../ui-server'
import { fixtureTlsDir } from '../../test/tls-fixture'
import { files, freePort, h1, INDEX_HTML, startUi, tempDist, waitFor, within } from './ui-test-kit'

const ca = files.ca
const FP = new X509Certificate(ca).fingerprint256
const HUB_UI = join(dirname(fileURLToPath(import.meta.url)), '..')

function req(mod: typeof http | typeof https, port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const r = mod.request({ host: '127.0.0.1', port, path, headers, ca, servername: 'localhost', agent: false }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    r.on('error', reject)
    r.end()
  })
}

test('① TLS 는 대시보드로 · 평문은 426 안내 HTML(https 주소 · 경로 유지 · CA · 허브 CA 지문 · 등록 명령)', async () => {
  const { ui, port } = await startUi({ apiPort: 4321 })
  try {
    const ok = await req(https, port, '/')
    assert.equal(ok.status, 200)
    assert.equal(ok.body, INDEX_HTML)
    const g = await req(http, port, '/reports?x=1', { host: `127.0.0.1:${port}` })
    assert.equal(g.status, 426)
    assert.match(String(g.headers['content-type']), /^text\/html; charset=utf-8/)
    assert.equal(g.headers['cache-control'], 'no-store')
    assert.equal(g.headers['x-content-type-options'], 'nosniff')
    assert.ok(g.body.includes(`href="https://127.0.0.1:${port}/reports"`), g.body)
    assert.ok(g.body.includes('http://127.0.0.1:4321/tls/ca.pem'), 'CA 받는 곳 = 허브 REST 평문 갈래')
    assert.ok(g.body.includes(FP), '지문 = 페이지에 쓴 허브 CA 의 SHA-256')
    assert.ok(g.body.includes('certutil -user -addstore Root ca.pem'))
    assert.doesNotMatch(g.body, /hub<\/title>/, '평문 쪽은 대시보드를 주지 않는다')
  } finally {
    await ui.close()
  }
})

test('② Host 헤더는 이름만 · HTML 은 이스케이프', async () => {
  assert.equal(hostOnly('hub.lan:5173'), 'hub.lan')
  assert.equal(hostOnly('[::1]:5173'), '[::1]')
  assert.equal(hostOnly('"><script>'), 'localhost')
  assert.equal(hostOnly(undefined), 'localhost')
  const { ui, port } = await startUi({ apiPort: 4321 })
  try {
    const g = await req(http, port, '/a"b<c>', { host: 'evil"><script>alert(1)</script>' })
    assert.equal(g.status, 426)
    assert.doesNotMatch(g.body, /<script>/)
    assert.ok(g.body.includes(`https://evil:${port}/a%22b%3Cc%3E`) || g.body.includes(`https://evil:${port}/a&quot;b&lt;c&gt;`), g.body)
  } finally {
    await ui.close()
  }
})

test('③ 평문 접속 로그는 IP 마다 한 번', async () => {
  const { ui, port, logs } = await startUi({ apiPort: 4321 })
  try {
    await req(http, port, '/one')
    await req(http, port, '/two')
    await req(https, port, '/')
    const tlsLines = logs.filter((l) => l.startsWith('[TLS]'))
    assert.equal(tlsLines.length, 1, logs.join('\n'))
    assert.match(tlsLines[0], /^\[TLS\] 옛 http 주소로 온 대시보드 → 안내만 \(ip=127\.0\.0\.1, GET \/one\)$/)
  } finally {
    await ui.close()
  }
})

test('④ 연 포트 = 실제로 연 소켓 · close() 하면 그 포트가 닫힌다', async () => {
  const { ui, port } = await startUi({ apiPort: 4321 })
  assert.ok(port > 0)
  assert.equal((await req(https, port, '/')).status, 200)
  await ui.close()
  await assert.rejects(req(https, port, '/'), /ECONNREFUSED/)
})

test('⑤ 가르기는 페이지가 HTTPS 일 때만 — 평문 페이지(HUB_UI_TLS=off 꼴)는 같은 포트의 평문이 곧 대시보드', async () => {
  const { ui, port } = await startUi({ apiPort: 4321, page: undefined })
  try {
    const g = await req(http, port, '/', { host: `127.0.0.1:${port}` })
    assert.equal(g.status, 200, '평문 페이지에 안내(426)가 끼었다')
    assert.equal(g.body, INDEX_HTML)
    await assert.rejects(req(https, port, '/'), (e: unknown) => e instanceof Error, '평문 페이지가 TLS 를 받았다')
  } finally {
    await ui.close()
  }
})

test('⑥ 포트가 차 있으면 다른 포트로 옮겨 뜨지 않고 실패한다(HTTPS · 평문 둘 다)', async () => {
  const holder = net.createServer()
  await new Promise<void>((r) => holder.listen(0, '127.0.0.1', r))
  const busy = (holder.address() as net.AddressInfo).port
  try {
    for (const page of [files, undefined]) {
      const { dist } = tempDist()
      await assert.rejects(
        startUiServer({ distDir: dist, port: busy, host: '127.0.0.1', page, hub: files, apiPort: 4321, log: () => {}, warn: () => {} }),
        (e: NodeJS.ErrnoException) => e.code === 'EADDRINUSE',
        `${page ? 'HTTPS' : '평문'}: 차 있는 포트인데 떴다`,
      )
    }
    assert.equal(holder.listening, true, '쥔 쪽은 그대로')
  } finally {
    holder.close()
  }
})

test('⑦ 운영 입구(serve-ui.cjs)는 셸 · 자식 없이 tsx 로 ui-server.ts 를 싣고 dist 자리를 준다', () => {
  const src = readFileSync(join(HUB_UI, 'serve-ui.cjs'), 'utf8')
  const code = src.replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(code, /child_process|spawn|exec\(|shell\s*:/, '자식 프로세스 · 셸이 있다')
  assert.match(code, /require\('tsx\/esm\/api'\)/)
  assert.match(code, /tsImport\('\.\/ui-server\.ts', __filename\)/)
  assert.match(code, /runFromEnv\(\{ distDir: path\.join\(__dirname, 'dist'\) \}\)/)
  // 찾는 tsx 가 실제로 있다(저장소 뿌리 node_modules — 허브 start-server.js 와 같은 꾸러미)
  const r = createRequire(join(HUB_UI, 'serve-ui.cjs'))
  assert.equal(typeof (r('tsx/esm/api') as { tsImport?: unknown }).tsImport, 'function')
})

/** 띄운 자식의 env — 이 셸의 허브 설정이 섞이지 않게 비우고 시험 값만 */
function childEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env))
    if (!/^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_|PORT_MCP$|PORT_API$|PORT_UI$|NODE_TEST_CONTEXT$)/.test(k)) env[k] = v
  return { ...env, ...extra }
}

test('⑦ 운영 입구를 진짜로 띄운다 — env 대로 HTTPS · 평문 426 · 머리 · /api(허브 흉내) · 같은 포트 하나 더 = 1 로 끝남', async () => {
  const seen: { url?: string; xff?: string }[] = []
  const upstream = https.createServer({ cert: files.cert, key: files.key }, (q, s) => {
    seen.push({ url: q.url, xff: q.headers['x-forwarded-for'] as string | undefined })
    s.writeHead(200, { 'content-type': 'application/json' })
    s.end('{"status":"ok"}')
  })
  const UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  const UI = await freePort()
  const env = childEnv({ PORT_UI: String(UI), PORT_API: String(UP), HUB_HOST: '127.0.0.1', HUB_TLS_DIR: fixtureTlsDir() })
  const out: string[] = []
  const child = spawn(process.execPath, [join(HUB_UI, 'serve-ui.cjs')], { cwd: HUB_UI, env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', (c: Buffer) => out.push(c.toString()))
  child.stderr.on('data', (c: Buffer) => out.push(c.toString()))
  try {
    assert.ok(await waitFor(() => out.join('').includes(`[UI] 대시보드 https://127.0.0.1:${UI}`), 20_000), out.join(''))
    const page = await h1(UI, '/')
    assert.ok([200, 503].includes(page.status), `페이지 ${page.status}(200 = 빌드 있음 · 503 = 빌드 없음)`)
    assert.equal(page.headers['x-frame-options'], 'DENY')
    assert.ok(String(page.headers['content-security-policy']).includes("script-src 'self'"))
    const g = await req(http, UI, '/', { host: `127.0.0.1:${UI}` })
    assert.equal(g.status, 426)
    const api = await h1(UI, '/api/health')
    assert.equal(api.status, 200)
    assert.equal(api.body.toString(), '{"status":"ok"}')
    assert.equal(seen.at(-1)?.url, '/health')
    assert.ok(seen.at(-1)?.xff, 'xfwd')
    // 같은 포트로 하나 더 — 옮겨 뜨지 않고 1 로 끝난다
    const second = spawn(process.execPath, [join(HUB_UI, 'serve-ui.cjs')], { cwd: HUB_UI, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let err2 = ''
    second.stderr.on('data', (c: Buffer) => (err2 += c.toString()))
    second.stdout.on('data', (c: Buffer) => (err2 += c.toString()))
    const code = await within(new Promise<number | null>((r) => second.on('exit', (c) => r(c))), 20_000, '두 번째 입구가 안 끝났다')
    assert.equal(code, 1, err2)
    assert.match(err2, /code=ui\.port_busy/)
  } finally {
    child.kill()
    upstream.closeAllConnections()
    upstream.close()
  }
})

test('⑧ 운영 입구 · 서버는 vite 를 싣지 않는다 — 옛 --configLoader bundle · native 로더 경고는 vite 와 함께 없어졌다', () => {
  const launcher = readFileSync(join(HUB_UI, 'serve-ui.cjs'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(launcher, /vite|configLoader|VITE_CONFIG_NATIVE_IGNORE_WARNING/)
  const server = readFileSync(join(HUB_UI, 'ui-server.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(server, /from '(vite|@vitejs\/|http-proxy)/)
  // ecosystem 의 hub-ui 가 이 입구를 띄운다(옛 start-ui.cjs = vite preview 는 없다)
  const eco = readFileSync(join(HUB_UI, '..', 'ecosystem.config.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  assert.match(eco, /script: '\.\/serve-ui\.cjs'/)
  assert.doesNotMatch(eco, /start-ui\.cjs/)
})

// ── 언어(다국어 기획 #2374 1단계) — 평문 안내도 Accept-Language 로 고른다(허브와 같은 ../src/util/accept-language.ts) ──
// 영어 머리 = 영어 판(lang="en" · 한글 0 · 같은 https 주소 · CA 주소 · 지문 이스케이프) · 머리 없음 · 한국어 = 한국어 판 그대로 · 둘 다 Vary
function guideFor(headers: Record<string, string>): { status: number; head: Record<string, string>; body: string } {
  const out = { status: 0, head: {} as Record<string, string>, body: '' }
  const req = { socket: { remoteAddress: '192.0.2.4', localPort: 5173 }, headers, url: '/x', method: 'GET' } as unknown as http.IncomingMessage
  const res = {
    writeHead(s: number, h: Record<string, string>) {
      out.status = s
      out.head = h
    },
    end(b: string) {
      out.body = b
    },
  } as unknown as http.ServerResponse
  dashboardGuide({ apiPort: 4001, caFingerprint: 'AA:<b>BB' }, () => {})(req, res)
  return out
}

test('⑨ 언어 — 영어 머리 = 영어 판(같은 주소 · 지문 이스케이프 · 한글 0) · Vary', () => {
  const r = guideFor({ host: 'hub.example:5173', 'accept-language': 'en-US,en;q=0.9' })
  assert.equal(r.status, 426)
  assert.equal(r.head.vary, 'Accept-Language')
  assert.match(r.body, /<html lang="en">/)
  assert.equal(/[\uac00-\ud7a3]/.exec(r.body), null, '영어 판에 한글')
  assert.ok(r.body.includes('https://hub.example:5173/x') && r.body.includes('http://hub.example:4001/tls/ca.pem'))
  assert.ok(r.body.includes('AA:&lt;b&gt;BB') && !r.body.includes('<b>BB'))
})

test('⑩ 언어 — 머리 없음 · 한국어 = 한국어 판(옛 그대로) · Vary', () => {
  const cases: Record<string, string>[] = [{ host: 'hub.example:5173' }, { host: 'hub.example:5173', 'accept-language': 'ko-KR,ko;q=0.9' }]
  for (const h of cases) {
    const r = guideFor(h)
    assert.match(r.body, /<html lang="ko">/)
    assert.match(r.body, /대시보드는 HTTPS 로 옮겼습니다/)
    assert.equal(r.head.vary, 'Accept-Language')
  }
})
