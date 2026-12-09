// 머신 잠금 — **판정 순수 함수**(DB·시계·전역 상태 없음). 쓰기는 store.ts 가 하고, 무엇이 맞는지는 여기서만 정한다.
// 설계: docs/DESIGN-machine-lock.md(허브 리포트 #933) · 소유자 결정 D1~D10.
//
// 왜 따로 두나: 배타 불변식 · 엄격한 선착순 · 기한·유예 · 줄 생존 · 지문 가드는 **틀려도 조용한** 규칙이다 — 틀리면 두
// 에이전트가 같은 맥에서 동시에 돌거나(겹침), 줄이 영원히 막힌다. DB 없이 시험하고 돌연변이로 판별력을 확인하려고
// 시각을 인자로 받는다(`now`·`bootAt` — 밀리초).
import { createHash } from 'node:crypto';
import { tr } from '../i18n';

// ─── 상수 ─────────────────────────────

export const FINGERPRINT_PREFIX = 'mcp-agent-hub machine v1:';
/**
 * 빈 원본의 해시 — `sha256(FINGERPRINT_PREFIX)` (`f2bcf483d288…` · #6302 C6 이 재현했다). ID 를 못 읽은 스크립트가
 * 빈 문자열을 해시하면 이 값이 정상 값처럼 나가고, **서로 다른 기계가 한 머신으로 묶인다**. 허브가 거절한다.
 */
export const EMPTY_SOURCE_FINGERPRINT = createHash('sha256')
  .update(FINGERPRINT_PREFIX, 'utf8')
  .digest('hex');

export const EXCLUSIVE = 'exclusive';
export const SHARED = 'shared';
/** 모든 머신에 있는 두 모드 — 지울 수 없다. */
export const BASE_MODES: readonly string[] = [EXCLUSIVE, SHARED];

/**
 * 임대(분) — 판정 기준. 기본 10 · 최대 180(설계 §6.2). 2단계(10-13)에서 60 → 10: 생략하면 허브가 살아 있는 동안 늘리고
 * (MCP 잠금 · 아래 decideAutoExtend), 세션이 죽으면 약 10분 안에 풀린다. 밝힌 임대는 그대로다(조용히 자르지 않는다).
 */
export const LEASE_DEFAULT_MIN = 10;
export const LEASE_MAX_MIN = 180;
/** 예상 걸리는 시간(분) — 표시용(D10). 연장을 거듭하는 긴 실행이 있어 임대보다 길 수 있다. */
export const EXPECTED_MAX_MIN = 1440;
/** 줄 생존 확인 — 대기 주소를 이만큼 안 부르면 자동 양보(설계 §6.3). */
export const QUEUE_LIVENESS_MS = 10 * 60 * 1000;
/** 허브 기동 뒤 유예 — 기한·생존 확인의 바닥 = 기동 + 이것(D8). */
export const BOOT_GRACE_MS = 10 * 60 * 1000;

const NAME_RE = /^[a-z0-9_-]{1,32}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

// ─── 이름·지문 ─────────────────────────────

/** 머신 이름 · 모드 이름 — 소문자 `a-z 0-9 - _` · 1~32자. */
export const isValidName = (s: unknown): s is string => typeof s === 'string' && NAME_RE.test(s);

export type FingerprintCheck = { ok: true } | { ok: false; reason: 'shape' | 'empty_source' };

/** 64 hex 소문자이고 · 빈 원본의 해시가 아니어야 한다(설계 §4.3). */
export function checkFingerprint(fp: unknown): FingerprintCheck {
  if (typeof fp !== 'string' || !HEX64_RE.test(fp)) return { ok: false, reason: 'shape' };
  if (fp === EMPTY_SOURCE_FINGERPRINT) return { ok: false, reason: 'empty_source' };
  return { ok: true };
}

/** 지문을 보여 줄 때는 앞 12자만(설계 §4.2). */
export const shortFingerprint = (fp: string): string => fp.slice(0, 12);

// ─── join_machine 네 갈래 (설계 §4.3) ─────────────────────────────

export type JoinDecision =
  | { kind: 'join'; machineId: string }
  | { kind: 'create' }
  | { kind: 'name_mismatch'; existingName: string }
  | { kind: 'name_taken' }
  | { kind: 'name_required' };

/**
 * @param byFingerprint 그 지문으로 이미 있는 머신(없으면 undefined)
 * @param nameOwnerFingerprint 그 이름을 이미 쓰는 머신의 지문(없으면 undefined)
 * @param name 호출자가 준 이름(생략 가능)
 */
export function decideJoin(
  byFingerprint: { id: string; name: string } | undefined,
  nameOwnerFingerprint: string | undefined,
  name: string | undefined,
): JoinDecision {
  if (byFingerprint) {
    if (name === undefined || name === byFingerprint.name)
      return { kind: 'join', machineId: byFingerprint.id };
    return { kind: 'name_mismatch', existingName: byFingerprint.name };
  }
  if (name === undefined) return { kind: 'name_required' };
  if (nameOwnerFingerprint !== undefined) return { kind: 'name_taken' };
  return { kind: 'create' };
}

// ─── 모드·겹침 규칙표 (설계 §5) ─────────────────────────────

export type Pair = [string, string];
export interface Rules {
  modes: string[];
  conflicts: Pair[];
}

/** 처음 만든 머신의 규칙 — 기본 두 모드 · 충돌 쌍 없음(배타는 불변식이 처리한다). */
export const defaultRules = (): Rules => ({ modes: [...BASE_MODES], conflicts: [] });

const pairKey = (a: string, b: string) => (a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
const sortPair = (a: string, b: string): Pair => (a <= b ? [a, b] : [b, a]);

export type RulesCheck = { ok: true; rules: Rules } | { ok: false; message: string };

/**
 * 규칙표를 검사하고 정규화한다(모드 순서 = 받은 순서 · 쌍은 정렬·중복 제거 · 쌍 목록 정렬).
 * - 모드: 이름 규칙 · 중복 없음 · exclusive·shared 가 꼭 있다.
 * - 쌍: 둘 다 있는 모드 · **exclusive 를 넣을 수 없다** — 배타는 무엇과도 안 겹친다는 불변식이라 표로 못 바꾼다
 *   (쌍으로 적게 두면 "배타 × X 허용"을 표현하는 길을 열어 주게 된다).
 */
export function normalizeRules(modes: unknown, conflicts: unknown): RulesCheck {
  if (!Array.isArray(modes) || modes.length === 0)
    return { ok: false, message: tr`modes 는 모드 이름의 배열입니다.` };
  const seen = new Set<string>();
  for (const m of modes) {
    if (!isValidName(m))
      return {
        ok: false,
        message: tr`모드 이름 ${JSON.stringify(m)} 은 소문자 a-z 0-9 - _ 1~32자여야 합니다.`,
      };
    if (seen.has(m)) return { ok: false, message: tr`모드 ${m} 이 두 번 있습니다.` };
    seen.add(m);
  }
  for (const base of BASE_MODES)
    if (!seen.has(base))
      return { ok: false, message: tr`${base} 는 모든 머신에 있어야 합니다(지울 수 없습니다).` };
  if (!Array.isArray(conflicts))
    return { ok: false, message: tr`conflicts 는 [모드, 모드] 쌍의 배열입니다.` };
  const out = new Map<string, Pair>();
  for (const p of conflicts) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || typeof p[1] !== 'string')
      return { ok: false, message: tr`충돌 쌍 ${JSON.stringify(p)} 은 [모드, 모드] 여야 합니다.` };
    const [a, b] = p as [string, string];
    if (!seen.has(a) || !seen.has(b))
      return { ok: false, message: tr`충돌 쌍 ${JSON.stringify(p)} 에 없는 모드가 있습니다.` };
    if (a === EXCLUSIVE || b === EXCLUSIVE)
      return {
        ok: false,
        message:
          tr`exclusive 는 충돌 쌍에 넣지 않습니다 — 배타는 무엇과도 겹치지 않는 불변식이라 표로 바꿀 수 없습니다.`,
      };
    out.set(pairKey(a, b), sortPair(a, b));
  }
  const pairs = [...out.values()].sort((x, y) =>
    x[0] === y[0] ? x[1].localeCompare(y[1]) : x[0].localeCompare(y[0]),
  );
  return { ok: true, rules: { modes: [...(modes as string[])], conflicts: pairs } };
}

/** 두 모드가 같은 머신에서 같이 돌 수 있나. 배타는 무엇과도(배타끼리도) 안 된다 — 표로 못 바꾸는 불변식. */
export function compatible(a: string, b: string, conflicts: readonly Pair[]): boolean {
  if (a === EXCLUSIVE || b === EXCLUSIVE) return false;
  const k = pairKey(a, b);
  return !conflicts.some(([x, y]) => pairKey(x, y) === k);
}

/** 지우려는 모드 중 지금 쥐었거나 줄에 선 잠금이 쓰는 것(있으면 거절 — `mode_in_use`). */
export function modesInUse(nextModes: readonly string[], activeModes: readonly string[]): string[] {
  const keep = new Set(nextModes);
  return [...new Set(activeModes.filter((m) => !keep.has(m)))];
}

// ─── 줄 판정 — 엄격한 선착순 (설계 §6.1 · D7) ─────────────────────────────

export interface ActiveClaim {
  id: string;
  status: 'held' | 'queued';
  mode: string;
  /** 줄 순서 — 요청 시각(ms). 같으면 seq. */
  requestedAt: number;
  /** 같은 시각의 순서(DB rowid). */
  seq: number;
}

/** 줄의 순서(먼저 온 것부터). */
export function queueOrder<T extends ActiveClaim>(claims: readonly T[]): T[] {
  return claims
    .filter((c) => c.status === 'queued')
    .sort((a, b) => a.requestedAt - b.requestedAt || a.seq - b.seq);
}

/**
 * 지금 잡아 줘야 할 줄의 앞쪽. **맨 앞부터** 차례로, 쥔 것 전부(방금 잡아 준 것 포함)와 겹치지 않으면 잡아 주고,
 * **처음으로 못 잡는 요청에서 멈춘다** — 그 뒤가 겹치지 않아도 앞지르지 못한다. 짧은 공유 작업이 계속 끼어들어
 * 배타 실행이 굶는 일을 막는다(#6302 C2).
 */
export function grantable<T extends ActiveClaim>(
  claims: readonly T[],
  conflicts: readonly Pair[],
): T[] {
  const held = claims.filter((c) => c.status === 'held').map((c) => c.mode);
  const out: T[] = [];
  for (const q of queueOrder(claims)) {
    if (!held.every((h) => compatible(h, q.mode, conflicts))) break;
    out.push(q);
    held.push(q.mode);
  }
  return out;
}

/** 줄 순번(1부터) — 줄에 없으면 0. */
export function positionOf(claims: readonly ActiveClaim[], id: string): number {
  return queueOrder(claims).findIndex((c) => c.id === id) + 1;
}

// ─── 보여 주기용 판정 (2026-10-12 · 대시보드 상세) ─────────────────────────────
// 화면이 판정을 한 벌 더 갖지 않게 **여기서** 계산해 상세 응답에 싣는다 — 전부 위 compatible·grantable 과 같은 규칙.

/** 모드 × 모드 — 같이 돌 수 있나(`modes` 순서 그대로). exclusive 는 무엇과도(자기 자신과도) false. */
export function compatMatrix(modes: readonly string[], conflicts: readonly Pair[]): boolean[][] {
  return modes.map((a) => modes.map((b) => compatible(a, b, conflicts)));
}

/**
 * 지금 그 모드로 잡으면 **바로** 잡히는 모드들 — 줄 맨 뒤에 하나를 더 세워 grantable 을 그대로 돌린다.
 * 엄격한 선착순이라 줄이 막혀 있으면 쥔 것과 겹치지 않는 모드라도 바로 잡히지 않는다(빈 배열).
 */
export function grantableNow(
  claims: readonly ActiveClaim[],
  modes: readonly string[],
  conflicts: readonly Pair[],
): string[] {
  return modes.filter((mode) => {
    const probe: ActiveClaim = {
      id: '\0probe',
      status: 'queued',
      mode,
      requestedAt: Number.MAX_SAFE_INTEGER,
      seq: Number.MAX_SAFE_INTEGER,
    };
    return grantable([...claims, probe], conflicts).some((c) => c.id === probe.id);
  });
}

/** 줄에 선 요청이 왜 기다리나. */
export type WaitReason =
  /** 쥔 잠금(claimId · 그 모드)과 겹친다 — 그게 풀려야 한다. */
  | { kind: 'conflict'; claimId: string; mode: string }
  /** 쥔 것과는 겹치지 않지만 앞 차례(claimId · 순번)가 막혀 있다 — 엄격한 선착순이라 앞지르지 못한다. */
  | { kind: 'behind'; claimId: string; position: number }
  /** 지금 판정하면 잡힌다 — 다음 쓰기나 1분 쓸기 때 잡힌다(읽기는 판정하지 않는다). */
  | { kind: 'ready' };

/** 줄의 요청마다 기다리는 이유 — grantable 과 같은 순서·같은 규칙으로 걷는다(`ready` = grantable 이 잡아 줄 것). */
export function waitReasons(
  claims: readonly ActiveClaim[],
  conflicts: readonly Pair[],
): Map<string, WaitReason> {
  const held = claims.filter((c) => c.status === 'held');
  const out = new Map<string, WaitReason>();
  let blocked: { claimId: string; position: number } | null = null;
  queueOrder(claims).forEach((q, i) => {
    const clash = held.find((h) => !compatible(h.mode, q.mode, conflicts));
    if (clash) {
      out.set(q.id, { kind: 'conflict', claimId: clash.id, mode: clash.mode });
      blocked ??= { claimId: q.id, position: i + 1 };
    } else if (blocked) {
      out.set(q.id, { kind: 'behind', ...blocked });
    } else {
      out.set(q.id, { kind: 'ready' });
      held.push(q);
    }
  });
  return out;
}

// ─── 기한 · 유예 · 줄 생존 (설계 §6.2·§6.3 · D8) ─────────────────────────────

/**
 * 쥔 잠금이 끝나는 시각 — `max(expiresAt, bootAt + 유예)`. 이 시각이 **지나면** 만료다(아래 heldExpired). 응답의
 * `effectiveExpiresAt` 이 이 값이다 — 화면이 기한 · 유예를 다시 판정하지 않게(리포트 #2211 중-3 · 11-13).
 */
export function heldEndsAt(expiresAt: number, bootAt: number): number {
  return Math.max(expiresAt, bootAt + BOOT_GRACE_MS);
}

/** 쥔 잠금이 끝났나 — `now > max(expiresAt, bootAt + 유예)`. 유예 안에서는 기한이 지났어도 아직 쥔 것이다. */
export function heldExpired(expiresAt: number, now: number, bootAt: number): boolean {
  return now > heldEndsAt(expiresAt, bootAt);
}

/**
 * 줄에 선 요청이 빠지는 시각 — `max(lastSeen, signal, bootAt) + 10분`. 이 시각이 **지나면** 줄 시간 초과다(아래 queueTimedOut).
 * 응답의 `timesOutAt` 이 이 값이다(리포트 #2211 중-3 — 화면이 lastSeenAt 만 보고 다시 판정했다 · 신호 · 유예를 몰랐다).
 */
export function queueTimesOutAt(lastSeenAt: number, bootAt: number, signalAt?: number): number {
  return Math.max(lastSeenAt, bootAt, signalAt ?? -Infinity) + QUEUE_LIVENESS_MS;
}

/**
 * 줄에 선 요청이 소식을 끊었나 — `now − max(lastSeen, signal, bootAt) > 10분`. `signalAt` = 그 에이전트의 생존 신호
 * (2단계 §3 · MCP 로 줄을 선 요청만 넘긴다 — 감싸기 스크립트는 대기 주소로 스스로 잇고, kill -9 뒤 정리(D10)를 지킨다).
 */
export function queueTimedOut(
  lastSeenAt: number,
  now: number,
  bootAt: number,
  signalAt?: number,
): boolean {
  return now > queueTimesOutAt(lastSeenAt, bootAt, signalAt);
}

// ─── 자동 연장 (2단계 · docs/DESIGN-machine-lock-2.md §2 · 소유자 결정 E3) ─────────────────────────────

/** 이보다 짧은 임대는 1분 쓸기로 못 잇는다 — 자동 연장하지 않는다(스스로 연장하겠다는 뜻으로 본다). */
export const AUTO_EXTEND_MIN_LEASE_MIN = 2;
/** 예상을 안 밝힌 잠금의 상한 — 잡힌 시각 + 60분(옛 기본 임대). */
export const AUTO_CAP_NO_EXPECTED_MIN = 60;
/** 상한의 여유 = max(15분, 예상의 50%). 근거: 첫날 예상을 넘긴 1건(45분 → 59분)도 안 걸린다(상한 67.5분). */
export const AUTO_CAP_MARGIN_MIN = 15;
export const AUTO_CAP_MARGIN_RATIO = 0.5;

/** 여유(분) — 예상이 없으면 null(그때 상한은 잡힌 시각 + 60분). */
export const autoCapMarginMin = (expectedMinutes: number | null): number | null =>
  expectedMinutes === null
    ? null
    : Math.max(AUTO_CAP_MARGIN_MIN, expectedMinutes * AUTO_CAP_MARGIN_RATIO);

/**
 * 자동 연장 상한(ms) — `잡힌 시각 + 예상 + 여유`(예상이 없으면 `+ 60분`). 사용자가 `extend_claim` 으로 직접 늘렸으면
 * 상한은 `max(기본 상한, 마지막 직접 연장 끝)` — 밝힌 뜻이 우선이다.
 */
export function autoExtendCap(
  grantedAt: number,
  expectedMinutes: number | null,
  lastDirectEnd: number | null,
): number {
  const margin = autoCapMarginMin(expectedMinutes);
  const base =
    grantedAt + (margin === null ? AUTO_CAP_NO_EXPECTED_MIN : expectedMinutes! + margin) * 60_000;
  return lastDirectEnd === null ? base : Math.max(base, lastDirectEnd);
}

export type AutoExtendDecision =
  | { extend: false }
  /** `reachedCap` = 이번 연장으로 상한에 닿았다. ⚠️ 알림(M5) 시점은 이것이 아니라 capNoticeDue 다(10-13 고침). */
  | { extend: true; expiresAt: number; reachedCap: boolean };

/** 상한 알림(M5)을 끝나기 이만큼 전에 보낸다(2단계 §2 · 10-13 고침). */
export const CAP_NOTICE_LEAD_MIN = 10;

/**
 * 상한 알림(M5)을 지금 보낼까 — 그 잠금이 **허브가 더 늘리지 않는 끝**에 있고(임대 끝 ≥ 상한) 그 끝이 10분 안이면.
 * ⚠️ "상한에 닿는 연장"의 순간에 보내면 안 된다 — 임대를 길게 밝힌 잠금은 한 번의 연장이 곧장 상한까지 가서 알림이
 *    끝나기 1~2시간 전에 간다(10-13 라이브: 임대 150분 핀에 약 2시간 앞서 · 임대 90분 잠금에 66분 앞서 — 정작 이어야 할
 *    때는 알림이 없다). 기본 임대 10분이면 둘이 같은 순간이다.
 * 임대가 2분 미만이면 허브가 늘리는 잠금이 아니라 보내지 않는다(스스로 연장하겠다는 뜻).
 */
export function capNoticeDue(
  c: { expiresAt: number; leaseMinutes: number; cap: number },
  now: number,
): boolean {
  if (c.leaseMinutes < AUTO_EXTEND_MIN_LEASE_MIN) return false;
  return c.expiresAt >= c.cap && c.expiresAt - now <= CAP_NOTICE_LEAD_MIN * 60_000;
}

/**
 * 쥔 잠금(MCP 로 잡은 것만 — 부르는 쪽이 거른다)을 지금 늘릴까:
 *  • 임대 ≥ 2분 · 남은 임대가 **절반 이하** · 새 끝 = `min(마지막 신호 + 임대, 상한)` 이 지금 끝보다 뒤이고 지금보다 뒤
 *  → `expiresAt = 새 끝`. 절반 이하일 때만 늘려서 기록은 반 임대에 한 줄 꼴이다(쉬는 동안의 신호 = 열린 GET 스트림을 1분 쓸기마다 ·
 *    11-02 — 옛 Claude Code 6분 다시 열기는 10-29 SDK keep-alive 뒤로 없다 · signals.ts 신호 자리 1b).
 * ⭐ 새 끝을 `지금 + 임대`가 아니라 **`마지막 신호 + 임대`** 로 잡는다 — 그래야 세션이 죽으면 마지막 신호에서 정확히 임대만큼
 *    (쓸기 지연 1분 포함 약 11분) 뒤에 풀린다. `지금 + 임대`로 잡으면 신호가 임대 안에 있는 동안 한 번 더 늘어 최대 2배를 남긴다
 *    (10-13 구현 중 발견 — 설계의 "약 10분 안에"가 거짓이 된다).
 * 신호가 끊기면 늘리지 않는다 → 기존 판정대로 임대 끝(D8 유예 포함)에 만료된다.
 */
export function decideAutoExtend(
  c: { expiresAt: number; leaseMinutes: number; cap: number },
  signalAt: number | undefined,
  now: number,
): AutoExtendDecision {
  const lease = c.leaseMinutes * 60_000;
  if (c.leaseMinutes < AUTO_EXTEND_MIN_LEASE_MIN || signalAt === undefined)
    return { extend: false };
  if (c.expiresAt - now > lease / 2) return { extend: false };
  const next = Math.min(signalAt + lease, c.cap);
  if (next <= c.expiresAt || next <= now) return { extend: false };
  return { extend: true, expiresAt: next, reachedCap: next >= c.cap };
}

// ─── 잠금을 잃은 동안의 겹침 알림 (2단계 §5 · M6) ─────────────────────────────

/** 이보다 오래전에 끝난 잠금은 알리지 않는다(옛 실행은 끝났다고 본다). */
export const LOST_NOTICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface LostClaim {
  agentId: string;
  mode: string;
  /** 스스로 풀지 않고 끝난 시각(만료·강제 해제). */
  endedAt: number;
}
export interface LaterClaim {
  agentId: string;
  mode: string;
  /** 잡힌 시각 — 줄에서 못 잡은 것은 넘기지 않는다. */
  grantedAt: number | null;
  requestedAt: number;
}
export type LostNoticeDecision =
  /** 알릴 것 없음 — 들고 있는다(남이 아직 안 잡았거나 · 잃은 쪽이 아직 안 돌아왔다). */
  | { kind: 'wait' }
  /** 버린다 — 잃은 쪽이 그 머신을 다시 잡았거나(옛 실행은 끝났다) · 24시간이 지났다. */
  | { kind: 'drop'; reason: 'reclaimed' | 'stale' }
  /** 보낸다 — `overlaps` = 그 잠금이 끝난 뒤 같이 못 도는 모드로 잡은 다른 잠금(잡힌 순서). */
  | { kind: 'send'; overlaps: number[] };

/**
 * 끝난 잠금 하나를 지금 알릴까 — 둘 다일 때 한 번:
 *  ① 그 잠금이 끝난 **뒤에** 같은 머신을 **같이 못 도는 모드의 다른 에이전트 잠금**이 잡았다(`compatible` 로 판정 —
 *     같이 돌아도 되는 모드만 잡았다면 겹쳐도 문제가 없다)
 *  ② 잃은 쪽이 그 잡힘 **뒤에** 신호를 보냈다(읽을 사람이 돌아왔다).
 * "돌아온 첫 신호"만 보지 않는다 — 살아 있는 세션은 끝나자마자 신호가 오는데 그때는 아직 아무도 안 잡았을 수 있고,
 * 남이 몇 분 뒤에 잡으면 그 겹침을 놓친다. 그래서 들고 있다가(wait) 조건이 차면 보낸다.
 * @param later 같은 머신의 다른 잠금들(끝난 것 포함) — 순서 무관 · 반환 `overlaps` 는 이 배열의 index
 */
export function decideLostNotice(
  lost: LostClaim,
  later: readonly LaterClaim[],
  signalAt: number | undefined,
  conflicts: readonly Pair[],
  now: number,
): LostNoticeDecision {
  if (now - lost.endedAt > LOST_NOTICE_WINDOW_MS) return { kind: 'drop', reason: 'stale' };
  // `>=` — 끝난 **그 순간**의 일도 뒤로 친다: 만료를 정리한 판정이 같은 시각에 줄 다음 차례를 잡아 주고(가장 흔한 겹침),
  // 잃은 쪽이 다시 잡는 호출이 옛 잠금의 만료를 같은 시각에 정리한다(10-13 시험이 잡았다 — `>` 면 넘겨받은 잠금을 놓친다).
  if (later.some((c) => c.agentId === lost.agentId && c.requestedAt >= lost.endedAt))
    return { kind: 'drop', reason: 'reclaimed' };
  const overlaps = later
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c }) =>
        c.agentId !== lost.agentId &&
        c.grantedAt !== null &&
        c.grantedAt >= lost.endedAt &&
        !compatible(lost.mode, c.mode, conflicts),
    )
    .sort((a, b) => a.c.grantedAt! - b.c.grantedAt!);
  if (overlaps.length === 0) return { kind: 'wait' };
  if (signalAt === undefined || signalAt <= overlaps[0].c.grantedAt!) return { kind: 'wait' };
  return { kind: 'send', overlaps: overlaps.map((o) => o.i) };
}

export type MinutesCheck = { ok: true; minutes: number } | { ok: false; message: string };

/** 임대(분) — 정수 1~180 · 생략 = LEASE_DEFAULT_MIN(10 · 2단계 전엔 60). 조용히 자르지 않는다(틀린 값이면 거절). */
export function checkLease(v: unknown): MinutesCheck {
  if (v === undefined || v === null) return { ok: true, minutes: LEASE_DEFAULT_MIN };
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > LEASE_MAX_MIN)
    return {
      ok: false,
      message: tr`minutes 는 1~${LEASE_MAX_MIN} 사이의 정수입니다(기본 ${LEASE_DEFAULT_MIN}).`,
    };
  return { ok: true, minutes: v };
}

/** 예상 걸리는 시간(분) — 정수 1~1440 · 생략 가능(그러면 예상 끝 = 임대 끝). */
export function checkExpected(
  v: unknown,
): { ok: true; minutes: number | null } | { ok: false; message: string } {
  if (v === undefined || v === null) return { ok: true, minutes: null };
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > EXPECTED_MAX_MIN)
    return { ok: false, message: tr`expected_minutes 는 1~${EXPECTED_MAX_MIN} 사이의 정수입니다.` };
  return { ok: true, minutes: v };
}

/** 예상 끝 — 잡힌 시각 + 예상 분. 예상이 없거나 임대가 더 길면 임대 끝. */
export function expectedEnd(
  grantedAt: number,
  leaseEnd: number,
  expectedMinutes: number | null,
): number {
  if (expectedMinutes === null) return leaseEnd;
  return Math.max(leaseEnd, grantedAt + expectedMinutes * 60_000);
}
