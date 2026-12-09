// 기동 뒤 안 돌아온 에이전트 — 허브가 뜬 뒤 BOOT_RETURN_DELAY_MS(10분)가 지나면 **한 번**, "허브가 내려가기 전엔 활동했는데
// 기동 뒤 그 ID 로 아직 허브를 부르지 않은 에이전트"를 로그 한 줄(많으면 몇 줄)로 남긴다(hub-backlog #1431 §04 로그 보강 2).
//
// ── 왜 ─────────────────────────────────────────────────────────────────────
// 소유자는 밤에 허브 PC 를 끈다(로그오프 + 절전 · 장애 아님). 아침에 허브가 다시 뜨면 Claude Code 일부는 재접속을 포기한 채
// 남는다(부재가 길면 포기 — 배경 재시도도 밤새 부재는 못 버틴다). 10-23 실례: 04:45 기동 뒤 맥(.110) · 우분투(.115)는 06시까지
// 세션 0 — 그동안 `Session initialized … ip=` 줄을 손으로 뒤져 찾았다.
//
// ── 무엇이 어디에 있나 (10-23 확인 · 이 모듈은 **읽기만** 한다 — 쓰기 · 새 표 0) ──────────────────────────
//  · 에이전트의 마지막 활동 = `agents.last_seen`(ISO+Z) — touchAgent(보내기 · 엔트리 · 파일 … 툴) · register_agent · update_agent
//    가 쓴다. ⚠️ 툴 호출만 센다 — 붙어만 있고 아무것도 안 부르는 세션은 안 바꾼다. REST(대기 주소 inbox)도 안 쓴다.
//  · 세션의 ip · 클라이언트 판 = **메모리(index.ts 의 sessionMeta)와 로그뿐** — DB 어디에도 없다(machine_events.ip · ua 는 대시보드
//    사람 동작만 · MCP 는 비운다). 그래서 **안 돌아온 쪽의 내려가기 전 ip · 판은 이 프로세스가 모른다** → 그 에이전트 칸엔 등록한
//    `laptop` 과 마지막 활동을 싣고, 기동 뒤 붙은 세션의 주소 · 판을 따로 한 줄 싣는다(어느 기계가 안 왔나 = 두 줄을 견준다).
//    내려가기 전 ip 가 필요하면 지난 로그의 `Session bound: … -> <ID> (ip=…)` 를 본다(docs/claude/commands.md).
//
// ── "내려가기 전 활동" = 지워지지 않았고(status ≠ deleted) last_seen 이 [내려간 때 − 24시간, 내려간 때] 안 ──────────────
//  · 내려간 때 = 지난 프로세스의 "살아 있음" 기록(src/mcp/alive-mark.ts · 5분마다 hub_state)과 기동 전 last_seen 최댓값 중 늦은 쪽.
//    살아 있음 기록이 없으면(그 기능 전 · 표 없음) 예전처럼 last_seen 최댓값 — 꺼져 있던 동안엔 last_seen 이 쓰일 수 없으니 DB 가 아는
//    "마지막으로 살아 있던 때"다. 다만 허브가 조용히 떠 있다가 배포되면 그 값은 한참 앞이다(10-29 10:34: 마지막 활동 09:43 · 실제 부재
//    6초 → "기동 51m" · 짧은 재기동을 못 가려 목록 11/12) — 그래서 살아 있음 기록을 더했다(10-29). 줄에 "(살아 있음 기록)"이 붙는다.
//    기동 시각에서 재면(기동 전 N시간) 부재 길이만큼 N 을 늘려야 한다 — 10-22 19:44 → 10-23 04:45 = 9시간 · 주말이면
//    이틀 반. 내려간 때에 붙이면 부재 길이와 무관하다.
//  · 24시간인 까닭: 아침 기동 뒤엔 곧 배포(재기동)가 따른다(10-23: 04:45 → 04:53 → 05:47). 그 사이 먼저 돌아온 에이전트가
//    "내려간 때"를 아침으로 끌어오면 전날 저녁(맥 19:34 · 우분투 19:40 — 라이브 DB 10-23 확인)에 멈춘 쪽은 그로부터 10시간 앞이다
//    — 하룻밤 + 아침 배포를 덮는 길이. 1시간(liveness 의 online 기준)이면 첫 배포 뒤 그들이 벌써 창 밖이다.
//  · 지워진 에이전트는 뺀다 — 기동 때 지워져 있었든 기동 뒤 지워졌든(보고 때 다시 읽는다).
//  ⚠️ "붙어 있었나"는 모른다 — 툴 호출 기록일 뿐이다. 그래서 스스로 일을 마친 에이전트도 실린다(최근 순 · 시각을 함께 싣는다).
//
// ── "돌아옴" = 기동 뒤 (a) 또는 (b) ───────────────────────────────────────────
//  (a) MCP 툴 호출의 **호출자 칸**(session-identity.ts 의 callerOf — from_agent_id · read_messages 의 agent_id)에 그 ID 가 왔다(메모리)
//  (b) last_seen ≥ 기동 — 호출자 칸이 다른 툴(register_agent · ack_entry 의 by_agent_id 등)도 touchAgent 로 여기 남는다.
//  ⛔ 대기 주소(REST inbox)는 안 센다 — curl 루프는 MCP 세션 없이도 돈다(그 에이전트의 툴은 여전히 못 부른다).
//  ⚠️ 다시 붙었지만 아직 아무 툴도 안 부른 세션은 ID 를 모른다 → "안 돌아옴"에 실린다. 세션 줄의 주소로 가른다.
//  ⚠️ 거꾸로, 스크립트(hub_mcp.py · mcp-call.cjs …)가 같은 ID 로 툴을 부르면 Claude Code 가 안 붙었어도 "돌아옴"이다.
//
// ── 짧은 재기동은 목록을 안 싣는다 (10-23 검토) ─────────────────────────────────
//  내려간 때(마지막 활동)부터 기동까지가 BOOT_RETURN_MIN_GAP_MS(10분) 미만이면 한 줄("짧은 재기동 — 목록 생략")만. 낮 배포(부재 4~7초)
//  마다 24시간 창의 거의 전부가 후보가 되고, inbox 로만 기다리다 10분 안에 툴을 안 부른 쪽이 "안 돌아옴"으로 실려(라이브 읽기: 24시간
//  안 13 · 1시간 안 2) 배포마다 ~11/13 이 찍히면 아무도 안 본다. 이 로그의 목적은 밤사이 꺼진 뒤 아침에 안 붙은 기계다.
//  ⚠️ 그 대가: 아침 기동 뒤 10분 안에 배포하면(기동 보고가 뜨기 전에 프로세스가 바뀐다) 다음 기동은 "짧은 재기동"이라 그 아침 목록이
//  안 남는다 — 그땐 세션 줄 대신 `Session initialized … ip=` 를 본다(docs/claude/commands.md).
//  줄마다 "내려가기 N 전"(내려간 때 − 그 에이전트의 마지막 활동)을 싣는다 — 내려가기 직전까지 쓰던 쪽과 일을 마친 쪽을 가른다.
//
// 로그 접두사는 `[Return]` — 기동 줄의 `[Boot]`(start-server.js · 묶은 판)과 섞이지 않게. 읽는 법의 정본 = docs/claude/commands.md.
//
// ⛔ 생존 신호(머신 잠금 · src/machines/signals.ts) · touchAgent · liveness sweeper 와 무관하다 — 그쪽을 읽지도 바꾸지도 않는다.
// ⛔ 인자 값 · 본문은 모으지 않는다 — 호출자 ID(callerOf) · 세션 주소 · clientInfo name/version(call-peek.ts 경계) 뿐.
import { db } from '../db';
import { agents } from '../db/schema';
import { normalizeTs, localIso } from '../util/local-time';
import { fmtDuration } from './session-log';
import type { ClientPeek } from './call-peek';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

/** 기동 뒤 이만큼 지나 한 번 본다 — 머신 잠금의 기동 유예(D8 · src/machines/rules.ts BOOT_GRACE_MS)와 같은 근거: 클라이언트가
 *  다시 붙어 차오르는 시간. 덮어쓰기는 호출부(index.ts · `HUB_BOOT_RETURN_MS`) — 순수 판정에 env 를 들이지 않는다. */
export const BOOT_RETURN_DELAY_MS = 10 * 60 * 1000;
/** "내려가기 전 활동"의 창 — 내려간 때(기동 전 마지막 활동)에서 거슬러 이만큼(근거는 머리 주석). */
export const BOOT_RETURN_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/** 내려간 때(마지막 활동)부터 기동까지 이보다 짧으면 "짧은 재기동" — 목록을 안 싣는다(근거는 머리 주석). */
export const BOOT_RETURN_MIN_GAP_MS = 10 * 60 * 1000;
/** 한 줄에 싣는 에이전트 수 — 넘으면 다음 줄로 잇는다. */
export const MAX_AGENTS_PER_LINE = 10;
/** 안 돌아온 에이전트 줄 수 상한 — 넘으면 마지막 줄에 "외 N". */
export const MAX_AGENT_LINES = 5;

/** 맵 상한 — 이상한 본문 · 주소가 메모리를 부풀리지 못하게(보고 뒤엔 비운다). */
const MAX_CALLERS = 5000;
const MAX_IPS = 64;
const MAX_CLIENTS_PER_IP = 8;
const MAX_ID_CHARS = 200;

export interface AgentRow {
  id: string;
  laptop: string | null;
  status: string | null;
  lastSeen: string | null;
}

export interface Candidate {
  id: string;
  laptop: string | null;
  lastSeenMs: number;
}

const msOf = (s: string | null): number | null => {
  const iso = normalizeTs(s);
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
};

/** 내려간 때를 무엇으로 셌나 — 살아 있음 기록(alive-mark.ts) · 마지막 에이전트 활동. */
export type DownFrom = 'alive' | 'activity';

/**
 * 기동 때 — "내려가기 전 활동"한 에이전트를 고른다. 순수.
 * `downAt` = 살아 있음 기록(`aliveAt` · 기동 전 것만)과 기동 전 last_seen 최댓값 중 늦은 쪽(둘 다 없으면 null — 견줄 것 없음).
 * 아무도 활동하지 않았으면 후보는 없다(살아 있음 기록만으로는 목록이 생기지 않는다). 최근 순(같으면 ID 순).
 */
export function pickBeforeDown(
  rows: readonly AgentRow[],
  bootAt: number,
  lookbackMs: number = BOOT_RETURN_LOOKBACK_MS,
  aliveAt: number | null = null,
): { downAt: number | null; downFrom: DownFrom | null; candidates: Candidate[] } {
  const seen: Candidate[] = [];
  for (const r of rows) {
    if (r.status === 'deleted') continue;
    const ms = msOf(r.lastSeen);
    if (ms === null || ms >= bootAt) continue;
    seen.push({ id: r.id, laptop: r.laptop, lastSeenMs: ms });
  }
  if (seen.length === 0) return { downAt: null, downFrom: null, candidates: [] };
  const lastActivity = Math.max(...seen.map((c) => c.lastSeenMs));
  const alive = aliveAt !== null && Number.isFinite(aliveAt) && aliveAt < bootAt ? aliveAt : null;
  const downFrom: DownFrom = alive !== null && alive >= lastActivity ? 'alive' : 'activity';
  const downAt = downFrom === 'alive' ? (alive as number) : lastActivity;
  const candidates = seen
    .filter((c) => c.lastSeenMs >= downAt - lookbackMs)
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs || a.id.localeCompare(b.id));
  return { downAt, downFrom, candidates };
}

/**
 * 보고 때 — 후보 중 아직 안 돌아온 쪽. 순수. `rowsNow` = 지금 다시 읽은 agents(기동 뒤 지워졌나 · last_seen ≥ 기동인가).
 * `total` = 지금도 지워지지 않은 후보 수(분모). 표에서 사라진 후보도 뺀다(에이전트가 아니다).
 */
export function decideReturn(
  candidates: readonly Candidate[],
  rowsNow: readonly AgentRow[],
  callers: ReadonlySet<string>,
  bootAt: number,
): { unreturned: Candidate[]; total: number } {
  const now = new Map(rowsNow.map((r) => [r.id, r]));
  const unreturned: Candidate[] = [];
  let total = 0;
  for (const c of candidates) {
    const r = now.get(c.id);
    if (!r || r.status === 'deleted') continue;
    total++;
    const ms = msOf(r.lastSeen);
    if (callers.has(c.id) || (ms !== null && ms >= bootAt)) continue;
    unreturned.push(c);
  }
  return { unreturned, total };
}

/** 허브 현지 `MM-DD HH:MM` — 로그 앞의 pm2 시각(현지)과 같은 눈금. */
const hhmm = (ms: number): string => {
  const l = localIso(new Date(ms).toISOString());
  return l ? l.slice(5, 16).replace('T', ' ') : '?';
};

/** 내려간 때(마지막 활동)부터 기동까지가 짧은가 — 그러면 목록을 안 싣는다. 내려간 때를 모르면 짧지 않다. 순수. */
export const isShortRestart = (downAt: number | null, bootAt: number, minGapMs: number = BOOT_RETURN_MIN_GAP_MS): boolean =>
  downAt !== null && bootAt - downAt < minGapMs;

/** `last=<현지 시각> · 내려가기 <얼마> 전` — 내려가기 직전까지 쓰던 쪽과 일을 마친 쪽을 가른다. */
const agentEntry = (c: Candidate, downAt: number): string => {
  const d = downAt - c.lastSeenMs;
  return `${c.id}(${c.laptop ? `laptop=${c.laptop}, ` : ''}last=${hhmm(c.lastSeenMs)} · 내려가기 ${d < 1000 ? '0s' : fmtDuration(d)} 전)`;
};

export interface FormatOptions {
  lookbackMs?: number;
  minGapMs?: number;
  perLine?: number;
  maxLines?: number;
}

/**
 * 보고 줄. 순수. 짧은 재기동이면 "목록 생략" 한 줄 · 안 돌아온 쪽이 없으면 "모두 돌아옴" 한 줄 · 많으면 MAX_AGENTS_PER_LINE 씩
 * 이어 찍고 MAX_AGENT_LINES 를 넘는 몫은 마지막 줄에 "외 N".
 */
export function formatBootReturn(
  r: { unreturned: readonly Candidate[]; total: number; downAt: number | null; bootAt: number; downFrom?: DownFrom | null },
  elapsedMs: number,
  o: FormatOptions = {},
): string[] {
  const lookbackMs = o.lookbackMs ?? BOOT_RETURN_LOOKBACK_MS;
  const minGapMs = o.minGapMs ?? BOOT_RETURN_MIN_GAP_MS;
  const perLine = o.perLine ?? MAX_AGENTS_PER_LINE;
  const maxLines = o.maxLines ?? MAX_AGENT_LINES;
  const head = `[Return] 기동 뒤 ${fmtDuration(elapsedMs)} —`;
  if (r.downAt === null || r.total === 0)
    return [`${head} 모두 돌아옴 (내려가기 전 ${fmtDuration(lookbackMs)} 안에 활동한 에이전트 없음)`];
  const downAt = r.downAt;
  // 살아 있음 기록으로 셌으면 밝힌다 — 마지막 활동으로 센 줄(그 기능 전 · 기록 없음)은 예전과 바이트까지 같다
  const gap = `내려간 때 ${hhmm(downAt)}${r.downFrom === 'alive' ? '(살아 있음 기록)' : ''} → 기동 ${fmtDuration(r.bootAt - downAt)}`;
  if (isShortRestart(downAt, r.bootAt, minGapMs))
    return [`${head} 짧은 재기동(${gap} < ${fmtDuration(minGapMs)}) — 목록 생략`];
  const span = `${gap} · 그 전 ${fmtDuration(lookbackMs)}`;
  if (r.unreturned.length === 0) return [`${head} 모두 돌아옴 (${r.total}/${r.total} · ${span})`];
  const n = r.unreturned.length;
  const shown = r.unreturned.slice(0, perLine * maxLines);
  const lines: string[] = [];
  for (let i = 0; i < shown.length; i += perLine) {
    const chunk = shown.slice(i, i + perLine).map((c) => agentEntry(c, downAt)).join(', ');
    lines.push(
      i === 0
        ? `${head} 안 돌아온 에이전트 ${n}/${r.total} (${span}): ${chunk}`
        : `[Return] 안 돌아온 에이전트 (계속 ${i + 1}~${Math.min(i + perLine, shown.length)}/${n}): ${chunk}`,
    );
  }
  if (n > shown.length) lines[lines.length - 1] += ` … 외 ${n - shown.length}`;
  return lines;
}

interface IpSessions {
  n: number;
  clients: Map<string, number>;
}

/** `name version`(clientInfo) — 없으면 User-Agent · 둘 다 없으면 `?`. call-peek 이 이미 제어문자를 지우고 64자로 잘랐다. */
export const clientLabel = (c: ClientPeek): string =>
  [c.name, c.version].filter(Boolean).join(' ') || (c.ua ? `ua=${c.ua}` : '?');

/** 기동 뒤 붙은 세션 줄. 순수. 세션 수가 많은 주소부터(같으면 주소 순) · 주소마다 판별 세션 수. */
export function formatBootSessions(byIp: ReadonlyMap<string, IpSessions>): string {
  const total = [...byIp.values()].reduce((s, v) => s + v.n, 0);
  if (total === 0) return '[Return] 기동 뒤 붙은 세션 0';
  const ips = [...byIp.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  const part = ([ip, v]: [string, IpSessions]) => {
    const cs = [...v.clients.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([c, k]) => (k > 1 ? `${c} ×${k}` : c))
      .join(', ');
    return `${ip} ×${v.n}(${cs})`;
  };
  return `[Return] 기동 뒤 붙은 세션 ${total} — ${ips.map(part).join(' · ')}`;
}

// ─── 메모리 — 시작부터 보고까지만 모은다(보고 뒤엔 비우고 멈춘다) ───────────────────

let collecting = false;
const callers = new Set<string>();
const sessionsByIp = new Map<string, IpSessions>();

/** 기동 뒤 툴 호출의 호출자 ID(index.ts 가 callerOf 로 뽑아 준다). 보고 전에만 모은다. */
export function noteBootCaller(agentId: string | undefined): void {
  if (!collecting || !agentId || agentId.length > MAX_ID_CHARS) return;
  if (callers.size < MAX_CALLERS) callers.add(agentId);
}

/** 기동 뒤 initialize 된 세션 하나 — 주소와 클라이언트(clientInfo). 보고 전에만 모은다. */
export function noteBootSession(ip: string, client: ClientPeek): void {
  if (!collecting) return;
  let v = sessionsByIp.get(ip);
  if (!v) {
    if (sessionsByIp.size >= MAX_IPS) return;
    sessionsByIp.set(ip, (v = { n: 0, clients: new Map() }));
  }
  v.n++;
  const label = clientLabel(client);
  if (v.clients.has(label) || v.clients.size < MAX_CLIENTS_PER_IP) v.clients.set(label, (v.clients.get(label) ?? 0) + 1);
  else v.clients.set('기타', (v.clients.get('기타') ?? 0) + 1);
}

/** 지금 모으는 중인가 · 모은 크기 — 시험이 "보고 뒤엔 비우고 멈춘다"를 본다(값은 싣지 않는다). */
export const bootReturnMemory = (): { collecting: boolean; callers: number; ips: number } => ({
  collecting,
  callers: callers.size,
  ips: sessionsByIp.size,
});

const readAgentsFromDb = (): AgentRow[] =>
  db
    .select({ id: agents.id, laptop: agents.laptop, status: agents.status, lastSeen: agents.lastSeen })
    .from(agents)
    .all();

export interface BootReturnOptions {
  delayMs?: number;
  lookbackMs?: number;
  minGapMs?: number;
  now?: () => number;
  readAgents?: () => AgentRow[];
  log?: (line: string) => void;
  /** 지난 프로세스의 살아 있음 기록(src/mcp/alive-mark.ts 의 readAliveAt · 기동 때 **쓰기 전에** 읽은 값) — 없으면 마지막 활동으로 센다 */
  aliveAt?: number | null;
}

/**
 * 기동 때 한 번(index.ts 의 listen 콜백 — 요청을 받기 전). 지금 agents 를 읽어 후보를 잡고, `delayMs` 뒤 한 번 보고한다.
 * ⭐ 타이머는 unref — 이 보고 때문에 프로세스가 종료를 못 하는 일은 없다. 읽기가 실패해도 허브 기동 · 타이머 콜백을 죽이지 않는다
 * (콜백 안의 예외는 프로세스를 내린다). 돌려준 타이머는 시험이 본다.
 */
export function startBootReturnReport(opts: BootReturnOptions = {}): NodeJS.Timeout | null {
  const now = opts.now ?? Date.now;
  const readAgents = opts.readAgents ?? readAgentsFromDb;
  const out = opts.log ?? ((line: string) => log(EV.bootReturn.line, { line }));
  const delayMs = opts.delayMs ?? BOOT_RETURN_DELAY_MS;
  const lookbackMs = opts.lookbackMs ?? BOOT_RETURN_LOOKBACK_MS;
  const bootAt = now();
  let picked: ReturnType<typeof pickBeforeDown>;
  try {
    picked = pickBeforeDown(readAgents(), bootAt, lookbackMs, opts.aliveAt ?? null);
  } catch (e) {
    log(EV.bootReturn.skipped, { message: errorMessage(e) }, { err: e });
    return null;
  }
  callers.clear();
  sessionsByIp.clear();
  collecting = true;
  const timer = setTimeout(() => {
    try {
      const r = decideReturn(picked.candidates, readAgents(), callers, bootAt);
      const fmt = { lookbackMs, minGapMs: opts.minGapMs };
      for (const line of formatBootReturn({ ...r, downAt: picked.downAt, downFrom: picked.downFrom, bootAt }, now() - bootAt, fmt)) out(line);
      // 짧은 재기동이면 세션 줄도 안 싣는다 — 배포마다 찍히는 줄을 한 줄로(머리 주석)
      if (!isShortRestart(picked.downAt, bootAt, opts.minGapMs)) out(formatBootSessions(sessionsByIp));
    } catch (e) {
      log(EV.bootReturn.failed, { message: errorMessage(e) }, { err: e });
    } finally {
      collecting = false;
      callers.clear();
      sessionsByIp.clear();
    }
  }, delayMs);
  timer.unref();
  return timer;
}
