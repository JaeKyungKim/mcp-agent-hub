// 3차 점검 묶음 L — search_hub 인자 설명 = 동작(11-16 소유자 리뷰) + M 이 미룬 src/search/store.ts 판별력(묶음 M "근거 0 파일" · K 뒤라 이제):
// 메시지 격리(workspace 없음 = 메시지 0 · scope=all 이어도 부른 쪽 메시지만 · 남은 수에 메시지 없음 · searched) · 색인 훅(허브 알림 없음 ·
// DM = 보낸 쪽 + 받는 쪽 · 같은 ref 교체) · 인자 설명 두 칸.
// 시험 = test/search-hub-args.test.ts · search-messages-scope · search-messages-index · search.test.ts. 돌리기 = npm run mutate -- audit3-l-search
import type { MutationBundle } from './types';

const STORE = 'src/search/store.ts';
const TOOL = 'src/tools/search-hub.ts';
const T_ARGS = ['test/search-hub-args.test.ts'];
const T_SCOPE = ['test/search-messages-scope.test.ts', 'test/search-hub-args.test.ts'];
const T_INDEX = ['test/search-messages-index.test.ts'];
const T_CORE = ['test/search.test.ts'];

export default {
  about: '3차 점검 묶음 L search — 인자 설명 = 동작 · store.ts 메시지 격리 · 색인 훅(리포트 #2211 묶음 L · M 이 미룬 search/store.ts)',
  tests: [...new Set([...T_ARGS, ...T_SCOPE, ...T_INDEX, ...T_CORE])],
  mutations: [
    {
      id: 'SS1',
      name: 'workspace 없이 불러도 메시지를 찾는다(남의 워크스페이스 메시지까지)',
      edits: [{ file: STORE, from: `callerWs ? " AND (c.kind <> 'message' OR c.workspace_id = ?)" : " AND c.kind <> 'message'";`, to: `callerWs ? " AND (c.kind <> 'message' OR c.workspace_id = ?)" : '';` }],
      tests: T_SCOPE,
      expect: [/workspace 없음 = 메시지 0|부른 쪽 워크스페이스 것만/],
    },
    {
      id: 'SS2',
      name: 'scope="all" 이면 남의 워크스페이스 메시지도',
      edits: [{ file: STORE, from: `" AND (c.kind <> 'message' OR c.workspace_id = ?)"`, to: `" AND (1 OR c.workspace_id = ?)"` }],
      tests: T_SCOPE,
      expect: [/가장 넓다|부른 쪽 워크스페이스 것만/],
    },
    {
      id: 'SS3',
      name: '다른 워크스페이스 적중 수에 메시지를 센다',
      edits: [{ file: STORE, from: "WHERE search_fts MATCH ? AND c.workspace_id <> ? AND c.kind <> 'message'", to: 'WHERE search_fts MATCH ? AND c.workspace_id <> ?' }],
      tests: T_SCOPE,
      expect: [/남은 수|other_workspaces 는 메시지를 세지 않는다/],
    },
    {
      id: 'SS4',
      name: 'searched 가 늘 메시지를 말한다(workspace 없이도)',
      edits: [{ file: STORE, from: "searched: callerWs ? ['context', 'reports', 'messages', 'entries'] : ['context', 'reports', 'entries'],", to: "searched: ['context', 'reports', 'messages', 'entries']," }],
      tests: T_SCOPE,
      expect: [/workspace 없음 = 메시지 0|searched/],
    },
    {
      id: 'SS5',
      name: '허브 알림도 색인한다',
      edits: [{ file: STORE, from: '  if (m.fromSystem) return;\n', to: '' }],
      tests: T_INDEX,
      expect: [/hub: 제외/],
    },
    {
      id: 'SS6',
      name: 'DM 을 보낸 쪽 워크스페이스에만 색인(받는 쪽이 못 찾는다)',
      edits: [{ file: STORE, from: '  const out = new Set<string>(m.workspaceId ? [m.workspaceId] : []);\n  if (', to: '  const out = new Set<string>(m.workspaceId ? [m.workspaceId] : []);\n  if (false && ' }],
      tests: T_INDEX,
      expect: [/보이는 곳마다/],
    },
    {
      id: 'SS7',
      name: '같은 ref 를 다시 넣을 때 옛 청크를 안 지운다(옛 판 리포트가 계속 적중)',
      edits: [{ file: STORE, from: "    .prepare('DELETE FROM search_chunks WHERE kind = ? AND workspace_id = ? AND ref = ?')\n    .run(kind, workspace, ref);", to: '' }],
      tests: [...T_CORE, ...T_INDEX],
    },
    {
      id: 'SS8',
      name: 'workspace 인자 설명이 옛 글("주면 그 안에서만" — 빼면 넓다로 읽힘)',
      edits: [{ file: TOOL, from: '메시지(그곳이 주고받은 DM 포함)는 이 워크스페이스 것만 찾고, 없으면 메시지는 찾지 않습니다 · 주면(scope 기본) 컨텍스트', to: '주면(scope 기본) 컨텍스트' }],
      tests: T_ARGS,
      expect: [/설명 글이 동작 셋을 말한다/],
    },
    {
      id: 'SS9',
      name: 'scope 인자 설명이 옛 글("전 워크스페이스를 함께" — 메시지 예외 없음)',
      edits: [{ file: TOOL, from: '(메시지는 workspace 를 준 그곳 것만 — 둘을 함께 주면 가장 넓다)', to: '' }],
      tests: T_ARGS,
      expect: [/설명 글이 동작 셋을 말한다/],
    },
  ],
} satisfies MutationBundle;
