// 2a-2 코어(docs/DESIGN-auth-2a-2.md 4 · 5 · 6-1 · 8 절) — 1 번 커밋: 저장소(표 0040 · src/auth/oauth/script-tokens.ts · store.ts 셸 쓰기 수 ·
//   src/auth/agent-devices.ts · src/mcp/session-auth.ts · principal.ts 의 login).
// 지키는 것: 스크립트 토큰은 가족과 함께 끝(Q2) · 한 가족에 산 토큰 하나 · 끝 표시를 본다 · 끝난 가족에서는 못 받는다 · 마지막 사용은 분에 한 번 ·
//   표엔 해시만 · S1 = 다른 기기 24시간 창 · 자기 기기 빼기 · 같은 클라이언트의 새 가족은 깨어남 아님 · 거름은 짝 단위 · 셸 쓰기는 더한다 ·
//   기기 키 갈래 · 해석기가 세션 로그인을 준다 · 알림 열린 것 하나(부분 UNIQUE · '' 대상) · sessionAuthOf 를 읽는 곳은 해석기 하나.
// 다음 커밋들(툴 · 받는 주소 · /mcp 문 · 셸 경로 · S1 경고)이 칸을 더한다 · 돌리기 = npm run mutate -- auth-2a2-core
import type { MutationBundle } from './types';

const ST = 'src/auth/oauth/script-tokens.ts';
const STORE = 'src/auth/oauth/store.ts';
const S1 = 'src/auth/agent-devices.ts';
const SA = 'src/mcp/session-auth.ts';
const PR = 'src/auth/principal.ts';
const SQL = 'drizzle/0040_auth_2a2.sql';
const T = ['test/auth-2a2-store.test.ts'];
const P = ['test/principal.test.ts'];

export default {
  about: '2a-2 코어 — 스크립트 토큰(가족과 함께 끝 · 바꿔치기 · 끝 표시 · 분에 한 번 · 해시만) · S1(24시간 창 · 자기 빼기 · 깨어남 · 짝 거름) · 셸 수 · 기기 키 · 해석기 login · 알림 하나 · 읽는 곳 하나',
  tests: [...T, ...P],
  mutations: [
    {
      id: 'K1',
      name: '가족이 끝나도 스크립트 토큰이 통한다(검증이 가족을 안 본다)',
      edits: [{ file: ST, from: "  if (!familyLive(found.f, now)) return { ok: false, reason: 'family_ended', row: found.t };\n", to: '' }],
      tests: T,
      expect: [/가족이 끝나면 토큰도 끝/],
    },
    {
      id: 'K2',
      name: '새로 받아도 옛 토큰이 안 끝난다(한 가족에 여럿)',
      edits: [
        {
          file: ST,
          from: "      tx.update(scriptTokens).set({ endedAt: iso, endReason: 'replaced' }).where(and(eq(scriptTokens.familyId, family.id), isNull(scriptTokens.endedAt))).run();\n",
          to: '',
        },
      ],
      tests: T,
      expect: [/새로 받으면 옛것은 replaced/],
    },
    {
      id: 'K3',
      name: '끝 표시(ended_at — 바꿔치기 · 회수)를 안 본다',
      edits: [{ file: ST, from: "  if (found.t.endedAt) return { ok: false, reason: 'ended', row: found.t };\n", to: '' }],
      tests: T,
      expect: [/회수 → 끝/, /새로 받으면 옛것은 replaced/],
    },
    {
      id: 'K4',
      name: '끝난 가족에서도 토큰을 받는다',
      edits: [{ file: ST, from: "      if (!familyLive(family, now)) return { ok: false as const, reason: 'family_ended' as const };\n", to: '' }],
      tests: T,
      expect: [/끝난 가족에서는 못 받는다/],
    },
    {
      id: 'K5',
      name: '마지막 사용을 부를 때마다 쓴다(분에 한 번이 없다)',
      edits: [{ file: ST, from: 'lt(scriptTokens.lastUsedAt, before)', to: 'lt(scriptTokens.lastUsedAt, iso)' }],
      tests: T,
      expect: [/마지막 사용은 분에 한 번/],
    },
    {
      id: 'K6',
      name: '토큰 원문을 표에 둔다(해시 대신)',
      edits: [{ file: ST, from: '        hash: secretHash(token),\n', to: '        hash: token,\n' }],
      tests: T,
      expect: [/원문은 어느 새 표/],
    },
    {
      id: 'A1',
      name: 'S1 — 다른 기기를 24시간 창 없이 모두 센다',
      edits: [{ file: S1, from: 'and(eq(agentAuthSeen.agentId, agentId), gte(agentAuthSeen.lastSeenAt, since))', to: 'eq(agentAuthSeen.agentId, agentId)' }],
      tests: T,
      expect: [/24시간 넘게 안 보인 다른 기기/],
    },
    {
      id: 'A2',
      name: 'S1 — 자기 기기를 다른 기기로 센다',
      edits: [{ file: S1, from: '        .filter((r) => !(r.keyKind === s.key.kind && r.keyRef === s.key.ref))\n', to: '' }],
      tests: T,
      expect: [/처음 보는 짝/],
    },
    {
      id: 'A3',
      name: 'S1 — 늘 깨어남(같은 클라이언트의 새 가족 = 다시 로그인도 경고 거리)',
      edits: [{ file: S1, from: 'const woke = !row || ms - Date.parse(row.lastSeenAt) >= S1_WINDOW_MS;', to: 'const woke = true;' }],
      tests: T,
      expect: [/같은 클라이언트의 새 가족/],
    },
    {
      id: 'A4',
      name: 'S1 — 거름이 짝이 아니라 에이전트 단위(다른 기기의 깨어남을 가린다)',
      edits: [{ file: S1, from: 'const k = `${agentId}\\u0000${s.key.kind}\\u0000${s.key.ref}`;', to: 'const k = agentId;' }],
      tests: T,
      expect: [/거름이 다른 기기의 깨어남을 가리지 않는다/],
    },
    {
      id: 'D1',
      name: '셸 쓰기 수를 더하지 않고 1 로 덮는다',
      edits: [{ file: STORE, from: 'set: { requests: sql`${shellAuthDaily.requests} + 1` },', to: 'set: { requests: 1 },' }],
      tests: T,
      expect: [/더하고 다르면 따로/],
    },
    {
      id: 'L1',
      name: '기기 토큰 세션을 클라이언트 키로 센다',
      edits: [{ file: SA, from: "return { kind: 'device', ref: a.deviceTokenId };", to: "return { kind: 'client', ref: a.deviceTokenId };" }],
      tests: T,
      expect: [/기기 키/],
    },
    {
      id: 'L2',
      name: '해석기가 세션 로그인을 안 준다',
      edits: [{ file: PR, from: '    ...(login ? { login } : {}),\n', to: '' }],
      tests: T,
      expect: [/해석기가 그 세션의 로그인을 준다/],
    },
    {
      id: 'N1',
      name: '알림의 "열린 것 하나"(부분 UNIQUE 색인)가 없다',
      edits: [
        {
          file: SQL,
          from: 'CREATE UNIQUE INDEX IF NOT EXISTS `uq_hub_notices_open` ON `hub_notices` (`kind`, `target_kind`, `target_ref`) WHERE `resolved_at` IS NULL AND `acked_at` IS NULL;\n',
          to: '',
        },
      ],
      tests: T,
      expect: [/열린 것이 하나/],
    },
    {
      id: 'N2',
      name: "알림 대상이 NULL 이 될 수 있다(전체 알림이 여럿 열린다 — UNIQUE 는 NULL 끼리를 다르게 본다)",
      edits: [{ file: SQL, from: "`target_ref` text NOT NULL DEFAULT '',", to: '`target_ref` text,' }],
      tests: T,
      expect: [/열린 것이 하나/],
    },
    {
      id: 'G1',
      name: '해석기 밖에서 sessionAuthOf 를 부른다(판단 자리가 둘)',
      edits: [{ file: S1, from: 'export function forgetAgentDeviceMemo(): void {\n', to: 'export function forgetAgentDeviceMemo(): void {\n  // sessionAuthOf(sid) — 판단 자리를 늘리는 돌연변이\n' }],
      tests: P,
      expect: [/세션 로그인\(sessionAuthOf/],
    },
  ],
} satisfies MutationBundle;
