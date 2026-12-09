// 시작하기 체크리스트 — 자료(12-01 · 규칙 = startView.ts · 그리기 = GettingStarted.tsx). 이미 있는 REST 만 — 서버 · 접근 표 무변화.
//
// 창이 열려 있을 때만 읽는다(닫히면 stop — 구독 · 타이머 · 늦은 답 버림):
//   GET /workspaces/summary          agentCount(합) · lastMessageAt(하나라도) · id(리포트를 물을 곳) — changed(workspaces · agents · messages) + 60초 안전망
//   GET /auth/overview               families(수) · deviceTokens(expired 아닌 수) — 로그인했을 때만(세션이 있어야 읽힌다) · changed auth + 60초
//   GET /devices                     devices[].hubPc · clients[].kind — 허브 메모리(기동 뒤)라 이벤트가 없다 → 열린 동안 15초(접속 기기 탭과 같은 주기)
//   GET /workspaces/:ws/reports?hidden=include&limit=1   data.length — 메시지가 아직 없을 때만(워크스페이스마다 · 하나 찾으면 멈춤) · changed reports + 60초
//   GET /health                      port(REST 포트 — 설정 스크립트 주소) — 한 번
// 자동으로 뜰지(창이 닫혀 있을 때)는 /workspaces/summary 한 번(decideAutoOpen) — 기억이 막으면(닫음 · 끝냄) 그것도 안 묻는다.
import axios from 'axios';
import { API } from '../auth/authClient';
import { AUTH_CHANGE_LABEL } from '../components/devices/authView';
import type { DevicesResponse } from '../components/devices/devicesView';
import type { AuthOverview } from '../components/devices/authView';
import { startLiveResource, type LiveResource } from '../hooks/liveResource';
import { LIVE_DEPS } from '../live/changes';
import { DEVICES_POLL_MS, SAFETY_NET_MS } from '../pollPolicy';
import {
  deviceFacts,
  loginFacts,
  restPortOf,
  shouldAutoOpen,
  summaryFacts,
  type StartFacts,
  type StartMemo,
  type WorkspaceSummaryRow,
} from './startView';

type Get = (url: string) => Promise<unknown>;
const axiosGet: Get = (u) => axios.get<unknown>(u).then((r) => r.data);

export const START_URLS = {
  summary: `${API}/workspaces/summary`,
  overview: `${API}/auth/overview`,
  devices: `${API}/devices`,
  health: `${API}/health`,
  /** 그 워크스페이스에 리포트가 한 줄이라도 — 숨기는 상태(종료 · 폐기 …)도 센다 */
  reports: (ws: string) => `${API}/workspaces/${encodeURIComponent(ws)}/reports?hidden=include&limit=1`,
} as const;

const isSummary = (b: unknown): b is WorkspaceSummaryRow[] =>
  Array.isArray(b) && b.every((r) => !!r && typeof r === 'object' && typeof (r as WorkspaceSummaryRow).id === 'string');
const isDevices = (b: unknown): b is DevicesResponse =>
  !!b && Array.isArray((b as DevicesResponse).devices) && (b as DevicesResponse).devices.every((d) => !!d && Array.isArray(d.clients));
const isOverview = (b: unknown): b is AuthOverview =>
  !!b && Array.isArray((b as AuthOverview).families) && Array.isArray((b as AuthOverview).deviceTokens);

export interface StartDataOptions {
  /** 대시보드 로그인 세션이 있나 — 있을 때만 /auth/overview 를 읽는다 */
  authenticated: boolean;
  /** 받은 자료(받은 칸만) */
  onFacts: (patch: Partial<StartFacts>) => void;
  /** 시험용 — 기본은 axios.get 의 본문 */
  fetch?: Get;
}

export interface StartDataHandle {
  /** 구독 · 타이머를 풀고 늦은 답은 버린다 */
  stop(): void;
}

/** 창이 열린 동안의 자료 — 시작하자마자 한 번씩 받고 그 뒤엔 이벤트 · 안전망(머리 표) */
export function startStartData(o: StartDataOptions): StartDataHandle {
  const get = o.fetch ?? axiosGet;
  let alive = true;
  const emit = (p: Partial<StartFacts>) => {
    if (alive) o.onFacts(p);
  };
  const handles: LiveResource[] = [];
  let workspaces: string[] = [];
  let reportsH: LiveResource | null = null;

  /** 메시지가 없을 때만 — 워크스페이스마다 리포트 한 줄을 묻고 하나 찾으면 멈춘다 */
  const anyReport = async (): Promise<boolean> => {
    for (const ws of workspaces) {
      const body = (await get(START_URLS.reports(ws))) as { data?: unknown } | null;
      if (Array.isArray(body?.data) && body.data.length > 0) return true;
    }
    return false;
  };

  handles.push(
    startLiveResource<unknown>({
      url: START_URLS.summary,
      intervalMs: SAFETY_NET_MS,
      live: { workspace: null, tables: LIVE_DEPS['workspaces/summary'] },
      fetch: get,
      onData: (body) => {
        if (!isSummary(body)) return;
        const s = summaryFacts(body);
        const changed = s.workspaces.join('\n') !== workspaces.join('\n');
        workspaces = s.workspaces;
        emit({ agents: s.agents, messages: s.messages });
        if (s.messages) {
          // 메시지가 있으면 ⑤ 는 끝 — 리포트는 더 묻지 않는다
          reportsH?.stop();
          reportsH = null;
          return;
        }
        if (!reportsH) {
          reportsH = startLiveResource<boolean>({
            url: 'start:reports',
            intervalMs: SAFETY_NET_MS,
            live: { workspace: null, tables: LIVE_DEPS.reports },
            fetch: anyReport,
            onData: (has) => emit({ reports: has }),
            onError: () => {},
          });
        } else if (changed) reportsH.reload(true);
      },
      onError: () => {},
    }),
  );

  handles.push(
    startLiveResource<unknown>({
      url: START_URLS.devices,
      intervalMs: DEVICES_POLL_MS,
      live: null,
      fetch: get,
      onData: (body) => {
        if (isDevices(body)) emit({ devices: deviceFacts(body) });
      },
      onError: () => {},
    }),
  );

  if (o.authenticated)
    handles.push(
      startLiveResource<unknown>({
        url: START_URLS.overview,
        intervalMs: SAFETY_NET_MS,
        live: { workspace: null, tables: [AUTH_CHANGE_LABEL] },
        fetch: get,
        onData: (body) => {
          if (isOverview(body)) emit(loginFacts(body));
        },
        onError: () => {},
      }),
    );

  get(START_URLS.health)
    .then((body) => {
      const port = restPortOf(body);
      if (port !== null) emit({ restPort: port });
    })
    .catch(() => {});

  return {
    stop: () => {
      alive = false;
      for (const h of handles) h.stop();
      reportsH?.stop();
      reportsH = null;
    },
  };
}

/** 허브에 등록된 에이전트 수(지운 표시 제외) — 못 받으면 null */
export async function probeAgents(get: Get = axiosGet): Promise<number | null> {
  try {
    const body = await get(START_URLS.summary);
    return isSummary(body) ? summaryFacts(body).agents : null;
  } catch {
    return null;
  }
}

/** 기억이 자동으로 뜨는 것을 막지 않나(닫지 않음 · 끝내지 않음) — 막으면 에이전트 수도 안 묻는다 */
export const autoOpenPossible = (memo: StartMemo): boolean => !memo.dismissed && !memo.completed;

/**
 * 자동으로 열까(O2) — true 열기 · false 안 열기(정해짐) · null 아직 못 정함(허브에 못 닿음 — 다음에 다시).
 * 기억이 막으면 묻지 않고 false · 에이전트 수를 받으면 shouldAutoOpen.
 */
export async function decideAutoOpen(memo: StartMemo, probe: () => Promise<number | null> = probeAgents): Promise<boolean | null> {
  if (!autoOpenPossible(memo)) return false;
  const n = await probe();
  if (n === null) return null;
  return shouldAutoOpen(n, memo);
}
