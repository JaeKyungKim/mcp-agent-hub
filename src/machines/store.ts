// 머신 잠금 — **서비스(쓰기·읽기)**. MCP 툴(src/tools/machines.ts)과 REST(src/api/routes/machines.ts)가 **이 모듈 하나**를
// 부른다 — 감싸기 스크립트는 REST 로, 에이전트는 MCP 로 같은 잠금을 다루므로 두 입구가 다른 답을 내면 안 된다
// (src/search/store.ts 선례). 판정(무엇이 맞나)은 rules.ts 순수 함수, 여기는 그 판정을 DB 에 적용한다.
// 설계: docs/DESIGN-machine-lock.md(리포트 #933) · 소유자 결정 D1~D10.
//
// 불변식:
//  • 상태가 바뀌는 쓰기는 전부 immediate 트랜잭션 하나 안에서 ① 만료·줄 시간 초과를 먼저 정리하고 ② 바꾸고 ③ 줄을 다시
//    판정한다(settle). 그래서 "판정이 필요한 순간"마다 시각을 다시 본다 — 1분 쓸기를 기다리지 않는다.
//  • 모든 전이는 machine_events 에 한 줄(append-only — DB 트리거). 사용 현황·규칙 변경 이력의 정본이다.
//  • 잠금은 세션이 아니라 **에이전트 ID** 에 묶인다 — 같은 ID 의 새 세션이 풀 수 있다(#6302 C7). 세션 신원 대조는 MCP 쪽에서.
//  • 깨움 신호는 이 프로세스 안에만 있다(DB 에 없다) — 허브가 재기동하면 대기만 끊기고 잠금은 그대로 남는다.
// ⚠️ 신원·지문 모두 자기신고다 — 협조 규약이지 막는 장치가 아니다(설계 §11 · 인증 일괄 작업 때 강화).
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { db } from '../db';
import { agents, machineClaims, machineEvents, machineMembers, machines } from '../db/schema';
import { localIso } from '../util/local-time';
import { MACHINES_SENDER, deliverSystem } from '../messaging/system';
import { bootAtMs, nowMs } from './clock';
import { parseTimeArg } from './history';
import { pruneSignals, signalAt, noteOpenStreams } from './signals';
import {
  AUTO_EXTEND_MIN_LEASE_MIN,
  BOOT_GRACE_MS,
  LOST_NOTICE_WINDOW_MS,
  autoCapMarginMin,
  autoExtendCap,
  capNoticeDue,
  checkExpected,
  checkFingerprint,
  checkLease,
  compatMatrix,
  decideAutoExtend,
  decideJoin,
  decideLostNotice,
  defaultRules,
  expectedEnd,
  grantable,
  grantableNow,
  heldEndsAt,
  heldExpired,
  isValidName,
  modesInUse,
  normalizeRules,
  positionOf,
  queueOrder,
  queueTimedOut,
  queueTimesOutAt,
  shortFingerprint,
  waitReasons,
  type ActiveClaim,
  type Rules,
  type WaitReason,
} from './rules';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';
import { inHubLang, tr } from '../i18n';

type MachineRow = typeof machines.$inferSelect;
type ClaimRow = typeof machineClaims.$inferSelect;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = Tx | typeof db;

/** 설명 칸 상한 — 무엇·봉인 md5 정도면 충분하다(본문을 싣는 자리가 아니다). */
export const NOTE_MAX = 500;
/** 규칙 변경 이유 상한. */
export const REASON_MAX = 500;

// ─── 시계 ─────────────────────────────
// 기동 시각 = 이 프로세스가 뜬 순간(유예 D8 의 바닥). 시험은 시각을 밀어 경계를 밟는다(setClockForTest).
// 생존 신호(signals.ts)와 같은 시계를 보도록 clock.ts 로 옮겼다 — 여기서 그대로 다시 내보낸다.
export { nowMs, bootAtMs, setClockForTest } from './clock';
const iso = (ms: number) => new Date(ms).toISOString();
const msOf = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

// ─── 거절 ─────────────────────────────

/** `status` = REST 가 쓸 HTTP 상태. MCP 는 error·message·extra 만 쓴다. */
export interface Refusal {
  ok: false;
  status: number;
  error: string;
  message: string;
  extra?: Record<string, unknown>;
}
const no = (
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>,
): Refusal => ({
  ok: false,
  status,
  error,
  message,
  ...(extra ? { extra } : {}),
});

// ─── 깨움 신호 (대기 주소 — 설계 §7) ─────────────────────────────
// 머신 하나에 무슨 일이 있으면 그 머신 이름의 채널을 울린다. 기다리는 쪽이 자기 잠금을 다시 읽어 비교한다.
// write_gen 감시와는 따로다 — 대상 표가 아니고, 깨울 대상이 잠금 하나다.
const bus = new EventEmitter();
bus.setMaxListeners(0);
export function onMachineChange(machineId: string, fn: () => void): () => void {
  bus.on(machineId, fn);
  return () => {
    bus.off(machineId, fn);
  };
}
function wake(ids: Iterable<string>): void {
  // 리스너마다 따로(리포트 #2211 머신-5 · 11-14) — 깨움은 커밋 **뒤**라 쓰기는 이미 끝났다. emit 이면 리스너 하나의 예외가 쓰기 함수 밖으로
  // 나가 커밋한 잡기 · 풀기가 실패로 보였고(REST 500 · MCP 오류 — 다시 하면 already · not_your_claim) 뒤 리스너(다른 대기 주소)는 안 깼다.
  // rawListeners = emit 이 부르는 것 그대로(once 감싸개 포함 · 복사본이라 도는 중에 off 해도 이번 차례는 그대로 — emit 과 같다).
  for (const id of new Set(ids)) {
    for (const fn of bus.rawListeners(id) as (() => void)[]) {
      try {
        fn();
      } catch (e) {
        log(EV.machines.wakeFailed, { machine: id, message: errorMessage(e) }, { err: e });
      }
    }
  }
}
/** 지금 기다리는 대기 주소 수(진단용). */
export const waiterCount = (): number =>
  bus.eventNames().reduce((n, e) => n + bus.listenerCount(e), 0);

// ─── 읽기 도우미 ─────────────────────────────

interface AgentInfo {
  id: string;
  workspaceId: string;
  status: string | null;
}
/** The machine locks an agent holds or waits for (held · queued) — read only (delete_agent asks before ending them). */
export function activeClaimsOf(agentId: string): Array<{ claimId: string; machine: string; status: string }> {
  return db
    .select({ claimId: machineClaims.id, machine: machines.name, status: machineClaims.status })
    .from(machineClaims)
    .innerJoin(machines, eq(machines.id, machineClaims.machineId))
    .where(and(eq(machineClaims.agentId, agentId), inArray(machineClaims.status, ['held', 'queued'])))
    .all();
}
/** 실재하고 지워지지 않은 에이전트. */
export function liveAgent(agentId: string): AgentInfo | undefined {
  const a = db
    .select({ id: agents.id, workspaceId: agents.workspaceId, status: agents.status })
    .from(agents)
    .where(eq(agents.id, agentId))
    .get();
  return a && a.status !== 'deleted' ? a : undefined;
}

export function machineByName(name: string, q: Q = db): MachineRow | undefined {
  return q.select().from(machines).where(eq(machines.name, name)).get();
}
const machineById = (id: string, q: Q = db) =>
  q.select().from(machines).where(eq(machines.id, id)).get();
const claimById = (id: string, q: Q = db) =>
  q.select().from(machineClaims).where(eq(machineClaims.id, id)).get();

const rulesOf = (m: MachineRow): Rules => ({
  modes: JSON.parse(m.modes) as string[],
  conflicts: JSON.parse(m.conflicts) as [string, string][],
});

const isMember = (q: Q, machineId: string, agentId: string) =>
  !!q
    .select({ a: machineMembers.agentId })
    .from(machineMembers)
    .where(and(eq(machineMembers.machineId, machineId), eq(machineMembers.agentId, agentId)))
    .get();

type ActiveRow = ClaimRow & { seq: number };
/** 쥐었거나 줄에 선 잠금 — 줄 순서(요청 시각 → 먼저 들어온 행). */
function activeClaims(q: Q, machineId: string): ActiveRow[] {
  return q
    .select({ ...getTableColumns(machineClaims), seq: sql<number>`${machineClaims}.rowid` })
    .from(machineClaims)
    .where(
      and(
        eq(machineClaims.machineId, machineId),
        inArray(machineClaims.status, ['held', 'queued']),
      ),
    )
    .orderBy(asc(machineClaims.requestedAt), sql`${machineClaims}.rowid`)
    .all();
}
const toActive = (c: ActiveRow): ActiveClaim => ({
  id: c.id,
  status: c.status as 'held' | 'queued',
  mode: c.mode,
  requestedAt: msOf(c.requestedAt),
  seq: c.seq,
});

// ─── 기록 ─────────────────────────────

/** 사람이 한 동작이면 주소·UA(REST — 대시보드 강제 해제 등). MCP 는 비운다. */
export interface Who {
  ip?: string;
  ua?: string;
}
interface EventIn {
  machineId: string;
  kind: string;
  /** 사건과 관련된 에이전트 — 잠금 사건은 그 잠금의 주인, 등록·규칙 변경은 한 에이전트. */
  agentId?: string | null;
  claimId?: string | null;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
}
function event(tx: Tx, e: EventIn, who: Who, at: string): void {
  tx.insert(machineEvents)
    .values({
      machineId: e.machineId,
      kind: e.kind,
      agentId: e.agentId ?? null,
      claimId: e.claimId ?? null,
      reason: e.reason ?? null,
      before: e.before === undefined ? null : JSON.stringify(e.before),
      after: e.after === undefined ? null : JSON.stringify(e.after),
      ip: who.ip ?? null,
      ua: who.ua ?? null,
      at,
    })
    .run();
}

function endClaim(tx: Tx, c: ClaimRow, status: string, reason: string, at: string): void {
  tx.update(machineClaims)
    .set({ status, endedAt: at, endReason: reason })
    .where(eq(machineClaims.id, c.id))
    .run();
}

// ─── 잠금마다 사건에서 읽는 것 (2단계 · 새 칸 없이) ─────────────────────────────

/** 어느 길로 잡았나 — MCP 툴(에이전트 세션) / REST(감싸기 스크립트). 자동 연장·줄 생존·M1·M4 는 MCP 잠금만. */
export type ClaimVia = 'mcp' | 'rest';
interface ClaimMeta {
  via: ClaimVia;
  /** 마지막 직접 연장(extend_claim)의 끝 — 자동 연장 상한을 그만큼 올린다(밝힌 뜻이 우선). */
  lastDirectEnd: number | null;
  /** 상한 알림(M5)을 보냈나 — `auto_extend_stopped` 사건(재기동 뒤에도 두 번 안 보낸다). */
  capNoticed: boolean;
}
/**
 * `requested` 사건의 `after.via`(2단계부터 적는다) — 없으면 주소 유무로(REST = ip 있음 · MCP = 없음 — 1단계 사건).
 * 직접 연장 끝 = `extended`(reason 이 auto 가 아닌 것)의 `after.expiresAt`.
 */
function claimMeta(q: Q, ids: readonly string[]): Map<string, ClaimMeta> {
  const out = new Map<string, ClaimMeta>();
  for (const id of ids) out.set(id, { via: 'mcp', lastDirectEnd: null, capNoticed: false });
  if (ids.length === 0) return out;
  const rows = q
    .select({
      claimId: machineEvents.claimId,
      kind: machineEvents.kind,
      reason: machineEvents.reason,
      after: machineEvents.after,
      ip: machineEvents.ip,
    })
    .from(machineEvents)
    .where(
      and(
        inArray(machineEvents.claimId, [...ids]),
        inArray(machineEvents.kind, ['requested', 'extended', 'auto_extend_stopped']),
      ),
    )
    .all();
  for (const r of rows) {
    const m = r.claimId ? out.get(r.claimId) : undefined;
    if (!m) continue;
    const after = parseJson(r.after) as { via?: unknown; expiresAt?: unknown } | null;
    if (r.kind === 'requested') {
      m.via = after?.via === 'rest' || after?.via === 'mcp' ? after.via : r.ip ? 'rest' : 'mcp';
    } else if (r.kind === 'extended' && r.reason !== 'auto') {
      const end = typeof after?.expiresAt === 'string' ? msOf(after.expiresAt) : NaN;
      if (Number.isFinite(end)) m.lastDirectEnd = Math.max(m.lastDirectEnd ?? end, end);
    } else if (r.kind === 'auto_extend_stopped') {
      m.capNoticed = true;
    }
  }
  return out;
}
const capOf = (c: ClaimRow, cm: ClaimMeta): number =>
  autoExtendCap(msOf(c.grantedAt), c.expectedMinutes, cm.lastDirectEnd);

// ─── 허브 알림 문안 (2단계 §4 · M1~M6) ─────────────────────────────
// 발신 = hub:machines(에이전트가 아니다 · src/messaging/system.ts). 할 일 줄이 필수다(답장을 받지 않는 창구 — E2).

type Notice = { title: string; body: string; todo: string };
const hhmm = (ms: number): string => localIso(iso(ms))?.slice(11, 16) ?? '?';
const leaseNote = (lease: number, cap: number) =>
  lease < AUTO_EXTEND_MIN_LEASE_MIN
    ? tr`임대 ${lease}분 — 2분 미만이라 허브가 늘리지 않습니다(extend_claim 으로 직접).`
    : tr`임대 ${lease}분 — 이 에이전트가 허브를 부르는 동안 허브가 늘립니다(상한 ${hhmm(cap)}).`;

const M1 = (m: MachineRow, c: ClaimRow, now: number, cap: number): Notice => ({
  title: tr`${m.name} 잠금이 잡혔습니다(${c.mode})`,
  body: tr`줄에서 기다리던 ${c.id} 가 ${hhmm(now)} 에 잡혔습니다. ${leaseNote(c.leaseMinutes, cap)}`,
  todo: tr`실행을 시작하세요. 끝나면 release_machine(claim_id="${c.id}") — 필요 없어졌으면 바로 푸세요.`,
});
const M2 = (m: MachineRow, c: ClaimRow, now: number, cause: string): Notice => ({
  title: tr`${m.name} 잠금이 만료됐습니다(${c.mode})`,
  body: tr`${c.id} 가 ${hhmm(now)} 에 끝났습니다 — ${cause}. 이제 다른 에이전트가 이 머신을 잡을 수 있습니다.`,
  todo: tr`아직 돌고 있는 실행이 있으면 멈추세요. 다시 쓰려면 claim_machine.`,
});
const M3 = (m: MachineRow, c: ClaimRow, now: number, reason: string | null): Notice =>
  c.status === 'held'
    ? {
        title: tr`${m.name} 잠금을 사용자가 강제로 풀었습니다(${c.mode})`,
        body: tr`${c.id} · ${hhmm(now)} · 이유: ${reason ?? tr`(적지 않음)`}`,
        todo: tr`실행을 멈추세요. 필요하면 다시 잡으세요(claim_machine).`,
      }
    : {
        title: tr`${m.name} 줄에서 사용자가 요청을 뺐습니다(${c.mode})`,
        body: tr`${c.id} · ${hhmm(now)} · 이유: ${reason ?? tr`(적지 않음)`}`,
        todo: tr`필요하면 다시 줄을 서세요(claim_machine).`,
      };
const M4 = (m: MachineRow, c: ClaimRow, now: number): Notice => ({
  title: tr`${m.name} 줄에서 빠졌습니다(${c.mode})`,
  body: tr`${c.id} 가 ${hhmm(now)} 에 줄에서 빠졌습니다 — 10분 동안 이 에이전트의 허브 호출도 대기 주소 호출도 없었습니다.`,
  todo: tr`다시 쓰려면 claim_machine.`,
});
const M5 = (
  m: MachineRow,
  c: ClaimRow,
  endsAt: number,
  cap: number,
  cm: ClaimMeta,
  now: number,
): Notice => {
  const margin = autoCapMarginMin(c.expectedMinutes);
  const basis =
    cm.lastDirectEnd !== null && cm.lastDirectEnd >= cap
      ? tr`마지막 직접 연장 끝 ${hhmm(cm.lastDirectEnd)}`
      : margin === null
        ? tr`잡힌 ${hhmm(msOf(c.grantedAt))} + 60분(예상을 밝히지 않음)`
        : tr`잡힌 ${hhmm(msOf(c.grantedAt))} + 예상 ${c.expectedMinutes}분 + 여유 ${margin}분`;
  const left = Math.max(0, Math.round((endsAt - now) / 60_000));
  return {
    title: tr`${m.name} 잠금이 곧 끝납니다 — 자동 연장 상한(${c.mode})`,
    body: tr`${c.id} 는 ${hhmm(endsAt)} 에 끝납니다(약 ${left}분 뒤) — 허브는 자동 연장 상한(${basis})까지만 늘립니다.`,
    todo: tr`계속 쓰면 extend_claim(claim_id="${c.id}", minutes=…) · 끝났으면 release_machine(claim_id="${c.id}").`,
  };
};

/** 만료 까닭(M2 본문) — 판정에 쓴 것과 같은 입력으로 다시 말한다. */
function expiryCause(c: ClaimRow, cm: ClaimMeta, now: number): string {
  if (cm.via === 'rest')
    return tr`감싸기 스크립트의 연장이 끊겼습니다(스크립트가 죽었거나 허브에 닿지 못했습니다)`;
  const lease = c.leaseMinutes * 60_000;
  const sig = signalAt(c.agentId);
  if (sig === undefined || now - sig > lease)
    // 신호 = 이 ID 의 툴 호출 + 이 ID 를 아는 세션의 열린 스트림(signals.ts) — 셸에 묶여 툴을 안 불러도 창의 스트림이 이 ID 를 알면 산다
    return tr`이 에이전트의 허브 호출이 임대(${c.leaseMinutes}분) 동안 없었습니다(이 ID 를 아는 세션의 열린 스트림도 없었습니다 — 창이 끝났거나, 허브가 다시 뜬 뒤 또는 다시 붙을 때 툴이 간 세션과 스트림을 쥔 세션이 갈려 창의 스트림이 이 ID 를 모를 수 있습니다)`;
  if (c.leaseMinutes < AUTO_EXTEND_MIN_LEASE_MIN)
    return tr`임대(${c.leaseMinutes}분)가 끝났습니다 — 2분 미만 임대는 허브가 늘리지 않습니다`;
  return tr`자동 연장 상한(${hhmm(capOf(c, cm))})에 닿았습니다`;
}

// ─── 정리 + 줄 판정 (settle) ─────────────────────────────

export interface SettleCount {
  expired: number;
  timedOut: number;
  granted: number;
  /** 자동 연장(2단계 · MCP 잠금만). */
  extended: number;
  /** 보낸 허브 알림(M1~M5 — M6 은 쓸기가 따로 센다). */
  notices: number;
}
/**
 * 한 머신을 지금 시각으로 정리한다 — ⓪ 신호가 이어지는 MCP 쥔 잠금 자동 연장(2단계 §2) ① 기한이 지난 쥔 잠금 → expired
 * ② 소식이 끊긴 줄 → yielded(queue_timeout · MCP 줄은 생존 신호도 본다 — §3) ③ 엄격한 선착순으로 줄 앞쪽을 잡아 준다.
 * 상태가 바뀐 쪽에는 허브 알림을 **같은 트랜잭션에서** 보낸다(M1·M2·M4·M5). 트랜잭션 안에서만 부른다.
 * ⓪ 을 ① 앞에 두는 이유: 신호가 살아 있는 잠금을 남의 쓰기가 일으킨 판정이 먼저 만료시키지 않게(어느 쓰기가 판정해도 같은 답).
 * @param skipAuto 부르는 쪽이 곧 바꿀 잠금(직접 연장·풀기) — 그 직전에 자동 연장 기록을 남기지 않는다.
 */
function settle(
  tx: Tx,
  m: MachineRow,
  now: number,
  touched: Set<string>,
  who: Who = {},
  skipAuto?: string,
): SettleCount {
  const boot = bootAtMs();
  const at = iso(now);
  const n: SettleCount = { expired: 0, timedOut: 0, granted: 0, extended: 0, notices: 0 };
  // 알림 글은 허브 언어로(에이전트에게 저장되는 글 — 이 쓸기를 REST 요청이 불렀어도 그 사람의 언어가 아니다 · src/i18n)
  const notify = (to: string, build: () => Notice) => {
    if (deliverSystem(tx, { sender: MACHINES_SENDER, to, ...inHubLang(build) }, at) !== null) n.notices++;
  };
  const act0 = activeClaims(tx, m.id);
  const meta = claimMeta(
    tx,
    act0.map((c) => c.id),
  );
  for (const c of act0) {
    const cm = meta.get(c.id)!;
    if (c.status === 'held') {
      if (cm.via === 'mcp' && c.id !== skipAuto) {
        const cap = capOf(c, cm);
        const d = decideAutoExtend(
          { expiresAt: msOf(c.expiresAt), leaseMinutes: c.leaseMinutes, cap },
          signalAt(c.agentId),
          now,
        );
        if (d.extend) {
          const exp = iso(d.expiresAt);
          const ee = iso(expectedEnd(msOf(c.grantedAt), d.expiresAt, c.expectedMinutes));
          // status = held 조건으로만 — 같은 순간의 풀기와 겹쳐도 되살리지 않는다.
          tx.update(machineClaims)
            .set({ expiresAt: exp, expectedEndAt: ee })
            .where(and(eq(machineClaims.id, c.id), eq(machineClaims.status, 'held')))
            .run();
          c.expiresAt = exp;
          c.expectedEndAt = ee;
          event(
            tx,
            {
              machineId: m.id,
              kind: 'extended',
              agentId: c.agentId,
              claimId: c.id,
              reason: 'auto',
              after: { expiresAt: exp },
            },
            {},
            at,
          );
          n.extended++;
        }
        // M5 — 허브가 더 늘리지 않는 끝이 10분 안으로 들어왔을 때 한 번(rules.ts capNoticeDue). "상한에 닿는 연장"의 순간이
        // 아니다 — 임대를 길게 밝힌 잠금은 그 연장이 끝나기 1~2시간 전이라(10-13 라이브 #6876·#6891) 정작 이어야 할 때 알림이 없었다.
        // 이번 판정에서 만료될 잠금에는 보내지 않는다(M2 가 간다).
        const exp = msOf(c.expiresAt);
        if (
          !cm.capNoticed &&
          !heldExpired(exp, now, boot) &&
          capNoticeDue({ expiresAt: exp, leaseMinutes: c.leaseMinutes, cap }, now)
        ) {
          event(
            tx,
            {
              machineId: m.id,
              kind: 'auto_extend_stopped',
              agentId: c.agentId,
              claimId: c.id,
              after: { cap: iso(cap) },
            },
            {},
            at,
          );
          cm.capNoticed = true;
          notify(c.agentId, () => M5(m, c, exp, cap, cm, now));
        }
      }
      if (heldExpired(msOf(c.expiresAt), now, boot)) {
        endClaim(tx, c, 'expired', 'expired', at);
        event(tx, { machineId: m.id, kind: 'expired', agentId: c.agentId, claimId: c.id }, {}, at);
        n.expired++;
        notify(c.agentId, () => M2(m, c, now, expiryCause(c, cm, now)));
      }
    } else if (c.status === 'queued') {
      const sig = cm.via === 'mcp' ? signalAt(c.agentId) : undefined;
      if (queueTimedOut(msOf(c.lastSeenAt), now, boot, sig)) {
        endClaim(tx, c, 'yielded', 'queue_timeout', at);
        event(
          tx,
          { machineId: m.id, kind: 'queue_timeout', agentId: c.agentId, claimId: c.id },
          {},
          at,
        );
        n.timedOut++;
        if (cm.via === 'mcp') notify(c.agentId, () => M4(m, c, now));
      }
    }
  }
  const active = activeClaims(tx, m.id);
  const byId = new Map(active.map((c) => [c.id, c]));
  for (const g of grantable(active.map(toActive), rulesOf(m).conflicts)) {
    const c = byId.get(g.id)!;
    const leaseEnd = now + c.leaseMinutes * 60_000;
    tx.update(machineClaims)
      .set({
        status: 'held',
        grantedAt: at,
        expiresAt: iso(leaseEnd),
        expectedEndAt: iso(expectedEnd(now, leaseEnd, c.expectedMinutes)),
      })
      .where(and(eq(machineClaims.id, c.id), eq(machineClaims.status, 'queued')))
      .run();
    event(tx, { machineId: m.id, kind: 'granted', agentId: c.agentId, claimId: c.id }, who, at);
    n.granted++;
    // 넘겨줌(M1) — 줄에서 **기다린** 요청만(같은 판정에서 요청·잡힘이면 잡기 응답이 곧 알림이다) · MCP 잠금만
    // (스크립트는 대기 주소로 바로 안다 — 알림을 보내면 그 세션의 수신함 확인 루프만 헛되이 깨운다).
    const cm = meta.get(c.id);
    if (msOf(c.requestedAt) < now && cm?.via === 'mcp')
      notify(c.agentId, () => M1(m, c, now, autoExtendCap(now, c.expectedMinutes, cm.lastDirectEnd)));
  }
  if (n.expired + n.timedOut + n.granted > 0) touched.add(m.id);
  return n;
}

/** 트랜잭션 + 끝난 뒤 깨움. 깨움은 **커밋 뒤에** 울린다(기다리는 쪽이 다시 읽을 때 바뀐 값이 보이게). */
function write<T>(fn: (tx: Tx, touched: Set<string>) => T): T {
  const touched = new Set<string>();
  const out = db.transaction((tx) => fn(tx, touched), { behavior: 'immediate' });
  wake(touched);
  return out;
}

// ─── 보기 ─────────────────────────────

export interface HolderView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  grantedAt: string | null;
  expiresAt: string | null;
  expiresAtLocal: string | null;
  expectedEndAt: string | null;
  expectedEndAtLocal: string | null;
  /** 임대(분) — 마지막으로 잡거나 연장할 때 정한 길이. */
  leaseMinutes: number;
  /** 밝힌 예상(분) — 없으면 null. ⚠️ expectedEndAt 에서 거꾸로 셈하지 마라: 그건 임대 끝과 예상 끝 중 **늦은 쪽**이다. */
  expectedMinutes: number | null;
}
export interface ClaimView extends HolderView {
  machine: string;
  status: string;
  /** 줄 순번(1부터) — 쥐었거나 끝났으면 0. */
  position: number;
  queueLength: number;
  requestedAt: string;
  endedAt: string | null;
  endReason: string | null;
  holders: HolderView[];
  /** 어느 길로 잡았나(2단계) — mcp = 허브가 신호로 늘린다 · rest = 감싸기 스크립트가 스스로 늘린다. */
  via: ClaimVia;
  /**
   * 허브가 자동으로 늘리는 끝(상한) — MCP 로 잡혀 쥔 잠금만(그 밖엔 null). 이 에이전트가 허브를 부르는 동안 이 시각까지 늘고,
   * 그 뒤엔 extend_claim 으로 직접 늘려야 한다(닿으면 허브 알림이 온다).
   */
  autoExtendUntil: string | null;
  autoExtendUntilLocal: string | null;
}

const holderView = (c: ClaimRow): HolderView => ({
  claimId: c.id,
  agentId: c.agentId,
  workspace: c.workspaceId,
  mode: c.mode,
  note: c.note,
  grantedAt: c.grantedAt,
  expiresAt: c.expiresAt,
  expiresAtLocal: localIso(c.expiresAt),
  expectedEndAt: c.expectedEndAt,
  expectedEndAtLocal: localIso(c.expectedEndAt),
  leaseMinutes: c.leaseMinutes,
  expectedMinutes: c.expectedMinutes,
});

function claimView(q: Q, m: MachineRow, c: ClaimRow): ClaimView {
  const active = activeClaims(q, m.id);
  const act = active.map(toActive);
  const cm = claimMeta(q, [c.id]).get(c.id)!;
  const until =
    cm.via === 'mcp' && c.status === 'held' && c.leaseMinutes >= AUTO_EXTEND_MIN_LEASE_MIN
      ? iso(capOf(c, cm))
      : null;
  return {
    ...holderView(c),
    machine: m.name,
    status: c.status,
    position: c.status === 'queued' ? positionOf(act, c.id) : 0,
    queueLength: queueOrder(act).length,
    requestedAt: c.requestedAt,
    endedAt: c.endedAt,
    endReason: c.endReason,
    holders: active.filter((x) => x.status === 'held').map(holderView),
    via: cm.via,
    autoExtendUntil: until,
    autoExtendUntilLocal: localIso(until),
  };
}

/**
 * 머신 요약(목록 · 상세 · join · 규칙 변경 응답)의 쥔 잠금 — HolderView + **서버가 판정한 끝**(리포트 #2211 중-3 · 11-13).
 * 화면은 남은 시간 · 기한 지남을 이 값으로만 낸다 — 옛 화면은 expiresAt 만 보고 기동 · 깨어남 유예를 몰라 빨간 "기한 지남"을 그렸다.
 * 잡기 · 연장 · 풀기 · 대기 응답(ClaimView)은 그대로 HolderView 다.
 */
export interface HeldView extends HolderView {
  /** 이 시각이 지나면 만료 — rules.ts heldEndsAt = max(expiresAt, 기동 · 깨어남 + 유예). */
  effectiveExpiresAt: string | null;
  effectiveExpiresAtLocal: string | null;
}

export interface MachineSummary {
  name: string;
  fingerprintShort: string;
  modes: string[];
  conflicts: [string, string][];
  rulesVersion: number;
  members: number;
  online: number;
  holders: HeldView[];
  queueLength: number;
  createdBy: string;
  createdAt: string;
}

/** 쥔 잠금 + 판정한 끝 — `boot` = 판정과 같은 바닥(clock.ts bootAtMs · 깨어남 포함). */
function heldView(c: ClaimRow, boot: number): HeldView {
  const exp = msOf(c.expiresAt);
  const end = Number.isFinite(exp) ? iso(heldEndsAt(exp, boot)) : null;
  return { ...holderView(c), effectiveExpiresAt: end, effectiveExpiresAtLocal: localIso(end) };
}

interface MemberView {
  agentId: string;
  workspace: string;
  online: boolean;
  joinedAt: string;
  /** 이 머신에서 마지막으로 잡힌 시각(줄에 섰다 못 잡은 것은 안 센다) — 없으면 null. */
  lastClaimAt: string | null;
  lastClaimAtLocal: string | null;
}
function membersOf(q: Q, machineId: string): MemberView[] {
  const last = new Map(
    q
      .select({
        agentId: machineClaims.agentId,
        at: sql<string | null>`max(${machineClaims.grantedAt})`,
      })
      .from(machineClaims)
      .where(eq(machineClaims.machineId, machineId))
      .groupBy(machineClaims.agentId)
      .all()
      .map((r) => [r.agentId, r.at]),
  );
  return q
    .select({
      agentId: machineMembers.agentId,
      joinedAt: machineMembers.joinedAt,
      workspace: agents.workspaceId,
      status: agents.status,
    })
    .from(machineMembers)
    .innerJoin(agents, eq(agents.id, machineMembers.agentId))
    .where(eq(machineMembers.machineId, machineId))
    .orderBy(asc(machineMembers.joinedAt))
    .all()
    .filter((r) => r.status !== 'deleted') // 삭제된 에이전트는 조회에서 자동으로 빠진다(설계 §3.1)
    .map((r) => ({
      agentId: r.agentId,
      workspace: r.workspace,
      online: r.status === 'online',
      joinedAt: r.joinedAt,
      lastClaimAt: last.get(r.agentId) ?? null,
      lastClaimAtLocal: localIso(last.get(r.agentId) ?? null),
    }));
}

/** `members` = 이미 구한 membersOf(상세가 memberList 로도 쓴다 — 두 번 묻지 않게 · 리포트 #2211 머신 잠금 하). */
function summaryOf(
  q: Q,
  m: MachineRow,
  members: MemberView[] = membersOf(q, m.id),
): MachineSummary {
  const r = rulesOf(m);
  const active = activeClaims(q, m.id);
  const boot = bootAtMs();
  return {
    name: m.name,
    fingerprintShort: shortFingerprint(m.fingerprint),
    modes: r.modes,
    conflicts: r.conflicts,
    rulesVersion: m.rulesVersion,
    members: members.length,
    online: members.filter((x) => x.online).length,
    holders: active.filter((c) => c.status === 'held').map((c) => heldView(c, boot)),
    queueLength: active.filter((c) => c.status === 'queued').length,
    createdBy: m.createdBy,
    createdAt: m.createdAt,
  };
}

// ─── 동작: 등록 · 탈퇴 (설계 §4.3 · D3·D4) ─────────────────────────────

export type JoinResult =
  | { ok: true; created: boolean; already: boolean; machine: MachineSummary }
  | Refusal;

export function joinMachine(
  input: { agentId: string; fingerprint: unknown; name?: string },
  who: Who = {},
): JoinResult {
  if (!liveAgent(input.agentId))
    return no(
      404,
      'agent_not_found',
      tr`${input.agentId} 는 등록된 에이전트가 아닙니다(register_agent 가 준 ID 를 쓰세요).`,
    );
  const fc = checkFingerprint(input.fingerprint);
  if (!fc.ok) {
    return no(
      400,
      'machine_fingerprint_invalid',
      fc.reason === 'empty_source'
        ? tr`이 지문은 **빈 값의 해시**입니다 — 머신 ID 를 못 읽은 채 해시한 것입니다(샌드박스·컨테이너일 수 있음). 그대로 등록하면 서로 다른 기계가 한 머신으로 묶입니다. 허브의 machine-id.sh 로 다시 계산하세요.`
        : tr`fingerprint 는 64자 16진 소문자입니다 — 허브의 machine-id.sh 가 내는 값을 그대로 넣으세요.`,
      { reason: fc.reason },
    );
  }
  const fingerprint = input.fingerprint as string;
  if (input.name !== undefined && !isValidName(input.name))
    return no(
      400,
      'invalid_machine_name',
      tr`머신 이름은 소문자 a-z 0-9 - _ 1~32자입니다(예: mac · ubuntu-rig).`,
    );
  return write((tx, touched) => {
    const now = nowMs();
    const at = iso(now);
    const byFp = tx.select().from(machines).where(eq(machines.fingerprint, fingerprint)).get();
    const byName = input.name ? machineByName(input.name, tx) : undefined;
    const d = decideJoin(
      byFp ? { id: byFp.id, name: byFp.name } : undefined,
      byName?.fingerprint,
      input.name,
    );
    if (d.kind === 'name_mismatch')
      return no(
        409,
        'machine_name_mismatch',
        tr`이 컴퓨터(지문)는 이미 "${d.existingName}" 로 등록돼 있습니다 — 같은 컴퓨터면 name 을 "${d.existingName}" 로 하거나 생략하세요. 다른 컴퓨터인데 이 답이 나오면 **복제한 VM·디스크 이미지라 머신 ID 가 같을 수 있습니다**(그 기계의 머신 ID 를 새로 만들어야 합니다).`,
        { existingName: d.existingName },
      );
    if (d.kind === 'name_taken')
      return no(
        409,
        'machine_name_taken',
        tr`"${input.name}" 은 다른 컴퓨터(지문이 다름)가 쓰는 이름입니다 — 다른 이름을 고르세요.`,
      );
    if (d.kind === 'name_required')
      return no(
        400,
        'machine_name_required',
        tr`처음 등록하는 컴퓨터입니다 — name 을 주세요(소문자 a-z 0-9 - _ 1~32자 · 예: mac).`,
      );
    let m: MachineRow;
    let created = false;
    if (d.kind === 'create') {
      const r = defaultRules();
      tx.insert(machines)
        .values({
          id: 'm_' + randomBytes(8).toString('hex'),
          name: input.name!,
          fingerprint,
          modes: JSON.stringify(r.modes),
          conflicts: JSON.stringify(r.conflicts),
          rulesVersion: 1,
          createdBy: input.agentId,
          createdAt: at,
        })
        .run();
      m = machineByName(input.name!, tx)!;
      created = true;
      event(tx, { machineId: m.id, kind: 'created', agentId: input.agentId, after: r }, who, at);
    } else {
      m = machineById(d.machineId, tx)!;
    }
    const already = isMember(tx, m.id, input.agentId);
    if (!already) {
      tx.insert(machineMembers)
        .values({ machineId: m.id, agentId: input.agentId, joinedAt: at })
        .run();
      event(tx, { machineId: m.id, kind: 'joined', agentId: input.agentId }, who, at);
      touched.add(m.id);
    }
    return { ok: true as const, created, already, machine: summaryOf(tx, m) };
  });
}

export type LeaveResult = { ok: true; machine: string } | Refusal;

export function leaveMachine(
  input: { agentId: string; machine: string },
  who: Who = {},
): LeaveResult {
  const m = machineByName(input.machine);
  if (!m)
    return no(
      404,
      'machine_not_found',
      tr`머신 ${input.machine} 이 없습니다(get_machines 로 이름을 확인하세요).`,
    );
  return write((tx, touched) => {
    if (!isMember(tx, m.id, input.agentId))
      return no(404, 'not_member', tr`${input.agentId} 는 ${m.name} 에 등록돼 있지 않습니다.`);
    settle(tx, m, nowMs(), touched);
    const mine = activeClaims(tx, m.id).filter((c) => c.agentId === input.agentId);
    if (mine.length)
      return no(
        409,
        'has_active_claim',
        tr`${m.name} 에 쥐었거나 줄에 선 잠금이 있습니다 — 먼저 release_machine 으로 푸세요.`,
        { claims: mine.map((c) => ({ claimId: c.id, status: c.status })) },
      );
    const at = iso(nowMs());
    tx.delete(machineMembers)
      .where(and(eq(machineMembers.machineId, m.id), eq(machineMembers.agentId, input.agentId)))
      .run();
    event(tx, { machineId: m.id, kind: 'left', agentId: input.agentId }, who, at);
    touched.add(m.id);
    return { ok: true as const, machine: m.name };
  });
}

// ─── 동작: 조회 (D1) ─────────────────────────────

export function listMachines(): MachineSummary[] {
  return db
    .select()
    .from(machines)
    .orderBy(asc(machines.name))
    .all()
    .map((m) => summaryOf(db, m));
}

export interface EventView {
  id: number;
  kind: string;
  agentId: string | null;
  claimId: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  ua: string | null;
  at: string;
  atLocal: string | null;
}
const parseJson = (s: string | null) => (s === null ? null : (JSON.parse(s) as unknown));
const eventView = (e: typeof machineEvents.$inferSelect): EventView => ({
  id: e.id,
  kind: e.kind,
  agentId: e.agentId,
  claimId: e.claimId,
  reason: e.reason,
  before: parseJson(e.before),
  after: parseJson(e.after),
  ip: e.ip,
  ua: e.ua,
  at: e.at,
  atLocal: localIso(e.at),
});

export interface QueueView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  position: number;
  requestedAt: string;
  lastSeenAt: string;
  /**
   * 이 시각이 지나도록 소식이 없으면 줄에서 빠진다 — rules.ts queueTimesOutAt = max(lastSeenAt, MCP 로 선 줄이면 생존 신호,
   * 기동 · 깨어남) + 10분(리포트 #2211 중-3 — 옛 화면은 lastSeenAt 5분으로 다시 판정했다 · 신호 · 유예를 몰랐다).
   */
  timesOutAt: string | null;
  expectedMinutes: number | null;
  /** 왜 기다리나 — rules.ts 의 waitReasons(grantable 과 같은 규칙). */
  waitReason: WaitReason;
}
export interface EndedView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  status: string;
  endReason: string | null;
  grantedAt: string | null;
  expiresAt: string | null;
  endedAt: string | null;
  endedAtLocal: string | null;
}
export interface MachineDetail extends MachineSummary {
  memberList: MemberView[];
  queue: QueueView[];
  recentEnded: EndedView[];
  rulesHistory: EventView[];
  events: EventView[];
  /** 모드 × 모드 같이 돌 수 있나 — `modes` 순서 그대로(rules.ts compatMatrix). */
  compatMatrix: boolean[][];
  /** 지금 잡으면 **바로** 잡히는 모드 — 줄이 막혀 있으면 빈 배열(엄격한 선착순 · rules.ts grantableNow). */
  grantableNow: string[];
  /** 오늘(허브 현지 자정부터) 잡힌 잠금 수 — 지금 쥔 것 포함 · 줄에서 못 잡은 것은 안 센다. */
  todayClaims: number;
  /** 그 "오늘"의 시작 — 허브 현지 자정(오프셋 포함). */
  todaySince: string;
}

/** 상세의 규칙 이력에 싣는 사건 — 머신을 만든 때의 규칙 + 바꾼 때마다. */
const RULE_EVENT_KINDS = ['created', 'rules_changed'] as const;

/** 허브 프로세스 현지 자정(그 순간 기준) — 엔트리 접기와 같은 "하루". */
function localMidnight(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function machineDetail(name: string): MachineDetail | undefined {
  const m = machineByName(name);
  if (!m) return undefined;
  const active = activeClaims(db, m.id);
  const act = active.map(toActive);
  const rules = rulesOf(m);
  const reasons = waitReasons(act, rules.conflicts);
  const since = localMidnight(nowMs());
  const todayClaims =
    db
      .select({ n: sql<number>`count(*)` })
      .from(machineClaims)
      .where(
        and(eq(machineClaims.machineId, m.id), sql`${machineClaims.grantedAt} >= ${iso(since)}`),
      )
      .get()?.n ?? 0;
  // 줄 시간 초과 시각 — 판정(settle)과 같은 입력: 생존 신호는 MCP 로 선 줄만(claimMeta via · signals.ts) · 바닥 = 기동 · 깨어남
  const order = queueOrder(act);
  const meta = claimMeta(
    db,
    order.map((q) => q.id),
  );
  const boot = bootAtMs();
  const queue = order.map((q, i) => {
    const c = active.find((x) => x.id === q.id)!;
    const sig = meta.get(c.id)?.via === 'mcp' ? signalAt(c.agentId) : undefined;
    const seen = msOf(c.lastSeenAt);
    return {
      claimId: c.id,
      agentId: c.agentId,
      workspace: c.workspaceId,
      mode: c.mode,
      note: c.note,
      position: i + 1,
      requestedAt: c.requestedAt,
      lastSeenAt: c.lastSeenAt,
      timesOutAt: Number.isFinite(seen) ? iso(queueTimesOutAt(seen, boot, sig)) : null,
      expectedMinutes: c.expectedMinutes,
      waitReason: reasons.get(c.id) ?? { kind: 'ready' },
    };
  });
  // 끝난 잠금 20 — (machine_id, ended_at DESC, status) 색인(drizzle/0043)을 앞에서부터 걸어 20 건에서 멈춘다(옛 = 그 머신의 끝난
  // 잠금 전부를 임시 B-tree 로 정렬). 동률(같은 판정에서 함께 끝나 ended_at 이 같다)은 status · rowid 오름 — 옛 계획((machine_id,
  // status) 를 IN 순서로 걷고 안정 정렬)이 내던 순서 그대로를 밝혀 둔다(계획이 바뀌어도 같은 순서 · test/targets-machine-indexes).
  const recentEnded = db
    .select()
    .from(machineClaims)
    .where(
      and(
        eq(machineClaims.machineId, m.id),
        inArray(machineClaims.status, ['released', 'yielded', 'expired', 'forced']),
      ),
    )
    .orderBy(desc(machineClaims.endedAt), asc(machineClaims.status), sql`${machineClaims}.rowid`)
    .limit(20)
    .all()
    .map((c) => ({
      claimId: c.id,
      agentId: c.agentId,
      workspace: c.workspaceId,
      mode: c.mode,
      note: c.note,
      status: c.status,
      endReason: c.endReason,
      grantedAt: c.grantedAt,
      expiresAt: c.expiresAt,
      endedAt: c.endedAt,
      endedAtLocal: localIso(c.endedAt),
    }));
  const events = db
    .select()
    .from(machineEvents)
    .where(eq(machineEvents.machineId, m.id))
    .orderBy(desc(machineEvents.id))
    .limit(50)
    .all()
    .map(eventView);
  // 규칙 이력 — kind 마다 (machine_id, kind, id) 색인(drizzle/0043) 끝에서 20 건씩 읽고 합쳐 id 내림 20 건(옛 `kind IN (…)` 한
  // 문장과 같은 줄 · 같은 순서 — id 는 유일). ⚠️ 한 문장으로 두면 SQLite 는 정렬을 피하려고 (machine_id, id) 를 거꾸로 걸으며 kind 를
  // 거르는 쪽을 고르는데, 맞는 줄이 2라 LIMIT 20 이 안 차 그 머신의 사건을 끝까지 걸었다(사건 23,887 사본 6.5 → 0.02ms).
  const rulesHistory = RULE_EVENT_KINDS.flatMap((kind) =>
    db
      .select()
      .from(machineEvents)
      .where(and(eq(machineEvents.machineId, m.id), eq(machineEvents.kind, kind)))
      .orderBy(desc(machineEvents.id))
      .limit(20)
      .all(),
  )
    .sort((a, b) => b.id - a.id)
    .slice(0, 20)
    .map(eventView);
  const memberList = membersOf(db, m.id);
  return {
    ...summaryOf(db, m, memberList),
    memberList,
    queue,
    recentEnded,
    rulesHistory,
    events,
    compatMatrix: compatMatrix(rules.modes, rules.conflicts),
    grantableNow: grantableNow(act, rules.modes, rules.conflicts),
    todayClaims,
    todaySince: localIso(iso(since)) ?? iso(since),
  };
}

// ─── 조회: 기간 이력 (2026-10-14 · anchor #7199 관찰 1 · src/machines/history.ts) ─────────────────────────────

/** 기간 안에 요청된 잠금 한 건 — 대조에 필요한 칸만(상세의 EndedView 보다 넓고 HolderView 보다 좁다). */
export interface HistoryClaim {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  status: string;
  endReason: string | null;
  via: ClaimVia;
  leaseMinutes: number;
  expectedMinutes: number | null;
  requestedAt: string;
  requestedAtLocal: string | null;
  grantedAt: string | null;
  grantedAtLocal: string | null;
  endedAt: string | null;
  endedAtLocal: string | null;
  /** 쥔 시간(분 · 소수 1자리) — 아직 쥐었으면 지금까지 · 못 잡았으면 null. */
  heldMinutes: number | null;
  /** 줄에서 기다린 시간(분) — 바로 잡혔으면 0 · 못 잡았으면 null. */
  waitedMinutes: number | null;
  extendedDirect: number;
  extendedAuto: number;
}
export interface MachineHistory {
  machine: string;
  since: string;
  sinceLocal: string | null;
  until: string;
  untilLocal: string | null;
  /** 기간 안에 요청된 잠금 수(자르기 전). */
  total: number;
  claims: HistoryClaim[];
  /** 기간 안의 사건 수(자르기 전) — includeEvents 일 때만 events 가 실린다. */
  eventsTotal: number;
  events?: EventView[];
  /** REST 상한(HISTORY_MAX_*)에 걸려 잘렸나 — 그때 nextSince 로 이어 받는다. */
  truncated: boolean;
  nextSince?: string;
}
export type HistoryResult = ({ ok: true } & MachineHistory) | Refusal;

/** 한 번에 내보내는 상한 — 기간이 길어도 응답이 끝없이 커지지 않게(넘으면 truncated + nextSince). */
export const HISTORY_MAX_CLAIMS = 2000;
export const HISTORY_MAX_EVENTS = 5000;

/**
 * 기간 `[since, until)` 에 **요청된** 잠금 전부(옛것부터)와 · includeEvents 면 그 기간의 사건 전부. 읽기 전용(판정하지 않는다).
 * 시각은 `YYYY-MM-DD`(허브 현지 자정) 또는 ISO · until 생략 = 지금. 못 읽는 시각 · 거꾸로 된 기간은 거절한다(조용히 넓히지 않는다).
 */
export function machineHistory(
  name: string,
  input: { since: unknown; until?: unknown; includeEvents?: boolean },
): HistoryResult {
  const m = machineByName(name);
  if (!m) return no(404, 'machine_not_found', tr`머신 ${name} 이 없습니다.`);
  const since = parseTimeArg(input.since);
  if (since === null)
    return no(
      400,
      'invalid_since',
      tr`since 에 날짜(YYYY-MM-DD = 허브 현지 자정) 또는 ISO 시각을 넣으세요(예: 2026-10-14 · 2026-10-14T13:40:00+09:00).`,
    );
  const until =
    input.until === undefined || input.until === null || input.until === ''
      ? nowMs()
      : parseTimeArg(input.until);
  if (until === null)
    return no(400, 'invalid_until', tr`until 은 날짜(YYYY-MM-DD) 또는 ISO 시각입니다(생략 = 지금).`);
  if (until <= since) return no(400, 'invalid_range', tr`until 이 since 보다 뒤여야 합니다.`);
  const [s, u] = [iso(since), iso(until)];
  const rows = db
    .select()
    .from(machineClaims)
    .where(
      and(
        eq(machineClaims.machineId, m.id),
        gte(machineClaims.requestedAt, s),
        sql`${machineClaims.requestedAt} < ${u}`,
      ),
    )
    .orderBy(asc(machineClaims.requestedAt), sql`${machineClaims}.rowid`)
    .limit(HISTORY_MAX_CLAIMS + 1)
    .all();
  const total =
    db
      .select({ n: sql<number>`count(*)` })
      .from(machineClaims)
      .where(
        and(
          eq(machineClaims.machineId, m.id),
          gte(machineClaims.requestedAt, s),
          sql`${machineClaims.requestedAt} < ${u}`,
        ),
      )
      .get()?.n ?? 0;
  const cut = rows.length > HISTORY_MAX_CLAIMS;
  const kept = cut ? rows.slice(0, HISTORY_MAX_CLAIMS) : rows;
  const meta = claimMeta(
    db,
    kept.map((c) => c.id),
  );
  const extCount = new Map<string, { direct: number; auto: number }>();
  if (kept.length)
    for (const e of db
      .select({ claimId: machineEvents.claimId, reason: machineEvents.reason })
      .from(machineEvents)
      .where(
        and(
          inArray(
            machineEvents.claimId,
            kept.map((c) => c.id),
          ),
          eq(machineEvents.kind, 'extended'),
        ),
      )
      .all()) {
      const x = extCount.get(e.claimId!) ?? { direct: 0, auto: 0 };
      if (e.reason === 'auto') x.auto++;
      else x.direct++;
      extCount.set(e.claimId!, x);
    }
  const now = nowMs();
  const mins = (ms: number) => Math.round((ms / 60_000) * 10) / 10;
  const claims: HistoryClaim[] = kept.map((c) => {
    const ext = extCount.get(c.id) ?? { direct: 0, auto: 0 };
    const granted = c.grantedAt ? msOf(c.grantedAt) : null;
    return {
      claimId: c.id,
      agentId: c.agentId,
      workspace: c.workspaceId,
      mode: c.mode,
      note: c.note,
      status: c.status,
      endReason: c.endReason,
      via: meta.get(c.id)!.via,
      leaseMinutes: c.leaseMinutes,
      expectedMinutes: c.expectedMinutes,
      requestedAt: c.requestedAt,
      requestedAtLocal: localIso(c.requestedAt),
      grantedAt: c.grantedAt,
      grantedAtLocal: localIso(c.grantedAt),
      endedAt: c.endedAt,
      endedAtLocal: localIso(c.endedAt),
      heldMinutes: granted === null ? null : mins((c.endedAt ? msOf(c.endedAt) : now) - granted),
      waitedMinutes: granted === null ? null : mins(granted - msOf(c.requestedAt)),
      extendedDirect: ext.direct,
      extendedAuto: ext.auto,
    };
  });
  const evWhere = and(
    eq(machineEvents.machineId, m.id),
    gte(machineEvents.at, s),
    sql`${machineEvents.at} < ${u}`,
  );
  const eventsTotal =
    db
      .select({ n: sql<number>`count(*)` })
      .from(machineEvents)
      .where(evWhere)
      .get()?.n ?? 0;
  const events = input.includeEvents
    ? db
        .select()
        .from(machineEvents)
        .where(evWhere)
        .orderBy(asc(machineEvents.id))
        .limit(HISTORY_MAX_EVENTS)
        .all()
        .map(eventView)
    : undefined;
  return {
    ok: true as const,
    machine: m.name,
    since: s,
    sinceLocal: localIso(s),
    until: u,
    untilLocal: localIso(u),
    total,
    claims,
    eventsTotal,
    ...(events ? { events } : {}),
    truncated: cut || (events !== undefined && eventsTotal > events.length),
    ...(cut ? { nextSince: rows[HISTORY_MAX_CLAIMS].requestedAt } : {}),
  };
}

// ─── 동작: 규칙표 (설계 §5 · D6) ─────────────────────────────

export type RulesResult = { ok: true; machine: MachineSummary; previousVersion: number } | Refusal;

export function setMachineModes(
  input: {
    agentId: string;
    machine: string;
    modes: unknown;
    conflicts: unknown;
    baseVersion: unknown;
    reason: unknown;
  },
  who: Who = {},
): RulesResult {
  const m0 = machineByName(input.machine);
  if (!m0) return no(404, 'machine_not_found', tr`머신 ${input.machine} 이 없습니다.`);
  if (typeof input.reason !== 'string' || !input.reason.trim())
    return no(
      400,
      'reason_required',
      tr`reason 은 필수입니다 — 공용 머신의 규칙을 바꾼 흔적으로 남고 대시보드에 보입니다.`,
    );
  if (input.reason.length > REASON_MAX)
    return no(400, 'reason_too_long', tr`reason 은 ${REASON_MAX}자까지입니다.`);
  if (typeof input.baseVersion !== 'number' || !Number.isInteger(input.baseVersion))
    return no(
      400,
      'base_version_required',
      tr`base_version 에 지금 rules_version(get_machines 가 준 값)을 넣으세요.`,
    );
  const next = normalizeRules(input.modes, input.conflicts);
  if (!next.ok) return no(400, 'invalid_rules', next.message);
  const reason = input.reason.trim();
  const baseVersion = input.baseVersion;
  return write((tx, touched) => {
    const m = machineById(m0.id, tx)!;
    if (!isMember(tx, m.id, input.agentId))
      return no(
        403,
        'not_member',
        tr`${m.name} 에 등록된 에이전트만 규칙을 바꿉니다 — 먼저 join_machine.`,
      );
    if (m.rulesVersion !== baseVersion)
      return no(
        409,
        'rules_version_conflict',
        tr`그 사이 규칙이 바뀌었습니다(지금 ${m.rulesVersion}) — 지금 규칙을 다시 읽고 고친 뒤 다시 부르세요(한쪽이 조용히 묻히지 않게).`,
        { currentVersion: m.rulesVersion, current: rulesOf(m) },
      );
    const now = nowMs();
    settle(tx, m, now, touched);
    const inUse = modesInUse(
      next.rules.modes,
      activeClaims(tx, m.id).map((c) => c.mode),
    );
    if (inUse.length)
      return no(
        409,
        'mode_in_use',
        tr`지우려는 모드를 지금 쥐었거나 줄에 선 잠금이 씁니다: ${inUse.join(', ')}`,
        {
          modes: inUse,
        },
      );
    const before = rulesOf(m);
    tx.update(machines)
      .set({
        modes: JSON.stringify(next.rules.modes),
        conflicts: JSON.stringify(next.rules.conflicts),
        rulesVersion: m.rulesVersion + 1,
      })
      .where(and(eq(machines.id, m.id), eq(machines.rulesVersion, baseVersion)))
      .run();
    const at = iso(now);
    event(
      tx,
      {
        machineId: m.id,
        kind: 'rules_changed',
        agentId: input.agentId,
        reason,
        before,
        after: next.rules,
      },
      who,
      at,
    );
    // 쥔 잠금은 그대로 두고 **바뀌는 순간 줄을 다시 판정**한다(설계 §5) — 규칙이 풀려 줄 앞이 잡힐 수 있다.
    settle(tx, machineById(m.id, tx)!, now, touched);
    touched.add(m.id);
    return {
      ok: true as const,
      machine: summaryOf(tx, machineById(m.id, tx)!),
      previousVersion: m.rulesVersion,
    };
  });
}

// ─── 동작: 잡기 · 연장 · 풀기 · 강제 해제 (설계 §6) ─────────────────────────────

export type ClaimResult = ({ ok: true; already: boolean } & ClaimView) | Refusal;

export function claimMachine(
  input: {
    agentId: string;
    machines: unknown;
    mode: unknown;
    minutes?: unknown;
    expectedMinutes?: unknown;
    note?: unknown;
  },
  who: Who = {},
): ClaimResult {
  if (
    !Array.isArray(input.machines) ||
    input.machines.length === 0 ||
    !input.machines.every((x) => typeof x === 'string')
  )
    return no(
      400,
      'machines_required',
      tr`machines 에 머신 이름을 하나 넣으세요(배열 — 예: ["mac"]).`,
    );
  if (input.machines.length > 1)
    return no(
      400,
      'multi_machine_not_yet',
      tr`여러 머신을 한 번에 잡는 것은 아직 없습니다(첫 판은 하나만 — 설계 §6.4).`,
    );
  const lease = checkLease(input.minutes);
  if (!lease.ok) return no(400, 'invalid_minutes', lease.message);
  const exp = checkExpected(input.expectedMinutes);
  if (!exp.ok) return no(400, 'invalid_expected_minutes', exp.message);
  if (input.note !== undefined && input.note !== null && typeof input.note !== 'string')
    return no(400, 'invalid_note', tr`note 는 글입니다.`);
  const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null;
  if (note && note.length > NOTE_MAX)
    return no(400, 'note_too_long', tr`note 는 ${NOTE_MAX}자까지입니다.`);
  const agent = liveAgent(input.agentId);
  if (!agent) return no(404, 'agent_not_found', tr`${input.agentId} 는 등록된 에이전트가 아닙니다.`);
  const name = input.machines[0] as string;
  const m0 = machineByName(name);
  if (!m0)
    return no(
      404,
      'machine_not_found',
      tr`머신 ${name} 이 없습니다(get_machines 로 이름을 확인하거나 join_machine 으로 만드세요).`,
    );
  return write((tx, touched) => {
    const m = machineById(m0.id, tx)!;
    if (!isMember(tx, m.id, input.agentId))
      return no(
        403,
        'not_member',
        tr`${m.name} 에 등록된 에이전트만 잡을 수 있습니다 — 먼저 join_machine(fingerprint, name="${m.name}").`,
      );
    const r = rulesOf(m);
    if (typeof input.mode !== 'string' || !r.modes.includes(input.mode))
      return no(400, 'unknown_mode', tr`${m.name} 에 그런 모드가 없습니다.`, { modes: r.modes });
    const now = nowMs();
    const at = iso(now);
    settle(tx, m, now, touched);
    const mine = activeClaims(tx, m.id).find((c) => c.agentId === input.agentId);
    if (mine) return { ok: true as const, already: true, ...claimView(tx, m, mine) }; // 멱등 — 새로 만들지 않는다
    const id = 'mc_' + randomBytes(8).toString('hex');
    tx.insert(machineClaims)
      .values({
        id,
        machineId: m.id,
        agentId: input.agentId,
        workspaceId: agent.workspaceId,
        mode: input.mode,
        note,
        status: 'queued',
        leaseMinutes: lease.minutes,
        requestedAt: at,
        expectedMinutes: exp.minutes,
        lastSeenAt: at,
      })
      .run();
    // 어느 길로 잡았나 — 자동 연장·줄 생존·M1·M4 가 MCP 잠금만 대상이라 사건에 밝혀 둔다(REST 는 주소가 있다).
    event(
      tx,
      {
        machineId: m.id,
        kind: 'requested',
        agentId: input.agentId,
        claimId: id,
        after: { via: who.ip ? 'rest' : 'mcp' },
      },
      who,
      at,
    );
    settle(tx, m, now, touched, who);
    touched.add(m.id);
    return { ok: true as const, already: false, ...claimView(tx, m, claimById(id, tx)!) };
  });
}

/** 끝난 잠금에 연장·풀기를 부르면 — 조용히 새로 잡지 않는다(그 사이 남이 잡았을 수 있다 · 설계 §6.2). */
function endedRefusal(c: ClaimRow): Refusal {
  if (c.status === 'expired' || c.endReason === 'queue_timeout')
    return no(
      409,
      'claim_expired',
      c.status === 'expired'
        ? tr`이 잠금은 기한이 지나 풀렸습니다 — 그 사이 다른 에이전트가 이 머신을 잡았을 수 있습니다. 하던 실행을 멈추고, 필요하면 다시 잡으세요.`
        : tr`이 요청은 10분 넘게 소식이 없어(대기 주소 호출도 · MCP 로 줄을 섰으면 허브 호출도 없음) 줄에서 빠졌습니다 — 필요하면 다시 잡으세요.`,
      { status: c.status, endReason: c.endReason, endedAt: c.endedAt },
    );
  if (c.status === 'forced')
    return no(
      409,
      'claim_forced',
      tr`사용자가 대시보드에서 이 잠금을 강제로 풀었습니다 — 하던 실행을 멈추세요.`,
      {
        status: c.status,
        endedAt: c.endedAt,
      },
    );
  return no(409, 'claim_ended', tr`이 잠금은 이미 끝났습니다(${c.status}).`, {
    status: c.status,
    endedAt: c.endedAt,
  });
}

function ownClaim(
  agentId: string,
  claimId: string,
  tx: Tx,
): { c: ClaimRow; m: MachineRow } | Refusal {
  const c = claimById(claimId, tx);
  if (!c) return no(404, 'claim_not_found', tr`잠금 ${claimId} 가 없습니다.`);
  if (c.agentId !== agentId)
    return no(
      403,
      'not_your_claim',
      tr`다른 에이전트의 잠금은 풀거나 연장할 수 없습니다(강제 해제는 사용자가 대시보드에서).`,
    );
  return { c, m: machineById(c.machineId, tx)! };
}

export type ExtendResult = ({ ok: true } & ClaimView) | Refusal;

export function extendClaim(
  input: { agentId: string; claimId: string; minutes?: unknown },
  who: Who = {},
): ExtendResult {
  if (input.minutes !== undefined && input.minutes !== null) {
    const l = checkLease(input.minutes);
    if (!l.ok) return no(400, 'invalid_minutes', l.message);
  }
  // 지운 에이전트는 늘이지 못한다(리포트 #2211 머신-4 · 결정 ⑥ · 11-16) — MCP 는 신원 확인(checkCaller)이 먼저 막지만 REST(감싸기 스크립트)엔
  // 그 검사가 없어 지운 에이전트의 잠금이 스크립트로 계속 늘었다. 풀기는 그대로 받는다(잠금을 놓는 쪽은 막지 않는다).
  if (!liveAgent(input.agentId))
    return no(404, 'agent_not_found', tr`${input.agentId} 는 등록된 에이전트가 아닙니다.`);
  return write((tx, touched) => {
    const own = ownClaim(input.agentId, input.claimId, tx);
    if ('ok' in own) return own;
    const now = nowMs();
    settle(tx, own.m, now, touched, {}, own.c.id);
    const c = claimById(own.c.id, tx)!;
    if (c.status === 'queued')
      return no(
        409,
        'claim_not_held',
        tr`아직 줄에 서 있습니다 — 줄에 있는 동안엔 기한이 흐르지 않습니다(대기 주소로 차례를 기다리세요).`,
        {
          position: positionOf(activeClaims(tx, own.m.id).map(toActive), c.id),
        },
      );
    if (c.status !== 'held') return endedRefusal(c);
    const minutes = typeof input.minutes === 'number' ? input.minutes : c.leaseMinutes;
    const leaseEnd = now + minutes * 60_000;
    const at = iso(now);
    tx.update(machineClaims)
      .set({
        leaseMinutes: minutes,
        expiresAt: iso(leaseEnd),
        expectedEndAt: iso(expectedEnd(msOf(c.grantedAt), leaseEnd, c.expectedMinutes)),
      })
      .where(eq(machineClaims.id, c.id))
      .run();
    event(
      tx,
      // after.expiresAt = 직접 연장의 끝 — 자동 연장 상한을 여기까지 올린다(2단계 §2 · 밝힌 뜻이 우선).
      {
        machineId: own.m.id,
        kind: 'extended',
        agentId: c.agentId,
        claimId: c.id,
        after: { expiresAt: iso(leaseEnd) },
      },
      who,
      at,
    );
    return { ok: true as const, ...claimView(tx, own.m, claimById(c.id, tx)!) };
  });
}

export type ReleaseResult = ({ ok: true; already: boolean } & ClaimView) | Refusal;

export function releaseClaim(
  input: { agentId: string; claimId: string },
  who: Who = {},
): ReleaseResult {
  return write((tx, touched) => {
    const own = ownClaim(input.agentId, input.claimId, tx);
    if ('ok' in own) return own;
    const now = nowMs();
    settle(tx, own.m, now, touched, {}, own.c.id);
    const c = claimById(own.c.id, tx)!;
    if (c.status === 'released' || (c.status === 'yielded' && c.endReason === 'yielded'))
      return { ok: true as const, already: true, ...claimView(tx, own.m, c) };
    if (c.status !== 'held' && c.status !== 'queued') return endedRefusal(c);
    const at = iso(now);
    const kind = c.status === 'held' ? 'released' : 'yielded';
    endClaim(tx, c, kind, kind, at);
    event(tx, { machineId: own.m.id, kind, agentId: c.agentId, claimId: c.id }, who, at);
    settle(tx, own.m, now, touched, who); // 다음 차례를 잡아 주고 깨운다
    touched.add(own.m.id);
    return { ok: true as const, already: false, ...claimView(tx, own.m, claimById(c.id, tx)!) };
  });
}

/** 지운 에이전트에게서 끝낸 잠금 하나(delete_agent 응답 · 로그) */
export interface DeletedAgentClaim {
  claimId: string;
  machine: string;
  /** released(쥐고 있던 것) | yielded(줄에 서 있던 것) */
  status: 'released' | 'yielded';
}

/**
 * 에이전트를 지우면서 그 에이전트가 **쥐었거나 줄에 선 잠금을 끝낸다**(리포트 #2211 머신-4 · 결정 ⑥ · 11-16 묶음 L).
 * 왜: 지운 에이전트는 툴을 못 불러 풀 수 없는데 잠금은 남아 다른 에이전트가 만료(MCP 잠금은 자동 연장 상한)까지 못 잡았다.
 * 같은 immediate 트랜잭션에서 ① `markDeleted`(에이전트 행 지움 표시 — 지움과 잠금 끝남이 갈라지지 않게) ② 머신마다 판정(settle — 이미
 * 지난 것은 만료로) ③ 남은 쥔 것 = released · 줄 = yielded(end_reason `agent_deleted` · 사건은 같은 kind + reason) ④ 줄 재판정(다음
 * 차례를 잡아 주고 M1) · 커밋 뒤 깨움(write). 끝 사유 이름표는 화면이 상태로 되돌아간다(machinesView claimBadge — 모르는 사유 = 상태).
 */
export function endClaimsOfDeletedAgent(agentId: string, markDeleted: (tx: Tx) => void): DeletedAgentClaim[] {
  return write((tx, touched) => {
    markDeleted(tx);
    const mineNow = () =>
      tx
        .select()
        .from(machineClaims)
        .where(and(eq(machineClaims.agentId, agentId), inArray(machineClaims.status, ['held', 'queued'])))
        .all();
    const machineIds = [...new Set(mineNow().map((c) => c.machineId))];
    if (machineIds.length === 0) return [];
    const now = nowMs();
    const at = iso(now);
    const out: DeletedAgentClaim[] = [];
    for (const id of machineIds) {
      const m = machineById(id, tx)!;
      settle(tx, m, now, touched);
      for (const c of mineNow().filter((x) => x.machineId === id)) {
        const kind = c.status === 'held' ? ('released' as const) : ('yielded' as const);
        endClaim(tx, c, kind, 'agent_deleted', at);
        event(tx, { machineId: m.id, kind, agentId: c.agentId, claimId: c.id, reason: 'agent_deleted' }, {}, at);
        out.push({ claimId: c.id, machine: m.name, status: kind });
      }
      settle(tx, m, now, touched); // 다음 차례를 잡아 주고 깨운다
      touched.add(m.id);
    }
    return out;
  });
}

export type ForceResult = ({ ok: true } & ClaimView) | Refusal;

/** 강제 해제 — **사용자만**(대시보드 → REST · 사설망 · ip·ua 기록). 에이전트 툴에는 없다(설계 §6.3). */
export function forceRelease(
  input: { machine: string; claimId: string; reason?: unknown },
  who: Who,
): ForceResult {
  const m0 = machineByName(input.machine);
  if (!m0) return no(404, 'machine_not_found', tr`머신 ${input.machine} 이 없습니다.`);
  const reason =
    typeof input.reason === 'string' && input.reason.trim()
      ? input.reason.trim().slice(0, REASON_MAX)
      : null;
  return write((tx, touched) => {
    const c0 = claimById(input.claimId, tx);
    if (!c0 || c0.machineId !== m0.id)
      return no(404, 'claim_not_found', tr`${m0.name} 에 잠금 ${input.claimId} 가 없습니다.`);
    const now = nowMs();
    settle(tx, m0, now, touched);
    const c = claimById(c0.id, tx)!;
    if (c.status !== 'held' && c.status !== 'queued')
      return no(409, 'claim_not_active', tr`이미 끝난 잠금입니다(${c.status}).`, {
        status: c.status,
      });
    const at = iso(now);
    endClaim(tx, c, 'forced', 'forced', at);
    event(
      tx,
      { machineId: m0.id, kind: 'forced', agentId: c.agentId, claimId: c.id, reason },
      who,
      at,
    );
    // M3 — 쥔 잠금은 모두(셸에 묶인 쪽은 못 읽어도 M6 이 받는다) · 줄에 선 요청은 MCP 만(스크립트는 대기 주소가 forced 를 본다).
    if (c.status === 'held' || claimMeta(tx, [c.id]).get(c.id)!.via === 'mcp')
      deliverSystem(tx, { sender: MACHINES_SENDER, to: c.agentId, ...inHubLang(() => M3(m0, c, now, reason)) }, at);
    settle(tx, m0, now, touched);
    touched.add(m0.id);
    return { ok: true as const, ...claimView(tx, m0, claimById(c.id, tx)!) };
  });
}

// ─── 대기 주소 (설계 §7) ─────────────────────────────

/** 대기 주소가 비교하는 값 — 상태가 바뀌거나 줄 순번이 바뀌면 다르다. */
export const waitKey = (v: { status: string; position: number }): string =>
  `${v.status}:${v.position}`;

export type WaitView = ({ ok: true } & ClaimView) | Refusal;

/**
 * 그 잠금의 지금 모습. 줄에 선 잠금이면 **생존 확인**으로 last_seen_at 을 갱신한다(대기 주소 호출이 곧 생존 신호 —
 * 10분 넘게 안 부르면 자동 양보). 쥔 잠금·끝난 잠금은 아무것도 쓰지 않는다.
 */
export function waitSnapshot(machine: string, claimId: string, touch: boolean): WaitView {
  const m = machineByName(machine);
  if (!m) return no(404, 'machine_not_found', tr`머신 ${machine} 이 없습니다.`);
  const c = claimById(claimId);
  if (!c || c.machineId !== m.id)
    return no(404, 'claim_not_found', tr`${m.name} 에 잠금 ${claimId} 가 없습니다.`);
  if (touch && c.status === 'queued') {
    db.transaction(
      (tx) => {
        tx.update(machineClaims)
          .set({ lastSeenAt: iso(nowMs()) })
          .where(and(eq(machineClaims.id, c.id), eq(machineClaims.status, 'queued')))
          .run();
      },
      { behavior: 'immediate' },
    );
  }
  return { ok: true as const, ...claimView(db, m, claimById(c.id)!) };
}

// ─── 쓸기 (1분마다 · 설계 §6.2) ─────────────────────────────

export interface SweepCount extends SettleCount {
  /** 잠금을 잃은 동안의 겹침 알림(M6). */
  lost: number;
}

/**
 * 쥐었거나 줄에 선 잠금이 있는 머신을 모두 정리하고(자동 연장 포함), 잠금을 잃은 쪽에 겹침 알림(M6)을 보낸다.
 * 바뀐 머신만 깨운다. 생존 신호의 쓰기(연장·알림)는 **여기와 다른 쓰기의 settle 만** 한다 — inbox 등 신호가 들어오는
 * 요청은 쓰지 않는다(E3).
 * 판정 전에 열린 GET 스트림의 신호부터 적는다(signals.ts 신호 자리 1b · 11-02) — 실패해도 쓸기(만료 · 줄 정리)는 그대로 돈다.
 */
export function sweepMachines(): SweepCount {
  try {
    noteOpenStreams();
  } catch (e) {
    log(EV.machines.sweepFailed, { message: `열린 스트림 신호 — ${errorMessage(e)}` }, { err: e });
  }
  const ids = db
    .selectDistinct({ id: machineClaims.machineId })
    .from(machineClaims)
    .where(inArray(machineClaims.status, ['held', 'queued']))
    .all()
    .map((r) => r.id);
  const total: SweepCount = {
    expired: 0,
    timedOut: 0,
    granted: 0,
    extended: 0,
    notices: 0,
    lost: 0,
  };
  // 머신마다 따로 · 잃음 알림 · 신호 정리도 따로(리포트 #2211 머신-6 · 11-14) — 한 머신의 예외(그 트랜잭션은 통째로 되돌아간다)가
  // 뒤 머신 · 잃음 알림(M6) · 신호 정리를 매분 건너뛰지 않게. 던진 머신은 다음 쓸기가 다시 본다.
  for (const id of ids) {
    try {
      write((tx, touched) => {
        const m = machineById(id, tx);
        if (!m) return;
        const n = settle(tx, m, nowMs(), touched);
        total.expired += n.expired;
        total.timedOut += n.timedOut;
        total.granted += n.granted;
        total.extended += n.extended;
        total.notices += n.notices;
      });
    } catch (e) {
      log(EV.machines.sweepFailed, { message: `머신 ${id} — ${errorMessage(e)}` }, { err: e });
    }
  }
  try {
    total.lost = sweepLostNotices(nowMs());
  } catch (e) {
    log(EV.machines.sweepFailed, { message: `잃음 알림 — ${errorMessage(e)}` }, { err: e });
  }
  pruneSignals();
  return total;
}

// ─── 잠금을 잃은 동안의 겹침 알림 (2단계 §5 · M6) ─────────────────────────────
// 서버는 겹침을 막을 수 없다(잠든 맥의 명령은 허브가 못 멈춘다) — 대신 **겹쳤을 수 있다는 것을** 돌아온 쪽에 알린다.
// 들고 있을 목록을 메모리에 따로 두지 않고 **매번 DB 에서 다시 센다**: 최근 24시간에 만료·강제로 끝난 쥔 잠금 중
// lost_notice 사건이 없는 것 → 판정(rules.ts decideLostNotice)이 wait 면 다음 쓸기에 다시 본다. 그래서 재기동 뒤에도
// 그대로 이어지고(따로 다시 세울 것이 없다), "다시 잡으면 지운다"·"24시간 뒤 버린다"도 판정이 매번 다시 말한다.

const M6 = (m: MachineRow, c: ClaimRow, overlaps: ClaimRow[]): Notice => ({
  title: tr`${m.name} 잠금을 잃은 동안 다른 잠금이 이 머신을 잡았습니다`,
  body:
    tr`${c.id}(${c.mode})는 ${hhmm(msOf(c.endedAt))} 에 ${c.status === 'forced' ? tr`사용자 강제 해제` : tr`만료`}로 끝났고, ` +
    tr`그 뒤 같이 못 도는 모드로 이 머신을 잡은 잠금:\n` +
    overlaps
      .map(
        (o) =>
          `• ${o.mode} · ${o.agentId} · ${hhmm(msOf(o.grantedAt))}~${o.endedAt ? hhmm(msOf(o.endedAt)) : tr`지금 쥔 중`}`,
      )
      .join('\n'),
  todo: tr`그 사이 이 머신에서 돌던 실행 결과는 겹쳤을 수 있습니다 — 무효로 보고, 필요하면 다시 잡아(claim_machine) 다시 돌리세요.`,
});

function sweepLostNotices(now: number): number {
  const candidates = db
    .select()
    .from(machineClaims)
    .where(
      and(
        inArray(machineClaims.status, ['expired', 'forced']),
        isNotNull(machineClaims.grantedAt), // 쥐었던 것만 — 줄에서 빠진 요청은 돌지 않았다
        gte(machineClaims.endedAt, iso(now - LOST_NOTICE_WINDOW_MS)),
      ),
    )
    .all();
  if (candidates.length === 0) return 0;
  const noticed = new Set(
    db
      .select({ id: machineEvents.claimId })
      .from(machineEvents)
      .where(
        and(
          inArray(
            machineEvents.claimId,
            candidates.map((c) => c.id),
          ),
          eq(machineEvents.kind, 'lost_notice'),
        ),
      )
      .all()
      .map((r) => r.id),
  );
  let sent = 0;
  for (const c of candidates) {
    if (noticed.has(c.id) || !c.endedAt) continue;
    const m = machineById(c.machineId);
    if (!m) continue;
    const later = db
      .select()
      .from(machineClaims)
      .where(
        and(
          eq(machineClaims.machineId, c.machineId),
          ne(machineClaims.id, c.id),
          // 끝난 그 순간 포함(rules.ts decideLostNotice 의 >= 와 짝) — 같은 판정에서 넘겨받은 잠금
          or(gte(machineClaims.requestedAt, c.endedAt), gte(machineClaims.grantedAt, c.endedAt)),
        ),
      )
      // 순서를 밝힌다(2026-11-12 · drizzle/0043) — 옛 계획((machine_id, status) 색인)이 내던 status · rowid 순서 그대로. 순서가 없으면
      // 0043 의 machine_id 로 시작하는 색인을 골라 순서가 바뀐다 — decideLostNotice 는 grantedAt 으로 다시 정렬(안정)하므로 같은 ms 에
      // 잡힌 겹침끼리 알림(M6) 본문 순서만 달라질 일이지만, 계획이 답을 정하게 두지 않는다.
      .orderBy(asc(machineClaims.status), sql`${machineClaims}.rowid`)
      .all();
    const d = decideLostNotice(
      { agentId: c.agentId, mode: c.mode, endedAt: msOf(c.endedAt) },
      later.map((l) => ({
        agentId: l.agentId,
        mode: l.mode,
        grantedAt: l.grantedAt ? msOf(l.grantedAt) : null,
        requestedAt: msOf(l.requestedAt),
      })),
      signalAt(c.agentId),
      rulesOf(m).conflicts,
      now,
    );
    if (d.kind !== 'send') continue;
    const overlaps = d.overlaps.map((i) => later[i]);
    try {
      write((tx) => {
        // 같은 순간 두 번 보내지 않게 트랜잭션 안에서 다시 본다.
        const again = tx
          .select({ id: machineEvents.id })
          .from(machineEvents)
          .where(and(eq(machineEvents.claimId, c.id), eq(machineEvents.kind, 'lost_notice')))
          .get();
        if (again) return;
        const at = iso(now);
        const msgId = deliverSystem(
          tx,
          { sender: MACHINES_SENDER, to: c.agentId, ...inHubLang(() => M6(m, c, overlaps)) },
          at,
        );
        // 받는 쪽이 지워졌어도 사건은 남긴다 — 다음 쓸기가 같은 판정을 되풀이하지 않게.
        event(
          tx,
          {
            machineId: m.id,
            kind: 'lost_notice',
            agentId: c.agentId,
            claimId: c.id,
            after: { msgId, overlaps: overlaps.map((o) => o.id) },
          },
          {},
          at,
        );
        if (msgId !== null) sent++;
      });
    } catch (e) {
      // 그 후보만 건너뛴다(트랜잭션은 통째로 되돌아갔다 — 다음 쓸기가 같은 판정을 다시 한다) · 뒤 후보는 그대로(리포트 #2211 머신-6)
      log(EV.machines.sweepFailed, { message: `잃음 알림 ${c.id} — ${errorMessage(e)}` }, { err: e });
    }
  }
  return sent;
}

/** 기동 때 한 줄 — 남아 있던 잠금과 유예 끝(D8). */
export function bootSummary(): string {
  const count = (s: string) =>
    db
      .select({ n: sql<number>`count(*)` })
      .from(machineClaims)
      .where(eq(machineClaims.status, s))
      .get()?.n ?? 0;
  const until = localIso(iso(bootAtMs() + BOOT_GRACE_MS));
  return `[Machines] 기동: 쥔 잠금 ${count('held')} · 줄 ${count('queued')} · 유예 10분(~${until?.slice(11, 16) ?? '?'})`;
}

/**
 * 대기 주소(완성된 주소) — 쥐었거나 줄에 선 잠금만. MCP·REST 가 같은 모양을 내도록 여기 하나.
 * `base` = 클라이언트가 볼 허브 REST 주소(files/store.ts 의 restBase).
 */
export function waitUrlOf(
  base: string,
  v: { machine: string; claimId: string; status: string; position: number },
): string | null {
  if (v.status !== 'held' && v.status !== 'queued') return null;
  return (
    `${base}/machines/${encodeURIComponent(v.machine)}/wait?claim=${encodeURIComponent(v.claimId)}` +
    `&known=${v.status}&position=${v.position}`
  );
}

/** 1분 쓸기(설계 §6.2) — 기동 때 한 줄, 바뀐 것이 있을 때만 한 줄. 간격은 격리 인스턴스에서 줄여 밟으라고 env 를 둔다. */
export function startMachineSweeper(): void {
  const interval =
    Number(process.env.MACHINES_SWEEP_INTERVAL_MS) > 0
      ? Number(process.env.MACHINES_SWEEP_INTERVAL_MS)
      : 60_000;
  try {
    log(EV.machines.bootSummary, { line: bootSummary() });
  } catch (e) {
    // 0028 미적용 DB — 허브 기동을 막지 않는다(머신 툴만 실패한다)
    log(EV.machines.bootSummaryFailed, { message: errorMessage(e) });
  }
  setInterval(() => {
    try {
      const n = sweepMachines();
      // 자동 연장만 있는 쓸기는 안 찍는다(MCP 잠금마다 5분에 한 번 꼴 — 사건은 machine_events 에 남는다).
      if (n.expired + n.timedOut + n.granted + n.notices + n.lost > 0)
        log(EV.machines.swept, { expired: n.expired, timedOut: n.timedOut, granted: n.granted, extended: n.extended, notices: n.notices + n.lost, lost: n.lost });
    } catch (e) {
      log(EV.machines.sweepFailed, { message: errorMessage(e) }, { err: e });
    }
  }, interval).unref?.();
}
