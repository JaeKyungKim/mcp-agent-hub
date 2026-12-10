// 시작하기 체크리스트 — 규칙(순수 · 12-01 · 소유자 O1 ~ O5 "권고대로"). 그리기 = GettingStarted.tsx · 자료 = startData.ts · 문서 = docs/claude/getting-started.md.
//
// 왜: 설치 꾸러미로 깐 빈 허브의 첫 화면은 "기다리는 것 없음 · 그날 메시지 없음"뿐이라 처음 쓰는 사람이 "설치했는데 그다음은?" 하게 된다(12-01 실기기).
//
// 다섯 단계 — 판정은 이미 있는 REST 만(서버 무변화 · 읽는 칸은 startData.ts 머리):
//   ① account  첫 계정 · 로그인 — /auth/me(authClient 상태): 로그인됨 = 끝 · 계정 0개 = 할 일(등록 주소) · LAN 평문 = 할 일(HTTPS 먼저) ·
//              로그인이 꺼진 허브(루프백 전용 · mode off) = 건너뜀(그 사정을 한 줄로)
//   ② thisPc   이 PC 의 Claude Code — MCP 로그인(가족) · 짝지은 기기가 하나라도(/auth/overview) · 또는 허브 PC 에서 붙은 Claude 클라이언트(/devices ·
//              기동 뒤 · 스크립트 제외) · 루프백 전용 허브면 등록된 에이전트도(그 허브엔 이 PC 만 붙는다)
//   ③ otherPc  다른 PC — 허브 PC 가 아닌 주소에서 붙은 클라이언트(/devices) · 또는 짝지은 기기(화면 없는 다른 머신) · 루프백 전용 = 건너뜀 ·
//              사람이 "이 PC 만 쓰기" 를 고르면 건너뜀(이 브라우저에 기억)
//   ④ agent    첫 에이전트 — 등록된 에이전트 수(/workspaces/summary 의 agentCount 합 · 지운 표시는 서버가 뺀다) > 0
//   ⑤ first    첫 메시지나 리포트 — 워크스페이스 하나라도 lastMessageAt(/workspaces/summary) · 또는 리포트 한 줄(/workspaces/:ws/reports?limit=1)
// 한 번 끝난 것으로 본 단계는 이 브라우저가 기억한다(seen) — /devices 는 허브 메모리라 허브를 다시 띄우면 비어 ②·③ 이 도로 풀리지 않게.
//
// 자동으로 뜨는 조건(O2) = 허브에 등록된 에이전트 0 + 이 브라우저에서 닫지 않음 + 다 끝낸 적 없음. 닫기(✕ · 나중에 · Esc · 고리) = 기억(O3 ·
// localStorage · 허브 주소마다 키 · 읽기 · 쓰기 try/catch — 막혀도 화면은 돈다). 다 끝나면 "준비 끝" 을 보이고 끝낸 것을 기억 → 다시 자동으로 안 뜬다.
// 위 막대 "시작하기" 단추는 언제든 연다(탭이 아니다 — 메뉴 이름은 바깥 글이 부른다 · nav/menu.ts 머리 ②).
import type { AuthState } from '../auth/authClient';
import type { DevicesResponse } from '../components/devices/devicesView';
import type { AuthOverview } from '../components/devices/authView';
import type { Lang } from '../i18n/langs';

export const STEP_IDS = ['account', 'thisPc', 'otherPc', 'agent', 'first'] as const;
export type StepId = (typeof STEP_IDS)[number];

/** 끝 · 할 일 · 건너뜀(이 설치엔 없는 단계 · 사람이 고름) · 확인 못 함(자료를 아직 못 받음) */
export type StepState = 'done' | 'todo' | 'skipped' | 'unknown';

/** 같은 단계 안의 갈래 — 화면이 고를 글(사전 start.steps.<id>) */
export type StepVariant =
  | 'plain'
  /** ① 로그인됨 · ② 로그인으로 붙기(LAN 허브) */
  | 'login'
  /** ① 계정 0개 — 등록 주소 */
  | 'setup'
  /** LAN 평문 — HTTPS 먼저 */
  | 'https'
  /** 로그인이 꺼진 허브(루프백 전용 · 이 PC 만) */
  | 'off'
  /** ③ 사람이 "이 PC 만 쓰기" 로 건너뜀 */
  | 'user';

export interface StepVerdict {
  id: StepId;
  state: StepState;
  variant: StepVariant;
}

/** 판정에 쓰는 허브 자료 — null = 아직 못 받음(또는 이 허브엔 없는 자료) */
export interface StartFacts {
  /** 등록된 에이전트 수(지운 표시 제외) */
  agents: number | null;
  /** 메시지가 하나라도 있나 */
  messages: boolean | null;
  /** 리포트가 하나라도 있나 */
  reports: boolean | null;
  /** MCP 로그인(가족) + 짝지은 기기(만료 안 된 것) */
  logins: number | null;
  /** 짝지은 기기(만료 안 된 것) — 화면 없는 다른 머신 */
  paired: number | null;
  /** 허브 기동 뒤 붙은 주소마다 — 허브 PC 인가 · Claude 클라이언트(스크립트 아님)가 있나 */
  devices: DeviceFact[] | null;
  /** 허브 REST 포트(/health 의 port) — 설정 스크립트 주소 */
  restPort: number | null;
}

export interface DeviceFact {
  hubPc: boolean;
  claude: boolean;
}

export const EMPTY_FACTS: StartFacts = {
  agents: null,
  messages: null,
  reports: null,
  logins: null,
  paired: null,
  devices: null,
  restPort: null,
};

/** 판정에 쓰는 로그인 상태(authClient 의 AuthState 중) */
export type StartAuth = Pick<AuthState, 'loading' | 'error' | 'mode' | 'accounts' | 'authenticated' | 'login'>;

/** 이 브라우저의 기억(허브 주소마다) */
export interface StartMemo {
  /** 한 번 닫았다 — 다시 자동으로 안 뜬다 */
  dismissed?: true;
  /** 다섯 단계를 다 끝냈다 — 다시 자동으로 안 뜬다 */
  completed?: true;
  /** ③ "이 PC 만 쓰기" */
  skipOtherPc?: true;
  /** 한 번 끝난 것으로 본 단계 */
  seen?: StepId[];
}

// ── 판정 ───────────────────────────────────────────────────────────

const v = (id: StepId, state: StepState, variant: StepVariant = 'plain'): StepVerdict => ({ id, state, variant });

/** 로그인이 꺼진 허브(받는 주소가 루프백 — 이 PC 만) */
const loopbackOnly = (a: StartAuth) => a.mode === 'off';

function account(a: StartAuth): StepVerdict {
  if (a.loading || a.error || a.mode === null) return v('account', 'unknown');
  if (a.mode === 'off') return v('account', 'skipped', 'off');
  if (a.mode === 'https_required') return v('account', 'todo', 'https');
  if (a.authenticated) return v('account', 'done', 'login');
  if (a.accounts === false) return v('account', 'todo', 'setup');
  // 계정은 있는데 로그인 안 함(그때는 로그인 화면이라 이 창이 안 보인다) · 옛 허브(계정 유무 모름)
  return v('account', 'unknown');
}

function thisPc(a: StartAuth, f: StartFacts): StepVerdict {
  const variant: StepVariant = loopbackOnly(a) ? 'off' : 'login';
  const claudeHere = f.devices?.some((d) => d.hubPc && d.claude) ?? false;
  if ((f.logins ?? 0) > 0 || claudeHere || (loopbackOnly(a) && (f.agents ?? 0) > 0)) return v('thisPc', 'done', variant);
  if (f.logins === null && f.devices === null) return v('thisPc', 'unknown', variant);
  return v('thisPc', 'todo', variant);
}

function otherPc(a: StartAuth, f: StartFacts, memo: StartMemo): StepVerdict {
  if (loopbackOnly(a)) return v('otherPc', 'skipped', 'off');
  const elsewhere = f.devices?.some((d) => !d.hubPc) ?? false;
  if (elsewhere || (f.paired ?? 0) > 0) return v('otherPc', 'done');
  if (memo.skipOtherPc) return v('otherPc', 'skipped', 'user');
  const variant: StepVariant = a.mode === 'https_required' ? 'https' : 'plain';
  if (f.devices === null && f.paired === null) return v('otherPc', 'unknown', variant);
  return v('otherPc', 'todo', variant);
}

function agent(f: StartFacts): StepVerdict {
  if (f.agents === null) return v('agent', 'unknown');
  return v('agent', f.agents > 0 ? 'done' : 'todo');
}

function first(f: StartFacts): StepVerdict {
  if (f.messages === true || f.reports === true) return v('first', 'done');
  if (f.messages === false && f.reports === false) return v('first', 'todo');
  return v('first', 'unknown');
}

/** 허브 자료만으로 본 판정(기억 없이) — 새로 끝난 단계를 기억에 적을 때 쓴다 */
export function judgeFromFacts(a: StartAuth, f: StartFacts, memo: StartMemo = {}): StepVerdict[] {
  return [account(a), thisPc(a, f), otherPc(a, f, memo), agent(f), first(f)];
}

/** 다섯 단계 판정 — 허브 자료 + 이 브라우저가 한 번 끝난 것으로 본 단계(seen · 건너뜀보다 앞선다) */
export function judgeSteps(a: StartAuth, f: StartFacts, memo: StartMemo = {}): StepVerdict[] {
  const seen = new Set(memo.seen ?? []);
  return judgeFromFacts(a, f, memo).map((s) =>
    s.state !== 'done' && seen.has(s.id) && s.variant !== 'off' ? { ...s, state: 'done' as const } : s,
  );
}

/** 끝난 셈 = 끝 + 건너뜀 */
export const countsAsFinished = (s: StepVerdict) => s.state === 'done' || s.state === 'skipped';

export function finishedCount(steps: readonly StepVerdict[]): number {
  return steps.filter(countsAsFinished).length;
}

/** 다섯 단계를 다 끝냈나 */
export function allFinished(steps: readonly StepVerdict[]): boolean {
  return steps.length === STEP_IDS.length && steps.every(countsAsFinished);
}

/** 자동으로 뜨나(O2) — 등록된 에이전트 0(받은 값이어야 — 모르면 안 뜬다) + 닫지 않음 + 끝낸 적 없음 */
export function shouldAutoOpen(agents: number | null, memo: StartMemo): boolean {
  return agents === 0 && !memo.dismissed && !memo.completed;
}

/** 기억에 새로 적을 것 — 허브 자료로 끝난 단계를 seen 에 더하고, 다 끝났으면 completed. 바뀐 것이 없으면 null(쓰지 않는다) */
export function memoAfter(memo: StartMemo, a: StartAuth, f: StartFacts): StartMemo | null {
  const seen = new Set(memo.seen ?? []);
  const before = seen.size;
  for (const s of judgeFromFacts(a, f, memo)) if (s.state === 'done') seen.add(s.id);
  const complete = allFinished(judgeSteps(a, f, { ...memo, seen: [...seen] }));
  if (seen.size === before && (!complete || memo.completed)) return null;
  const next: StartMemo = { ...memo, seen: STEP_IDS.filter((id) => seen.has(id)) };
  if (complete) next.completed = true;
  return next;
}

// ── 허브 응답 → 판정 자료 ─────────────────────────────────────────────

/** GET /workspaces/summary 한 줄(src/api/routes/workspaces.ts) — 쓰는 칸만 */
export interface WorkspaceSummaryRow {
  id: string;
  agentCount: number;
  lastMessageAt: string | null;
}

export function summaryFacts(rows: readonly WorkspaceSummaryRow[]): { agents: number; messages: boolean; workspaces: string[] } {
  let agents = 0;
  for (const r of rows) agents += Number.isFinite(r.agentCount) ? r.agentCount : 0;
  return { agents, messages: rows.some((r) => !!r.lastMessageAt), workspaces: rows.map((r) => r.id) };
}

/** GET /devices(src/mcp/live-devices.ts) → 주소마다 허브 PC 인가 · Claude 클라이언트(스크립트 아님)가 있나 */
export function deviceFacts(body: Pick<DevicesResponse, 'devices'>): DeviceFact[] {
  return body.devices.map((d) => ({ hubPc: d.hubPc, claude: d.clients.some((c) => c.kind !== 'script') }));
}

/** GET /auth/overview → MCP 로그인(가족) · 짝지은 기기(만료 안 된 것) */
export function loginFacts(body: Pick<AuthOverview, 'families' | 'deviceTokens'>): { logins: number; paired: number } {
  const paired = body.deviceTokens.filter((d) => !d.expired).length;
  return { logins: body.families.length + paired, paired };
}

/** GET /health 의 port(허브 REST 포트) — 줄인 몸(LAN · 상태만)이면 null */
export function restPortOf(body: unknown): number | null {
  const p = (body as { port?: unknown } | null)?.port;
  return typeof p === 'number' && Number.isInteger(p) && p > 0 && p < 65536 ? p : null;
}

// ── ③ 설정 스크립트 명령 · ④ 예문 ─────────────────────────────────────

/** 허브 REST 기본 포트 — src/util/ports.ts DEFAULT_PORT_API 와 같다(test/start-view.test.ts 가 글로 대조 · 대시보드는 그 파일을 못 부른다) */
export const DEFAULT_REST_PORT = 4001;

/** 다른 PC 가 쓸 허브 주소 — 이 대시보드를 연 이름(location.hostname). 루프백 이름이면 다른 PC 에선 닿지 않아 null(자리표를 보인다) */
export function hubHostOf(hostname: string): string | null {
  const h = hostname.trim().toLowerCase();
  if (!h) return null;
  if (h === 'localhost' || h.endsWith('.localhost')) return null;
  if (h === '[::1]' || h === '::1') return null;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return null;
  return hostname.trim();
}

/**
 * The setup script commands, in the same form as the README of the screen language ("Connect a client PC", options
 * included — the test compares en with README.md and ko with README.ko.md). An English screen asks for ?lang=en so the
 * script prints English; without it the script prints the hub's language. The quotes keep zsh from globbing the `?`.
 */
export function setupCommands(host: string, port: number, lang: Lang = 'ko'): { ps1: string; sh: string } {
  const base = `http://${host}:${port}/scripts/setup-hub-tls`;
  const url = (ext: 'ps1' | 'sh') => (lang === 'ko' ? `${base}.${ext}` : `"${base}.${ext}?lang=en"`);
  return {
    ps1: `curl.exe -fsS ${url('ps1')} -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1 -OAuth -TrustBrowser`,
    sh: `curl -fsS ${url('sh')} -o setup-hub-tls.sh && bash setup-hub-tls.sh --oauth --trust-browser`,
  };
}

// ── 기억(localStorage · 허브 주소마다) ─────────────────────────────────

export const START_MEMO_PREFIX = 'mcphub.dashboard.gettingStarted.';

/** 기억 자리 — 허브 주소(대시보드를 연 host:port)마다 */
export function memoKey(host: string): string {
  return `${START_MEMO_PREFIX}${host}`;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** 이 브라우저의 저장소 — 없거나 막혔으면(접근만으로 던지는 브라우저가 있다) null */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 기억 읽기 — 없거나 · 못 읽거나 · 깨졌으면 빈 기억(아는 칸만 받는다) */
export function loadMemo(host: string, store: Store | null = browserStore()): StartMemo {
  let raw: string | null = null;
  try {
    raw = store?.getItem(memoKey(host)) ?? null;
  } catch {
    return {};
  }
  if (!raw) return {};
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!o || typeof o !== 'object') return {};
  const r = o as Record<string, unknown>;
  const memo: StartMemo = {};
  if (r.dismissed === true) memo.dismissed = true;
  if (r.completed === true) memo.completed = true;
  if (r.skipOtherPc === true) memo.skipOtherPc = true;
  if (Array.isArray(r.seen)) {
    const seen = STEP_IDS.filter((id) => (r.seen as unknown[]).includes(id));
    if (seen.length) memo.seen = seen;
  }
  return memo;
}

/** 기억 쓰기 — 못 쓰면 조용히(다음에 또 자동으로 뜰 뿐 · 화면은 돈다) */
export function saveMemo(host: string, memo: StartMemo, store: Store | null = browserStore()): void {
  try {
    store?.setItem(memoKey(host), JSON.stringify(memo));
  } catch {
    /* 사생활 모드 · 저장소 가득 · 막힘 */
  }
}
