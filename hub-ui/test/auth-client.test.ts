// 대시보드 사람 로그인 — axios 전역 처리(../src/auth/authClient.ts · 1단계 ⑨)
// 지키는 것: 쓰기에만 X-CSRF-Token(읽기엔 없음 · 로그인 전엔 없음) · 401 → 로그인 화면 상태(로그인 · /auth/me 자신의 401 은 안 가로챔) ·
//   403 step_up_required → TOTP 다시 묻고 맞으면 그 요청을 한 번만 다시 · 취소면 그대로 실패 · 옛 허브(/auth/me 404) = 로그인 없는 허브
//   사람이 2분 넘게 손대지 않은 요청엔 X-Hub-Background: 1(허브가 로그인 세션의 마지막 사용을 안 고친다 · 11-03 H3)
// 허브 대신 axios 어댑터로 답한다(네트워크 없음). ⛔ 시험도 비밀을 출력하지 않는다.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { getAuthState, installAuthInterceptors, isLoginWall, login, LOGIN_WALL_CODES, logout, refreshAuth, setStepUpAsker, setupNotice, tlsCmdOf } from '../src/auth/authClient'
import { ACTIVE_WINDOW_MS, noteInput, trackInput, userActive } from '../src/auth/activity'

type Reply = { status: number; data: unknown }
let route: (cfg: InternalAxiosRequestConfig) => Reply = () => ({ status: 200, data: {} })
const seen: InternalAxiosRequestConfig[] = []
const adapter: AxiosAdapter = async (cfg) => {
  seen.push(cfg)
  const r = route(cfg)
  const res = { data: r.data, status: r.status, statusText: String(r.status), headers: {}, config: cfg, request: {} }
  if (r.status >= 400) throw new AxiosError(`status ${r.status}`, String(r.status), cfg, {}, res)
  return res
}
axios.defaults.adapter = adapter
// The tabs' BroadcastChannel (opened at the first sign-in) would keep this process alive — a browser tab stays open anyway
const Channel = globalThis.BroadcastChannel as unknown as new (name: string) => BroadcastChannel & { unref(): void }
globalThis.BroadcastChannel = class extends Channel {
  constructor(name: string) {
    super(name)
    this.unref()
  }
}
installAuthInterceptors()

const csrfOf = (cfg: InternalAxiosRequestConfig) => cfg.headers.get('X-CSRF-Token')

test('옛 허브(/auth/me 404) = 로그인 없는 허브 · 지금처럼 쓴다', async () => {
  route = () => ({ status: 404, data: { message: 'Route GET:/auth/me not found' } })
  const s = await refreshAuth()
  assert.equal(s.mode, 'off')
  assert.equal(s.required, false)
  assert.equal(s.loading, false)
})

test('로그인 전에는 CSRF 머리가 없다 · 로그인 뒤 쓰기에만 붙는다', async () => {
  route = (cfg) => (cfg.url === '/api/auth/login' ? { status: 200, data: { login: 'owner', csrf: 'C'.repeat(43) } } : { status: 200, data: {} })
  seen.length = 0
  await axios.post('/api/x', {})
  assert.equal(csrfOf(seen[0]), undefined)
  const r = await login('owner', 'pw-long-enough', '123456')
  assert.equal(r.ok, true)
  assert.equal(getAuthState().authenticated, true)
  seen.length = 0
  await axios.get('/api/messages')
  await axios.post('/api/x', {})
  await axios.put('/api/x', {})
  await axios.patch('/api/x', {})
  await axios.delete('/api/x')
  assert.equal(csrfOf(seen[0]), undefined, '읽기엔 안 붙인다')
  for (const cfg of seen.slice(1)) assert.equal(csrfOf(cfg), 'C'.repeat(43), `${cfg.method} 에 붙인다`)
})

test('401 → 로그인 화면 상태 · CSRF 를 버린다', async () => {
  route = () => ({ status: 401, data: { error: 'login_required' } })
  await assert.rejects(axios.get('/api/messages'))
  const s = getAuthState()
  assert.equal(s.authenticated, false)
  assert.equal(s.required, true)
  route = () => ({ status: 200, data: {} })
  seen.length = 0
  await axios.post('/api/x', {})
  assert.equal(csrfOf(seen[0]), undefined, '끊긴 세션의 CSRF 는 버렸다')
})

test('로그인 자신의 401(틀린 비밀번호)은 가로채지 않고 사유를 돌려준다', async () => {
  route = () => ({ status: 401, data: { error: 'invalid_credentials', message: 'ID · 비밀번호 · 6자리 중 맞지 않는 것이 있습니다' } })
  const r = await login('owner', 'bad', '000000')
  assert.equal(r.ok, false)
  assert.equal(r.error, 'invalid_credentials')
  assert.match(r.message ?? '', /맞지 않는/)
})

test('403 step_up_required → TOTP 다시 → 맞으면 그 요청을 한 번만 다시 · 취소면 실패', async () => {
  route = (cfg) => (cfg.url === '/api/auth/login' ? { status: 200, data: { login: 'owner', csrf: 'D'.repeat(43) } } : { status: 200, data: {} })
  await login('owner', 'pw-long-enough', '123456')
  let stepped = false
  let asked = 0
  route = (cfg) => {
    if (cfg.url === '/api/files/f1' && !stepped) return { status: 403, data: { error: 'step_up_required' } }
    return { status: 200, data: { ok: true } }
  }
  setStepUpAsker(async () => {
    asked++
    stepped = true
    return true
  })
  const r = await axios.delete('/api/files/f1')
  assert.deepEqual(r.data, { ok: true })
  assert.equal(asked, 1)

  // 계속 403 이면 한 번만 다시 묻고 끝(무한 반복 없음)
  route = (cfg) => (cfg.url === '/api/files/f2' ? { status: 403, data: { error: 'step_up_required' } } : { status: 200, data: {} })
  asked = 0
  await assert.rejects(axios.delete('/api/files/f2'))
  assert.equal(asked, 1)

  setStepUpAsker(async () => false)
  await assert.rejects(axios.delete('/api/files/f2'), '취소면 그대로 실패')
  setStepUpAsker(null)
})

test('two requests refused with step_up_required at once share one prompt, and both finish (audit #3780 D-9)', async () => {
  let stepped = false
  let asked = 0
  let answer: (ok: boolean) => void = () => {}
  route = (cfg) => (!stepped && /^\/api\/files\/p/.test(cfg.url ?? '') ? { status: 403, data: { error: 'step_up_required' } } : { status: 200, data: { url: cfg.url } })
  setStepUpAsker(() => {
    asked++
    return new Promise<boolean>((resolve) => (answer = resolve))
  })
  const both = Promise.all([axios.delete('/api/files/p1'), axios.delete('/api/files/p2')])
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(asked, 1, 'one prompt for both')
  stepped = true
  answer(true)
  const [a, b] = await both
  assert.deepEqual([a.data, b.data], [{ url: '/api/files/p1' }, { url: '/api/files/p2' }], 'each retried its own request')

  // The next refusal asks again — the answered prompt is not reused
  stepped = false
  const again = axios.delete('/api/files/p3')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(asked, 2)
  answer(false)
  await assert.rejects(again)
  setStepUpAsker(null)
})

test('logout keeps the tab signed in when the hub did not end the session (audit #3780 D-4)', async () => {
  const signIn = async () => {
    route = () => ({ status: 200, data: { login: 'owner', csrf: 'E'.repeat(43) } })
    await login('owner', 'pw-long-enough', '123456')
    assert.equal(getAuthState().authenticated, true)
  }
  await signIn()
  route = () => ({ status: 502, data: {} })
  const down = await logout()
  assert.equal(down.ok, false)
  assert.ok(down.message)
  assert.equal(getAuthState().authenticated, true, 'the hub session is still alive — do not show the login screen')

  // No answer at all (the hub is off)
  route = (cfg) => {
    throw new AxiosError('Network Error', 'ERR_NETWORK', cfg)
  }
  assert.deepEqual((await logout()).error, 'network')
  assert.equal(getAuthState().authenticated, true)

  route = () => ({ status: 200, data: { ok: true } })
  assert.deepEqual(await logout(), { ok: true })
  assert.equal(getAuthState().authenticated, false)

  // The session was already gone — signed out
  await signIn()
  route = () => ({ status: 401, data: { error: 'login_required' } })
  assert.deepEqual(await logout(), { ok: true })
  assert.equal(getAuthState().authenticated, false)
})

// ── 계정 0개 안내(11-03 소유자 "안내 문구 넣고 셋업 페이지로 연결되는 링크 버튼") ──
const SETUP = 'https://localhost:4001/setup'
const me = (over: Record<string, unknown>) => () => ({
  status: 200,
  data: { mode: 'session', accounts: false, required: false, authenticated: false, setupUrl: SETUP, ...over },
})

test('계정 0개(LAN HTTPS) → 등록 안내 + 등록 주소 · 계정이 생기면 걷는다', async () => {
  route = me({})
  assert.deepEqual(setupNotice(await refreshAuth()), { kind: 'setup', url: SETUP })
  route = me({ accounts: true, required: true })
  assert.equal(setupNotice(await refreshAuth()), null)
})

test('계정 0개 안내 — 루프백 전용(off)은 띄우지 않는다(허브가 accounts:false 를 줘도) · LAN 평문은 HTTPS 안내', async () => {
  route = me({ mode: 'off' })
  assert.equal(setupNotice(await refreshAuth()), null)
  route = me({ mode: 'https_required' })
  assert.deepEqual(setupNotice(await refreshAuth()), { kind: 'https', cmd: 'npx tsx scripts/make-hub-tls.ts' }, 'tlsCmd 를 안 주는 옛 허브 = 저장소 명령')
})

test('HTTPS 안내의 인증서 명령 = 허브가 준 tlsCmd(꾸러미면 꾸러미 도구 · 12-02) · 빈 값 · 다른 꼴은 옛 허브 글', async () => {
  route = me({ mode: 'https_required', tlsCmd: 'node tools/make-hub-tls.cjs' })
  const s = await refreshAuth()
  assert.equal(s.tlsCmd, 'node tools/make-hub-tls.cjs')
  assert.equal(tlsCmdOf(s), 'node tools/make-hub-tls.cjs')
  assert.deepEqual(setupNotice(s), { kind: 'https', cmd: 'node tools/make-hub-tls.cjs' })
  route = me({ mode: 'https_required', tlsCmd: '' })
  assert.equal(tlsCmdOf(await refreshAuth()), 'npx tsx scripts/make-hub-tls.ts')
  route = me({ mode: 'https_required', tlsCmd: 7 })
  assert.equal(tlsCmdOf(await refreshAuth()), 'npx tsx scripts/make-hub-tls.ts')
})

test('계정 0개 안내 — https 가 아닌 주소 · 옛 허브 · 연결 실패면 띄우지 않는다', async () => {
  route = me({ setupUrl: 'http://localhost:4001/setup' })
  assert.equal(setupNotice(await refreshAuth()), null, 'https 가 아닌 주소')
  route = () => ({ status: 404, data: {} })
  assert.equal(setupNotice(await refreshAuth()), null, '옛 허브')
  route = me({})
  await refreshAuth()
  route = () => ({ status: 500, data: {} })
  assert.equal(setupNotice(await refreshAuth()), null, '연결 실패')
})

test('계정 0개 안내 — 다른 곳에서 등록돼 401 이 오면 걷는다', async () => {
  route = me({})
  await refreshAuth()
  assert.ok(setupNotice(getAuthState()))
  route = () => ({ status: 401, data: { error: 'login_required' } })
  await assert.rejects(axios.get('/api/messages'))
  assert.equal(setupNotice(getAuthState()), null)
})

// ── 배경 요청 표시(11-03 F2 최종 원칙 ② · 구멍 H3 · ../src/auth/activity.ts) ──
test('사람이 2분 넘게 손대지 않았으면 배경 머리를 단다 · 방금 손댔으면 안 단다', async () => {
  route = () => ({ status: 200, data: {} })
  seen.length = 0
  noteInput(Date.now())
  await axios.get('/api/messages')
  noteInput(Date.now() - ACTIVE_WINDOW_MS - 1000)
  await axios.get('/api/messages')
  await axios.post('/api/x', {})
  assert.equal(seen[0].headers.get('X-Hub-Background'), undefined, '방금 손댔다 — 사람 동작')
  assert.equal(seen[1].headers.get('X-Hub-Background'), '1', '2분 넘게 손 안 댔다 — 배경')
  assert.equal(seen[2].headers.get('X-Hub-Background'), '1', '쓰기도 같은 판정')
  noteInput(Date.now())
})

test('입력을 듣는다 — 누르기 · 포인터 움직임 · 키 · 휠 · 터치(붙잡는 단계)', () => {
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    const target = new EventTarget()
    trackInput(target)
    noteInput(0)
    assert.equal(userActive(), false)
    target.dispatchEvent(new Event(ev))
    assert.equal(userActive(), true, ev)
  }
  noteInput(Date.now())
})

test('대시보드가 뜰 때(전역 처리를 걸 때) 입력 듣기를 같이 건다', () => {
  const src = readFileSync(new URL('../src/auth/authClient.ts', import.meta.url), 'utf8')
  assert.match(src, /installed = true\r?\n\s+trackInput\(\)/)
})

test('로그인 화면 — 휴대폰(인증 앱)을 바꾸거나 잃었을 때 안내 8 절로 잇는다(11-07 · /api 프록시 → 4001 /help/login · 로그인 없이 열리는 줄)', () => {
  const src = readFileSync(new URL('../src/auth/AuthGate.tsx', import.meta.url), 'utf8')
  const page = src.slice(src.indexOf('function LoginPage'), src.indexOf('function Center'))
  // 글은 사전(다국어 1단계 · ../src/i18n/ko/auth.ts) — 로그인 화면이 그 글을 그리고, 한국어 글이 휴대폰 안내다(주석의 "휴대폰" 에 맞지 않게)
  assert.match(page, /rich\(L\.phoneHelp, \{/)
  assert.match(readFileSync(new URL('../src/i18n/ko/auth.ts', import.meta.url), 'utf8'), /phoneHelp: '휴대폰\(인증 앱\)을 바꾸거나 잃었으면/)
  assert.match(page, /href="\/api\/help\/login#phone"/)
  assert.match(page, /rel="noreferrer"/)
})

// ── 11-14 리포트 #2211 대시보드-7 — 401 이면 무엇이든 대시보드 전체를 로그인 화면으로 보냈다 ──
// HUB_TOKEN 이 걸린 쓰기(기술 분류 · 가이드 repo 등록 · 브랜치 · 쇼케이스 · 이미지)의 401 'unauthorized…' 는 그 화면의 거절이다(토큰 칸 · "인증 실패" 글) —
// 로그인 관문의 코드(서버 src/auth/gate.ts · login.ts · oauth/dashboard.ts: login_required · https_required)일 때만 로그인 화면으로.
test('⭐ isLoginWall — 401 + 관문 코드(login_required · https_required)만', () => {
  assert.deepEqual([...LOGIN_WALL_CODES].sort(), ['https_required', 'login_required'])
  assert.equal(isLoginWall(401, { error: 'login_required', message: '로그인이 필요합니다' }), true)
  assert.equal(isLoginWall(401, { error: 'https_required' }), true)
  assert.equal(isLoginWall(403, { error: 'login_required' }), false, '401 만')
  assert.equal(isLoginWall(401, { ok: false, error: 'unauthorized — HUB_TOKEN이 설정되어 있습니다.' }), false, 'HUB_TOKEN 거절')
  assert.equal(isLoginWall(401, { error: 'unauthorized' }), false)
  for (const body of [{}, null, undefined, '', 'login_required', { error: ['login_required'] }]) assert.equal(isLoginWall(401, body), false, JSON.stringify(body))
})

test('⭐ 관문 코드가 아닌 401(HUB_TOKEN 이 걸린 쓰기)은 로그인 화면으로 안 보낸다 · 거절은 부른 화면에 그대로 · 세션 · CSRF 그대로', async () => {
  route = (cfg) => (cfg.url === '/api/auth/login' ? { status: 200, data: { login: 'owner', csrf: 'E'.repeat(43) } } : { status: 200, data: {} })
  assert.equal((await login('owner', 'pw-long-enough', '123456')).ok, true)
  for (const data of [
    { ok: false, error: 'unauthorized — HUB_TOKEN이 설정되어 있습니다. Authorization: Bearer <token> 또는 ?token=로 인증하세요.' },
    { error: 'unauthorized' },
    {},
    '',
  ]) {
    route = () => ({ status: 401, data })
    const err = await axios.post('/api/tech/categories', { path: 'x' }).then(() => null, (x: unknown) => x)
    assert.ok(err instanceof AxiosError && err.response?.status === 401, '거절은 부른 화면에 간다(그 화면이 "인증 실패"를 그린다)')
    assert.equal(getAuthState().authenticated, true, `${JSON.stringify(data)} — 로그인 화면으로 보내면 안 된다`)
  }
  route = () => ({ status: 200, data: {} })
  seen.length = 0
  await axios.post('/api/x', {})
  assert.equal(csrfOf(seen[0]), 'E'.repeat(43), 'CSRF 를 버리지 않았다(세션은 살아 있다)')
  // 관문 코드면 그대로 로그인 화면(https_required 는 모드도)
  route = () => ({ status: 401, data: { error: 'https_required', message: 'HTTPS 가 아니라 로그인할 수 없습니다' } })
  await assert.rejects(axios.get('/api/messages'))
  assert.equal(getAuthState().authenticated, false)
  assert.equal(getAuthState().mode, 'https_required')
  route = () => ({ status: 200, data: {} })
})
