// 작은 고침 후속 ⑤(11-14 · 백로그 #2415 §08) — search_hub 를 workspace 없이 부르면 메시지는 안 찾는데(격리) 적중이 있으면 응답이 그 말을 안 했다
//   (다국어 비교 실험 리포트 #2374 — haiku 가 두 언어 모두 workspace 없이 불러 메시지를 놓쳤다 · searched 에서 빠진 것만으로는 못 알아챘다).
// 지키는 것: workspace 없이 = not_searched: ["messages"](searched 바로 뒤) + 글(적중이 있어도 · 0건이면 0건 글 그대로) · workspace 를 주면 칸 · 글 없음
//   (예전과 같은 칸 · 차례). 툴 설명 · 인자는 그대로(지문 무변경 — 이 묶음 밖 · PLAN 의 지문 대조).
// 돌리기 = npm run mutate -- small-fix2-search
import type { MutationBundle } from './types';

const F = 'src/tools/search-hub.ts';
const T = /workspace 없이 부르면\(11-14 후속 ⑤\)/;

export default {
  about: '작은 고침 후속 ⑤ — search_hub workspace 없이 = not_searched ["messages"] + 안내 글(적중이 있어도) · workspace 를 주면 예전과 같은 꼴',
  tests: ['test/search.test.ts'],
  mutations: [
    {
      id: 'Q1',
      name: '옛 판 — not_searched 칸이 없다',
      edits: [{ file: F, from: '...(notSearched.length ? { not_searched: notSearched } : {}), ', to: '' }],
      expect: [T],
    },
    {
      id: 'Q2',
      name: '옛 판 — 적중이 있으면 글이 없다',
      edits: [{ file: F, from: '              : notSearched.length\n                ? noWorkspaceNote()\n                : undefined;', to: '              : undefined;' }],
      expect: [T],
    },
    {
      id: 'Q3',
      name: 'workspace 를 줘도 not_searched 를 싣는다',
      edits: [{ file: F, from: "const notSearched = res.searched.includes('messages') ? [] : ['messages'];", to: "const notSearched = ['messages'];" }],
      expect: [T],
    },
    {
      id: 'Q4',
      name: 'not_searched 가 searched 이웃이 아니라 끝에(꼴이 흩어진다)',
      edits: [
        {
          file: F,
          from: 'return ok({ query, hits, total, searched, ...(notSearched.length ? { not_searched: notSearched } : {}), ...rest, ...(note ? { note } : {}) });',
          to: 'return ok({ query, hits, total, searched, ...rest, ...(notSearched.length ? { not_searched: notSearched } : {}), ...(note ? { note } : {}) });',
        },
      ],
      expect: [T],
    },
    {
      id: 'Q5',
      name: 'workspace 를 준 응답의 칸 차례가 바뀐다(예전과 다른 꼴)',
      edits: [
        {
          file: F,
          from: 'return ok({ query, hits, total, searched, ...(notSearched.length ? { not_searched: notSearched } : {}), ...rest, ...(note ? { note } : {}) });',
          to: 'return ok({ query, total, hits, searched, ...(notSearched.length ? { not_searched: notSearched } : {}), ...rest, ...(note ? { note } : {}) });',
        },
      ],
      expect: [T],
    },
    {
      id: 'Q6',
      name: '글에 NFKC 로 바뀌는 글자(…)',
      edits: [{ file: F, from: '도 찾습니다.`;', to: '도 찾습니다…`;' }],
      expect: [T],
    },
    {
      id: 'Q7',
      name: '0건 글에서 메시지 이야기가 빠진다(0건일 때도 안 찾은 것을 말로)',
      edits: [{ file: F, from: "(workspace ? '' : tr` · 메시지(workspace 를 주면 그 워크스페이스 메시지도 찾습니다)`) +", to: "'' +" }],
      expect: [T],
    },
  ],
} satisfies MutationBundle;
