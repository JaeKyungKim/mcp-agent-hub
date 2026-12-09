// 대시보드 HTTPS 스위치(../hub-tls-config.ts · B2 · 10-21) — 페이지와 프록시를 따로 끈다.
//   ① 인증서가 있으면 페이지 · 프록시 모두 HTTPS(프록시는 CA 로 확인)
//   ② HUB_UI_TLS=off = 페이지만 평문 — 프록시는 그대로 https + CA(라이브 HTTPS 허브에 붙어 http 로 개발 시험)
//   ③ HUB_TLS=off · 인증서 없음 = 둘 다 평문(예전 그대로) · HUB_TLS=off 면 인증서를 읽지도 않는다
//   ④ 프록시 경로 바꾸기(/api → REST)는 그대로 · 옛 /sse-agent(→ 4000 /sse)는 10-28 걷었다
//   ⑤ 배선 — vite.config.ts(dev) 가 페이지 HTTPS 에는 page 를, 프록시에는 hub 를 쓴다 · preview 칸은 없다(운영 = ui-server.ts)
//   ⑥ dev 프록시(hubProxy)의 **모든** 길이 xfwd(브라우저 주소를 X-Forwarded-For 로) — 표시 없이 넘기는 길이 있으면 사람 로그인의
//      첫 계정 판정(루프백 소켓 + 프록시 표시 없음 · docs/DESIGN-hub-auth.md 0-2)이 무너진다 · 운영 서버는 proxy-xfwd.test.ts(진짜 요청)
//   ⑦ 운영 서버의 설정 읽기(ui-server.ts 의 uiServerConfig)도 같은 갈래 — 진짜 시험 인증서 폴더로 스위치마다
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hubProxy, resolveUiTls, type HubTlsFiles } from '../hub-tls-config'
import { uiServerConfig } from '../ui-server'
import { fixtureTlsDir } from '../../test/tls-fixture'

const files: HubTlsFiles = { cert: Buffer.from('c'), key: Buffer.from('k'), ca: Buffer.from('ca') }
const target = (p: ReturnType<typeof hubProxy>, k: '/api') => p[k].target

test('① 인증서가 있으면 페이지 · 프록시 모두 HTTPS', () => {
  const r = resolveUiTls({}, () => files)
  assert.equal(r.hub, files)
  assert.equal(r.page, files)
  assert.deepEqual(target(hubProxy(r.hub, 4001), '/api'), { protocol: 'https:', host: 'localhost', port: 4001, ca: files.ca })
})

test('② HUB_UI_TLS=off 는 페이지만 평문 — 프록시는 https + CA 그대로', () => {
  for (const v of ['off', 'OFF', ' off ']) {
    const r = resolveUiTls({ HUB_UI_TLS: v }, () => files)
    assert.equal(r.page, undefined, `HUB_UI_TLS=${JSON.stringify(v)}`)
    assert.equal(r.hub, files)
    assert.deepEqual(target(hubProxy(r.hub, 4001), '/api'), { protocol: 'https:', host: 'localhost', port: 4001, ca: files.ca })
  }
  assert.equal(resolveUiTls({ HUB_UI_TLS: 'on' }, () => files).page, files, 'off 말고는 켜짐')
})

test('③ HUB_TLS=off · 인증서 없음 = 둘 다 평문 · HUB_TLS=off 면 인증서를 읽지 않는다', () => {
  let reads = 0
  const r = resolveUiTls({ HUB_TLS: 'off' }, () => (reads++, files))
  assert.deepEqual(r, { hub: undefined, page: undefined })
  assert.equal(reads, 0)
  assert.deepEqual(resolveUiTls({}, () => undefined), { hub: undefined, page: undefined })
  assert.deepEqual(resolveUiTls({ HUB_UI_TLS: 'off' }, () => undefined), { hub: undefined, page: undefined })
  assert.equal(target(hubProxy(undefined, 4101), '/api'), 'http://localhost:4101')
})

test('④ 프록시 경로 바꾸기는 그대로', () => {
  const p = hubProxy(files, 4001)
  assert.equal(p['/api'].rewrite('/api/agents/x/inbox'), '/agents/x/inbox')
})

test('⑤ 배선 — dev 서버는 페이지 HTTPS 에 page, 프록시에 hub · preview 칸 없음(운영 = ui-server.ts)', () => {
  const src = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  assert.match(src, /const proxy = hubProxy\(hub, apiPort\)/)
  assert.match(src, /server: \{ host: uiHost, port: uiPort, https: page && \{ cert: page\.cert, key: page\.key \}, proxy \}/)
  // 운영 길은 하나 — vite preview 설정 · 가르기 플러그인을 되살리면 운영 서버와 둘이 된다(11-26 ADR-005 D8)
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ''), /\bpreview\s*:|previewDualPort|DASHBOARD_CSP/)
  assert.match(src, /const uiHost = hubBindHost\(process\.env\)/) // 받는 주소 = 허브와 같은 HUB_HOST(10-29)
  assert.match(src, /const uiPort = hubUiPort\(process\.env\)/) // 대시보드 포트(10-29 · 기본 = src/util/ports.ts · 11-13 #2211 G2)
  assert.match(src, /const apiPort = hubApiPort\(process\.env\)/) // /api 프록시가 붙을 REST 포트 = 허브와 같은 읽기
  assert.match(src, /const tlsDir = hubTlsDir\(process\.env\)/) // 인증서 자리 = 허브와 같은 규칙(src/util/data-dir.ts)
  assert.doesNotMatch(src, /https: hub &&/, '페이지 HTTPS 에 hub 를 쓰면 HUB_UI_TLS=off 가 안 먹는다')
})

test('⑥ 허브로 가는 모든 길이 원래 주소를 X-Forwarded-For 로 넘긴다(xfwd) — 표시 없이 넘기는 길 0 · /sse-agent 는 없다', () => {
  for (const p of [hubProxy(files, 4001), hubProxy(undefined, 4101)]) {
    const routes = Object.entries(p) as [string, { xfwd?: boolean }][]
    assert.ok(routes.length >= 1, '길이 없다 — 아래 검사가 아무것도 안 본다')
    for (const [path, r] of routes) assert.equal(r.xfwd, true, `${path} 가 표시 없이 허브에 넘긴다`)
    assert.equal('/sse-agent' in p, false, '옛 /sse-agent(xfwd 없음 · 4000)가 돌아왔다')
  }
})

test('⑦ 운영 서버 설정 읽기(uiServerConfig) — 인증서 자리 · 스위치 · 포트 · 받는 주소가 dev 와 같은 갈래', () => {
  const dir = fixtureTlsDir()
  const on = uiServerConfig('D:/x/dist', { HUB_TLS_DIR: dir, PORT_UI: '5199', PORT_API: '4199', HUB_HOST: '0.0.0.0' })
  assert.ok(on.page && on.hub, '인증서가 있으면 페이지 · 프록시 모두 HTTPS')
  assert.deepEqual([on.port, on.apiPort, on.host, on.distDir], [5199, 4199, '0.0.0.0', 'D:/x/dist'])
  assert.equal(on.hostPolicy, null, 'HTTPS 면 Host 를 안 본다(브라우저가 인증서 이름으로 막는다)')
  const pageOff = uiServerConfig('d', { HUB_TLS_DIR: dir, HUB_UI_TLS: 'off' })
  assert.equal(pageOff.page, undefined, 'HUB_UI_TLS=off = 페이지만 평문')
  assert.ok(pageOff.hub, '프록시는 그대로 CA 로 확인')
  assert.ok(pageOff.hostPolicy, '평문 페이지는 Host 를 본다')
  const off = uiServerConfig('d', { HUB_TLS_DIR: dir, HUB_TLS: 'off' })
  assert.deepEqual([off.page, off.hub], [undefined, undefined], 'HUB_TLS=off = 둘 다 평문')
  const none = uiServerConfig('d', { HUB_TLS_DIR: join(dir, 'nope') })
  assert.deepEqual([none.page, none.hub], [undefined, undefined], '인증서 없음 = 둘 다 평문')
  const dflt = uiServerConfig('d', { HUB_TLS_DIR: join(dir, 'nope') })
  assert.deepEqual([dflt.port, dflt.apiPort, dflt.host], [5173, 4001, '127.0.0.1'], '기본 = src/util/ports.ts · bind-host.ts')
})
