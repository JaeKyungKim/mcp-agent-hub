// 공개 내보내기 건너뛰기(test/_public-export.ts · test/public-export-skip.test.ts · 공개 계획 #3466 · 12-01)
// 지키는 것: 표식 판정 · 개발 저장소에서 입력이 없으면 던짐 · 공개면 까닭 글 · 개발 저장소에서 건너뛰지 않음 · 두 시험의 skip 배선
// 돌리기 = npm run mutate -- public-export-skip
import type { MutationBundle } from './types';

const H = 'test/_public-export.ts';
const T = ['test/public-export-skip.test.ts'];

export default {
  about: '공개 내보내기에서만 없는 입력(루트 CLAUDE.local.md · plugin 사본)의 건너뛰기 — 개발 저장소에서는 조용히 빈 검사가 되지 않는다',
  tests: T,
  mutations: [
    {
      id: 'X1',
      name: '표식을 안 본다(늘 공개로 — 개발 저장소에서도 건너뛴다)',
      edits: [{ file: H, from: 'export const isDevRepo = (root: string): boolean => existsSync(join(root, DEV_MARKER));', to: 'export const isDevRepo = (root: string): boolean => existsSync(join(root, DEV_MARKER)) && false;' }],
      expect: [/^② /, /^③ /],
    },
    {
      id: 'X2',
      name: '개발 저장소에서 입력이 없어도 던지지 않는다',
      edits: [{ file: H, from: '    if (!existsSync(join(root, rel))) throw new Error(', to: '    if (false) throw new Error(' }],
      expect: [/^② /],
    },
    {
      id: 'X3',
      name: '공개 내보내기에서도 건너뛰지 않는다',
      edits: [{ file: H, from: '  return `공개 내보내기 — ${rel}(${what})는 개발 저장소에만 있다(${DEV_MARKER} 없음)`;', to: '  return false;' }],
      expect: [/^② /],
    },
    {
      id: 'X4',
      name: 'admin-page 의 CLAUDE.local.md 단언이 늘 건너뛴다',
      edits: [{ file: 'test/admin-page.test.ts', from: "{ skip: devOnly(ROOT, 'CLAUDE.local.md', ", to: "{ skip: 'x' || devOnly(ROOT, 'CLAUDE.local.md', " }],
      expect: [/^④ /],
    },
    {
      id: 'X5',
      name: 'i18n-scripts 의 사본 단언이 늘 건너뛴다',
      edits: [{ file: 'test/i18n-scripts.test.ts', from: '{ skip: pluginSkip }', to: "{ skip: 'x' }" }],
      expect: [/^④ /],
    },
  ],
} satisfies MutationBundle;
