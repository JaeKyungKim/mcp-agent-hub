// 대시보드 인계 목록은 요약만, 본문은 펼칠 때(10-28) — 시험이 목록 줄(본문 칸 없음 · 요약 160자 · 이모지) · 한 건 라우트의 격리 ·
// MCP get_entry 와 같은 조회를 정말 가르는가. 돌리기 = npm run mutate -- entries-list-lite
import type { MutationBundle } from './types';

const ROUTE = 'src/api/routes/agents.ts';
const LIST = 'src/entries/list.ts';

export default {
  about: '인계 목록 줄(요약만) · 한 건 라우트(격리 · MCP 와 같은 조회)',
  tests: ['test/entries-list-lite.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: '기본(접기) 보기가 본문째로 되돌아감',
      edits: [{ file: ROUTE, from: '    const rows = listRows(f.openIds);\n', to: '    const rows = fullRows(f.openIds);\n' }],
      expect: [/기본\(접기\) 보기의 엔트리에 본문 칸이 없다/],
    },
    {
      id: 'L2',
      name: '달 서랍이 본문째로 되돌아감',
      edits: [{ file: ROUTE, from: '      const rows = listRows(ids);\n', to: '      const rows = fullRows(ids);\n' }],
      expect: [/\?month= 달 서랍도 목록 줄/],
    },
    {
      id: 'L3',
      name: '요약을 자르지 않음',
      edits: [
        {
          file: LIST,
          from: "  return chars.length > head ? chars.slice(0, head).join('') + '…' : summary;\n",
          to: '  return summary;\n',
        },
      ],
      expect: [/요약은 앞 160자/],
    },
    {
      id: 'L4',
      name: '요약을 UTF-16 단위로 자름(이모지를 반으로)',
      edits: [{ file: LIST, from: "  const chars = [...(summary ?? '')];\n", to: "  const chars = (summary ?? '').split('');\n" }],
      expect: [/요약은 앞 160자/],
    },
    {
      id: 'L5',
      name: '한 건 조회의 워크스페이스 격리 빠짐',
      edits: [{ file: 'src/entries/read.ts', from: '  if (row.workspaceId !== workspace) {\n', to: '  if (false) {\n' }],
      expect: [/격리 — 다른 워크스페이스로는 못 연다/],
    },
    {
      id: 'L6',
      name: '한 건 라우트가 workspace 가 없어도 400 으로 알리지 않음',
      edits: [
        {
          file: ROUTE,
          from: "    const workspace = requireWorkspace(req.query.workspace, reply);\n    if (!workspace) return { error: 'workspace query parameter is required' };\n",
          to: "    const workspace = req.query.workspace ?? '';\n",
        },
      ],
      expect: [/없는 번호 404/],
    },
  ],
} satisfies MutationBundle;
