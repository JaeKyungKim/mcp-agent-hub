// 접속 기기 — 대시보드 "접속 기기" 탭(GET /devices · 설계 docs/DESIGN-devices-page.md · 11-03 소유자 "권장안대로 구현").
// 허브 메모리의 MCP 세션(src/index.ts 의 sessionMeta)을 **주소 × 클라이언트**로 묶는다. 보기 전용 · DB 쓰기 0.
//
// ── 무엇이 어디서 오나 ──────────────────────────────────────────────────────
//  · 지금 열린 세션 = index.ts 가 setLiveSessionSource 로 건네는 함수(머신 잠금 setOpenStreamSessions 와 같은 결 —
//    REST 4001 은 같은 프로세스라 메모리를 바로 읽는다).
//  · 기동 뒤 집계 = 세션이 열릴 때(noteDeviceSessionStart) 수를 세고, 닫힐 때(noteDeviceSessionEnd) 마지막 요청 시각을 남긴다.
//    스크립트 세션은 150ms 안팎이라 "지금 열린 수"는 거의 0 이다 — 그 기기의 스크립트 사용량은 이 집계가 보여 준다.
//    묶음 수 상한(MAX_TALLY_KEYS) — 넘치면 마지막 시각이 가장 오래된 묶음부터 버린다(이름을 매번 바꾸는 스크립트가 메모리를 못 키우게).
//  · 노트북 이름 = 결속된 에이전트 ID 의 agents.laptop — 라우트가 읽어 넘긴다(이 파일은 DB 를 안 본다).
//  · 기록은 기동 뒤부터다(메모리) — 지난 며칠은 test/auth-client/clients-from-logs.cjs.
//
// ⛔ 신원 판정이 아니다 — 에이전트 ID 는 세션이 툴 인자로 밝힌 자기신고(session-log.ts decideBind) · 노트북 이름도 자기신고 ·
//    주소는 기기가 아니다(NAT 뒤 여럿 · 맥은 .110 ↔ .115). 화면도 그렇게 적는다(hub-ui devicesView.ts).
// ⛔ 싣는 것은 clientInfo 이름 · 판과 User-Agent(call-peek.ts 의 safe 를 지난 값)뿐 — 요청 머리 · 토큰 · 인자 · 본문은 이 파일에 오지 않는다.
// ⛔ 2a(OAuth) 전의 화면이다 — 회수 · 끊기는 없다(인증이 없어 끊어도 곧 다시 붙는다). 기기 단위 줄 · 회수는 2a-1(설계 4 절).
import type { ClientPeek } from './call-peek';

/** 대시보드가 고르는 클라이언트 종류 — 사람이 쓰는 Claude 셋과 그 밖(직접 MCP 를 부르는 프로그램 = 스크립트) */
export type ClientKind = 'code_tab' | 'cli' | 'mcp_remote' | 'script';

export interface LiveSession {
  sid: string;
  ip: string;
  startedAt: number;
  lastReqAt: number;
  reqCount: number;
  openStreams: number;
  agentId?: string;
  client?: ClientPeek;
  /** initialize 때 묶인 신원(2a-1 ④ · src/auth/mcp-gate.ts BoundAuth) — 갈래 + 가족 · 기기 토큰 id */
  auth?: { kind: string; ref: string | null };
}

export interface ClientId {
  kind: ClientKind;
  /** 묶는 이름 — Claude 셋은 종류 이름 · mcp-remote 는 앞쪽 이름(claude-ai …) · 스크립트는 clientInfo 이름 */
  name: string;
  version?: string;
}

const VIA_MCP_REMOTE = / \(via mcp-remote[^)]*\)?$/;

/** clientInfo · User-Agent → 종류 · 이름 · 판 (로그 집계 clients-from-logs.cjs 와 같은 가름) */
export function clientIdOf(c: ClientPeek | undefined): ClientId {
  const name = c?.name ?? '';
  const ua = c?.ua ?? '';
  if (/^claude-code\b/.test(name)) {
    return { kind: /claude-desktop/.test(ua) ? 'code_tab' : 'cli', name: 'claude-code', version: c?.version };
  }
  if (/\(via mcp-remote/.test(name)) return { kind: 'mcp_remote', name: name.replace(VIA_MCP_REMOTE, '') || 'mcp-remote', version: c?.version };
  return { kind: 'script', name: name || ua.split('/')[0] || '?', version: c?.version };
}

const tallyKey = (ip: string, id: ClientId) => `${ip}\u0000${id.kind}\u0000${id.name}`;

export interface DeviceTally {
  ip: string;
  id: ClientId;
  versions: Set<string>;
  sessions: number;
  lastSeenAt: number;
}

export const MAX_TALLY_KEYS = 500;
const tally = new Map<string, DeviceTally>();

function tallyOf(ip: string, c: ClientPeek | undefined, at: number): DeviceTally {
  const id = clientIdOf(c);
  const key = tallyKey(ip, id);
  let t = tally.get(key);
  if (!t) {
    if (tally.size >= MAX_TALLY_KEYS) {
      let oldest: string | undefined;
      let oldestAt = Infinity;
      for (const [k, v] of tally) if (v.lastSeenAt < oldestAt) [oldest, oldestAt] = [k, v.lastSeenAt];
      if (oldest !== undefined) tally.delete(oldest);
    }
    t = { ip, id, versions: new Set(), sessions: 0, lastSeenAt: at };
    tally.set(key, t);
  }
  if (id.version) t.versions.add(id.version);
  return t;
}

/** 세션이 열렸다 — 기동 뒤 세션 수 +1 */
export function noteDeviceSessionStart(ip: string, c: ClientPeek | undefined, at: number): void {
  const t = tallyOf(ip, c, at);
  t.sessions++;
  t.lastSeenAt = Math.max(t.lastSeenAt, at);
}

/** 세션이 닫혔다 — 그 세션의 마지막 요청 시각을 남긴다(닫힌 뒤에도 "마지막" 칸이 맞게) */
export function noteDeviceSessionEnd(ip: string, c: ClientPeek | undefined, lastReqAt: number): void {
  const t = tallyOf(ip, c, lastReqAt);
  t.lastSeenAt = Math.max(t.lastSeenAt, lastReqAt);
}

/** 시험만 */
export function resetDeviceTally(): void {
  tally.clear();
}

let liveSource: () => LiveSession[] = () => [];
/** index.ts 가 기동 때 한 번 — 지금 열린 세션 표를 읽는 함수 */
export function setLiveSessionSource(fn: () => LiveSession[]): void {
  liveSource = fn;
}
export function liveSessions(): LiveSession[] {
  return liveSource();
}

// ─── 묶기(순수) ────────────────────────────────────────────────────────────
export interface SessionView {
  ref: string;
  startedAt: string;
  lastReqAt: string;
  reqCount: number;
  openStreams: number;
  agentId: string | null;
  /** 인증 갈래(2a-1 ④ — none · oauth · device · ops) — 카드의 배지 */
  auth: string;
}
export interface ClientView {
  kind: ClientKind;
  name: string;
  versions: string[];
  open: number;
  streams: number;
  sessionsSinceBoot: number;
  lastSeenAt: string;
  agents: string[];
  /** 지금 열린 세션(마지막 요청 순 · SESSIONS_PER_CLIENT 까지 — 넘는 수는 open 으로 안다) */
  sessions: SessionView[];
}
export interface DeviceView {
  ip: string;
  /** 허브 PC 에서 온 접속(루프백 또는 허브 자기 주소) */
  hubPc: boolean;
  /** 루프백(127.0.0.1 · ::1) — 허브 PC 운영 스크립트 자리 · 화면 맨 아래에 접는다 */
  loopback: boolean;
  laptops: string[];
  open: number;
  streams: number;
  lastSeenAt: string;
  clients: ClientView[];
}
export interface DevicesResponse {
  bootedAt: string;
  totals: { openSessions: number; liveAddresses: number; seenAddresses: number };
  devices: DeviceView[];
}

export const SESSIONS_PER_CLIENT = 100;
const iso = (ms: number) => new Date(ms).toISOString();
/** 프로세스 기동 시각 — 한 번만 잰다. 요청마다 `Date.now() − uptime` 을 다시 재면 두 시계가 어긋나 1ms 씩 흔들리고, 그때마다 본문이
 *  달라져 조건부 GET 이 304 를 못 준다(11-03 라이브 실측: 같은 상태에서 .378 → .379 · 200). */
export const BOOTED_AT = Math.round(Date.now() - process.uptime() * 1000);

export function isLoopback(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/**
 * 지금 열린 세션 + 기동 뒤 집계 → 화면 응답. 순서: 지금 열린 세션이 있는 주소 먼저 → 마지막 시각 늦은 순 · 루프백은 맨 뒤.
 * @param hubAddrs 허브 자기 주소(os.networkInterfaces) — 그 주소에서 온 접속은 허브 PC
 * @param laptopOf 에이전트 ID → agents.laptop(없거나 비면 안 싣는다)
 */
export function buildDevices(
  live: LiveSession[],
  seen: Iterable<DeviceTally> = tally.values(),
  hubAddrs: ReadonlySet<string> = new Set(),
  laptopOf: ReadonlyMap<string, string | null> = new Map(),
  bootedAt: number = BOOTED_AT,
): DevicesResponse {
  type Acc = { ip: string; id: ClientId; versions: Set<string>; sessionsSinceBoot: number; lastSeenAt: number; live: LiveSession[] };
  const rows = new Map<string, Acc>();
  const rowOf = (ip: string, id: ClientId) => {
    const key = tallyKey(ip, id);
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { ip, id, versions: new Set(), sessionsSinceBoot: 0, lastSeenAt: 0, live: [] }));
    return r;
  };
  for (const t of seen) {
    const r = rowOf(t.ip, t.id);
    t.versions.forEach((v) => r.versions.add(v));
    r.sessionsSinceBoot += t.sessions;
    r.lastSeenAt = Math.max(r.lastSeenAt, t.lastSeenAt);
  }
  for (const s of live) {
    const id = clientIdOf(s.client);
    const r = rowOf(s.ip, id);
    if (id.version) r.versions.add(id.version);
    r.live.push(s);
    r.lastSeenAt = Math.max(r.lastSeenAt, s.lastReqAt);
  }

  const byIp = new Map<string, ClientView[]>();
  for (const r of rows.values()) {
    const live = [...r.live].sort((a, b) => b.lastReqAt - a.lastReqAt);
    const agents = [...new Set(live.map((s) => s.agentId).filter((a): a is string => !!a))].sort();
    const view: ClientView = {
      kind: r.id.kind,
      name: r.id.name,
      versions: [...r.versions].sort(),
      open: live.length,
      streams: live.reduce((n, s) => n + s.openStreams, 0),
      sessionsSinceBoot: r.sessionsSinceBoot,
      lastSeenAt: iso(r.lastSeenAt),
      agents,
      sessions: live.slice(0, SESSIONS_PER_CLIENT).map((s) => ({
        ref: s.sid.slice(0, 8),
        startedAt: iso(s.startedAt),
        lastReqAt: iso(s.lastReqAt),
        reqCount: s.reqCount,
        openStreams: s.openStreams,
        agentId: s.agentId ?? null,
        auth: s.auth?.kind ?? 'none',
      })),
    };
    const list = byIp.get(r.ip) ?? [];
    list.push(view);
    byIp.set(r.ip, list);
  }

  const devices: DeviceView[] = [...byIp].map(([ip, clients]) => {
    clients.sort((a, b) => b.open - a.open || b.lastSeenAt.localeCompare(a.lastSeenAt) || a.name.localeCompare(b.name));
    const agentIds = new Set(clients.flatMap((c) => c.agents));
    const laptops = [...new Set([...agentIds].map((a) => laptopOf.get(a)).filter((l): l is string => !!l))].sort();
    const loopback = isLoopback(ip);
    return {
      ip,
      hubPc: loopback || hubAddrs.has(ip),
      loopback,
      laptops,
      open: clients.reduce((n, c) => n + c.open, 0),
      streams: clients.reduce((n, c) => n + c.streams, 0),
      lastSeenAt: clients.map((c) => c.lastSeenAt).sort().at(-1) ?? iso(0),
      clients,
    };
  });
  devices.sort(
    (a, b) =>
      Number(a.loopback) - Number(b.loopback) ||
      Number(b.open > 0) - Number(a.open > 0) ||
      b.lastSeenAt.localeCompare(a.lastSeenAt) ||
      a.ip.localeCompare(b.ip),
  );
  return {
    bootedAt: iso(bootedAt),
    totals: {
      openSessions: live.length,
      liveAddresses: devices.filter((d) => d.open > 0).length,
      seenAddresses: devices.length,
    },
    devices,
  };
}
