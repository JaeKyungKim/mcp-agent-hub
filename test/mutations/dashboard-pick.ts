// 대시보드 순서 · 고르기(11-07 소유자 후속 둘 — "에이전트 리스트 온라인이 위로" · "항상 test-workspace 가 처음으로 나온다") —
// 시험 hub-ui/test/main-view.test.ts(sortAgents) · hub-ui/test/workspace-pick.test.ts(pickWorkspace · 저장소 · App 배선).
// 지키는 것: online 먼저 · 그 안에서 최근 활동부터 · 같은 시각 = id · online 아닌 것 모두 아래 / 기억 › 최근 활동(lastMessageAt › lastSeen) ›
//   첫 번째 · 기억이 목록에 있어야 · 저장소가 막혀도 던지지 않음 · 저장은 사람이 고를 때만 · 목록 첫 번째를 바로 고르지 않음 · Scenarios 탭은 전체부터.
// 목록 그려 보기(hub-ui/test/main-page.test.tsx "online 이 위로")는 JSX 라 이 실행기 밖.
// 돌리기 = npm run mutate -- dashboard-pick
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/main/mainView.ts';
const PICK = 'hub-ui/src/live/workspacePick.ts';
const APP = 'hub-ui/src/App.tsx';
const STORE = 'hub-ui/src/store/useHubStore.ts';

export default {
  about: '대시보드 순서 · 고르기 — 에이전트 online 먼저 · 최근 활동부터 / 워크스페이스 기억 › 최근 활동 › 첫 번째',
  tests: ['hub-ui/test/main-view.test.ts', 'hub-ui/test/workspace-pick.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: 'online 을 먼저 놓지 않는다(시각만)',
      edits: [{ file: VIEW, from: "(a, b) => Number(b.status === 'online') - Number(a.status === 'online') || byTime(a, b)", to: '(a, b) => byTime(a, b)' }],
      expect: [/왼쪽 목록 순서/],
    },
    {
      id: 'S2',
      name: '무리 안에서 오래된 것부터',
      edits: [{ file: VIEW, from: 'return x === y ? 0 : y > x ? 1 : -1;', to: 'return x === y ? 0 : y > x ? -1 : 1;' }],
      expect: [/왼쪽 목록 순서/],
    },
    {
      id: 'S3',
      name: '같은 시각이면 들어온 순서(id 로 고정하지 않는다)',
      edits: [{ file: VIEW, from: ' || byTime(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),', to: ' || byTime(a, b),' }],
      expect: [/왼쪽 목록 순서/],
    },
    {
      id: 'S4',
      name: 'offline 만 아래로(idle · 상태 없음이 online 무리에 섞인다)',
      edits: [{ file: VIEW, from: "Number(b.status === 'online') - Number(a.status === 'online')", to: "Number(b.status !== 'offline') - Number(a.status !== 'offline')" }],
      expect: [/왼쪽 목록 순서/],
    },
    {
      id: 'W1',
      name: '기억한 워크스페이스를 무시한다',
      edits: [{ file: PICK, from: '  if (o.remembered && ids.includes(o.remembered)) return o.remembered;\n', to: '' }],
      expect: [/① 기억한 것이 목록에 있으면/],
    },
    {
      id: 'W2',
      name: '기억이 목록에 없어도(지운 워크스페이스) 그것을 고른다',
      edits: [{ file: PICK, from: '  if (o.remembered && ids.includes(o.remembered)) return o.remembered;', to: '  if (o.remembered) return o.remembered;' }],
      expect: [/① 기억한 것이 목록에 없으면/],
    },
    {
      id: 'W3',
      name: '메시지가 없는 워크스페이스의 lastSeen 을 안 본다',
      edits: [{ file: PICK, from: "const t = Date.parse(s.lastMessageAt ?? s.lastSeen ?? '');", to: "const t = Date.parse(s.lastMessageAt ?? '');" }],
      expect: [/② 최근 활동/],
    },
    {
      id: 'W4',
      name: '최근 활동을 안 보고 목록 첫 번째(옛 동작)',
      edits: [{ file: PICK, from: '  return best?.id ?? ids[0];', to: '  return ids[0];' }],
      expect: [/② 최근 활동/],
    },
    {
      id: 'W5',
      name: '같은 시각이면 목록 뒤쪽',
      edits: [{ file: PICK, from: '(t === best.t && at < best.at)', to: '(t === best.t && at > best.at)' }],
      expect: [/② 같은 시각이면/],
    },
    {
      id: 'W6',
      name: '막힌 저장소에서 읽기가 던진다',
      edits: [
        {
          file: PICK,
          from: "  try {\n    const v = store?.getItem(LAST_WS_KEY) ?? null;\n    return v && v.length <= MAX_ID ? v : null;\n  } catch {\n    return null;\n  }",
          to: "  const v = store?.getItem(LAST_WS_KEY) ?? null;\n  return v && v.length <= MAX_ID ? v : null;",
        },
      ],
      expect: [/막힌 저장소/],
    },
    {
      id: 'W7',
      name: '요약을 못 받으면 고르기가 실패한다(③ 으로 안 내려간다)',
      edits: [{ file: PICK, from: '  try {\n    rows = await deps.summary();\n  } catch {\n    /* 요약을 못 받으면 목록 첫 번째 */\n  }', to: '  rows = await deps.summary();' }],
      expect: [/③ 요약 실패/],
    },
    {
      id: 'W8',
      name: '사람이 골라도 기억하지 않는다',
      edits: [{ file: APP, from: '    saveLastWorkspace(choice); // 사용자가 고를 때만 기억한다(자동으로 고른 것은 안 쓴다)\n', to: '' }],
      expect: [/저장은 사람이 고를 때만/],
    },
    {
      id: 'W9',
      name: '목록이 오면 첫 번째를 바로 고른다(옛 동작)',
      edits: [
        {
          file: APP,
          from: '          if (ids.length === 0 || (cur && ids.includes(cur))) return;\n',
          to: '          if (ids.length === 0 || (cur && ids.includes(cur))) return;\n          setSelectedWorkspace(ids[0]);\n',
        },
      ],
      expect: [/목록 첫 번째를 바로 고르지 않는다/],
    },
    {
      id: 'W10',
      name: 'the Scenarios tab starts with the picked workspace, which may have no scenario at all',
      edits: [{ file: STORE, from: 'loadFlag(SCENARIOS_ALL_KEY, true)', to: 'loadFlag(SCENARIOS_ALL_KEY, false)' }],
      expect: [/a browser that has not picked yet/],
    },
  ],
} satisfies MutationBundle;
