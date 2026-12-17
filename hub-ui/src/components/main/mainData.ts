// 메인 화면(Flow 탭)의 자료 — React 밖(시험 test/main-view.test.ts 가 가짜 fetch 로 주소 · 주기를 본다).
//
// 갱신 = 다른 탭과 같은 길(src/api/CLAUDE.md): changed 이벤트(LIVE_DEPS) + 60초 안전망 + 조건부 GET.
//   · 날짜와 무관한 셋(에이전트 · 지금 기다리는 것 · 머신)과 날짜를 따르는 둘(줄기 · 히스토리)을 따로 건다 — 날짜를 넘겨도 앞 셋은 그대로.
//   · 머신 잠금 = 15초(Machines 탭과 같은 MACHINES_POLL_MS — machine_* 는 write_gen 감시 표가 아니다 · 판정은 서버가 준 값만).
//   · 주기 둘의 정본 = pollPolicy.ts(SAFETY_NET_MS · MACHINES_POLL_MS — 리포트 #2211 §06 · 묶음 G2).
// App.tsx 가 Flow 탭에서만 부른다(pollPolicy.ts 의 shouldPollFlow · test/poll-policy.test.ts 의 배선 게이트).
import { startLiveResource, type LiveResource } from '../../hooks/liveResource';
import { LIVE_DEPS } from '../../live/changes';
import type { MachineSummary } from '../machines/machinesView';
import type { AgentRow, HistoryResponse, NowView, ThreadsResponse, UserWaiting } from './mainView';
import { MACHINES_POLL_MS, SAFETY_NET_MS } from '../../pollPolicy';

export interface MainData {
  agents: AgentRow[] | null;
  now: NowView | null;
  /** What waits for the user in every workspace */
  waiting: UserWaiting | null;
  machines: MachineSummary[] | null;
  threads: ThreadsResponse | null;
  history: HistoryResponse | null;
}
export const EMPTY_MAIN: MainData = { agents: null, now: null, waiting: null, machines: null, threads: null, history: null };

export function mainUrls(ws: string, date: string | null) {
  const w = encodeURIComponent(ws);
  const q = date ? `?date=${encodeURIComponent(date)}` : '';
  return {
    agents: `/api/agents?workspace=${w}`,
    now: `/api/workspaces/${w}/now`,
    waiting: '/api/waiting',
    machines: '/api/machines',
    threads: `/api/workspaces/${w}/threads${q}`,
    history: `/api/workspaces/${w}/history${q}`,
  };
}

export interface MainHandlers {
  data: (patch: Partial<MainData>) => void;
  error: () => void;
  /** 시험용 — 기본은 axios */
  fetch?: (url: string) => Promise<unknown>;
}
export interface MainHandle {
  reload(): void;
  stop(): void;
}

function group(rs: LiveResource[]): MainHandle {
  return { reload: () => rs.forEach((r) => r.reload()), stop: () => rs.forEach((r) => r.stop()) };
}

/** 날짜와 무관한 넷 — 에이전트(왼쪽) · 지금 기다리는 것 · 내가 정할 것(모든 워크스페이스) · 머신 잠금(15초) */
export function startMainData(ws: string, h: MainHandlers): MainHandle {
  const u = mainUrls(ws, null);
  const f = h.fetch as ((url: string) => Promise<never>) | undefined;
  return group([
    startLiveResource<AgentRow[]>({ url: u.agents, intervalMs: SAFETY_NET_MS, live: { workspace: ws, tables: LIVE_DEPS.agents }, onData: (d) => h.data({ agents: d }), onError: h.error, fetch: f }),
    startLiveResource<NowView>({ url: u.now, intervalMs: SAFETY_NET_MS, live: { workspace: ws, tables: LIVE_DEPS.now }, onData: (d) => h.data({ now: d }), onError: h.error, fetch: f }),
    startLiveResource<UserWaiting>({ url: u.waiting, intervalMs: SAFETY_NET_MS, live: { workspace: ws, tables: LIVE_DEPS.waiting }, onData: (d) => h.data({ waiting: d }), onError: h.error, fetch: f }),
    startLiveResource<{ machines: MachineSummary[] }>({ url: u.machines, intervalMs: MACHINES_POLL_MS, live: null, onData: (d) => h.data({ machines: d.machines }), onError: h.error, fetch: f }),
  ]);
}

/** 날짜를 따르는 둘 — 대화 줄기 · 실행 히스토리(date = null 이면 오늘) */
export function startDayData(ws: string, date: string | null, h: MainHandlers): MainHandle {
  const u = mainUrls(ws, date);
  const f = h.fetch as ((url: string) => Promise<never>) | undefined;
  return group([
    startLiveResource<ThreadsResponse>({ url: u.threads, intervalMs: SAFETY_NET_MS, live: { workspace: ws, tables: LIVE_DEPS.threads }, onData: (d) => h.data({ threads: d }), onError: h.error, fetch: f }),
    startLiveResource<HistoryResponse>({ url: u.history, intervalMs: SAFETY_NET_MS, live: { workspace: ws, tables: LIVE_DEPS.history }, onData: (d) => h.data({ history: d }), onError: h.error, fetch: f }),
  ]);
}
