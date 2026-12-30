// 워크스페이스 기본 선택(11-07 소유자 "항상 test-workspace 가 처음으로 나온다 — 마지막 선택을 기억하거나 최근에 사용된 데이터 기준으로").
//   ① 이 브라우저에서 마지막으로 고른 것(목록에 아직 있으면) ② 가장 최근 활동(summary 의 lastMessageAt · 없으면 lastSeen) ③ 목록 첫 번째
//   저장소는 읽기 · 쓰기 모두 막혀도 던지지 않는다 · 저장은 사용자가 고를 때만(App.tsx 배선 — 소스로 본다: 효과 · 이벤트는 SSR 이 안 돈다)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { chooseInitialWorkspace, LAST_WS_KEY, loadLastWorkspace, pickWorkspace, saveLastWorkspace, type WorkspaceActivity } from '../src/live/workspacePick';
import { useHubStore } from '../src/store/useHubStore';

const IDS = ['test-workspace', 'mcp_hub', 'team_a', 'team_b'];
const act = (id: string, lastMessageAt: string | null, lastSeen: string | null = null): WorkspaceActivity => ({ id, lastMessageAt, lastSeen });
const SUMMARY = [
  act('test-workspace', '2026-08-01T00:00:00.000Z', '2026-08-02T00:00:00.000Z'),
  act('mcp_hub', '2026-11-07T09:00:00.000Z'),
  act('team_a', '2026-11-07T10:30:00.000Z'), // 가장 최근 메시지
  act('team_b', null, '2026-11-07T11:00:00.000Z'), // 메시지 없음 — lastSeen 으로
];

class MemStore {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const broken = {
  getItem(): string | null {
    throw new Error('SecurityError: 저장소 막힘');
  },
  setItem(): void {
    throw new Error('QuotaExceededError');
  },
};

describe('⭐ 고르는 규칙', () => {
  test('① 기억한 것이 목록에 있으면 그것', () => {
    assert.equal(pickWorkspace(IDS, { remembered: 'mcp_hub', summary: SUMMARY }), 'mcp_hub');
  });
  test('① 기억한 것이 목록에 없으면(지운 워크스페이스) ② 로', () => {
    assert.equal(pickWorkspace(IDS, { remembered: 'gone', summary: SUMMARY }), 'team_b');
  });
  test('② 최근 활동 = lastMessageAt · 없으면 lastSeen — 목록 순서(DB 순서)가 아니다', () => {
    assert.equal(pickWorkspace(IDS, { summary: SUMMARY }), 'team_b', 'team_b = 메시지 없음 · lastSeen 11:00 > team_a 메시지 10:30');
    assert.equal(pickWorkspace(IDS, { summary: SUMMARY.filter((s) => s.id !== 'team_b') }), 'team_a');
    assert.equal(
      pickWorkspace(IDS, { summary: [act('test-workspace', '2026-08-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'), act('mcp_hub', '2026-09-01T00:00:00.000Z')] }),
      'mcp_hub',
      'lastMessageAt 이 있으면 그것(lastSeen 이 더 늦어도)',
    );
  });
  test('② 같은 시각이면 목록 앞쪽 · 목록에 없는 요약 줄 · 못 읽는 시각은 건너뛴다', () => {
    const t = '2026-11-07T10:00:00.000Z';
    assert.equal(pickWorkspace(IDS, { summary: [act('team_b', t), act('mcp_hub', t)] }), 'mcp_hub');
    assert.equal(pickWorkspace(IDS, { summary: [act('elsewhere', '2027-01-01T00:00:00.000Z'), act('team_b', 'not-a-time'), act('team_a', t)] }), 'team_a');
  });
  test('③ 기억도 활동도 없으면 목록 첫 번째 · 빈 목록 = null', () => {
    assert.equal(pickWorkspace(IDS, { summary: [] }), 'test-workspace');
    assert.equal(pickWorkspace(IDS, {}), 'test-workspace');
    assert.equal(pickWorkspace([], { remembered: 'mcp_hub', summary: SUMMARY }), null);
  });
});

describe('저장소 — 막혀도 화면이 돈다', () => {
  test('저장 · 읽기 · 키 하나 · 값 = id 뿐', () => {
    const s = new MemStore();
    assert.equal(loadLastWorkspace(s), null);
    saveLastWorkspace('team_a', s);
    assert.deepEqual([...s.map], [[LAST_WS_KEY, 'team_a']]);
    assert.equal(loadLastWorkspace(s), 'team_a');
  });
  test('막힌 저장소 · 저장소 없음 — 던지지 않고 기억 없음', () => {
    assert.equal(loadLastWorkspace(broken), null);
    assert.doesNotThrow(() => saveLastWorkspace('team_a', broken));
    assert.equal(loadLastWorkspace(null), null);
    assert.doesNotThrow(() => saveLastWorkspace('team_a', null));
  });
  test('빈 값 · 이상하게 긴 값은 쓰지도 읽지도 않는다', () => {
    const s = new MemStore();
    saveLastWorkspace('', s);
    assert.equal(s.map.size, 0);
    s.map.set(LAST_WS_KEY, 'x'.repeat(500));
    assert.equal(loadLastWorkspace(s), null);
  });
});

describe('처음 고르기(비동기) — ① 이면 요약을 안 부른다 · 요약 실패 = ③', () => {
  test('① 기억 — 요약을 부르지 않는다', async () => {
    let called = 0;
    const ws = await chooseInitialWorkspace(IDS, { remembered: 'mcp_hub', summary: async () => (called++, SUMMARY) });
    assert.equal(ws, 'mcp_hub');
    assert.equal(called, 0);
  });
  test('② 기억 없음 — 요약으로', async () => {
    assert.equal(await chooseInitialWorkspace(IDS, { remembered: null, summary: async () => SUMMARY }), 'team_b');
  });
  test('③ 요약 실패 · 이상한 응답 — 목록 첫 번째 · 빈 목록이면 null', async () => {
    assert.equal(await chooseInitialWorkspace(IDS, { remembered: null, summary: async () => Promise.reject(new Error('502')) }), 'test-workspace');
    assert.equal(await chooseInitialWorkspace(IDS, { remembered: null, summary: async () => ({}) as unknown as WorkspaceActivity[] }), 'test-workspace');
    assert.equal(await chooseInitialWorkspace([], { remembered: 'mcp_hub', summary: async () => SUMMARY }), null);
  });
});

describe('⛔ App 배선 — 효과 · 이벤트는 SSR 이 안 돌린다(소스로 본다)', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  test('목록이 오면 chooseInitialWorkspace(기억 › 최근 활동 › 첫 번째) — 목록 첫 번째를 바로 고르지 않는다', () => {
    assert.match(app, /chooseInitialWorkspace\(ids, \{ remembered: loadLastWorkspace\(\), summary: fetchWorkspaceActivity \}\)/);
    assert.ok(!/setSelectedWorkspace\(ids\[0\]\)/.test(app), '옛 동작(목록 첫 번째)이 남았다');
  });
  test('저장은 사람이 고를 때만(고르기 창 · 시나리오 목록의 묶음 머리) — 자동으로 고른 것은 안 쓴다', () => {
    const at = app.indexOf('const chooseWorkspace = (choice: PickerChoice) => {');
    assert.ok(at > 0, '고르는 함수 chooseWorkspace 를 못 찾았다');
    assert.match(app.slice(at, at + 900), /saveLastWorkspace\(choice\);/);
    assert.equal((app.match(/saveLastWorkspace\(/g) ?? []).length, 1, '저장하는 자리는 하나');
    assert.match(app, /<WorkspacePicker[^>]*\n\s+onPick=\{chooseWorkspace\}/);
    assert.match(app, /<ScenariosTab [^\n]*onWorkspace=\{chooseWorkspace\}/);
  });
  test('picking leads back to the list of the tab, and "every workspace" is kept for each of the two tabs by itself', () => {
    const at = app.indexOf('const chooseWorkspace = (choice: PickerChoice) => {');
    const body = app.slice(at, app.indexOf('\n  };\n', at));
    assert.match(body, /\(tab === 'kanban' \? setKanbanAll : setScenariosAll\)\(choice === null\);/);
    assert.match(body, /if \(window\.location\.hash !== hashForTab\(tab\)\) window\.location\.hash = hashForTab\(tab\);/);
    assert.match(app, /all=\{tab === 'scenarios' \? scenariosAll : kanbanAll\}/);
  });
  test('a browser that has not picked yet: the Scenarios tab starts with every workspace, the Kanban tab with the one that is picked', () => {
    const { scenariosAll, kanbanAll } = useHubStore.getState();
    assert.deepEqual([scenariosAll, kanbanAll], [true, false]);
  });
});
