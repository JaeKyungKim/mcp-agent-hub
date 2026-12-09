// 관리 탭의 자료 — React 밖(시험 test/admin-view.test.ts 가 가짜 fetch 로 주소 · 주기 · 구독을 본다). 기획 #2411 05 "갱신".
//   · 운영 카드 · 저장 공간 = 디스크 · 시계 · env 를 읽어 변경 토큰 · 이벤트가 없다 → 탭이 열려 있을 때만 60초(ADMIN_POLL_MS)
//   · 세션 목록 = 접속 기기와 같은 GET /devices · 같은 15초(DEVICES_POLL_MS)
//   · 허브 전체 히스토리 = Flow 히스토리의 표에서 agents · message_targets 를 뺀 것(LIVE_DEPS['admin/history'] — MCP 호출 · 읽음마다 다시 만들지 않게) + 60초 안전망 · 본문 해시 ETag
//   · 그림 고아 셈 = 단추를 누를 때 한 번(?images=scan · 무겁다 — 서버가 결과를 다시 쓴다) — 주기에 싣지 않는다
//   · 이용 통계 · 오류 · 경고(2단계) = DB 자료 · 감시 표 하나씩(LIVE_DEPS['admin/usage'] · ['admin/issues'] — 서버가 5분 창마다 한 번 쓴다)
//     changed + 60초 안전망 · 서버가 싼 변경 토큰을 건다 · 기간(7 · 30일)을 바꾸면 그 둘만 새로(startAdminStats)
// AdminPage 가 이 탭이 그려질 때만 부른다(App.tsx 는 지금 탭 하나만 그린다 · 떠나면 stop).
import axios from 'axios';
import { startLiveResource, type LiveResource } from '../../hooks/liveResource';
import { LIVE_DEPS } from '../../live/changes';
import { ADMIN_POLL_MS, DEVICES_POLL_MS, SAFETY_NET_MS } from '../../pollPolicy';
import type { DevicesResponse } from '../devices/devicesView';
import { adminUrls, statsUrls, type HubHistoryView, type IssuesView, type OpsView, type StatsPeriod, type StorageView, type UsageView } from './adminView';

export interface AdminData {
  ops: OpsView | null;
  storage: StorageView | null;
  devices: DevicesResponse | null;
  history: HubHistoryView | null;
  usage: UsageView | null;
  issues: IssuesView | null;
}
export const EMPTY_ADMIN: AdminData = { ops: null, storage: null, devices: null, history: null, usage: null, issues: null };
export type AdminPart = keyof AdminData;

export interface AdminHandlers {
  data: (patch: Partial<AdminData>) => void;
  /** 처음 읽기 · 다시 읽기(새로고침) 실패 — 어느 칸인지 */
  error: (part: AdminPart) => void;
  /** 시험용 — 기본은 axios */
  fetch?: (url: string) => Promise<unknown>;
}
export interface AdminHandle {
  reload(): void;
  /** 그림 고아 셈(무겁다) — 끝나면 저장 공간 칸을 바꾼다 · 실패면 false */
  scanImages(): Promise<boolean>;
  stop(): void;
}

/** 날짜와 무관한 셋 — 운영 · 저장 공간 · 세션 */
export function startAdminData(h: AdminHandlers): AdminHandle {
  const u = adminUrls(null);
  const f = h.fetch as ((url: string) => Promise<never>) | undefined;
  let alive = true;
  const rs: LiveResource[] = [
    startLiveResource<OpsView>({ url: u.ops, intervalMs: ADMIN_POLL_MS, live: null, onData: (d) => h.data({ ops: d }), onError: () => h.error('ops'), fetch: f }),
    startLiveResource<StorageView>({ url: u.storage, intervalMs: ADMIN_POLL_MS, live: null, onData: (d) => h.data({ storage: d }), onError: () => h.error('storage'), fetch: f }),
    startLiveResource<DevicesResponse>({ url: u.devices, intervalMs: DEVICES_POLL_MS, live: null, onData: (d) => h.data({ devices: d }), onError: () => h.error('devices'), fetch: f }),
  ];
  return {
    reload: () => rs.forEach((r) => r.reload()),
    scanImages: async () => {
      try {
        const get = h.fetch ?? ((url: string) => axios.get<StorageView>(url).then((r) => r.data));
        const d = (await get(u.scan)) as StorageView;
        if (alive) h.data({ storage: d });
        return true;
      } catch {
        if (alive) h.error('storage');
        return false;
      }
    },
    stop: () => {
      alive = false;
      rs.forEach((r) => r.stop());
    },
  };
}

/** 날짜를 따르는 하나 — 허브 전체 히스토리(date = null 이면 오늘) */
export function startAdminHistory(date: string | null, h: AdminHandlers): { reload(): void; stop(): void } {
  const f = h.fetch as ((url: string) => Promise<never>) | undefined;
  const r = startLiveResource<HubHistoryView>({
    url: adminUrls(date).history,
    intervalMs: SAFETY_NET_MS,
    live: { workspace: null, tables: LIVE_DEPS['admin/history'] },
    onData: (d) => h.data({ history: d }),
    onError: () => h.error('history'),
    fetch: f,
  });
  return { reload: () => r.reload(), stop: () => r.stop() };
}

/** 기간을 따르는 둘 — 이용 통계 · 오류 · 경고(2단계 · 서버가 5분 창마다 쓴 것만 · 감시 표의 changed + 60초 안전망) */
export function startAdminStats(days: StatsPeriod, h: AdminHandlers): { reload(): void; stop(): void } {
  const u = statsUrls(days);
  const f = h.fetch as ((url: string) => Promise<never>) | undefined;
  const rs: LiveResource[] = [
    startLiveResource<UsageView>({
      url: u.usage,
      intervalMs: SAFETY_NET_MS,
      live: { workspace: null, tables: LIVE_DEPS['admin/usage'] },
      onData: (d) => h.data({ usage: d }),
      onError: () => h.error('usage'),
      fetch: f,
    }),
    startLiveResource<IssuesView>({
      url: u.issues,
      intervalMs: SAFETY_NET_MS,
      live: { workspace: null, tables: LIVE_DEPS['admin/issues'] },
      onData: (d) => h.data({ issues: d }),
      onError: () => h.error('issues'),
      fetch: f,
    }),
  ];
  return { reload: () => rs.forEach((r) => r.reload()), stop: () => rs.forEach((r) => r.stop()) };
}
