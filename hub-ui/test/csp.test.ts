// 대시보드 CSP(사람 로그인 1단계 ⑨ · 10-30 C2) — 운영 서버(../ui-server.ts · 11-26 옛 vite preview 자리) 응답에 건다 · 스크립트는 우리 묶음만.
// 브라우저의 실제 위반 0 은 격리 허브 실행 시험(내장 브라우저 · 모든 탭)에서 본다 — 여기는 설정 · 빌드 결과의 계약.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { DASHBOARD_CSP, DASHBOARD_HEADERS } from '../hub-tls-config'
import { h1, h2, startUi } from './ui-test-kit'

const dir = (rel: string) => new URL(rel, import.meta.url)

test('CSP — script-src self · object-src none · frame-ancestors none · base-uri none · unsafe-eval 없음', () => {
  const d = Object.fromEntries(DASHBOARD_CSP.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))
  assert.deepEqual(d['script-src'], ["'self'"])
  assert.deepEqual(d['object-src'], ["'none'"])
  assert.deepEqual(d['frame-ancestors'], ["'none'"])
  assert.deepEqual(d['base-uri'], ["'none'"])
  assert.ok(!DASHBOARD_CSP.includes('unsafe-eval'))
  assert.ok(!DASHBOARD_CSP.includes('*'), '와일드카드 출처 없음')
})

// 머리 넷 = 옛 vite.config.ts 의 preview.headers 와 같은 값(11-26 · 진짜 요청으로 — 옛 시험은 설정 글을 봤다)
test('운영 서버(ui-server)에 건다 — 페이지 · 조각 · 없는 주소 · 304 에 머리 넷(HTTP/2 · HTTP/1.1) · /api 응답엔 안 건다(허브 머리 그대로)', async () => {
  assert.deepEqual(Object.keys(DASHBOARD_HEADERS).sort(), ['Content-Security-Policy', 'Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options'])
  assert.equal(DASHBOARD_HEADERS['Content-Security-Policy'], DASHBOARD_CSP)
  assert.equal(DASHBOARD_HEADERS['X-Frame-Options'], 'DENY')
  assert.equal(DASHBOARD_HEADERS['X-Content-Type-Options'], 'nosniff')
  assert.equal(DASHBOARD_HEADERS['Referrer-Policy'], 'same-origin')
  const { ui, port } = await startUi({ apiPort: 1 }) // /api 는 닿지 않는 포트 — 502(프록시 응답)
  try {
    for (const [name, get] of [
      ['HTTP/2', h2],
      ['HTTP/1.1', h1],
    ] as const) {
      const page = await get(port, '/')
      const etag = String(page.headers.etag)
      for (const [what, r] of [
        ['페이지', page],
        ['조각', await get(port, '/assets/index-abc123.js')],
        ['없는 주소', await get(port, '/nope')],
        ['304', await get(port, '/', { headers: { 'if-none-match': etag } })],
      ] as const) {
        for (const [k, v] of Object.entries(DASHBOARD_HEADERS)) assert.equal(r.headers[k.toLowerCase()], v, `${name} ${what}(${r.status}): ${k}`)
      }
      const api = await get(port, '/api/health')
      assert.equal(api.status, 502)
      assert.equal(api.headers['content-security-policy'], undefined, `${name}: /api 응답에 대시보드 CSP 가 붙었다`)
    }
  } finally {
    await ui.close()
  }
})

// 문서 언어 = 화면 말(리포트 #2211 · 묶음 G3 · 11-13) — Vite 템플릿에서 남은 lang="en" 이었다(G1 은 title 만 고쳤다).
// 화면 읽기 · 번역 제안 · 맞춤법 · 한글 줄바꿈이 이 값을 본다 · 허브가 만드는 다른 HTML(리포트 내보내기 · 평문 안내)도 ko.
test('index.html(원본) — 문서 언어 ko(화면이 한국어)', () => {
  const html = readFileSync(dir('../index.html'), 'utf8')
  assert.match(html, /<html lang="ko">/)
})

test('index.html(원본)에 인라인 스크립트가 없다', () => {
  const html = readFileSync(dir('../index.html'), 'utf8')
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /\bsrc=/, '스크립트는 파일로만')
    assert.equal(m[2].trim(), '', '인라인 본문 없음')
  }
})

test('빌드 결과(있으면) — 인라인 스크립트 0 · eval( 0', { skip: !existsSync(dir('../dist/index.html')) && 'dist 없음(빌드 뒤 다시)' }, () => {
  const html = readFileSync(dir('../dist/index.html'), 'utf8')
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) assert.equal(m[2].trim(), '', '인라인 본문 없음')
  const assets = readdirSync(dir('../dist/assets')).filter((f) => f.endsWith('.js'))
  const evals = assets.filter((f) => /[^\w.]eval\(/.test(readFileSync(dir(`../dist/assets/${f}`), 'utf8')))
  assert.deepEqual(evals, [], '묶음에 eval( 호출')
})
