// Flow 탭 워크스페이스 목록(../src/live/workspaceList.ts · 11-03 소유자 "초기 데이터 없을때 'REST API에 연결할 수 없습니다 (port 4001)'")
// 지키는 것: 허브가 안 떴을 때 문구는 한 번 · 늦춰 가며 다시 · 닿으면 걷고 목록 · workspaces 표가 바뀌면 다시(빈 허브에 첫 에이전트) ·
//   60초 안전망 · 401 은 다시 묻지 않는다(로그인 화면) · 멈추면 다시 안 묻는다
import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { AxiosError } from 'axios'
import { readFileSync } from 'node:fs'

class FakeES {
  static made: FakeES[] = []
  readyState = 0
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
    this.readyState = 2
  }
  emit(t: string, data?: string) {
    for (const fn of this.ls.get(t) ?? []) fn({ data })
  }
}
;(globalThis as unknown as { EventSource: unknown }).EventSource = FakeES

const { startWorkspaceList, retryDelay } = await import('../src/live/workspaceList')
const { SAFETY_NET_MS } = await import('../src/pollPolicy')
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
}

beforeEach(() => {
  FakeES.made = []
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 0 })
})
afterEach(() => mock.timers.reset())

function harness(fetch: () => Promise<string[]>) {
  const ev: string[] = []
  let calls = 0
  const stop = startWorkspaceList({
    label: null,
    fetch: () => {
      calls++
      return fetch()
    },
    onList: (ids) => ev.push(`list:${ids.join(',')}`),
    onDown: () => ev.push('down'),
    onBack: () => ev.push('back'),
  })
  return { ev, calls: () => calls, stop }
}

test('허브가 안 뜬 채 열면 — 문구는 한 번 · 늦춰 가며 다시 · 닿으면 걷고 목록', async () => {
  let up = false
  const h = harness(async () => {
    if (!up) throw new Error('502')
    return ['w1']
  })
  await flush()
  assert.deepEqual(h.ev, ['down'])
  mock.timers.tick(retryDelay(1))
  await flush()
  assert.equal(h.calls(), 2, '늦춰서 다시 물었다')
  assert.deepEqual(h.ev, ['down'], '연속 실패에 문구는 한 번')
  up = true
  mock.timers.tick(retryDelay(2))
  await flush()
  assert.deepEqual(h.ev, ['down', 'back', 'list:w1'])
  h.stop()
})

test('늦추기 = 2 · 4 · 8 · 16 · 30초에서 멈춤', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(retryDelay), [2000, 4000, 8000, 16_000, 30_000, 30_000])
})

test('빈 허브에 첫 에이전트 — workspaces 표가 바뀌면 다시 읽는다', async () => {
  let ids: string[] = []
  const h = harness(async () => ids)
  await flush()
  assert.deepEqual(h.ev, ['list:'])
  ids = ['first']
  FakeES.made[FakeES.made.length - 1].emit('changed', JSON.stringify({ tables: ['workspaces'] }))
  await flush()
  assert.deepEqual(h.ev, ['list:', 'list:first'])
  h.stop()
})

test('60초 안전망 · 멈추면 다시 묻지 않는다', async () => {
  const h = harness(async () => ['w1'])
  await flush()
  mock.timers.tick(SAFETY_NET_MS)
  await flush()
  assert.equal(h.calls(), 2)
  h.stop()
  mock.timers.tick(10 * SAFETY_NET_MS)
  await flush()
  assert.equal(h.calls(), 2)
})

test('401 이면 문구도 다시 묻기도 없다 — 로그인 화면이 맡는다', async () => {
  const h = harness(async () => {
    throw new AxiosError('401', '401', undefined, undefined, { status: 401, data: {}, statusText: '', headers: {}, config: {} } as never)
  })
  await flush()
  mock.timers.tick(30_000)
  await flush()
  assert.deepEqual(h.ev, [])
  assert.equal(h.calls(), 1)
  h.stop()
})

// 11-14 리포트 #2211 대시보드-6 — 재현(개연 → 확인): 못 닿는 동안 워크스페이스를 바꾸면 App 이 목록을 다시 시작한다(effect 의존성 selectedWorkspace) →
// 연속 실패 수는 목록마다라 새 목록은 0 → 허브가 돌아온 첫 성공에 onBack 이 없다 → onBack 에서만 걷던 "허브에 닿지 못했습니다"가 남았다(상태 바는 "연결됨").
test('⭐ 재현 — 못 닿는 동안 목록을 다시 시작하면 그 첫 성공엔 onBack 이 없다 → 머리줄 문구는 onList 에서도 걷어야 남지 않는다', async () => {
  const DOWN = 'hub-down'
  let up = false
  const ev: string[] = []
  // App 의 머리줄 오류 칸 둘 — 옛 배선(onBack 에서만 걷는다) · 지금 배선(onList 에서도 · App.tsx clearHubDown)
  let oldSlot: string | null = null
  let slot: string | null = null
  const clear = (e: string | null) => (e === DOWN ? null : e)
  const start = (label: string) =>
    startWorkspaceList({
      label,
      fetch: async () => {
        if (!up) throw new Error('502')
        return ['w1', 'w2']
      },
      onList: (ids) => {
        ev.push(`list:${ids.join(',')}`)
        slot = clear(slot)
      },
      onDown: () => {
        ev.push('down')
        oldSlot = DOWN
        slot = DOWN
      },
      onBack: () => {
        ev.push('back')
        oldSlot = clear(oldSlot)
        slot = clear(slot)
      },
    })
  const first = start('w1')
  await flush()
  assert.deepEqual(ev, ['down'])
  // 못 닿는 동안 사용자가 다른 워크스페이스를 고른다 → App 의 effect 가 목록을 멈추고 새로 시작한다 · 그사이 허브가 돌아온다
  first()
  up = true
  const second = start('w2')
  await flush()
  assert.deepEqual(ev, ['down', 'list:w1,w2'], '다시 시작한 목록의 첫 성공 — onBack 없음(연속 실패 수는 목록마다)')
  assert.equal(oldSlot, DOWN, '재현: onBack 에서만 걷으면 문구가 남는다')
  assert.equal(slot, null, 'onList 에서도 걷으면 사라진다')
  second()
})

test('⭐ App 배선 — 목록이 닿으면(onList) 허브 부재 문구를 걷는다 · onBack 도 같은 함수 · 다른 문구(Flow 실패)는 그대로', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const at = app.indexOf('startWorkspaceList({')
  const body = app.slice(at, app.indexOf('[selectedWorkspace, setWorkspaces, setSelectedWorkspace]', at))
  assert.ok(at > 0 && body.length > 100, 'App 의 목록 배선을 못 찾음')
  const onList = body.slice(body.indexOf('onList:'), body.indexOf('onDown:'))
  const onBack = body.slice(body.indexOf('onBack:'))
  assert.match(onList, /\n\s+setError\(clearHubDown\);\n/, 'onList 가 문구를 안 걷는다 — 다시 시작한 목록의 첫 성공엔 onBack 이 없다')
  assert.match(onBack, /\n\s+setError\(clearHubDown\);\n/)
  assert.match(app, /const clearHubDown = \(e: string \| null\) => \(e === HUB_DOWN\(\) \? null : e\);/, '걷는 것은 허브 부재 문구만')
})
