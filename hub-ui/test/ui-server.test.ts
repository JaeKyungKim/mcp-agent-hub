// 대시보드 운영 서버(../ui-server.ts · 11-26 옛 vite preview 자리 · ADR-005 #3171 D8) — 정적 파일 · Host · 의존성 · 묶기.
// 진짜 소켓(HTTP/2 · HTTP/1.1 · 날것 TLS) · 시험 인증서 · 임시 dist(밖에 비밀 파일을 두고 새는지 본다).
//   ① `/` · `/index.html` = 기본 페이지(no-cache) · 같은 바이트
//   ② 확장자마다 알맞은 Content-Type(모르면 octet-stream — nosniff 라 짐작하지 않는다)
//   ③ ETag → 304 · 서버를 다시 띄우지 않아도 새 빌드가 나간다(요청마다 디스크에서 읽는다 — 배포는 UI 빌드만 한다)
//   ④ gzip — 받는 쪽이 원하고 · 글 형식이고 · 1KB 이상일 때만 · 풀면 원본 그대로 · Vary
//   ⑤ HEAD = 머리만
//   ⑥ 경로 밖으로 나가는 요청 거절(.. · 인코딩 · 역슬래시 · 드라이브 · 절대 경로 · NUL · 점 파일 · 옆 폴더 · 이중 인코딩 · 절대 주소 꼴)
//   ⑦ 정적은 GET · HEAD 만(405) · 없는 주소 = 404(옛 SPA 되받기처럼 index.html 을 주지 않는다 — 없는 조각이 200 text/html 이면 안 된다)
//   ⑧ 빌드가 없으면 `/` = 503 안내(빌드 뒤 다시 띄우지 않아도 된다)
//   ⑨ 페이지가 평문이면 Host 를 본다(DNS rebinding · 허브와 같은 규칙) — /api 도 · HTTPS 면 안 본다
//   ⑩ 바로가기(Windows 정션 · 심볼릭 링크)를 따라 dist 밖으로 나가지 않는다
//   ⑪ import 는 node:* 와 저장소 파일만 — 꾸러미에 의존성 없이 실린다 · 다시 쓴다고 한 것(listenDual · dashboardGuide · resolveUiTls · hostPolicy)을 실제로 쓴다
//   ⑫ 한 파일로 묶을 수 있다(esbuild · CJS — 꾸러미 ③ 이 허브처럼 묶는다) · 묶은 판이 뜬다
//   ⑬ 뜰 때만 읽는 파일 목록(../ui-server-files.txt — 배포 경고가 본다) = serve-ui.cjs 에서 따라간 import 닫힘(저장소 파일) 그대로
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import https from 'node:https'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MIME, NOT_BUILT, staticTarget, type UiServerOptions } from '../ui-server'
import { APP_JS, files, freePort, h1, h2, INDEX_HTML, raw, startUi, tempDist } from './ui-test-kit'

/** 시험 하나의 상한 — 프록시 · 서버 결함은 멈춤으로 나기 쉽다(돌연변이 P7 이 300초 시간 초과로만 잡혔다 → 곧바로 실패하게) */
const CAP = { timeout: 20_000 }
const HUB_UI = join(dirname(fileURLToPath(import.meta.url)), '..')

test('① `/` · `/index.html` = 기본 페이지(no-cache · 같은 바이트) — HTTP/2 · HTTP/1.1', CAP, async () => {
  const { ui, port } = await startUi({ apiPort: 1 })
  try {
    for (const get of [h2, h1]) {
      for (const p of ['/', '/index.html', '/?lang=en', '/#/reports']) {
        const r = await get(port, p)
        assert.equal(r.status, 200, p)
        assert.equal(r.headers['content-type'], 'text/html; charset=utf-8', p)
        assert.equal(r.headers['cache-control'], 'no-cache', `${p}: 새 빌드가 짐작 캐시에 묻히지 않게`)
        assert.equal(r.body.toString(), INDEX_HTML, p)
      }
    }
  } finally {
    await ui.close()
  }
})

test('② 확장자마다 알맞은 Content-Type · 모르면 octet-stream', CAP, async () => {
  const { ui, port } = await startUi({ apiPort: 1 })
  try {
    const want: [string, string][] = [
      ['/assets/index-abc123.js', 'text/javascript; charset=utf-8'],
      ['/assets/style-x.css', 'text/css; charset=utf-8'],
      ['/assets/data.json', 'application/json; charset=utf-8'],
      ['/assets/font.woff2', 'font/woff2'],
      ['/favicon.svg', 'image/svg+xml'],
      ['/assets/blob.qqq', 'application/octet-stream'],
    ]
    for (const [p, type] of want) {
      const r = await h1(port, p)
      assert.equal(r.status, 200, p)
      assert.equal(r.headers['content-type'], type, p)
      assert.equal(r.headers['x-content-type-options'], 'nosniff', p)
    }
    assert.equal(MIME['.js'], 'text/javascript; charset=utf-8')
  } finally {
    await ui.close()
  }
})

test('③ ETag → 304 · 다시 띄우지 않아도 새 빌드가 나간다(요청마다 디스크에서 읽는다)', CAP, async () => {
  const { dist } = tempDist()
  const { ui, port } = await startUi({ apiPort: 1, distDir: dist })
  try {
    const first = await h1(port, '/assets/index-abc123.js')
    const etag = String(first.headers.etag)
    assert.equal(zlib.gunzipSync((await h1(port, '/assets/index-abc123.js', { headers: { 'accept-encoding': 'gzip' } })).body).toString(), APP_JS)
    assert.match(etag, /^W\/"\d+-\d+"$/)
    const again = await h1(port, '/assets/index-abc123.js', { headers: { 'if-none-match': etag } })
    assert.equal(again.status, 304)
    assert.equal(again.body.length, 0)
    // 배포의 UI 빌드 = 같은 자리에 새 파일(다시 띄우지 않는다)
    const NEW = 'export const fresh = 2;\n'.repeat(300)
    writeFileSync(join(dist, 'assets', 'index-abc123.js'), NEW)
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>new build</title>')
    const fresh = await h1(port, '/assets/index-abc123.js', { headers: { 'if-none-match': etag } })
    assert.equal(fresh.status, 200, '판이 바뀌었는데 304')
    assert.equal(fresh.body.toString(), NEW)
    assert.notEqual(fresh.headers.etag, etag)
    // 줄인 바이트도 새 판으로(옛 판을 줄여 둔 것이 남아 있어도)
    const freshZ = await h1(port, '/assets/index-abc123.js', { headers: { 'accept-encoding': 'gzip' } })
    assert.equal(zlib.gunzipSync(freshZ.body).toString(), NEW, '줄인 바이트가 옛 빌드 그대로')
    assert.equal((await h2(port, '/')).body.toString(), '<!doctype html><title>new build</title>')
  } finally {
    await ui.close()
  }
})

test('④ gzip — 원할 때 · 글 형식 · 1KB 이상만 · 풀면 원본 · Vary · 같은 판은 두 번째도 같다', CAP, async () => {
  const { ui, port } = await startUi({ apiPort: 1 })
  try {
    for (const get of [h1, h2]) {
      const z = await get(port, '/assets/index-abc123.js', { headers: { 'accept-encoding': 'gzip, deflate, br' } })
      assert.equal(z.headers['content-encoding'], 'gzip')
      assert.equal(z.headers.vary, 'Accept-Encoding')
      assert.equal(zlib.gunzipSync(z.body).toString(), APP_JS)
      assert.ok(z.body.length < APP_JS.length / 4, `줄지 않았다(${z.body.length})`)
      const z2 = await get(port, '/assets/index-abc123.js', { headers: { 'accept-encoding': 'gzip' } })
      assert.equal(zlib.gunzipSync(z2.body).toString(), APP_JS)
      const plainJs = await get(port, '/assets/index-abc123.js')
      assert.equal(plainJs.headers['content-encoding'], undefined, '원하지 않았는데 줄였다')
      assert.equal(plainJs.body.toString(), APP_JS)
      const small = await get(port, '/assets/small.js', { headers: { 'accept-encoding': 'gzip' } })
      assert.equal(small.headers['content-encoding'], undefined, '1KB 밑은 그대로')
      const font = await get(port, '/assets/font.woff2', { headers: { 'accept-encoding': 'gzip' } })
      assert.equal(font.headers['content-encoding'], undefined, '이미 눌린 형식(글꼴)은 그대로')
      assert.equal(font.body.length, 4096)
    }
  } finally {
    await ui.close()
  }
})

test('⑤ HEAD = 머리만(길이는 있다)', CAP, async () => {
  const { ui, port } = await startUi({ apiPort: 1 })
  try {
    const r = await h1(port, '/assets/index-abc123.js', { method: 'HEAD' })
    assert.equal(r.status, 200)
    assert.equal(r.body.length, 0)
    assert.equal(Number(r.headers['content-length']), Buffer.byteLength(APP_JS))
    const n = await h1(port, '/nope', { method: 'HEAD' })
    assert.equal(n.status, 404)
    assert.equal(n.body.length, 0)
  } finally {
    await ui.close()
  }
})

// 꼴이 다른 경로 밖 시도 — 날것으로 보낸다(클라이언트가 주소를 고치지 않게)
const ESCAPES = [
  '/../secret.txt',
  '/assets/../../secret.txt',
  '/%2e%2e/secret.txt',
  '/%2E%2E%2Fsecret.txt',
  '/assets/%2e%2e/%2e%2e/secret.txt',
  '/..%2fsecret.txt',
  '/..%5csecret.txt',
  '/%5c..%5csecret.txt',
  '/..\\secret.txt',
  '/assets\\..\\..\\secret.txt',
  '/../dist-evil/x.txt',
  '/%2e%2e/dist-evil/x.txt',
  '/C:/Windows/win.ini',
  '/c%3a%5cwindows%5cwin.ini',
  '/index.html::$DATA',
  '/%00',
  '/index.html%00.js',
  '/.hidden',
  '/assets/./../../secret.txt',
  '//secret.txt',
  '/%252e%252e/secret.txt',
  '/%E0%A4%A',
]

test('⑥ 경로 밖으로 나가는 요청 거절 — 비밀 파일 · 옆 폴더 · 점 파일이 안 나온다(400 · 404)', CAP, async () => {
  const { root, dist } = tempDist()
  const { ui, port } = await startUi({ apiPort: 1, distDir: dist })
  try {
    const abs = encodeURIComponent(join(root, 'secret.txt'))
    for (const p of [...ESCAPES, `/${abs}`, `/${join(root, 'secret.txt').replace(/\\/g, '/')}`]) {
      const r = await raw(port, `GET ${p} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
      assert.ok(r.status === 400 || r.status === 404, `${p} → ${r.status}`)
      assert.doesNotMatch(r.body, /TOP-SECRET|HIDDEN-DOTFILE/, `${p} 가 dist 밖을 내줬다`)
    }
    // 절대 주소 꼴(프록시 요청 꼴) · 별표
    for (const target of ['http://127.0.0.1/secret.txt', '*']) {
      const r = await raw(port, `GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
      assert.equal(r.status, 400, target)
    }
  } finally {
    await ui.close()
  }
})

test('⑥ 경로 판정(순수) — dist 안만 · 밖은 404 · 꼴이 틀리면 400', CAP, () => {
  const dist = resolve(tmpdir(), 'd', 'dist')
  assert.deepEqual(staticTarget(dist, '/'), { file: join(dist, 'index.html'), index: true })
  assert.deepEqual(staticTarget(dist, '/index.html?x'), { file: join(dist, 'index.html'), index: true })
  assert.deepEqual(staticTarget(dist, '/assets/a.js#h'), { file: join(dist, 'assets', 'a.js'), index: false })
  // 이중 인코딩은 글자 그대로 `%2e%2e` 라는 이름(dist 안 · 없는 파일 → 404) — 순수 판정에선 밖이 아니다
  for (const p of ESCAPES.filter((x) => !x.includes('%25'))) {
    const t = staticTarget(dist, p)
    assert.ok('status' in t, `${p} 가 파일이 됐다: ${JSON.stringify(t)}`)
  }
  assert.deepEqual(staticTarget(dist, 'assets/a.js'), { status: 400 }, '/ 로 시작하지 않으면')
  assert.deepEqual(staticTarget(dist, '/%zz'), { status: 400 }, '풀 수 없는 인코딩')
})

test('⑦ 정적은 GET · HEAD 만(405 · Allow) · 없는 주소 = 404(index.html 을 주지 않는다)', CAP, async () => {
  const { ui, port } = await startUi({ apiPort: 1 })
  try {
    for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const r = await h1(port, '/', { method: m })
      assert.equal(r.status, 405, m)
      assert.equal(r.headers.allow, 'GET, HEAD', m)
    }
    for (const p of ['/reports', '/assets/missing-chunk.js', '/assets/', '/assets', '/apix']) {
      const r = await h1(port, p, { headers: { accept: 'text/html,*/*' } })
      assert.equal(r.status, 404, p)
      assert.doesNotMatch(String(r.headers['content-type']), /text\/html/, `${p}: 없는 주소에 HTML(옛 SPA 되받기)`)
    }
  } finally {
    await ui.close()
  }
})

test('⑧ 빌드가 없으면 `/` = 503 안내 · 빌드하면 다시 띄우지 않아도 된다', CAP, async () => {
  const empty = join(mkdtempSync(join(tmpdir(), 'ui-nobuild-')), 'dist')
  const { ui, port } = await startUi({ apiPort: 1, distDir: empty })
  try {
    const r = await h1(port, '/')
    assert.equal(r.status, 503)
    assert.equal(r.body.toString(), NOT_BUILT)
    assert.equal((await h1(port, '/assets/x.js')).status, 404)
    const { dist } = tempDist()
    // 빌드가 생겼다(같은 자리)
    rmSync(empty, { recursive: true, force: true })
    cpSync(dist, empty, { recursive: true })
    assert.equal((await h1(port, '/')).body.toString(), INDEX_HTML)
  } finally {
    await ui.close()
  }
})

test('⑨ 평문 페이지는 Host 를 본다(DNS rebinding) — 남의 이름은 403 · IP · localhost 는 받는다 · /api 도 · 받은 Host 를 되싣지 않는다', CAP, async () => {
  let upstreamHits = 0
  const upstream = https.createServer({ cert: files.cert, key: files.key }, (_q, s) => {
    upstreamHits++
    s.end('{}')
  })
  const UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  const { ui, port } = await startUi({ apiPort: UP, page: undefined, hostPolicy: undefined, host: '127.0.0.1' })
  try {
    const evil = await h1(port, '/', { secure: false, headers: { host: 'evil.example:5173' } })
    assert.equal(evil.status, 403)
    assert.doesNotMatch(evil.body.toString(), /evil/)
    const evilApi = await h1(port, '/api/agents', { secure: false, headers: { host: 'rebind.attacker.test' } })
    assert.equal(evilApi.status, 403)
    assert.equal(upstreamHits, 0, '막힌 Host 가 허브로 넘어갔다')
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`, 'ui.localhost']) {
      const r = await h1(port, '/', { secure: false, headers: { host } })
      assert.equal(r.status, 200, host)
    }
    assert.equal((await h1(port, '/api/agents', { secure: false, headers: { host: `127.0.0.1:${port}` } })).status, 200)
    assert.equal(upstreamHits, 1)
  } finally {
    await ui.close()
    upstream.closeAllConnections()
    upstream.close()
  }
  // HTTPS 면 보지 않는다(브라우저가 인증서 이름으로 막는다 — 허브 · 옛 vite preview 와 같다)
  const s2 = await startUi({ apiPort: 1 })
  try {
    assert.equal((await h1(s2.port, '/', { headers: { host: 'evil.example' } })).status, 200)
  } finally {
    await s2.ui.close()
  }
})

test('⑩ 바로가기를 따라 dist 밖으로 나가지 않는다 — 폴더 정션(Windows 는 관리자 없이 된다) · 파일 심볼릭 링크(되면)', CAP, async () => {
  const { root, dist } = tempDist()
  // 폴더 바로가기 — Windows = 정션(권한 없이) · 그 밖 = 심볼릭 링크
  symlinkSync(root, join(dist, 'assets', 'jdir'), process.platform === 'win32' ? 'junction' : 'dir')
  let fileLink = true
  try {
    symlinkSync(join(root, 'secret.txt'), join(dist, 'assets', 'link.js'), 'file')
  } catch {
    fileLink = false // Windows 는 개발자 모드 · 관리자가 아니면 EPERM — 정션 쪽만 본다
  }
  const { ui, port } = await startUi({ apiPort: 1, distDir: dist })
  try {
    for (const p of ['/assets/jdir/secret.txt', '/assets/jdir/dist-evil/x.txt', ...(fileLink ? ['/assets/link.js'] : [])]) {
      const r = await h1(port, p)
      assert.equal(r.status, 404, p)
      assert.doesNotMatch(r.body.toString(), /TOP-SECRET/, `${p} 가 바로가기로 dist 밖을 내줬다`)
    }
    assert.equal((await h1(port, '/assets/index-abc123.js')).status, 200, '보통 파일은 그대로')
  } finally {
    await ui.close()
  }
})

// ⑪ import 그래프 — ui-server.ts 에서 저장소 파일을 따라가며 맨 이름 import 를 모은다
function importGraph(entry: string): { files: string[]; bare: string[] } {
  const seen = new Set<string>()
  const bare = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const code = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    const specs = [
      ...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
      ...code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g),
      ...code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]/g),
      ...code.matchAll(/\btsImport\s*\(\s*['"]([^'"]+)['"]/g), // serve-ui.cjs → ui-server.ts
      ...code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm),
    ].map((m) => m[1])
    for (const s of specs) {
      if (!s.startsWith('.')) {
        bare.add(s)
        continue
      }
      const base = resolve(dirname(file), s)
      const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((f) => existsSync(f) && !statSync(f).isDirectory())
      assert.ok(hit, `${file}: ${s} 를 못 찾았다`)
      visit(hit)
    }
  }
  visit(entry)
  return { files: [...seen].map((f) => f.replace(/\\/g, '/')), bare: [...bare] }
}

test('⑪ import 는 node:* 와 저장소 파일만 — 꾸러미에 의존성 없이 실린다 · 다시 쓴다고 한 것을 실제로 쓴다', CAP, () => {
  const g = importGraph(join(HUB_UI, 'ui-server.ts'))
  assert.ok(g.files.length >= 6, `따라간 파일이 ${g.files.length}개뿐 — 훑기가 안 돈다`)
  assert.deepEqual(
    g.bare.filter((s) => !s.startsWith('node:')),
    [],
    'node:* 가 아닌 꾸러미(vite · http-proxy · …)를 싣는다',
  )
  for (const f of ['src/util/dual-port.ts', 'src/util/host-check.ts', 'hub-ui/preview-dual-port.ts', 'hub-ui/hub-tls-config.ts', 'src/util/data-dir.ts', 'src/util/bind-host.ts', 'src/util/ports.ts'])
    assert.ok(g.files.some((x) => x.endsWith(f)), `${f} 를 안 쓴다`)
  const src = readFileSync(join(HUB_UI, 'ui-server.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  assert.match(src, /listenDual\(\{ port: o\.port, host: o\.host,/)
  assert.match(src, /dashboardGuide\(\{ apiPort: o\.apiPort,/)
  assert.match(src, /resolveUiTls\(env,/)
  assert.doesNotMatch(src, /import\.meta|__dirname|__filename/, '자리를 제가 정하면 한 파일로 묶을 때 틀린다')
})

test('⑫ 한 파일로 묶을 수 있다(esbuild · CJS · 꾸러미 ③ 이 허브처럼) — 경고 0 · 맨 이름 require 는 node:* 뿐 · 묶은 판이 뜬다', CAP, async () => {
  const req = createRequire(join(HUB_UI, '..', 'package.json'))
  const esbuild = req('esbuild') as typeof import('esbuild')
  const out = join(mkdtempSync(join(tmpdir(), 'ui-bundle-')), 'ui-server.cjs')
  const r = await esbuild.build({
    entryPoints: [join(HUB_UI, 'ui-server.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    outfile: out,
    logLevel: 'silent',
  })
  assert.deepEqual(r.warnings.map((w) => w.text), [], '묶을 때 경고(import.meta · 동적 require …)')
  const code = readFileSync(out, 'utf8')
  const requires = [...new Set([...code.matchAll(/\brequire\("([^"]+)"\)/g)].map((m) => m[1]))]
  assert.deepEqual(requires.filter((s) => !s.startsWith('node:')), [], `묶은 판이 꾸러미를 찾는다: ${requires.join(' ')}`)
  const mod = createRequire(out)(out) as { startUiServer: (o: UiServerOptions) => Promise<{ port: number; close(): Promise<void> }> }
  const { dist } = tempDist()
  const ui = await mod.startUiServer({ distDir: dist, port: 0, host: '127.0.0.1', page: files, hub: files, apiPort: 1, log: () => {}, warn: () => {} })
  try {
    const page = await h2(ui.port, '/')
    assert.equal(page.status, 200)
    assert.equal(page.body.toString(), INDEX_HTML)
    assert.equal((await raw(ui.port, 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', false)).status, 426)
  } finally {
    await ui.close()
  }
})

test('⑬ 뜰 때만 읽는 파일 목록(ui-server-files.txt) = serve-ui.cjs 에서 따라간 import 닫힘 — 배포 경고(deploy-live.sh)가 이 목록을 본다', CAP, () => {
  const REPO = join(HUB_UI, '..')
  const listed = readFileSync(join(HUB_UI, 'ui-server-files.txt'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
  assert.equal(new Set(listed).size, listed.length, '겹친 줄')
  const closure = importGraph(join(HUB_UI, 'serve-ui.cjs'))
    .files.map((f) => relative(REPO, f).replace(/\\/g, '/'))
    .sort()
  assert.ok(closure.includes('hub-ui/ui-server.ts'), 'serve-ui.cjs → ui-server.ts 를 못 따라갔다(tsImport)')
  assert.deepEqual([...listed].sort(), closure, 'import 를 더하거나 뺐으면 ui-server-files.txt 도 같이(배포가 그 파일이 바뀐 것을 경고한다)')
  // 배포 스크립트가 바로 이 파일을 읽는다(이름이 갈라지면 경고가 소리 없이 안 난다)
  const deploy = readFileSync(join(REPO, 'scripts', 'deploy-live.sh'), 'utf8')
  assert.match(deploy, /^UI_FILES_LIST=hub-ui\/ui-server-files\.txt$/m)
})
