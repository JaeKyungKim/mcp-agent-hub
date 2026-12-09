// 2a-1 ④ /mcp 고르는 문(docs/DESIGN-auth-2a-1.md 6 절 · src/auth/mcp-gate.ts · src/index.ts 손잡이) — 시험 test/auth-mcp-gate.test.ts.
// 지키는 것: 로그인 모드가 session 이 아니면 문 없음 · 틀린 키는 401(무인증으로 안 내려감) · 로그인 시작 신호 · 운영 토큰은 허브 PC 직접만 ·
//   판정 예외 = 503 · 로그인 시작 401 엔 error 코드 없음 · 기기 토큰 다른 IP 기록 · 세션 묶기(가족까지) · 회수는 그 가족 · 기기만 · 스트림 수명 ·
//   index.ts 셋 다 맨 먼저 문 · 회수 훅 · GET 수명 타이머 · 끝난 로그인의 GET 스트림 = 403(11-14 · MG16 ~ MG19).
// 돌리기 = npm run mutate -- mcp-gate
import type { MutationBundle } from './types';

const GATE = 'src/auth/mcp-gate.ts';
const INDEX = 'src/index.ts';
const T = ['test/auth-mcp-gate.test.ts'];

export default {
  about: '2a-1 ④ /mcp 고르는 문 — 판정 표 · 401/503 꼴 · 세션 묶기 · 회수 → 닫기 · 스트림 수명 · index.ts 손잡이',
  tests: T,
  mutations: [
    {
      id: 'MG1',
      name: '로그인 모드가 session 이 아니어도 문을 건다(루프백 · 평문 허브가 바뀐다)',
      edits: [{ file: GATE, from: "  if (mode === 'off') return { ok: true, auth: NONE };\n", to: '' }],
      expect: [/off 엔 문이 없다 · https_required \+ 계정은/],
    },
    {
      id: 'MG2',
      name: '끝난 · 모르는 access 를 무인증으로 내린다',
      edits: [{ file: GATE, from: "        if (!v.ok) return { ok: false, status: 401, reason: `oauth_${v.reason}`, invalidToken: true };", to: '        if (!v.ok) return { ok: true, auth: NONE };' }],
      expect: [/OAuth access — 맞으면/],
    },
    {
      id: 'MG3',
      name: 'Bearer 가 아닌 Authorization 을 무인증으로',
      edits: [{ file: GATE, from: "    if (token === null) return { ok: false, status: 401, reason: 'not_bearer', invalidToken: true };", to: '    if (token === null) return { ok: true, auth: NONE };' }],
      expect: [/틀린 키는 무인증으로 안 내려간다/],
    },
    {
      id: 'MG4',
      name: '모르는 꼴의 토큰을 무인증으로',
      edits: [{ file: GATE, from: "      return { ok: false, status: 401, reason: 'unknown_token', invalidToken: true };", to: '      return { ok: true, auth: NONE };' }],
      expect: [/틀린 키는 무인증으로 안 내려간다/],
    },
    {
      id: 'MG5',
      name: '운영 토큰을 허브 PC 밖에서도 받는다',
      edits: [{ file: GATE, from: '      if (hubPcDirect(req) && opsTokenOk(token))', to: '      if (opsTokenOk(token))' }],
      expect: [/운영 토큰 — 허브 PC 직접/],
    },
    {
      id: 'MG6',
      name: '판정 중 예외를 401 로(그 머신의 토큰이 지워진다 — I2)',
      edits: [{ file: GATE, from: "      return { ok: false, status: 401, reason: 'unknown_token', invalidToken: true };\n    } catch (e) {\n      return { ok: false, status: 503, reason: 'auth_unavailable', message: errorMessage(e) };", to: "      return { ok: false, status: 401, reason: 'unknown_token', invalidToken: true };\n    } catch (e) {\n      return { ok: false, status: 401, reason: 'auth_unavailable', invalidToken: true };" }],
      expect: [/503 이지 401 이 아니다/],
    },
    {
      id: 'MG7',
      name: '로그인 시작 신호를 안 본다',
      edits: [{ file: GATE, from: "  if (typeof start === 'string' && start.trim().toLowerCase() === 'oauth')", to: "  if (start === 'never')" }],
      expect: [/X-Hub-Auth: oauth \+ 토큰 없음/],
    },
    {
      id: 'MG8',
      name: '로그인 시작 401 에도 error 코드를 싣는다(RFC 6750 3.1)',
      edits: [{ file: GATE, from: '  if (invalidToken) parts.push(', to: '  if (true) parts.push(' }],
      expect: [/로그인 시작 401/],
    },
    {
      id: 'MG9',
      name: '기기 토큰이 다른 IP 에서 와도 기록 · 경고가 없다',
      edits: [{ file: GATE, from: '  if (v.otherIp) {', to: '  if (false) {' }],
      expect: [/기기 토큰이 다른 IP 에서/],
    },
    {
      id: 'MG10',
      name: '세션 묶기가 갈래만 본다(다른 가족의 토큰이 남의 세션을 쓴다)',
      edits: [{ file: GATE, from: '  return b.kind !== bound.kind || b.ref !== bound.ref;', to: '  return b.kind !== bound.kind;' }],
      expect: [/같은 가족이면 access 가 바뀌어도/],
    },
    {
      id: 'MG11',
      name: '회수가 갈래를 안 보고 id 만으로 세션을 닫는다',
      edits: [{ file: GATE, from: "(match.familyId !== undefined && m.auth.kind === 'oauth' && m.auth.ref === match.familyId)", to: '(match.familyId !== undefined && m.auth.ref === match.familyId)' }],
      expect: [/회수 = 그 가족 · 그 기기 토큰의 세션만/],
    },
    {
      id: 'MG12',
      name: 'OAuth 스트림이 access 를 넘어 산다',
      edits: [{ file: GATE, from: "  if (a.kind === 'oauth') return Math.max(0, a.expiresAt - now);\n", to: '' }],
      expect: [/스트림 수명 ≤ access/],
    },
    {
      id: 'MG13',
      name: 'DELETE /mcp 에 문이 없다',
      edits: [
        {
          file: INDEX,
          from: "app.delete('/mcp', async (req, res) => {\n  const auth = gateMcp(req, res, MCP_LOGIN_MODE, originOf(req, 'https'));\n  if (!auth) return;\n",
          to: "app.delete('/mcp', async (req, res) => {\n  const auth: McpAuth = { kind: 'none' };\n",
        },
      ],
      expect: [/셋 다 첫 문장이 gateMcp/],
    },
    {
      id: 'MG14',
      name: '재사용 · 클라이언트 회수가 세션을 안 닫는다(훅 없음)',
      edits: [{ file: INDEX, from: "oauthRouter({ scheme: 'https', onFamilyEnded: (familyId, why) => closeAuthSessions({ familyId }, why) })", to: "oauthRouter({ scheme: 'https' })" }],
      expect: [/재사용 · 클라이언트 회수 → 그 가족의 세션 닫기/],
    },
    {
      id: 'MG15',
      name: 'GET 스트림에 access 끝 타이머가 없다',
      edits: [{ file: INDEX, from: '  const deadline = streamDeadlineMs(auth);\n', to: '  const deadline = null as number | null;\n' }],
      expect: [/GET 은 access 끝에 닫힌다/],
    },
    // 11-14 끝난 로그인의 GET 스트림 = 403(SDK 의 저절로 다시 붙기가 받는 쪽 없는 브라우저 승인을 열지 않게 — e2e-k6 ⑨)
    {
      id: 'MG16',
      name: '끝난 로그인의 GET 도 401(쉬는 중 데스크톱 앱 다리가 받는 쪽 없는 승인 탭을 띄운다)',
      edits: [{ file: GATE, from: "        if (!v.ok && v.reason === 'family_ended' && req.method === 'GET') return { ok: false, status: 403, reason: 'oauth_family_ended' };\n", to: '' }],
      expect: [/판정 — GET \+ 가족 끝 = 403/, /응답 — GET = 403/],
    },
    {
      id: 'MG17',
      name: '끝난 로그인이면 POST · DELETE 도 403(로그인을 여는 자리가 없어진다)',
      edits: [{ file: GATE, from: "v.reason === 'family_ended' && req.method === 'GET'", to: "v.reason === 'family_ended'" }],
      expect: [/판정 — GET \+ 가족 끝 = 403/, /응답 — GET = 403/],
    },
    {
      id: 'MG18',
      name: 'access 만 끝나도(가족 산) GET 403(스트림이 refresh 로 안 이어진다)',
      edits: [{ file: GATE, from: "v.reason === 'family_ended' && req.method === 'GET'", to: "v.reason !== 'unknown' && req.method === 'GET'" }],
      expect: [/판정 — GET \+ 가족 끝 = 403/],
    },
    {
      id: 'MG19',
      name: '끝난 로그인의 GET 응답이 401 + 인증 시작 머리(브라우저 승인이 다시 열린다)',
      edits: [{ file: GATE, from: '    res.status(403).json(ENDED_STREAM);', to: "    res.status(401).set('www-authenticate', wwwAuthenticate(origin, true)).json(ENDED_STREAM);" }],
      expect: [/응답 — GET = 403/],
    },
  ],
} satisfies MutationBundle;
