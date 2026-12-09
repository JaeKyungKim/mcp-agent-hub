// 변경 구독의 감시(../src/live/changes.ts STALE_MS · WATCH_MS · 11-03 격리 실측)
// 지키는 것: ① 허브가 죽어도 프록시가 쥔 스트림("connected" 인 채 아무것도 안 옴)은 75초 뒤 새로 연다 ② CLOSED(502 · 401 뒤 — 스스로 안 붙는다)는
//   다음 눈금에 새로 연다 ③ 허브 ping 이 오는 동안은 그대로 둔다 ④ 새로 열어도 구독자는 그대로 · 열리면 전부 깨운다 ⑤ 마지막 구독자가 풀면 더 안 연다
import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'

class FakeES {
  static made: FakeES[] = []
  readyState = 0
  closed = false
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  private ls = new Map<string, ((ev: { data?: string }) => void)[]>()
  url: string
  constructor(url: string) {
    this.url = url
    FakeES.made.push(this)
  }
  addEventListener(t: string, fn: (ev: { data?: string }) => void) {
    this.ls.set(t, [...(this.ls.get(t) ?? []), fn])
  }
  close() {
    this.closed = true
    this.readyState = 2
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  fail() {
    this.readyState = 2
    this.onerror?.()
  }
  emit(t: string, data?: string) {
    for (const fn of this.ls.get(t) ?? []) fn({ data })
  }
}
;(globalThis as unknown as { EventSource: unknown }).EventSource = FakeES

const { subscribeChanges, STALE_MS, WATCH_MS } = await import('../src/live/changes')
const last = () => FakeES.made[FakeES.made.length - 1]

beforeEach(() => {
  FakeES.made = []
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 0 })
})
afterEach(() => mock.timers.reset())

test('죽은 스트림 — 75초 동안 아무것도 안 오면 그 라벨을 새로 연다 · 구독자는 그대로 · 열리면 깨운다', () => {
  let fired = 0
  const un = subscribeChanges('ws', ['agents'], () => fired++)
  const a = last()
  a.open()
  assert.equal(fired, 1, '처음 열림에 한 번')
  mock.timers.tick(STALE_MS - 1000)
  assert.equal(FakeES.made.length, 1, '75초 전엔 그대로')
  mock.timers.tick(WATCH_MS)
  assert.equal(FakeES.made.length, 2, '75초가 지나 새로 열었다')
  assert.equal(a.closed, true, '옛 것은 닫았다')
  const b = last()
  assert.match(b.url, /\/api\/sse\/monitor\?workspace=ws$/)
  b.open()
  assert.equal(fired, 2, '새로 열리면 깨운다(놓친 변화를 잡는다)')
  b.emit('changed', JSON.stringify({ tables: ['agents'] }))
  assert.equal(fired, 3, '구독자는 새 연결에서도 듣는다')
  un()
})

test('ping 이 오면 산다 — 30초 핑이 이어지는 동안 새로 열지 않는다', () => {
  const un = subscribeChanges('ws', ['agents'], () => {})
  const a = last()
  a.open()
  for (let i = 0; i < 10; i++) {
    mock.timers.tick(30_000)
    a.emit('ping', '{}')
  }
  assert.equal(FakeES.made.length, 1)
  assert.equal(a.closed, false)
  un()
})

test('CLOSED(502 뒤 — 스스로 안 붙는다)는 다음 눈금에 새로 연다', () => {
  const un = subscribeChanges('ws', ['agents'], () => {})
  last().open()
  mock.timers.tick(1000)
  last().fail()
  assert.equal(FakeES.made.length, 1)
  mock.timers.tick(WATCH_MS)
  assert.equal(FakeES.made.length, 2, 'CLOSED 를 다시 열었다')
  un()
})

test('마지막 구독자가 풀면 더 열지 않는다', () => {
  const un = subscribeChanges('ws', ['agents'], () => {})
  last().open()
  un()
  assert.equal(last().closed, true)
  mock.timers.tick(10 * 60_000)
  assert.equal(FakeES.made.length, 1)
})

// ── 11-14 리포트 #2211 대시보드-8 — 연결 하나(옛 = 라벨마다 하나 · 워크스페이스 · 전체 · 인증(auth)이 같은 이벤트를 받는 연결을 따로 열었다) ──
const { connLabel } = await import('../src/live/changes')
const tick0 = () => Promise.resolve() // 라벨 바꾸기는 같은 차례를 묶어 다음 마이크로태스크에

test('⭐ 연결 하나 — 워크스페이스 · 전체(null) · 인증(auth 표) 구독이 EventSource 하나를 나눈다 · 열리면 전부 · 표마다 깨운다', async () => {
  const fired: string[] = []
  const offWs = subscribeChanges('ws', ['agents'], () => fired.push('ws'))
  const offAuth = subscribeChanges(null, ['auth'], () => fired.push('auth'))
  const offTech = subscribeChanges(null, ['tech_nodes'], () => fired.push('tech'))
  await tick0()
  assert.equal(FakeES.made.length, 1, '연결은 하나')
  const es = last()
  assert.match(es.url, /\/api\/sse\/monitor\?workspace=ws$/, '라벨 = 워크스페이스(로그용)')
  es.open()
  assert.deepEqual([...fired].sort(), ['auth', 'tech', 'ws'], '열리면 전부(놓친 변화)')
  fired.length = 0
  es.emit('changed', JSON.stringify({ tables: ['auth'] }))
  assert.deepEqual(fired, ['auth'], '인증 바뀜은 인증 구독만')
  es.emit('changed', JSON.stringify({ tables: ['agents', 'tech_nodes'] }))
  assert.deepEqual(fired, ['auth', 'ws', 'tech'])
  offAuth()
  offTech()
  await tick0()
  assert.equal(FakeES.made.length, 1, '라벨이 그대로면 새로 안 연다')
  assert.equal(es.closed, false, '남은 구독자가 있으면 그대로')
  offWs()
  assert.equal(es.closed, true, '마지막 구독자가 풀면 닫는다')
})

test('⭐ 라벨 = 가장 나중에 들어온 워크스페이스 · 바뀌면 같은 차례를 묶어 한 번 새로 열고 전부 깨운다(그사이 놓친 변화)', async () => {
  let fired = 0
  const offAuth = subscribeChanges(null, ['auth'], () => fired++)
  const a = last()
  assert.match(a.url, /\/api\/sse\/monitor$/, '워크스페이스 화면이 없으면 라벨 없이(*)')
  a.open()
  let offList = subscribeChanges(null, ['workspaces'], () => fired++)
  await tick0()
  assert.equal(FakeES.made.length, 1, '라벨이 그대로(*)면 새로 안 연다')
  // 워크스페이스를 골랐다 — App 의 effect 가 같은 차례에 옛 목록을 풀고 새로 건다
  offList()
  offList = subscribeChanges('team_a', ['workspaces'], () => fired++)
  const offNow = subscribeChanges('team_a', ['messages'], () => fired++)
  assert.equal(FakeES.made.length, 1, '같은 차례 안에서는 아직')
  await tick0()
  assert.equal(FakeES.made.length, 2, '한 번만 새로 열었다')
  assert.equal(a.closed, true, '옛 라벨의 연결은 닫았다')
  const b = last()
  assert.match(b.url, /\?workspace=team_a$/)
  fired = 0
  b.open()
  assert.equal(fired, 3, '새로 열리면 구독자 전부(라벨이 다른 인증 구독도)')
  // 다른 워크스페이스 화면이 나중에 들어오면 그 라벨 · 나가면 앞 것으로
  const offOther = subscribeChanges('calc-app', ['reports'], () => {})
  await tick0()
  assert.match(last().url, /\?workspace=calc-app$/)
  offOther()
  await tick0()
  assert.match(last().url, /\?workspace=team_a$/)
  assert.equal(FakeES.made.length, 4)
  offNow()
  offList()
  offAuth()
  assert.equal(last().closed, true)
})

test('마지막 구독자가 풀리면 라벨 바꾸기 차례가 남아 있어도 다시 안 연다 · 두 번 풀어도 탈 없음', async () => {
  const off1 = subscribeChanges('w1', ['agents'], () => {})
  const off2 = subscribeChanges('w2', ['agents'], () => {})
  off2()
  off1()
  off1()
  await tick0()
  assert.equal(FakeES.made.length, 1)
  assert.equal(last().closed, true)
  mock.timers.tick(10 * 60_000)
  assert.equal(FakeES.made.length, 1, '감시도 멈췄다')
})

test('감시가 다시 열 때도 지금 라벨로 — 죽은 스트림 뒤 새 연결의 라벨 = 지금 구독자의 워크스페이스', async () => {
  const offA = subscribeChanges('a', ['agents'], () => {})
  last().open()
  const offB = subscribeChanges('b', ['agents'], () => {})
  await tick0()
  assert.match(last().url, /\?workspace=b$/)
  last().open()
  offB()
  await tick0()
  assert.match(last().url, /\?workspace=a$/)
  last().open()
  const n = FakeES.made.length
  mock.timers.tick(STALE_MS + WATCH_MS)
  assert.equal(FakeES.made.length, n + 1, '75초 조용 → 새로 열었다')
  assert.match(last().url, /\?workspace=a$/)
  offA()
})

test('connLabel — 가장 나중의 워크스페이스 · 없으면 *', () => {
  assert.equal(connLabel([]), '*')
  assert.equal(connLabel([null, null]), '*')
  assert.equal(connLabel(['a', null, 'b', null]), 'b')
  assert.equal(connLabel([null, 'a']), 'a')
})
