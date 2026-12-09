// docs/REST.md 가 경로 정본(src/auth/access.ts)과 갈라지지 않게(10-29 소유자 "조회용 REST 엔드포인트 목록을 문서화")
// 지키는 것: 표의 GET 경로가 문서에 다 있다 · 문서의 GET 경로가 표에 다 있다
// 돌리기 = npm run mutate -- rest-doc
import type { MutationBundle } from './types';

export default {
  about: 'docs/REST.md ↔ src/auth/access.ts 의 GET 경로',
  tests: ['test/rest-doc.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: '문서에서 경로 한 줄이 빠짐',
      edits: [{ file: 'docs/REST.md', from: '| `GET /tech/search` | 기술 검색(`q`) | |\n', to: '' }],
      expect: [/^① /],
    },
    {
      id: 'R2',
      name: '문서가 없는 경로를 안내',
      edits: [{ file: 'docs/REST.md', from: '| `GET /tech/search` | 기술 검색(`q`) | |\n', to: '| `GET /tech/search` | 기술 검색(`q`) | |\n| `GET /tech/find` | 옛 이름 | |\n' }],
      expect: [/^② /],
    },
  ],
} satisfies MutationBundle;
