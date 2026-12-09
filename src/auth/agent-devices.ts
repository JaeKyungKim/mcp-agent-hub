// 2a-2 에이전트 ID ↔ 기기(S1 · drizzle/0040 agent_auth_seen · docs/DESIGN-auth-2a-2.md 8 절) — 기록 + 경고 거리(막지 않는다).
//
// 기기 키 = OAuth 클라이언트(client_id — 한 머신 한 사용자의 Claude Code 들이 같이 쓴다: 11-06 허브 PC 의 데스크톱 앱 세션 셋과
//   터미널 claude 가 같은 등록) · 기기 토큰 id · 스크립트 토큰은 그 가족의 클라이언트. 인증 없는 세션 · 운영 세션은 키가 없다(세지 않는다 · Q5).
//   ⚠️ 11-16 데스크톱 앱 Code 탭의 첫 로그인은 **따로 등록**됐다(kind app · claude:// 콜백 — 허브 PC 의 클라이언트 = CLI 꼴 · 다리 · app 셋) → 한 기기의 CLI 와
//   Code 탭이 같은 에이전트 ID 를 24시간 안에 쓰면 두 기기로 보인다(2a-3 PLAN ⑫ · 11-17 메인 ③ — 막지 않고 보고만 · 재는 칸 = test/auth-client/e2e-2a3.ts ⑫).
// 경고 거리 = 짝(에이전트, 기기 키)이 **깨어날 때**(처음 · 또는 24시간 넘게 안 보였다가) 같은 에이전트의 **다른** 기기 키가 24시간 안에
//   보였으면 그 기기들 — 같은 짝이 계속 보이는 동안은 다시 안 낸다(한 번 겹친 동안 한 번) · 같은 클라이언트의 새 가족(다시 로그인)은
//   같은 키라 깨어남이 아니다(11-06 17:03 → 18:37 교대 = 0).
// 쓰기는 짝마다 분에 한 번(메모리 거름 · 키 상한) — 깨어남은 줄이 없거나 24시간 넘게 낡았을 때뿐이라 거름이 깨어남을 가리지 않는다
//   (재기동으로 거름이 비면 첫 호출이 한 번 쓴다 — 줄이 새것이니 깨어남 아님).
// ⛔ 이 파일은 로그를 찍지 않는다 — 경고(auth_events · 로그 · 알림)는 부른 쪽(④ src/auth/agent-two-devices.ts — index.ts 의 세션 POST 길이 부른다).
import { and, eq, gte } from 'drizzle-orm';
import { db } from '../db';
import { agentAuthSeen } from '../db/schema';
import { normalizeIp } from '../util/client-ip';
import { TOUCH_EVERY_MS } from './last-used';

/** 겹침을 보는 창 — 이 안에 다른 기기가 보였으면 경고 거리(Q5) */
export const S1_WINDOW_MS = 24 * 60 * 60 * 1000;
/** 짝(에이전트 ID ↔ 기기)의 마지막 본 때도 마지막 사용과 같이 1분에 한 번(src/auth/last-used.ts) */
const WRITE_EVERY_MS = TOUCH_EVERY_MS;
const MAX_MEMO = 10_000;
const ID_MAX = 200;

export interface DeviceKey {
  kind: 'client' | 'device';
  ref: string;
}

export interface AgentSeen {
  agentId: string;
  key: DeviceKey;
  familyId?: string | null;
  ip?: string | null;
}

export interface OtherDevice {
  kind: string;
  ref: string;
  lastSeenAt: string;
  lastIp: string | null;
}

/** woke = 이 짝이 깨어났다(처음 · 24시간 넘게 쉬었다가) · others = 그때 24시간 안에 보인 같은 에이전트의 다른 기기(깨어나지 않았으면 빈 목록) */
export interface AgentSeenResult {
  woke: boolean;
  others: OtherDevice[];
}

const NOTHING: AgentSeenResult = { woke: false, others: [] };
/** 짝 → 마지막으로 쓴 때(ms) */
const memo = new Map<string, number>();

function remember(k: string, ms: number): void {
  if (memo.size >= MAX_MEMO) {
    for (const [key, t] of memo) if (ms - t >= WRITE_EVERY_MS) memo.delete(key);
    if (memo.size >= MAX_MEMO) memo.clear();
  }
  memo.set(k, ms);
}

/** 짝 하나를 본다 — 적고(분에 한 번) 깨어났으면 다른 기기를 돌려준다(한 immediate 트랜잭션) */
export function noteAgentDevice(s: AgentSeen, now = new Date()): AgentSeenResult {
  const agentId = s.agentId.trim();
  if (!agentId || agentId.length > ID_MAX || !s.key.ref) return NOTHING;
  const ms = now.getTime();
  const k = `${agentId}\u0000${s.key.kind}\u0000${s.key.ref}`;
  const last = memo.get(k);
  if (last !== undefined && ms - last >= 0 && ms - last < WRITE_EVERY_MS) return NOTHING;
  remember(k, ms);
  const iso = now.toISOString();
  const ip = s.ip ? normalizeIp(s.ip) : null;
  return db.transaction(
    (tx) => {
      const pair = and(eq(agentAuthSeen.agentId, agentId), eq(agentAuthSeen.keyKind, s.key.kind), eq(agentAuthSeen.keyRef, s.key.ref));
      const row = tx.select().from(agentAuthSeen).where(pair).get();
      const woke = !row || ms - Date.parse(row.lastSeenAt) >= S1_WINDOW_MS;
      if (row) {
        tx.update(agentAuthSeen)
          .set({ lastSeenAt: iso, lastIp: ip ?? row.lastIp, lastFamilyId: s.familyId ?? row.lastFamilyId })
          .where(pair)
          .run();
      } else {
        tx.insert(agentAuthSeen)
          .values({ agentId, keyKind: s.key.kind, keyRef: s.key.ref, lastFamilyId: s.familyId ?? null, firstSeenAt: iso, lastSeenAt: iso, lastIp: ip })
          .run();
      }
      if (!woke) return NOTHING;
      const since = new Date(ms - S1_WINDOW_MS).toISOString();
      const others = tx
        .select()
        .from(agentAuthSeen)
        .where(and(eq(agentAuthSeen.agentId, agentId), gte(agentAuthSeen.lastSeenAt, since)))
        .all()
        .filter((r) => !(r.keyKind === s.key.kind && r.keyRef === s.key.ref))
        .map((r) => ({ kind: r.keyKind, ref: r.keyRef, lastSeenAt: r.lastSeenAt, lastIp: r.lastIp }));
      return { woke, others };
    },
    { behavior: 'immediate' },
  );
}

/** 메모리 거름을 비운다 — 재기동과 같은 상태(시험이 시계를 되돌릴 때) */
export function forgetAgentDeviceMemo(): void {
  memo.clear();
}
