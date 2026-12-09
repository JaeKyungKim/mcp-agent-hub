// 머신 잠금 2단계 — **생존 신호**(설계 docs/DESIGN-machine-lock-2.md §1 · 소유자 결정 E3).
//
// 무엇: "그 에이전트 ID 로 허브에 실제로 요청이 왔다"는 마지막 시각 하나 — `lastSignal[agentId]`.
// 쓰는 곳: 쥔 잠금의 자동 연장(MCP 잠금만) · 줄에 선 요청의 생존(MCP 잠금만) · 잠금을 잃은 쪽이 돌아왔나(M6).
//
// ⛔ 계약:
//  • **메모리만** — 요청 경로에서 DB 쓰기 0 · 트랜잭션 0. inbox 무쓰기 계약(test/inbox.test.ts)을 그대로 지킨다.
//    신호로 생기는 쓰기(연장·알림)는 전부 판정하는 자리(settle · 1분 쓸기)가 한다.
//  • 온라인 표시(agents.status)는 건드리지 않는다(10-06 결정 · touchAgent 와 다른 길).
//  • 허브가 재기동하면 비어 있다 → 기동 뒤 10분 유예(D8) 안에 클라이언트가 다시 붙어 차오른다.
// ⚠️ 신호는 "그 ID 로 요청하는 무언가가 살아 있다"는 뜻이지 명령이 살아 있다는 뜻이 아니다 — 그래서 자동 연장에 상한이 있다(§2).
//
// 신호가 들어오는 자리(전부 이 모듈을 부른다):
//  1. MCP 세션의 요청(툴 호출·새 GET 스트림) — 그 세션이 툴 호출의 **호출자 칸**(from_agent_id · read_messages 의 agent_id —
//     principal.ts 의 acceptedCallerOf)에 쓴 ID 중 세션 신원(또는 파생 역할)으로 받아들인 것 **전부**(신원 검사에 떨어진 ID 는
//     뺀다 · 파생 역할이 잠금을 쥘 수 있다 · 세션 첫 신원 하나만이 아니다). index.ts.
//  1b. **열린 GET 스트림** — 1분 쓸기가 판정 직전에 `noteOpenStreams()` 로(아래 · 11-02 소유자 "(a) 로 고치기"). 신호의 뜻은 1 과 같다
//     (그 세션이 쓴 · 받아들인 ID 전부 + 넘겨받은 ID(1c) · 세션이 끝나면 멈춤).
//     왜: 옛 쉬는 동안의 신호는 Claude Code 가 GET 스트림을 6.0분마다(99% · 10-08~13 간격 4,532개) **다시 여는** 리듬이었다.
//     10-29 07:25 SDK 1.32.2 가 GET 스트림에 15초마다 keep-alive 를 쓰면서 다시 열기가 사라졌다(닫힘 줄 하루 약 2,000 → 15) →
//     툴 호출 없이 쉬는 MCP 잠금 보유자는 마지막 호출에서 약 11분 뒤 만료되고, 줄 선 MCP 요청은 10분 뒤 빠지게 됐다(11-02 점검 ·
//     그때까지 실제 만료 0 — 보유자들이 임대를 밝히거나 inbox · 툴로 신호를 냈다). src/machines/CLAUDE.md 가 적어 둔
//     "GET 에 keepalive 를 넣으려면 신호를 먼저 옮긴다"가 의존성 판 올림에서 빠졌던 것을 여기서 옮긴다.
//     ⚠️ "클라이언트(창)가 살아 있다"는 신호다 — 명령이 끝났는지는 모른다(옛 6분 다시 열기와 같은 뜻 · 상한 §2 가 막는다).
//  1c. **넘김**(리포트 #2211 M1 · 묶음 C · 11-12 · 아래 절) — 1 · 1b 는 그 세션이 쓴 ID 에만 간다. 재접속 직후 클라이언트가 세션을 여럿 열고
//     툴은 X 로, 창의 스트림은 Y 로 가면 Y 의 스트림은 아무의 신호도 아니었다(11-07 19:49 · 10-26 — 살아 있는 창의 잠금이 임대 끝에 풀림).
//  2. 머신 툴의 신원 확인(src/tools/machines.ts — 세션 길을 안 거치는 시험 하네스에서도 잡기 자체가 신호다)
//  3. REST `GET /agents/:id/inbox` — 있는 에이전트일 때만(404 인 ID 는 적지 않는다)
//  4. 머신 REST(잡기·연장·풀기·대기)
import { nowMs } from './clock';
import { log } from '../util/log';
import { EV } from '../util/log-events';

/** 세션 하나가 신호를 보낼 수 있는 ID 수 상한 — 이상한 본문이 맵을 부풀리지 못하게. */
const MAX_IDS_PER_SESSION = 16;
/** 맵 상한 — 넘으면 오래된 것부터 버린다(정상 운영은 에이전트 수 = 수백). */
const MAX_AGENTS = 5000;
/** 이보다 오래된 신호는 어떤 판정에도 안 쓰인다(임대 최대 180분 · 잃음 알림 24시간 중 가장 긴 것). */
export const SIGNAL_KEEP_MS = 24 * 60 * 60 * 1000;

const last = new Map<string, number>();
const sessionIds = new Map<string, Set<string>>();
// 넘김(신호 자리 1c · 아래 절)의 자리 — 그 세션이 처음 신원을 밝힌 때 · 맡았지만 아직 스스로 밝히지 않은 묶음(X 마다 하나 · 신호는 낸다) ·
// 창 안의 스트림 열림 · 결속 뒤 곧 끊겨 맡길 것이 남은 세션.
const boundAt = new Map<string, number>();
const entrusted = new Map<string, { from: string; ids: Set<string> }[]>();
let recentOpens: Opened[] = [];
let orphans: Orphan[] = [];

const idOk = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 200;

/** 그 에이전트가 지금 살아 있다고 적는다. */
export function noteSignal(agentId: string | null | undefined, at: number = nowMs()): void {
  if (!idOk(agentId)) return;
  last.delete(agentId); // 넣는 순서 = 오래된 순서(상한 때 앞에서부터 버린다)
  last.set(agentId, at);
  if (last.size > MAX_AGENTS) {
    const oldest = last.keys().next().value;
    if (oldest !== undefined) last.delete(oldest);
  }
}

/** 그 에이전트의 마지막 신호(ms) — 없으면 undefined. */
export const signalAt = (agentId: string): number | undefined => last.get(agentId);

/**
 * MCP 세션의 요청 하나 — `caller` 가 있으면 그 세션의 ID 목록에 더하고, 목록 전부에 신호를 적는다.
 * caller 가 없는 요청(GET 스트림 열기 · 호출자 칸이 없는 툴)도 그 세션이 이미 쓴 ID 들의 신호다.
 * 넘겨받은 ID(아래 넘김 절)도 그 세션의 신호다 — 세션이 처음 신원을 밝히면 그때 맡김을 확정하거나 거둔다.
 */
export function noteSessionRequest(sid: string, caller: string | undefined): void {
  let ids = sessionIds.get(sid);
  if (idOk(caller)) {
    const first = !ids;
    if (!ids) {
      sessionIds.set(sid, (ids = new Set()));
      boundAt.set(sid, nowMs());
    }
    if (ids.size < MAX_IDS_PER_SESSION) ids.add(caller);
    if (first) settleEntrusted(sid, caller, ids);
  }
  const held = entrusted.get(sid);
  if (!ids && !held) return;
  const at = nowMs();
  if (ids) for (const id of ids) noteSignal(id, at);
  if (held) for (const e of held) for (const id of e.ids) noteSignal(id, at);
}

/** 세션이 끝나면 그 세션의 ID 목록을 지운다(신호 자체는 남는다 — 끝난 뒤에도 "마지막으로 본 시각"이다). 넘김의 자리도 같이. */
export function forgetSessionSignals(sid: string): void {
  sessionIds.delete(sid);
  boundAt.delete(sid);
  entrusted.delete(sid);
  recentOpens = recentOpens.filter((r) => r.sid !== sid); // 끝난 세션은 넘겨받을 수 없다(끊긴 X 의 넘길 것은 창 안에서 그대로 산다)
}

// ── 넘김(신호 자리 1c · 리포트 #2211 M1 · 묶음 C · 11-12) ─────────────────────────────────────────────
// 재접속 직후 Claude Code 는 1초 안에 세션을 여럿 연다(11-07 19:49:58 — 같은 주소 · clientInfo 로 셋). claim_machine 은 세션 X 로 가 X 가
// 그 ID 로 결속했고, X 의 GET 스트림은 964ms 만에 끊겼고, 창이 쥔 스트림은 1초 뒤 연 Y 였다. 신호가 세션 단위라 Y 의 스트림은 누구의
// 신호도 아니었다 → 툴을 안 부르던 창의 잠금이 임대 끝(약 11분)에 만료(10-26 · 11-07 · DB 의 MCP 잠금 만료 4 중 2).
// 그래서: **결속 뒤 몇 초 안에 스트림이 끊긴 세션 X 의 ID 를, 같은 클라이언트(아래 열쇠)로 그 끊김 ± 창 안에 스트림을 연 세션 Y 에 맡긴다**
// — Y 가 먼저 열었든 나중에 열었든. 맡긴 뒤엔 Y 의 열린 스트림(1b)이 그 ID 들의 신호다.
// 맡김은 짐작이다("Y 는 X 와 같은 창") — 그래서 Y 가 스스로 신원을 밝히면 그것으로 가린다: 처음 밝힌 ID 가 맡은 묶음 안이면 확정(Y 의 ID 로) ·
// 밖이면 거둔다(같은 기계의 다른 창이었다). 이미 남으로 일하는 Y 에는 맡기지 않는다.
// 문턱 · 열쇠의 근거(라이브 로그 10-17 ~ 11-12 · 결속한 세션 2,923): 결속 → 첫 끊김이 0 ~ 1초 102 · 3 ~ 10초 11 · 그 밖은 분 단위 ·
// 이 꼴 X 101 중 나중에 X 의 에이전트로 일한 후보(맞는 넘김)가 있는 것 77 — 그 후보는 **모두** X 끊김 뒤 0 ~ 2초에 열었다 ·
// 남의 에이전트로 일한 후보가 있는 것 12(창 ±3초 · ±5초 같은 수 · ±2초 9) — 그 후보는 모두 **첫 툴 호출이 남의 ID** 라 거둠이 잡는다.
// ⚠️ 위험: 같은 기계 · 같은 클라이언트의 여러 창이 같은 몇 초에 다시 붙으면 남의 잠금을 그 창이 신원을 밝힐 때까지 살린다 — 거짓 죽음
//   (겹침)보다 덜 나쁘다(리포트). 실측(11-12 ~ 11-20): 거둠 8 = 모두 한 PC 의 같은 클라이언트 창들 · 밝힐 때까지 최대 1시간 37분(11-13) ·
//   그 ID 가 쥔 잠금 0(옛 주석의 "14초 ~ 약 10분"은 그보다 짧게 적었다).
// ⓑ(11-20 · 소유자 "네, 좁힌 ⓑ" · 2a-3 로 MCP 세션이 모두 로그인을 단다) = 열쇠에 **로그인 신원**(login — OAuth 가족 · 기기 토큰 · 스크립트
//   토큰 · ops) — 한 주소 뒤 서로 다른 기기 · 로그인(.115 = WireGuard 로 맥 · 우분투 · NCP 가 한 주소)을 가른다. 같은 창의 두 세션은 같은
//   토큰이라 맞는 넘김은 그대로다. ⚠️ 같은 기기 · 같은 사용자의 여러 창은 허브 로그인 하나를 같이 쓴다(같은 ~/.claude) → 로그인으로도 못
//   가른다 — 그 꼴은 위의 거둠이 몫이다. 로그인이 꺼진 허브(루프백 · 계정 0)는 login 이 빈 글이라 옛 열쇠와 같다.
//   넓게 묶기("같은 가족의 스트림 하나 = 가족 ID 전부의 신호")는 하지 않는다 — 창을 닫아도 같은 로그인의 다른 창이 열려 있으면 그 잠금이
//   임대 끝이 아니라 상한까지 산다(D9 · D10 을 약하게 한다).
// 하지 않는 것: 사슬(맡은 Y 가 또 곧 끊김 → 다음 세션) · 허브 재기동 뒤 공백(옛 세션의 목록은 프로세스와 함께 사라진다 — 유예 D8 몫).

/**
 * 같은 클라이언트로 볼 열쇠 — 이 칸이 모두 같아야 맡긴다(접속 주소 · initialize 의 clientInfo 이름 · 판 · 로그인 신원(ⓑ 11-20)) ·
 * 이름이 없으면 맡기지 않는다.
 */
export const HANDOVER_KEY = ['ip', 'name', 'version', 'login'] as const;
/** X 의 꼴: 결속 뒤 · 그 스트림이 열린 뒤 이 안에 끊겼다(재접속 경합) — 오래 산 스트림의 끊김 · 오래전 결속은 정상 끊김(창을 닫음)이다. */
export const HANDOVER_FRESH_MS = 5_000;
/** Y 의 꼴: X 끊김 ± 이 안에 스트림을 열었다(앞뒤 같은 폭). */
export const HANDOVER_WINDOW_MS = 5_000;
/** 창 안의 열림 · 끊김 목록 상한 — 이상한 몰림이 목록을 부풀리지 못하게(정상은 창 안에 몇 개). */
const MAX_RECENT = 256;

/** 스트림을 연 쪽 — 접속 주소 + initialize 의 clientInfo(src/mcp/call-peek.ts 의 peekClient) + 로그인 신원(ⓑ). */
export interface StreamPeer {
  ip: string;
  name?: string;
  version?: string;
  /** 로그인 신원 `갈래:참조`(oauth = 가족 · device · script = 토큰 · ops) · 로그인 없음 = 빈 글 — 메모리만(로그엔 갈래만 싣는다) */
  login?: string;
}

/** 세션이 묶인 신원(src/auth/mcp-gate.ts 의 BoundAuth 꼴) → 넘김 열쇠의 login 칸 — 없음(none · 로그인 꺼짐)은 빈 글. */
export function loginKeyOf(auth: { kind: string; ref: string | null } | undefined): string {
  if (!auth || auth.kind === 'none') return '';
  return `${auth.kind}:${auth.ref ?? ''}`;
}

/** index.ts 의 세션 칸 → 스트림을 연 쪽(열림 · 끊김 둘 다 이것으로 — 열쇠가 같은 근거에서 나오게). 세션 칸이 없으면 null(맡기지 않는다). */
export function streamPeerOf(
  m: { clientIp: string; client?: { name?: string; version?: string }; auth?: { kind: string; ref: string | null } } | undefined,
): StreamPeer | null {
  if (!m) return null;
  return { ip: m.clientIp, name: m.client?.name, version: m.client?.version, login: loginKeyOf(m.auth) };
}

/** 로그 줄에 싣는 로그인 — 갈래만(참조 = 가족 · 토큰 id 는 싣지 않는다). */
const loginKind = (p: StreamPeer): string => (p.login ? p.login.split(':')[0] : '없음');

/** 열쇠 글(같은 클라이언트끼리만 같다) · clientInfo 이름이 없으면 null — 가를 근거가 없다(이름 없는 스크립트끼리 섞이지 않게). */
export function handoverKeyOf(p: StreamPeer | null | undefined): string | null {
  if (!p?.name) return null;
  return JSON.stringify(HANDOVER_KEY.map((k) => p[k] ?? ''));
}

interface Opened {
  sid: string;
  key: string;
  at: number;
}
/** 결속 뒤 곧 끊긴 X — 창 안에 스트림을 여는 Y 를 기다린다. */
interface Orphan {
  sid: string;
  key: string;
  peer: StreamPeer;
  at: number;
  ids: string[];
  boundAt: number;
  openedAt: number;
  /** 이미 맡긴 세션(같은 Y 에 두 번 맡기지 않는다 · 줄도 한 번) */
  to: Set<string>;
}

const secs = (ms: number) => (ms / 1000).toFixed(1);
const inWindow = (a: number, b: number) => Math.abs(a - b) <= HANDOVER_WINDOW_MS;
function prune(now: number): void {
  recentOpens = recentOpens.filter((r) => inWindow(r.at, now)).slice(-MAX_RECENT);
  orphans = orphans.filter((o) => inWindow(o.at, now)).slice(-MAX_RECENT);
}

/** X 의 ID 를 Y 에 맡긴다 — Y 가 이미 남으로 일하면 맡기지 않는다 · 이미 X 의 ID 로 일하면 바로 확정. yOpenedAt = Y 스트림이 열린 때. */
function entrust(o: Orphan, to: string, yOpenedAt: number): void {
  if (o.to.has(to)) return;
  const own = sessionIds.get(to);
  if (own && [...own].some((id) => !o.ids.includes(id))) return; // 이미 남으로 일한다 — 같은 창이 아니다
  o.to.add(to);
  if (own) {
    for (const id of o.ids) if (own.size < MAX_IDS_PER_SESSION) own.add(id);
  } else {
    const list = entrusted.get(to) ?? [];
    list.push({ from: o.sid, ids: new Set(o.ids) });
    entrusted.set(to, list);
  }
  const skew = yOpenedAt - o.at;
  log(EV.machines.handover, {
    from: o.sid,
    to,
    ids: o.ids.join(','),
    ip: o.peer.ip,
    client: [o.peer.name, o.peer.version].filter(Boolean).join(' '),
    login: loginKind(o.peer),
    bound: secs(o.at - o.boundAt),
    age: secs(o.at - o.openedAt),
    skew: `${skew < 0 ? '-' : '+'}${secs(Math.abs(skew))}`,
  });
}

/** 맡은 세션이 처음 신원을 밝혔다 — 그 ID 가 든 묶음은 확정(그 세션의 ID 로) · 나머지는 거둔다(다른 창이었다). */
function settleEntrusted(sid: string, caller: string, ids: Set<string>): void {
  const held = entrusted.get(sid);
  if (!held) return;
  entrusted.delete(sid);
  for (const e of held) {
    if (e.ids.has(caller)) {
      for (const id of e.ids) if (ids.size < MAX_IDS_PER_SESSION) ids.add(id);
    } else log(EV.machines.handoverRevoked, { sid, ids: [...e.ids].join(','), caller });
  }
}

/**
 * GET 스트림이 열렸다(index.ts · 세션 칸의 주소 · clientInfo) — 창 안에 결속 뒤 곧 끊긴 같은 클라이언트의 세션이 있으면 그 ID 를 맡는다.
 * 돌려주는 값 = 이 모듈 시계의 열린 때 — 끊길 때 noteStreamClosed 에 그대로 넘긴다(스트림 나이를 판정과 같은 시계로 잰다).
 */
export function noteStreamOpened(sid: string, peer: StreamPeer | null): number {
  const now = nowMs();
  const key = handoverKeyOf(peer);
  if (!key) return now;
  prune(now);
  for (const o of orphans) if (o.key === key && o.sid !== sid) entrust(o, sid, now);
  recentOpens.push({ sid, key, at: now });
  return now;
}

/**
 * GET 스트림이 끊겼다 — 결속 뒤 · 스트림이 열린 뒤 HANDOVER_FRESH_MS 안이면(재접속 경합) 창 안에 먼저 연 같은 클라이언트의 세션에 맡기고,
 * 창 동안 나중에 여는 세션을 기다린다. openedAt = noteStreamOpened 가 돌려준 값.
 */
export function noteStreamClosed(sid: string, peer: StreamPeer | null, openedAt: number): void {
  const now = nowMs();
  const key = handoverKeyOf(peer);
  const ids = sessionIds.get(sid);
  const bound = boundAt.get(sid);
  if (!key || !ids || bound === undefined || !peer) return;
  if (now - openedAt > HANDOVER_FRESH_MS || now - bound > HANDOVER_FRESH_MS) return; // 오래 산 스트림 · 오래전 결속 — 정상 끊김
  prune(now);
  const o: Orphan = {
    sid,
    key,
    peer,
    at: now,
    ids: [...ids],
    boundAt: bound,
    openedAt,
    to: new Set(),
  };
  for (const r of recentOpens) if (r.key === key && r.sid !== sid) entrust(o, r.sid, r.at);
  orphans.push(o);
}

/** 지금 GET 스트림이 열려 있는 세션 id 들 — 세션 표를 가진 index.ts 가 건다(이 모듈은 세션 표를 모른다 · 시험은 직접 건다). */
let openStreamSessions: () => Iterable<string> = () => [];

export function setOpenStreamSessions(fn: () => Iterable<string>): void {
  openStreamSessions = fn;
}

/**
 * 열린 GET 스트림을 쥔 세션마다 그 세션의 신호(신호 자리 1b) — 1분 쓸기(store.ts 의 sweepMachines)가 **판정 직전에** 부른다.
 * 따로 타이머를 두지 않는 까닭: 쓸기와 박자가 어긋나면 판정 때 신호가 최대 1분 낡는다(임대 2분 잠금이 경계에서 못 늘어난다).
 * 메모리만(쓰기 0) · 돌려주는 값 = 신호를 적은 세션 수(그 세션이 쓴 ID 도 넘겨받은 ID(1c)도 없으면 아무에게도 안 간다 — 1 과 같다).
 */
export function noteOpenStreams(): number {
  let n = 0;
  for (const sid of openStreamSessions()) {
    noteSessionRequest(sid, undefined);
    n++;
  }
  return n;
}

/** 오래된 신호를 버린다 — 1분 쓸기가 부른다. */
export function pruneSignals(now: number = nowMs()): void {
  for (const [id, at] of last) if (now - at > SIGNAL_KEEP_MS) last.delete(id);
}

/** ⚠️ 시험 전용. */
export function resetSignalsForTest(): void {
  last.clear();
  sessionIds.clear();
  boundAt.clear();
  entrusted.clear();
  recentOpens = [];
  orphans = [];
  openStreamSessions = () => [];
}
