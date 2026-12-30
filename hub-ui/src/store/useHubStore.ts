import { create } from 'zustand';
import type { LiveStatus } from '../live/changes';
import { loadFlag, saveFlag } from '../util/rememberedFlag';
import { hasUnseen, loadSeen, saveSeen } from '../news/newsView';

/** Remembered per browser — the Kanban tab opens on the scope last picked */
const KANBAN_ALL_KEY = 'hub.kanban.allWorkspaces';
/** … and so does the Scenarios tab, which starts with every workspace: only a few of them have any */
const SCENARIOS_ALL_KEY = 'hub.scenarios.allWorkspaces';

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
  /** The Kanban tab lists the boards of every workspace (the picker's "every workspace" — plan v4 M10) instead of the selected one */
  kanbanAll: boolean;
  setKanbanAll: (all: boolean) => void;
  /** The Scenarios tab lists the scenarios of every workspace instead of the selected one */
  scenariosAll: boolean;
  setScenariosAll: (all: boolean) => void;
  /** The dashboard has news this browser has not shown (after an upgrade) — the dot in the menu, until the News tab is opened */
  newsUnseen: boolean;
  markNewsSeen: () => void;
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
  kanbanAll: loadFlag(KANBAN_ALL_KEY, false),
  setKanbanAll: (kanbanAll) => {
    saveFlag(KANBAN_ALL_KEY, kanbanAll);
    set({ kanbanAll });
  },
  scenariosAll: loadFlag(SCENARIOS_ALL_KEY, true),
  setScenariosAll: (scenariosAll) => {
    saveFlag(SCENARIOS_ALL_KEY, scenariosAll);
    set({ scenariosAll });
  },
  newsUnseen: hasUnseen(loadSeen()),
  markNewsSeen: () => {
    saveSeen();
    set({ newsUnseen: false });
  },
}));
