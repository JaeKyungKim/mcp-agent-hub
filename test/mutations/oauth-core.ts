// 2a-1 OAuth 코어(docs/DESIGN-auth-2a-1.md 3 · 4 · 7 절) — 1 번 커밋: 저장소(표 0039 · src/auth/oauth/{store,devices}.ts).
// 지키는 것: 재사용 = 가족 끝 · access 는 가족 끝을 못 넘는다 · refresh 는 그 클라이언트의 것만 · 끝 경계 · 받는 redirect_uri 꼴 ·
//   기기 토큰의 묶인 IP · 회수 · 승인된 브라우저는 그 사람의 것만 · access 만료 · 표엔 해시만 ·
//   11-07 F2(O20 ~ O29) 쉬면 끝(툴 호출 · 연장이 민다) · 상한(13일 뒤 첫 04:00 · 경계) · 옛 로그인 · refresh 줄 = 상한 · 연장은 상한 · 끝 · 끝낸 가족엔 안 쓴다.
// 다음 커밋들(provider · 승인 화면 · /mcp 문)이 칸을 더한다 · 돌리기 = npm run mutate -- oauth-core
import type { MutationBundle } from './types';

const STORE = 'src/auth/oauth/store.ts';
const DEVICES = 'src/auth/oauth/devices.ts';
const PROVIDER = 'src/auth/oauth/provider.ts';
const ROUTER = 'src/auth/oauth/router.ts';
const PENDING = 'src/auth/oauth/pending.ts';
const T = ['test/auth-oauth-store.test.ts'];
const R = ['test/auth-oauth-router.test.ts'];

export default {
  about: '2a-1 OAuth 코어 — 저장소(재사용 · access 상한 · 클라이언트 묶음 · 끝 경계 · redirect 꼴 · 기기 토큰 IP · 회수 · 해시만) · ② provider · 라우터(유예 · 재대조 · public 만 · 모르는 ID 안내)',
  tests: [...T, ...R],
  mutations: [
    {
      id: 'O11',
      name: '10초 유예가 없다(같은 refresh 두 번째를 재사용으로)',
      edits: [{ file: PROVIDER, from: '    if (cached && cached.clientId === client.client_id && now - cached.at < GRACE_MS) return tokensOf(cached.pair, now);\n', to: '' }],
      tests: R,
      expect: [/10초 안에 다시/],
    },
    {
      id: 'O12',
      name: '유예가 끝나지 않는다',
      edits: [{ file: PROVIDER, from: 'cached.clientId === client.client_id && now - cached.at < GRACE_MS)', to: 'cached.clientId === client.client_id)' }],
      tests: R,
      expect: [/10초 안에 다시/],
    },
    {
      id: 'O13',
      name: 'token 의 redirect_uri 를 승인 때와 안 견준다',
      edits: [{ file: PROVIDER, from: 'if (redirectUri !== undefined && redirectUri !== g.redirectUri)', to: 'if (false)' }],
      tests: R,
      expect: [/redirect_uri 다름/],
    },
    {
      id: 'O14',
      name: '비밀 클라이언트도 등록한다(P6)',
      edits: [{ file: PROVIDER, from: "    if (info.token_endpoint_auth_method !== 'none')\n", to: '    if (false)\n' }],
      tests: R,
      expect: [/비밀 클라이언트/],
    },
    {
      id: 'O15',
      name: '모르는 client_id 안내가 없다(SDK JSON 400 그대로)',
      edits: [{ file: ROUTER, from: "if (typeof id === 'string' && id.length > 0 && !getClient(id)) {", to: 'if (false) {' }],
      tests: R,
      expect: [/모르는 client_id/],
    },
    {
      id: 'O16',
      name: 'authorize 가 resource 를 안 본다',
      edits: [{ file: PROVIDER, from: 'if (!ctx || !resourceOk(params.resource, ctx.origin)) throw', to: 'if (!ctx) throw' }],
      tests: R,
      expect: [/invalid_target/],
    },
    {
      id: 'O17',
      name: '다시 정하기 상태의 계정도 토큰을 받는다',
      edits: [{ file: PROVIDER, from: "    if (!user || user.state !== 'active') throw", to: '    if (!user) throw' }],
      tests: R,
      expect: [/다시 정하기 상태/],
    },
    {
      id: 'O18',
      name: '남의 클라이언트가 회수할 수 있다',
      edits: [{ file: PROVIDER, from: 'if (!f || f.clientId !== client.client_id) return;', to: 'if (!f) return;' }],
      tests: R,
      expect: [/남의 · 모르는 토큰/],
    },
    {
      id: 'O19',
      name: '코드를 두 번 쓸 수 있다',
      edits: [{ file: PENDING, from: '  codes.delete(k);\n  if (now >= c.expiresAt) return undefined;', to: '  if (now >= c.expiresAt) return undefined;' }],
      tests: R,
      expect: [/코드 두 번/],
    },
    {
      id: 'O1',
      name: '쓰인 refresh 를 재사용으로 안 본다',
      edits: [{ file: STORE, from: '      if (row.t.usedAt) {', to: '      if (false) {' }],
      expect: [/재사용 → 가족 끝/],
    },
    {
      id: 'O2',
      name: 'access 가 가족 끝을 넘는다',
      edits: [{ file: STORE, from: 'Math.min(now.getTime() + ACCESS_MS, Date.parse(endsAt))', to: 'now.getTime() + ACCESS_MS' }],
      expect: [/가족 끝까지만/],
    },
    {
      id: 'O3',
      name: '다른 클라이언트의 refresh 도 받는다',
      edits: [{ file: STORE, from: 'if (!row || row.f.clientId !== clientId)', to: 'if (!row)' }],
      expect: [/다른 클라이언트의 refresh/],
    },
    {
      id: 'O4',
      name: '끝 시각에도 살아 있다(경계)',
      edits: [{ file: STORE, from: 'now.getTime() < Date.parse(familyEndsAt(f))', to: 'now.getTime() <= Date.parse(familyEndsAt(f))' }],
      expect: [/끝 경계/],
    },
    {
      id: 'O5',
      name: 'localhost 로 시작하는 남의 이름도 cli 로 받는다',
      edits: [{ file: STORE, from: "(u.hostname === 'localhost' ||", to: "(u.hostname.startsWith('localhost') ||" }],
      expect: [/받는 꼴/],
    },
    {
      id: 'O6',
      name: 'access 만료를 안 본다',
      edits: [{ file: STORE, from: "  if (now.getTime() >= Date.parse(row.t.expiresAt)) return { ok: false, reason: 'expired' };\n", to: '' }],
      expect: [/access 검증/],
    },
    {
      id: 'O7',
      name: '표에 토큰 원문을 쓴다',
      edits: [{ file: STORE, from: "{ hash: secretHash(access), familyId: f.id, kind: 'access'", to: "{ hash: access, familyId: f.id, kind: 'access'" }],
      expect: [/원문이 어느 새 표/],
    },
    {
      id: 'O8',
      name: '기기 토큰이 다른 IP 에서도 통한다',
      edits: [{ file: DEVICES, from: "  if (!sameIp(row.boundIp, ip)) return { ok: false, reason: 'other_ip', row };\n", to: '' }],
      expect: [/묶인 IP 에서만/],
    },
    {
      id: 'O9',
      name: '회수된 기기 토큰이 통한다',
      edits: [{ file: DEVICES, from: "  if (row.revokedAt) return { ok: false, reason: 'revoked', row };\n", to: '' }],
      expect: [/회수 뒤엔/],
    },
    {
      id: 'O10',
      name: '남의 승인된 브라우저로도 된다',
      edits: [{ file: DEVICES, from: 'if (!d || d.revokedAt || d.userId !== userId) return null;', to: 'if (!d || d.revokedAt) return null;' }],
      expect: [/다른 사람/],
    },
    {
      id: 'O20',
      name: '쉬는 시계가 없다(상한만 — 하루를 쉬어도 안 끝난다)',
      edits: [{ file: STORE, from: '  let end = Math.min(familyIdleFrom(f) + FAMILY_IDLE_MS, Date.parse(f.absoluteAt));', to: '  let end = Date.parse(f.absoluteAt);' }],
      expect: [/쉬면 끝 — 마지막 툴 호출/],
    },
    {
      id: 'O21',
      name: '상한이 없다(쓰는 동안 끝없이 · 옛 로그인도 옛 끝을 넘는다)',
      edits: [{ file: STORE, from: '  let end = Math.min(familyIdleFrom(f) + FAMILY_IDLE_MS, Date.parse(f.absoluteAt));', to: '  let end = familyIdleFrom(f) + FAMILY_IDLE_MS;' }],
      expect: [/상한 — 하루도 안 쉬어도/, /옛 로그인/],
    },
    {
      id: 'O22',
      name: '툴 호출이 쉬는 시계를 안 민다',
      edits: [{ file: STORE, from: 'f.lastCallAt ? Date.parse(f.lastCallAt) : -Infinity, ', to: '' }],
      expect: [/쉬면 끝 — 마지막 툴 호출/],
    },
    {
      id: 'O23',
      name: '[연장]이 쉬는 시계를 안 민다',
      edits: [{ file: STORE, from: ', f.extendedAt ? Date.parse(f.extendedAt) : -Infinity);', to: ');' }],
      expect: [/\[연장\] — 쉬는 시계를 지금으로/],
    },
    {
      id: 'O24',
      name: '상한 04:00 딱이면 다음 날로 민다(경계)',
      edits: [{ file: STORE, from: '  if (cap.getTime() < base.getTime()) cap =', to: '  if (cap.getTime() <= base.getTime()) cap =' }],
      expect: [/상한 = 로그인 \+ 13일 뒤/],
    },
    {
      id: 'O25',
      name: '상한을 04:00 에 안 맞춘다(로그인 + 13일 그 시각)',
      edits: [{ file: STORE, from: '  return cap.toISOString();\n}', to: '  return base.toISOString();\n}' }],
      expect: [/상한 = 로그인 \+ 13일 뒤/],
    },
    {
      id: 'O26',
      name: 'refresh 줄의 끝 = 받을 때의 쉬는 끝(일하는 중에 refresh 가 먼저 끝나 다시 로그인)',
      edits: [{ file: STORE, from: "kind: 'refresh', issuedAt: iso, expiresAt: f.absoluteAt },", to: "kind: 'refresh', issuedAt: iso, expiresAt: endsAt }," }],
      expect: [/refresh 가 옛 쉬는 끝에 먼저 끝나지 않는다/],
    },
    {
      id: 'O27',
      name: '상한에 닿아도 연장을 받는다(쓰고 ok)',
      edits: [{ file: STORE, from: "      if (familyAtCap(f)) return { ok: false as const, reason: 'at_cap' as const, family: f };\n", to: '' }],
      expect: [/\[연장\] — 쉬는 시계를 지금으로/, /옛 로그인/],
    },
    {
      id: 'O28',
      name: '끝난 로그인도 연장한다',
      edits: [{ file: STORE, from: "      if (!familyLive(f, now)) return { ok: false as const, reason: 'ended' as const, family: f };\n", to: '' }],
      expect: [/\[연장\] — 쉬는 시계를 지금으로/],
    },
    {
      id: 'O29',
      name: '끝낸 가족에도 툴 호출을 적는다',
      edits: [{ file: STORE, from: '.where(and(eq(oauthFamilies.id, id), isNull(oauthFamilies.endedAt), or(isNull(oauthFamilies.lastCallAt)', to: '.where(and(eq(oauthFamilies.id, id), or(isNull(oauthFamilies.lastCallAt)' }],
      expect: [/끝낸 가족엔 안 쓴다/],
    },
  ],
} satisfies MutationBundle;
