import { create } from 'zustand';
import type { LiveStatus } from '../live/changes';

// 대시보드 공용 상태 — 워크스페이스 목록 · 고른 워크스페이스 · 실시간 연결 점.
// 11-07 메인 화면 개편(기획 #2196): 옛 useFlowStore 에서 그래프 칸(nodes · edges · 끌기 중)과 오른쪽 메시지 목록 · 마지막 SSE 사건을 걷었다
// (그 둘만 쓰던 @xyflow/react 도 뺐다). 메인 화면의 자료는 App.tsx 의 상태(components/main/mainData.ts)다.
interface HubStore {
  workspaces: string[];
  selectedWorkspace: string | null;
  setWorkspaces: (ws: string[]) => void;
  setSelectedWorkspace: (ws: string | null) => void;
  sseStatus: LiveStatus;
  setSseStatus: (status: LiveStatus) => void;
  /** Kanban cards in review in the selected workspace — the Kanban menu badge (components/kanban/useKanbanReview.ts) */
  kanbanReview: number;
  setKanbanReview: (n: number) => void;
}

export const useHubStore = create<HubStore>((set) => ({
  workspaces: [],
  selectedWorkspace: null,
  setWorkspaces: (workspaces) => set({ workspaces }),
  setSelectedWorkspace: (selectedWorkspace) => set({ selectedWorkspace }),
  sseStatus: 'disconnected',
  setSseStatus: (sseStatus) => set({ sseStatus }),
  kanbanReview: 0,
  setKanbanReview: (kanbanReview) => set({ kanbanReview }),
}));
