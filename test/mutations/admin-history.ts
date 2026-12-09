// 관리 탭 E 허브 전체 실행 히스토리(11-18 · 기획 #2411 1단계 · src/flow/history.ts hubHistoryView · docs/claude/admin.md) — 시험 test/admin-page.test.ts ③
// (+ Flow 히스토리 test/flow-main-page.test.ts — 같은 함수를 나눠 쓴다).
// 지키는 것: 메시지는 그 메시지의 워크스페이스로 한 번(DM 두 번 안 섬) · 허브 알림 겹침 빼고 한 줄 · 워크스페이스마다 Flow 줄의 합 · 기동은 한 번 ·
//   워크스페이스 하나짜리 응답은 그대로(칸 없음).
// 돌리기 = npm run mutate -- admin-history
import type { MutationBundle } from './types';

const H = 'src/flow/history.ts';

export default {
  about: '허브 전체 히스토리 — 메시지 · 알림 한 번 · 워크스페이스마다의 합 · 기동 한 번 · Flow 응답 그대로',
  tests: ['test/admin-page.test.ts', 'test/flow-main-page.test.ts'],
  mutations: [
    {
      id: 'AH1',
      name: '다른 워크스페이스에서 본 DM 도 싣는다(두 번)',
      edits: [{ file: H, from: '      if (p.m.foreign && p.m.ws !== null) continue; // 그 메시지의 워크스페이스 차례에서 싣는다\n', to: '' }],
      expect: [/메시지는 한 번씩/],
    },
    {
      id: 'AH2',
      name: '허브 알림의 겹침(번호)을 안 뺀다',
      edits: [{ file: H, from: '      if (seen.has(p.m.id)) continue;\n      seen.add(p.m.id);\n', to: '' }],
      expect: [/알림 한 통이 여러 워크스페이스 에이전트에게 가도 한 줄/],
    },
    {
      id: 'AH3',
      name: '기동 · DB 이동을 워크스페이스마다 싣는다',
      edits: [
        {
          file: H,
          from: '  for (const ws of wss) workspaceLines(ws, s, e, push, guard);\n  hubLines(s, e, push, guard);',
          to: '  for (const ws of wss) {\n    workspaceLines(ws, s, e, push, guard);\n    hubLines(s, e, push, guard);\n  }',
        },
      ],
      expect: [/기동 · DB 이동은 한 번/],
    },
    {
      id: 'AH4',
      name: '메시지 밖 줄에 워크스페이스 칸을 안 단다',
      edits: [{ file: H, from: '  const add = (l: HistoryLine) => push(l, ws);', to: '  const add = (l: HistoryLine) => push(l, null);' }],
      expect: [/메시지 밖 줄/],
    },
    {
      id: 'AH5',
      name: '메시지 줄의 워크스페이스를 비운다',
      edits: [{ file: H, from: '        threadId,\n      },\n      m.ws,\n    );', to: '        threadId,\n      },\n      null,\n    );' }],
      expect: [/메시지는 한 번씩/],
    },
    {
      id: 'AH6',
      name: '워크스페이스 하나짜리 Flow 응답에도 칸을 단다(바이트가 바뀐다)',
      edits: [{ file: H, from: '  const push = (l: HistoryLine) => {\n    lines.push(l);\n  };', to: '  const push = (l: HistoryLine) => {\n    lines.push({ ...l, workspace: ws } as HistoryLine);\n  };' }],
      expect: [/워크스페이스 하나짜리 Flow 응답은 그대로/],
    },
    {
      id: 'AH7',
      name: '워크스페이스 하나만 돈다(목록 첫 줄)',
      edits: [{ file: H, from: "  const wss = all<{ id: string }>(HUB_HISTORY_SQL.workspaces).map((r) => r.id);", to: "  const wss = all<{ id: string }>(HUB_HISTORY_SQL.workspaces).map((r) => r.id).slice(0, 1);" }],
      expect: [/메시지는 한 번씩/],
    },
  ],
} satisfies MutationBundle;
