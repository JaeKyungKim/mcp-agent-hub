// 3차 점검 묶음 M — 인증-5(리포트 #2211 · 11-14): 4000 OAuth 하위 라우터(src/auth/oauth/router.ts · approve.ts)의 등급 대조가 양방향인가.
// 옛 시험은 목록(OAUTH_HTTP_ROUTES) ↔ 표 · 목록 → 실제(404 아님)만 봐서 **라우터에만 있는 경로**(O1 · O2 · O5 · O6)가 초록이었다 —
// 이제 test/access-gate.test.ts 가 express 스택을 걸어 모은 실제 경로 = 목록 = 표를 본다.
// 돌리기 = npm run mutate -- audit3-m-oauth
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const ROUTER = 'src/auth/oauth/router.ts';
const APPROVE = 'src/auth/oauth/approve.ts';
const WALK = /4000 OAuth 하위 라우터 — 스택을 걸어 모은 실제 경로/;
const TABLE = /4000 express 경로 전부/;

export default {
  about: '3차 점검 묶음 M 인증-5 — 4000 OAuth 하위 라우터를 걸어 모은 실제 경로 = 목록 = 접근 표(어느 쪽에만 있어도 빨강 · 리포트 #2211)',
  tests: ['test/access-gate.test.ts'],
  mutations: [
    {
      id: 'O1',
      name: '승인 화면 라우터에 목록 · 표 밖 경로(GET /approve/peek)를 더한다 — 등급 없는 4000 경로(옛 시험 초록)',
      edits: [
        {
          file: APPROVE,
          from: "  r.get('/approve', (req, res) => {",
          to: "  r.get('/approve/peek', (_req, res) => void res.end());" + NL + "  r.get('/approve', (req, res) => {",
        },
      ],
      expect: [WALK, TABLE],
    },
    {
      id: 'O2',
      name: 'SDK 핸들러를 새 경로(POST /introspect)에 하나 더 붙인다 — use 로 붙인 하위 라우터도 걸어서 본다(옛 시험 초록)',
      edits: [
        {
          file: ROUTER,
          from: "  r.use('/revoke', revocationHandler({ provider, rateLimit }));",
          to: "  r.use('/revoke', revocationHandler({ provider, rateLimit }));" + NL + "  r.use('/introspect', revocationHandler({ provider, rateLimit }));",
        },
      ],
      expect: [WALK, TABLE],
    },
    {
      id: 'O3',
      name: '표 · 목록에 있는 POST /revoke 를 라우터에서 뺀다(표에만 있는 줄)',
      edits: [{ file: ROUTER, from: "  r.use('/revoke', revocationHandler({ provider, rateLimit }));" + NL, to: '' }],
      expect: [WALK, TABLE],
    },
    {
      id: 'O4',
      name: '허용 · 거절을 POST 가 아니라 PUT 으로 받는다(메서드가 갈라짐)',
      edits: [
        {
          file: APPROVE,
          from: "  r.post('/approve/decide', formBody, (req, res) => {",
          to: "  r.put('/approve/decide', formBody, (req, res) => {",
        },
      ],
      expect: [WALK, TABLE],
    },
    {
      id: 'O5',
      name: '끝 핸들러를 use 로 새 경로에 붙인다(route 가 아니라 표와 대조 못 하는 꼴 · 옛 시험 초록)',
      edits: [
        {
          file: ROUTER,
          from: '  r.use(approveRoutes(',
          to: "  r.use('/oauth-status', (_req, res) => void res.json({}));" + NL + '  r.use(approveRoutes(',
        },
      ],
      expect: [WALK],
    },
    {
      id: 'O6',
      name: '보호 자원 메타를 모든 메서드로(router.all) 연다 — 실제 요청으로 가른 메서드가 표 밖(옛 시험 초록)',
      edits: [
        {
          file: ROUTER,
          from: "  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {",
          to: "  r.all(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {",
        },
      ],
      expect: [WALK, TABLE],
    },
    {
      id: 'O7',
      name: '목록(OAUTH_HTTP_ROUTES)에서 POST /revoke 를 빠뜨린다 — 목록이 실제와 어긋남',
      edits: [{ file: ROUTER, from: "  'POST /revoke'," + NL, to: '' }],
      expect: [WALK],
    },
  ],
} satisfies MutationBundle;
