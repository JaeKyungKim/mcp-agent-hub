// 2a-2 ② 스크립트 토큰(docs/DESIGN-auth-2a-2.md 5 · 6-1 절) — 받는 표 · 툴 · 받는 주소 · /mcp 문 갈래 · 세션 묶기 · 닫기 · 다른 주소 경고 · 유출 탐지기.
// 지키는 것: 표는 한 번 · 10분 · 그 주소(다른 주소면 태움) · 상한(한 가족 3 · 한 주소 1시간 30) · 스크립트 세션 · 짝지은 머신은 표를 안 받는다 ·
//   끝난 로그인에선 안 준다 · 받는 주소는 no-store · 새로 받으면 옛 토큰 세션을 닫는다 · /mcp 는 끝난 토큰을 401(무인증으로 안 내림) ·
//   가족 끝에 스크립트 세션도 닫는다 · 스트림 수명 = 가족 끝 · 바인딩은 토큰(새 토큰 = 다른 신원) · 다른 주소 경고는 한 번 · 같은 주소는 경고 없음 ·
//   유출 탐지기가 다섯 접두사 · 정확히 43자 · 스크립트 세션의 기기 키 = 그 가족의 클라이언트.
// 돌리기 = npm run mutate -- script-token
import type { MutationBundle } from './types';

const PU = 'src/auth/oauth/script-pickup.ts';
const API = 'src/auth/oauth/script-pickup-api.ts';
const ROUTE = 'src/api/routes/auth.ts';
const TOOL = 'src/tools/script-token.ts';
const GATE = 'src/auth/mcp-gate.ts';
const WARN = 'src/auth/script-warn.ts';
const SHAPES = 'src/util/secret-shapes.ts';
const SA = 'src/mcp/session-auth.ts';
const T = ['test/auth-script-token.test.ts'];
const S = ['test/secret-shapes.test.ts'];

export default {
  about: '2a-2 ② 스크립트 토큰 — 받는 표(한 번 · 10분 · 주소 · 상한) · 툴(갈래별 · 끝난 로그인) · 받는 주소(no-store · 옛 세션 닫기) · /mcp 문(401 · 닫기 · 스트림 · 바인딩) · 다른 주소 경고 · 유출 탐지기 · 기기 키',
  tests: [...T, ...S],
  mutations: [
    {
      id: 'P1',
      name: '받는 표를 두 번 쓸 수 있다',
      edits: [{ file: PU, from: '  open.delete(h);\n', to: '' }],
      tests: T,
      expect: [/두 번째는 없다/],
    },
    {
      id: 'P2',
      name: '받는 표가 10분이 지나도 통한다',
      edits: [{ file: PU, from: "  if (now - p.createdAt >= PICKUP_MS || now < p.createdAt) return { ok: false, reason: 'expired' };\n", to: '' }],
      tests: T,
      expect: [/10분이 지나면 끝/],
    },
    {
      id: 'P3',
      name: '받는 표를 다른 주소에서도 쓴다',
      edits: [{ file: PU, from: "  if (normalizeIp(ip) !== p.ip) return { ok: false, reason: 'other_ip', boundIp: p.ip, familyId: p.familyId };\n", to: '' }],
      tests: T,
      expect: [/다른 주소면 거절/],
    },
    {
      id: 'P4',
      name: '한 가족 열린 표 상한이 없다',
      edits: [{ file: PU, from: '  if (mine.length >= MAX_PICKUP_PER_FAMILY) {', to: '  if (false) {' }],
      tests: T,
      expect: [/한 가족 열린 3/],
    },
    {
      id: 'P5',
      name: '한 주소 1시간 상한이 없다',
      edits: [{ file: PU, from: 'perIp.take(ip, MAX_PICKUP_PER_IP_HOUR, now)', to: 'perIp.take(ip, Number.MAX_SAFE_INTEGER, now)' }],
      tests: T,
      expect: [/한 주소 1시간 30/],
    },
    {
      id: 'T1',
      name: '스크립트 토큰 세션도 새 표를 받는다(스크립트가 스스로 늘린다)',
      edits: [{ file: TOOL, from: "      if (login.kind === 'script')\n", to: '      if (false)\n' }],
      tests: T,
      expect: [/스크립트 토큰으로 연 세션은 받을 수 없다/],
    },
    {
      id: 'T2',
      name: '짝지은 머신에 기기 토큰 안내 대신 다른 답',
      edits: [{ file: TOOL, from: "      if (login.kind === 'device')\n", to: '      if (false)\n' }],
      tests: T,
      expect: [/짝지은 · 운영 세션은 안내만/],
    },
    {
      id: 'T3',
      name: '끝난 로그인에서도 표를 준다',
      edits: [{ file: TOOL, from: '      if (!family || !familyLive(family))\n', to: '      if (!family)\n' }],
      tests: T,
      expect: [/끝난 로그인 = login_ended/],
    },
    {
      id: 'A1',
      name: '받는 주소가 no-store 를 안 붙인다(토큰이 캐시에 남을 수 있다)',
      edits: [{ file: ROUTE, from: "reply.header('cache-control', 'no-store').type('text/plain; charset=utf-8')", to: "reply.type('text/plain; charset=utf-8')" }],
      tests: T,
      expect: [/표 한 번 → 200 text\/plain/],
    },
    {
      id: 'A2',
      name: '새로 받아도 옛 토큰으로 묶인 세션을 안 닫는다',
      edits: [{ file: API, from: "  for (const id of r.replaced) closeAuthSessions({ scriptTokenId: id }, 'replaced');\n", to: '' }],
      tests: T,
      expect: [/그 토큰으로 묶인 세션을 닫는다/],
    },
    {
      id: 'G1',
      name: '/mcp 가 끝난 스크립트 토큰을 무인증으로 내린다',
      edits: [{ file: GATE, from: "if (!s.ok) return { ok: false, status: 401, reason: `script_${s.reason}`, invalidToken: true };", to: 'if (!s.ok) return { ok: true, auth: NONE };' }],
      tests: T,
      expect: [/무인증으로 안 내린다/],
    },
    {
      id: 'G2',
      name: '가족이 끝나도 그 가족의 스크립트 세션을 안 닫는다',
      edits: [{ file: GATE, from: "        (match.familyId !== undefined && m.auth.kind === 'script' && m.auth.family === match.familyId) ||\n", to: '' }],
      tests: T,
      expect: [/닫기 — 가족이 끝나면/],
    },
    {
      id: 'G3',
      name: '스크립트 세션의 스트림은 끝이 없다',
      edits: [{ file: GATE, from: "  if (a.kind === 'script') return Math.max(0, a.endsAt - now);\n", to: '' }],
      tests: T,
      expect: [/스트림 수명 = 가족 끝/],
    },
    {
      id: 'G4',
      name: '바인딩이 가족이라 새로 받은 토큰도 같은 신원',
      edits: [{ file: GATE, from: "return { kind: 'script', ref: a.tokenId, family: a.familyId };", to: "return { kind: 'script', ref: a.familyId, family: a.familyId };" }],
      tests: T,
      expect: [/세션 묶기/],
    },
    {
      id: 'W1',
      name: '다른 주소 경고를 요청마다 낸다',
      edits: [{ file: WARN, from: '  if (seen.has(k)) return false;\n', to: '' }],
      tests: T,
      expect: [/경고 한 번/],
    },
    {
      id: 'W2',
      name: '받아 간 주소와 같아도 경고한다',
      edits: [{ file: WARN, from: 'if (!t.issuedIp || !ip || normalizeIp(t.issuedIp) === normalizeIp(ip)) return false;', to: 'if (!t.issuedIp || !ip) return false;' }],
      tests: T,
      expect: [/경고 한 번/],
    },
    {
      id: 'S1',
      name: '유출 탐지기가 스크립트 토큰 · 받는 표를 못 본다',
      edits: [{ file: SHAPES, from: "    anchors: ['hubat_', 'hubrt_', 'hubdev_', 'hubst_', 'hubsp_'],\n", to: "    anchors: ['hubat_', 'hubrt_', 'hubdev_'],\n" }],
      tests: S,
      expect: [/허브 토큰\(2a-2 ②\)/],
    },
    {
      id: 'S2',
      name: '유출 탐지기가 더 긴 식별자도 허브 토큰으로 잡는다(43자 경계 없음)',
      edits: [{ file: SHAPES, from: '([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/g', to: '([A-Za-z0-9_-]{43})/g' }],
      tests: S,
      expect: [/44자/],
    },
    {
      id: 'L1',
      name: '스크립트 세션의 기기 키가 없다(S1 · 등록 제한이 못 센다)',
      edits: [{ file: SA, from: "if ((a?.kind === 'oauth' || a?.kind === 'script') && a.clientId)", to: "if (a?.kind === 'oauth' && a.clientId)" }],
      tests: T,
      expect: [/기기 키 = 그 가족의 클라이언트/],
    },
  ],
} satisfies MutationBundle;
