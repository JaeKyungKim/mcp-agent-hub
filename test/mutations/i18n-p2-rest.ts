// 다국어 2단계 D REST 표시 글(리포트 #2374 · src/api/req-lang.ts · src/util/accept-language.ts · src/api/change-token.ts) — 시험 test/i18n-rest.test.ts.
// 지키는 것: 요청 언어 범위 훅 · 머리 없음 = 허브 언어 · 언어가 다르면 다른 태그(한국어는 옛 태그) · Vary · /tools 는 요청 언어 ·
//   상태 표는 사본으로 · 대시보드는 고른 언어를 보낸다.
// 돌리기 = npm run mutate -- i18n-p2-rest
import type { MutationBundle } from './types';

const IDX = 'src/api/index.ts';

export default {
  about: 'REST 표시 글 — 요청 언어 범위 · 기본 = 허브 언어 · 태그 · Vary · /tools · 상태 표 사본 · 대시보드 머리',
  tests: ['test/i18n-rest.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: '요청 언어 범위 훅이 없다(REST 가 늘 허브 언어)',
      edits: [
        { file: IDX, from: "  app.addHook('onRequest', (req, _reply, done) => withLang(requestLang(req), done));\n", to: '' },
        { file: IDX, from: "  app.addHook('preHandler', (req, _reply, done) => withLang(requestLang(req), done));\n", to: '' },
      ],
      expect: [/① 오류 message/],
    },
    {
      id: 'R2',
      name: '머리가 없을 때 허브 언어가 아니라 늘 한국어',
      edits: [{ file: 'src/util/accept-language.ts', from: 'fallback: PageLang = hubLang()', to: "fallback: PageLang = 'ko'" }],
      expect: [/① 오류 message/],
    },
    {
      id: 'R3',
      name: '변경 토큰이 언어를 안 본다(영어 요청이 한국어 태그로 304)',
      edits: [{ file: 'src/api/change-token.ts', from: "formatChangeToken(lang === 'ko' ? identity : `${identity}|lang=${lang}`, gens, BUILD.startedAt)", to: 'formatChangeToken(identity, gens, BUILD.startedAt)' }],
      expect: [/② · ③ 변경 토큰/],
    },
    {
      id: 'R4',
      name: '변경 토큰이 한국어에도 언어 칸을 붙인다(배포 뒤 모든 대시보드 캐시가 한 번 무효)',
      edits: [{ file: 'src/api/change-token.ts', from: "formatChangeToken(lang === 'ko' ? identity : `${identity}|lang=${lang}`, gens, BUILD.startedAt)", to: 'formatChangeToken(`${identity}|lang=${lang}`, gens, BUILD.startedAt)' }],
      expect: [/② · ③ 변경 토큰/],
    },
    {
      id: 'R5',
      name: 'Vary: Accept-Language 가 없다',
      edits: [{ file: IDX, from: "    if (!reply.getHeader('vary')) reply.header('vary', 'Accept-Language');\n", to: '' }],
      expect: [/② · ③ 변경 토큰/],
    },
    {
      id: 'R6',
      name: 'Tools 탭이 늘 한국어 manifest',
      edits: [{ file: 'src/api/routes/misc.ts', from: '    const tools = toolManifestFor(requestLang(req));', to: '    const tools = TOOL_MANIFEST;' }],
      expect: [/① 오류 message/],
    },
    {
      id: 'R7',
      name: '상태 표를 사본 없이 넘긴다(직렬화 겹이 getter 칸에 쓰려다 500)',
      edits: [{ file: 'src/reports/status.ts', from: '    states: REPORT_STATES.map((s) => ({ ...STATE_SPECS[s] })),', to: '    states: REPORT_STATES.map((s) => STATE_SPECS[s]),' }],
      expect: [/① 오류 message/],
    },
    {
      id: 'R8',
      name: '대시보드가 고른 언어를 안 보낸다(브라우저 언어로 고른다)',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: "    cfg.headers.set('Accept-Language', lang())\n", to: '' }],
      expect: [/⑤ 대시보드/],
    },
  ],
} satisfies MutationBundle;
