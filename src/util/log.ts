// 허브 로거(2026-10-28 · 소유자 "로거가 없다면 이번에 적용 · 로그 없는 곳(에러 · 크리티컬 · 워닝) 보강 · 하드코딩 문구 개선").
//
// 그 전: console.log 109 · console.error 23 · console.warn 6 곳이 수준 없이 바로 찍었다 — 어느 파일(out · error)에 있는지로는 수준을
// 못 가렸고(정보 줄이 error 쪽에 · 경고 줄이 out 쪽에), 툴 오류 · 툴 안의 예외 · REST 5xx · 죽는 예외는 아무 데도 안 남았다.
// 1차(10-28)는 경고 · 에러 줄과 기동 줄을, 2차(10-29)는 남은 정보 줄 60곳을 옮겼다 — 이제 src 의 줄은 모두 여기를 지난다.
//
// 규칙:
//   · 출력 모양은 예전 그대로 `[태그] 본문`(pm2 가 시각을 붙인다) — 문서(docs/claude/commands.md) · grep · 문구를 붙잡는 시험이 그 모양에 기댄다.
//   · 수준 → 흐름: debug(HUB_LOG_DEBUG=1 일 때만) · info · warn → stdout(out 로그) / error · critical → stderr(error 로그 = 진짜 문제만).
//   · 경고 이상은 줄 끝에 ` · code=<사건 키>` — 찾고 셀 수 있게. 5분마다 `[Log] Issues(5m)` 한 줄이 수준 × 키로 센다(0 이면 안 찍는다).
//   · 같은 키(+ group)가 한 창(요약 주기) 안에 perWindow 를 넘으면 찍지 않고 세기만 한다(요약에 "안 찍음 N") · perWindow 0 = 세기만.
//   · 에러 이상에 Error 를 넘기면 그 스택을 한 창에 한 번(같은 키 · 같은 메시지) 더 찍는다.
//   · ⛔ 로거는 던지지 않는다 — 문구 함수나 출력이 실패하면 console.error 한 줄로 떨어진다(기록 실패를 기록하려다 죽지 않게).
//   · 문구는 사건 목록(src/util/log-events.ts) 한 곳에 — 자리마다 템플릿을 새로 쓰지 않는다 · 값은 그 자리에서 가려서 넘긴다(인자 값은
//     src/mcp/call-peek.ts 의 safe 경계 — 로거는 받은 값을 그대로 싣는다).
//   · 흐름은 부를 때마다 console.log / console.error 로 낸다 — 시험이 console 을 붙잡아 문구를 본다(바꿔 끼우기 = setLogSinksForTest).

export type Level = 'debug' | 'info' | 'warn' | 'error' | 'critical';

const RANK: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };

export interface LogDef<F> {
  /** 사건 키 — 소문자 점 이름(`files.download.done`) · 경고 이상 줄 끝의 code= · 요약의 키 */
  key: string;
  level: Level;
  /** `[태그]` 의 안쪽 · 빈 글이면 문구가 태그까지 들고 있다(형식 함수가 만든 줄을 그대로 — 시험이 그 바이트를 붙잡는다) */
  tag: string;
  text: (f: F) => string;
  /** 한 창에 그룹마다 이만큼만 찍는다(그 뒤는 세기만) · 없으면 다 찍는다 · 0 = 세기만 */
  perWindow?: number;
}

export function event<F = void>(key: string, level: Level, tag: string, text: (f: F) => string, perWindow?: number): LogDef<F> {
  return { key, level, tag, text, perWindow };
}

export interface LogOptions {
  /** 에러 이상 — 스택을 한 창에 한 번 더 찍는다 */
  err?: unknown;
  /** perWindow 를 셀 묶음(예: 툴 + 코드 · 주소) — 요약에 상위 셋이 실린다 */
  group?: string;
}

interface Sinks {
  out: (line: string) => void;
  err: (line: string) => void;
}
const DEFAULT_SINKS: Sinks = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};
let sinks: Sinks = DEFAULT_SINKS;

/** 시험용 — 흐름을 바꿔 끼운다 · 돌려준 함수로 되돌린다. */
export function setLogSinksForTest(s: Partial<Sinks>): () => void {
  const prev = sinks;
  sinks = { ...prev, ...s };
  return () => {
    sinks = prev;
  };
}

const debugOn = () => process.env.HUB_LOG_DEBUG === '1';

/** 한 창의 셈 — 키마다(수준 · 찍은 수 · 안 찍은 수 · 그룹별 수) */
interface KeyCount {
  level: Level;
  n: number;
  suppressed: number;
  groups: Map<string, number>;
}
let window = new Map<string, KeyCount>();
const stacksSeen = new Set<string>();

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function log<F>(d: LogDef<F>, f: F, opts: LogOptions = {}): void {
  try {
    if (d.level === 'debug' && !debugOn()) return;
    const rank = RANK[d.level];
    let c = window.get(d.key);
    if (!c) {
      c = { level: d.level, n: 0, suppressed: 0, groups: new Map() };
      window.set(d.key, c);
    }
    c.n++;
    const g = opts.group ?? '';
    const inGroup = (c.groups.get(g) ?? 0) + 1;
    c.groups.set(g, inGroup);
    if (d.perWindow !== undefined && inGroup > d.perWindow) {
      c.suppressed++;
      return;
    }
    const body = d.text(f);
    let line = d.tag ? `[${d.tag}] ${body}` : body;
    if (rank >= RANK.warn) line += ` · code=${d.key}`;
    const sink = rank >= RANK.error ? sinks.err : sinks.out;
    sink(line);
    if (opts.err !== undefined && rank >= RANK.error) {
      const stack = opts.err instanceof Error ? opts.err.stack : undefined;
      const seen = `${d.key}|${errorMessage(opts.err)}`;
      if (stack && !stacksSeen.has(seen)) {
        stacksSeen.add(seen);
        sinks.err(stack);
      }
    }
  } catch (e) {
    try {
      console.error(`[Log] 로그를 못 찍었다: ${d?.key ?? '?'} — ${errorMessage(e)}`);
    } catch {
      /* 더 할 수 있는 것이 없다 */
    }
  }
}

/** 한 창의 경고 이상 셈 — 키 하나 = 한 줄. top = 묶음(group) 위 셋(줄 글에만 · ⛔ DB 에는 안 싣는다 — 주소 · 경로가 섞인다) */
export interface IssueCount {
  key: string;
  level: Level;
  n: number;
  suppressed: number;
  top: Array<[string, number]>;
}

/**
 * 한 창의 셈을 꺼낸다 — 경고 이상만 · 많은 키부터 · 셈을 비운다(다음 창). `[Log] Issues(5m)` 줄(formatIssueSummary)과
 * 관리 탭 오류 · 경고 표(src/admin/stats.ts noteIssueWindow · drizzle/0047)가 **같은 꺼냄**을 쓴다 — 두 셈이 갈라지지 않게.
 */
export function takeIssueCounts(): IssueCount[] {
  const cur = window;
  window = new Map();
  stacksSeen.clear();
  return [...cur.entries()]
    .filter(([, c]) => RANK[c.level] >= RANK.warn)
    .sort((a, b) => b[1].n - a[1].n)
    .map(([key, c]) => ({
      key,
      level: c.level,
      n: c.n,
      suppressed: c.suppressed,
      top: [...c.groups.entries()]
        .filter(([g]) => g !== '')
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3),
    }));
}

/** 한 창의 셈을 줄 하나로 — 경고 이상만 · 없으면 null · 셈을 비운다(다음 창). */
export function takeIssueSummary(): string | null {
  return formatIssueSummary(takeIssueCounts());
}

/** `[Log] Issues(5m)` 의 본문(takeIssueCounts 의 결과로) — 없으면 null */
export function formatIssueSummary(counts: readonly IssueCount[]): string | null {
  const byLevel = new Map<Level, { total: number; parts: string[] }>();
  for (const c of counts) {
    const top = c.top.map(([g, n]) => `${g} ×${n}`);
    const extra = [c.suppressed ? `안 찍음 ${c.suppressed}` : '', top.length ? top.join(' · ') : ''].filter(Boolean).join(' · ');
    const slot = byLevel.get(c.level) ?? { total: 0, parts: [] };
    slot.total += c.n;
    slot.parts.push(`${c.key} ${c.n}${extra ? `(${extra})` : ''}`);
    byLevel.set(c.level, slot);
  }
  if (!byLevel.size) return null;
  const order: Level[] = ['critical', 'error', 'warn'];
  return order
    .filter((l) => byLevel.has(l))
    .map((l) => {
      const s = byLevel.get(l)!;
      return `${l} ${s.total} — ${s.parts.join(' / ')}`;
    })
    .join(' | ');
}

/** 시험용 — 창의 셈을 비운다. */
export function resetLogWindowForTest(): void {
  window = new Map();
  stacksSeen.clear();
}

/**
 * 주기 작업 감싸기 — 한 번 실패해도 프로세스를 내리지 않고(타이머 콜백의 예외는 프로세스를 내린다) error 로 남긴 뒤 다음 차례에 다시 돈다.
 * 실패 사건은 부르는 쪽이 준다(EV.job.failed — 순환 import 를 피하려고 여기서 목록을 안 부른다).
 */
export function guardJob(
  name: string,
  fn: () => unknown,
  failed: LogDef<{ job: string; message: string }>,
): () => void {
  return () => {
    try {
      const r = fn();
      if (r && typeof (r as Promise<unknown>).catch === 'function') {
        (r as Promise<unknown>).catch((e) => log(failed, { job: name, message: errorMessage(e) }, { err: e, group: name }));
      }
    } catch (e) {
      log(failed, { job: name, message: errorMessage(e) }, { err: e, group: name });
    }
  };
}
