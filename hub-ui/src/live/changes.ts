// 대시보드 변경 구독 — `/sse/monitor` 의 `changed { tables }` 를 화면들이 나눠 듣는다.
//
// ── 왜 있나 (2026-09-18, 폴링 비용 2순위) ────────────────────────────────
// Explorer 는 5초 폴링이었다. 실제 이벤트는 시간당 약 10건인데 질문은 시간당 최대 720회 × 화면당
// 3~5 자원이었고, 반대로 **숨은 탭은 브라우저가 타이머를 분당 1회로 조려** 갱신이 1분 늦었다.
// 이벤트로 바꾸면 둘 다 없어진다 — 안 바뀌면 안 묻고, 바뀌면 곧바로(감시 주기 1초) 안다.
//
// ── 무엇을 듣나 ─────────────────────────────────────────────────────────
// 서버는 `write_gen`(트리거가 세는 표별 쓰기 세대)을 보고 **어느 표가 바뀌었는지**만 보낸다.
// 값은 없다 — 화면은 자기 자원이 그 표에 의존하면 기존 REST 로 다시 가져오고, 안 바뀐 응답은
// 5단계(싼 변경 토큰) 덕에 304·약 2ms 다. 그래서 "어느 표를 듣나"가 곧 화면의 계약이고,
// 그 목록은 서버 라우트가 `notModified(...)` 에 선언한 의존 표와 **짝**이어야 한다
// (`test/live-policy.test.ts` 가 서버 소스를 읽어 강제한다 — 부족하면 그 축의 변화를 놓쳐
// 60초 백스톱 전엔 화면이 안 바뀐다. 조용한 실패다).
//
// ── 연결 규칙 ───────────────────────────────────────────────────────────
// · 이 페이지에 EventSource **하나** — 구독자 전부가 나눈다. 첫 구독자가 열고 마지막 구독자가 닫는다.
//   옛 규칙은 "라벨당 하나"라 워크스페이스 화면 · 전체(*) 화면 · 인증(auth) 구독이 같은 이벤트를 받는 연결을 따로 열었다
//   (11-14 #2211 대시보드-8 · 11월 auth 라벨 연결 52 — 이벤트는 아래처럼 워크스페이스로 걸러지지 않아 따로 열 까닭이 없다).
// · 라벨(`?workspace=` — 서버 로그 "Monitor connected … workspace=" 용 · 필터 아님) = 구독자 중 **가장 나중에 들어온 워크스페이스**
//   (없으면 `*` · connLabel). 구독자가 바뀌어 라벨이 달라지면 같은 차례의 풀기 · 걸기를 묶어(queueMicrotask) 한 번 새로 연다 —
//   옛 규칙의 "워크스페이스를 바꾸면 그 라벨을 새로 연다"와 같은 횟수 · 열리면 전부 깨워 그사이 놓친 변화를 잡는다.
// · **`open` 에 구독자 전부를 깨운다.** 연결(재연결) 직후 한 번 가져오는 것이 "끊겨 있던 동안
//   놓친 변화"를 잡는 유일한 수단이다(서버는 재연결에 지난 변화를 다시 보내지 않는다 — 감시가
//   기준선을 새로 잡는다). 첫 연결 땐 마운트 fetch 와 겹쳐 두 번 가져오지만 두 번째는 304 다.
// · `error` 는 EventSource 가 스스로 재연결한다 — 우리는 상태만 표시한다. ⚠️ 그런데 늘 그렇지는 않다(11-03 격리 실측):
//   ① 허브가 죽어도 대시보드 프록시(5173)가 브라우저 쪽 스트림을 안 닫아 "connected" 인 채 아무것도 안 온다(허브 모니터 0)
//   ② 다시 붙는 요청이 502(허브가 아직 안 떴다)면 EventSource 는 CLOSED 로 끝나고 다시 안 붙는다.
//   그래서 **감시 하나**(`STALE_MS`): 허브가 30초마다 보내는 `ping`(src/sse/monitor.ts) · `changed` · `open` 이 그만큼 없거나
//   CLOSED 면 EventSource 를 새로 연다(구독자는 그대로 · `open` 에 전부 깨운다 = 놓친 변화를 잡는다).
// · 이벤트는 워크스페이스로 걸러지지 않는다(write_gen 이 표 단위 · 인증 바뀜 `auth` 도 모든 연결에 — src/auth/auth-changes.ts). 라벨은 서버 로그용이다.

/**
 * 서버가 세는 표. ⚠️ `src/api/change-token.ts` 의 `WATCHED_TABLES` 와 **같아야 한다** —
 * 여기서 모르는 표 이름을 듣겠다고 적으면 영원히 안 깨어난다. 테스트가 두 목록을 대조한다.
 */
export const WATCHED_TABLES = [
  'workspaces',
  'agents',
  'messages',
  'message_targets',
  'entries',
  'shared_context',
  'flow_nodes',
  'flow_edges',
  // drizzle/0035 (2026-10-23) — Reports · Tech · Files 목록
  'reports',
  'report_status',
  'report_favorites',
  'tech_nodes',
  'tech_categories',
  'tech_node_categories',
  'tech_usage',
  'hub_files',
  'hub_file_versions',
  // 관리 탭 2단계(drizzle/0047) — 이용 통계 · 오류 · 경고 집계(5분 창마다 한 번 쓴다)
  'usage_daily',
  'log_issues_5m',
  // Kanban (drizzle/0050) — the Kanban tab · its menu badge · the Flow waiting list
  'kanban_cards',
  // 관리 탭 3단계(drizzle/0048) — 파일 꼬리표(Files 목록이 싣는다)
  'hub_file_tags',
  // 리포트 대분류(drizzle/0049 · 기획 #2785) — Reports 목록이 싣는다
  'report_categories',
  // Kanban boards (drizzle/0051) — the board list of the Kanban tab
  'kanban_boards',
  // Scenarios (drizzle/0055) — the Scenarios tab: a new version, archiving
  'scenarios',
] as const;

export type WatchedTable = (typeof WATCHED_TABLES)[number];

/**
 * 화면이 보는 자원 → 그 응답이 의존하는 표.
 * 키 = 서버 라우트가 `notModified` 의 identity 접두로 쓰는 이름(`conversations:` 등).
 * 값은 서버 선언의 **상위집합**이어야 한다(테스트가 강제).
 *
 * `reports` · `tech` 는 서버가 싼 토큰을 **안 거는** 자원이다(응답이 시계를 읽는다 — `src/api/change-token.ts`
 * 머리). 그래서 대조할 서버 선언이 없고, 값은 그 라우트가 읽는 표를 손으로 적었다(SQL · 커널을 읽어 확인).
 * ⚠️ `reports` 는 agents 도 읽지만(project) 일부러 안 듣는다 — agents 는 MCP 호출마다 last_seen 으로 바뀌고,
 *    이 목록은 304 를 내려면 본문을 다 만들어야 한다. 에이전트의 project 는 id 에 박혀 사실상 안 바뀐다 — 60초 안전망.
 */
export const LIVE_DEPS = {
  workspaces: ['workspaces'],
  'workspaces/summary': ['workspaces', 'agents', 'messages'],
  agents: ['agents', 'messages', 'message_targets', 'entries'],
  // 11-14 리포트 #2211 뼈대-3 ⓑ — conversations · entries · threads 는 agents 를 듣지 않는다(서버 토큰에서도 뺐다): agents 는 MCP 호출마다
  // touchAgent(last_seen)로 바뀌는데 이 셋은 그 칸을 안 읽는다 — 읽는 것(워크스페이스 · 역할 · 구성원)은 바뀌지 않거나 새 메시지와 함께 바뀐다
  conversations: ['messages', 'message_targets'],
  entries: ['entries'],
  context: ['shared_context'],
  // 서버의 flow-graph · messages(목록) 선언은 대시보드가 부르지 않아 두지 않는다(11-07 메인 화면 개편 뒤 · 11-13 #2211 하 4.9 ·
  // test/live-policy.test.ts 의 NOT_ON_DASHBOARD)
  // 0035 — Reports · Tech · Files 탭(그 전엔 5초 · 15초 고정 폴링)
  reports: ['reports', 'report_status', 'report_favorites', 'report_categories'],
  tech: ['tech_nodes', 'tech_categories', 'tech_node_categories', 'tech_usage'],
  'tech/categories': ['tech_categories', 'tech_node_categories'],
  files: ['hub_files', 'hub_file_versions', 'hub_file_tags'],
  // 11-07 메인 화면(Flow 탭 · src/flow/CLAUDE.md) — now · threads 는 서버가 싼 토큰을 건다(짝 = 서버 선언) ·
  // history 는 안 건다(감시 표 밖 재료 — 머신 · 상태 기록 · 기동) → 값은 그 라우트가 읽는 감시 표를 손으로(나머지는 60초 안전망)
  now: ['messages', 'message_targets', 'agents', 'entries', 'reports', 'report_status'],
  // what waits for the user in every workspace (GET /waiting — reports awaiting the user · kanban cards in review)
  waiting: ['reports', 'report_status', 'kanban_cards'],
  // Kanban tab and its menu badge (GET /workspaces/:ws/kanban) — no change token (stall marks read the clock) · hand-written like reports
  // (kanban_boards: the board head — name · participants · archive)
  kanban: ['kanban_cards', 'kanban_boards'],
  // the boards of every workspace (GET /kanban/boards — the picker counts and the board list · plan v4 step 2d) · no change token
  'kanban/boards': ['kanban_boards', 'kanban_cards'],
  // the Scenarios tab — the list of every workspace and the open scenario (GET /scenarios · GET /workspaces/:ws/scenarios/:name) · versions never
  // change, a new one touches the scenario's row
  scenarios: ['scenarios'],
  threads: ['messages', 'message_targets'],
  history: ['messages', 'message_targets', 'agents', 'entries', 'reports', 'report_status', 'shared_context', 'hub_files', 'hub_file_versions'],
  // 관리 탭 허브 전체 히스토리(11-18 · 기획 #2411 E · 서버 = history 와 같은 서비스 · 토큰 없음) — history 에서 agents · message_targets 를 뺐다:
  // 둘은 MCP 호출(touchAgent) · 읽음 처리마다 바뀌는데 히스토리 줄은 그 칸을 안 그린다(새 메시지는 messages 로 온다) · 허브 전체 셈은
  // 워크스페이스 수만큼이라(11-18 사본 실측 40 ~ 70ms) 그때마다 다시 만들지 않는다. 새 에이전트 등록 줄은 60초 안전망(reports 의 agents 와 같은 결).
  'admin/history': ['messages', 'entries', 'reports', 'report_status', 'shared_context', 'hub_files', 'hub_file_versions'],
  // 관리 탭 2단계(11-21 · drizzle/0047) — 이용 통계 · 오류 · 경고(서버가 싼 토큰을 건다 · 짝 = 서버 선언) · 5분 창마다 한 번 쓰인다
  'admin/usage': ['usage_daily'],
  'admin/issues': ['log_issues_5m'],
} as const satisfies Record<string, readonly WatchedTable[]>;

export type LiveStatus = 'disconnected' | 'connecting' | 'connected';

interface Sub {
  /** 이 구독의 화면이 보는 워크스페이스 — 연결 라벨에만 쓴다(필터 아님 · null = 워크스페이스 화면이 아니다) */
  workspace: string | null;
  tables: ReadonlySet<string>;
  fire: () => void;
}
interface Conn {
  es: EventSource;
  /** 지금 연결 주소의 라벨(`*` = 라벨 없이) */
  label: string;
  /** 넣은 차례대로(Set) — 라벨은 가장 나중의 워크스페이스 */
  subs: Set<Sub>;
  /** 마지막으로 허브에서 무엇이든(open · ping · changed) 받은 때 */
  seen: number;
}

/** 허브 핑(30초) 두 번 반 — 이만큼 아무것도 없으면 죽은 스트림으로 본다 */
export const STALE_MS = 75_000;
/** 감시 주기 — CLOSED(502 뒤)는 다음 눈금에 다시 연다 */
export const WATCH_MS = 15_000;
let watchdog: ReturnType<typeof setInterval> | null = null;

const API = '/api';
/** 이 페이지의 연결 하나(구독자가 없으면 null) */
let shared: Conn | null = null;
let relabelQueued = false;
const statusListeners = new Set<(s: LiveStatus) => void>();

/** 연결 라벨 — 구독자(넣은 차례) 중 가장 나중의 워크스페이스 · 없으면 `*`(서버 로그용 · 필터 아님) */
export function connLabel(workspaces: readonly (string | null)[]): string {
  for (let i = workspaces.length - 1; i >= 0; i--) {
    const w = workspaces[i];
    if (w !== null) return w;
  }
  return '*';
}
const labelOf = (c: Conn): string => connLabel([...c.subs].map((s) => s.workspace));
let status: LiveStatus = 'disconnected';

function setStatus(next: LiveStatus): void {
  if (status === next) return;
  status = next;
  for (const cb of statusListeners) cb(next);
}

/** 헤더의 SSE 점 같은 표시용. 등록 즉시 현재 상태를 한 번 준다. */
export function onLiveStatus(cb: (s: LiveStatus) => void): () => void {
  statusListeners.add(cb);
  cb(status);
  return () => {
    statusListeners.delete(cb);
  };
}

/** 표 목록을 합집합으로 — 한 화면이 여러 자원을 볼 때 쓴다. */
export function unionTables(...lists: ReadonlyArray<readonly WatchedTable[]>): WatchedTable[] {
  return [...new Set(lists.flat())];
}

let liveErrorHook: (() => void) | null = null;
/** 실시간 연결이 끊길 때 부를 것(대시보드 로그인 — src/auth/AuthGate.tsx 가 건다 · 10초에 한 번으로 줄여 부른다) */
export function setLiveErrorHook(fn: (() => void) | null): void {
  if (!fn) {
    liveErrorHook = null;
    return;
  }
  let last = 0;
  liveErrorHook = () => {
    const now = Date.now();
    if (now - last < 10_000) return;
    last = now;
    fn();
  };
}

/** EventSource 를 (새로) 연다 — 구독자는 conn 에 그대로 · 라벨은 지금 구독자에서(connLabel) */
function attach(conn: Conn): void {
  const label = labelOf(conn);
  const qs = label === '*' ? '' : `?workspace=${encodeURIComponent(label)}`;
  const es = new EventSource(`${API}/sse/monitor${qs}`);
  conn.es = es;
  conn.label = label;
  conn.seen = Date.now();
  es.onopen = () => {
    conn.seen = Date.now();
    setStatus('connected');
    // 연결·재연결 직후 전부 한 번 — 끊겨 있던 동안의 변화를 잡는 유일한 수단.
    for (const s of conn.subs) s.fire();
  };
  es.onerror = () => {
    setStatus('disconnected'); // EventSource 가 스스로 재연결한다(안 하면 감시가 다시 연다)
    // 사람 로그인(1단계 ⑨) — 세션이 끝났으면 /sse/monitor 가 401 이라 끝없이 다시 붙는다 → 로그인 상태를 묻는다(10초에 한 번)
    liveErrorHook?.()
  };
  es.addEventListener('ping', () => {
    conn.seen = Date.now();
  });
  es.addEventListener('changed', (ev) => {
    conn.seen = Date.now();
    let tables: string[] = [];
    try {
      tables = (JSON.parse((ev as MessageEvent).data) as { tables?: string[] }).tables ?? [];
    } catch {
      return; // 못 읽는 프레임은 무시 — 백스톱이 산다
    }
    for (const s of conn.subs) {
      if (tables.some((t) => s.tables.has(t))) s.fire();
    }
  });
}

/** 닫고 새로 연다(구독자 그대로 · 열리면 전부 깨운다) — 감시(죽은 스트림 · CLOSED)와 라벨 바꾸기가 같은 길 */
function reattach(c: Conn): void {
  c.es.close();
  setStatus('connecting');
  attach(c);
}

function watch(): void {
  watchdog ??= setInterval(() => {
    const c = shared;
    if (!c) return;
    const now = Date.now();
    // 2 = EventSource.CLOSED(502 · 401 뒤 — 스스로 안 붙는다) · 오래 조용 = 프록시가 쥔 죽은 스트림
    if (c.es.readyState !== 2 && now - c.seen < STALE_MS) return;
    reattach(c);
  }, WATCH_MS);
}

/** 구독자가 바뀐 뒤 — 같은 차례의 풀기 · 걸기(워크스페이스를 바꾸는 effect 의 정리 + 새로 걸기)를 묶어 라벨이 달라졌으면 한 번 새로 연다 */
function relabelSoon(): void {
  if (relabelQueued) return;
  relabelQueued = true;
  queueMicrotask(() => {
    relabelQueued = false;
    const c = shared;
    if (c && labelOf(c) !== c.label) reattach(c);
  });
}

/**
 * `tables` 중 하나라도 바뀌면 `fire` 를 부른다. 돌려받은 함수로 해지한다.
 * `workspace` 는 서버 로그의 라벨일 뿐 필터가 아니다(null = 워크스페이스 화면이 아니다 — 전체 · 인증).
 * 연결은 구독자 전부가 하나를 나눈다(머리 "연결 규칙").
 */
export function subscribeChanges(
  workspace: string | null,
  tables: readonly string[],
  fire: () => void,
): () => void {
  const sub: Sub = { workspace, tables: new Set(tables), fire };
  if (shared) {
    shared.subs.add(sub);
    relabelSoon();
  } else {
    setStatus('connecting');
    const conn = { subs: new Set([sub]), seen: 0, label: '' } as unknown as Conn;
    shared = conn;
    attach(conn);
    watch();
  }
  return () => {
    const c = shared;
    if (!c || !c.subs.delete(sub)) return;
    if (c.subs.size > 0) {
      relabelSoon();
      return;
    }
    c.es.close();
    shared = null;
    setStatus('disconnected');
    if (watchdog) clearInterval(watchdog);
    watchdog = null;
  };
}
