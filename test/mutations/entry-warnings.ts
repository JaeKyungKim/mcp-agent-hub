// create_entry 응답 경고(src/entries/repeat.ts · 2026-12-07 · 기획 #3611 리뷰 · 권고 DM #11164) — test/entry-warnings.test.ts
// 지키는 것: 견줄 앞 엔트리(같은 워크스페이스 · kind · to_role 의 바로 앞 하나) · 칸끼리만 · 거의 같음 · 두 문턱(비율 · 글자) ·
//   크기 경고 · 경고 때문에 응답이 한도를 넘지 않음 · 알릴 것이 없으면 칸 없음
// 돌리기 = npm run mutate -- entry-warnings
import type { MutationBundle } from './types';

const R = 'src/entries/repeat.ts';
const E = 'src/tools/entries.ts';

export default {
  about: 'create_entry 응답 경고 — 앞 엔트리 되풀이(repeats_previous) · 크기(near_size_limit) · 막지 않음',
  tests: ['test/entry-warnings.test.ts'],
  mutations: [
    {
      id: 'W1',
      name: '앞 엔트리를 to_role 없이 고른다(다른 역할의 인계와 견준다)',
      edits: [{ file: E, from: '.where(and(eq(entries.workspaceId, w.workspace), eq(entries.kind, w.kind), eq(entries.toRole, w.to_role)))', to: '.where(and(eq(entries.workspaceId, w.workspace), eq(entries.kind, w.kind)))' }],
      expect: [/다른 to_role/],
    },
    {
      id: 'W2',
      name: '바로 앞 대신 가장 오래된 엔트리와 견준다',
      edits: [{ file: E, from: '.orderBy(desc(entries.id))\n      .limit(1)\n      .get();\n    const stats', to: '.orderBy(entries.id)\n      .limit(1)\n      .get();\n    const stats' }],
      expect: [/바로 앞 하나만/],
    },
    {
      id: 'W3',
      name: '거의 같음을 안 센다(글자 그대로 같음만)',
      edits: [{ file: R, from: 'if (!hit && fuzzy) {', to: 'if (!hit && false) {' }],
      expect: [/거의 같음/],
    },
    {
      id: 'W4',
      name: '칸을 가리지 않고 견준다(앞 pending 이 이번 decided 와 같아도 되풀이)',
      edits: [{ file: R, from: '    const before = strings(prev[f]);', to: '    const before = REPEAT_FIELDS.flatMap((g) => strings(prev[g]));' }],
      expect: [/칸끼리만/],
    },
    {
      id: 'W5',
      name: '글자 문턱을 안 본다(짧은 인계의 몇 줄도 알린다)',
      edits: [{ file: R, from: 'if (ratio >= REPEAT_WARN_RATIO && stats.repeated_chars >= REPEAT_WARN_MIN_CHARS) {', to: 'if (ratio >= REPEAT_WARN_RATIO) {' }],
      expect: [/문턱/],
    },
    {
      id: 'W6',
      name: '크기 경고를 안 낸다',
      edits: [{ file: R, from: '  if (limit > 0 && ceiling >= limit * NEAR_LIMIT_RATIO) {', to: '  if (false) {' }],
      expect: [/80% 이상이면/],
    },
    {
      id: 'W7',
      name: '경고를 붙여 한도를 넘어도 그대로 보낸다',
      edits: [{ file: R, from: '  if (renderedSize(full) <= limit) return full;', to: '  return full;' }],
      expect: [/fitWarnings/],
    },
    {
      id: 'W8',
      name: '알릴 것이 없어도 warnings 칸을 싣는다(예전 응답 꼴이 바뀐다)',
      edits: [{ file: E, from: '    ...(warnings.length ? { warnings } : {}),', to: '    warnings,' }],
      expect: [/첫 엔트리/],
    },
  ],
} satisfies MutationBundle;
