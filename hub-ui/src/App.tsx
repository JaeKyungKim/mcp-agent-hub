import { useEffect, useRef, useState, type ReactNode } from 'react';
import MainPage from './components/main/MainPage';
import { EMPTY_MAIN, startDayData, startMainData, type MainData, type MainHandle } from './components/main/mainData';
import { shouldPollFlow } from './pollPolicy';
import { onLiveStatus } from './live/changes';
import { startWorkspaceList } from './live/workspaceList';
import { chooseInitialWorkspace, fetchWorkspaceActivity, loadLastWorkspace, saveLastWorkspace } from './live/workspacePick';
import { refreshAuth } from './auth/authClient';
import ExplorerPage from './components/explorer/ExplorerPage';
import ToolsPage from './components/tools/ToolsPage';
import ReportsPage from './components/reports/ReportsPage';
import GuidesPage from './components/guides/GuidesPage';
import TechPage from './components/tech/TechPage';
import SearchPage from './components/search/SearchPage';
import FilesPage from './components/files/FilesPage';
import MachinesPage from './components/machines/MachinesPage';
import DevicesPage from './components/devices/DevicesPage';
import AdminPage from './components/admin/AdminPage';
import { useHubStore } from './store/useHubStore';
import { AccountMenu } from './auth/AuthGate';
import { SessionClock } from './auth/SessionCountdown';
import { SetupBanner } from './auth/SetupBanner';
import { AuthWaitingBandView } from './auth/AuthWaitingBand';
import { useAuthWaiting } from './auth/useAuthWaiting';
import { useAuth } from './auth/useAuth';
// 화면 틀(11-14 기획 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md) — 브랜드 배너(결정 ①) · 하단 상태 바(결정 ③) · 공통 꼴
import { BannerToggle, BrandBanner } from './frame/BrandBanner';
import { useBrandBanner } from './frame/useBrandBanner';
import { StatusBar } from './frame/StatusBar';
import { NewBuildBand } from './frame/NewBuildBand';
import type { RestReach } from './frame/statusView';
import { CONTROL } from './frame/frameStyle';
// 메뉴 = nav/menu.ts(탭 · 이름 · 묶음 · 주소 `#/<탭>`) — 11-06 내비 개편 1단계(레일 · 위 막대 · 폰 막대)
import { useHashTab } from './nav/useHashTab';
import { isOpenSearchKey, pageTitle, SEARCH_INPUT_ID, type Tab } from './nav/menu';
import { NavRail } from './nav/NavRail';
import { MobileBar } from './nav/MobileBar';
import { TopBar } from './nav/TopBar';
import { NavIcon } from './nav/icons';
// 시작하기 체크리스트(12-01 · 소유자 O1 ~ O5 — 빈 허브면 저절로 · 위 막대 단추로 언제든 · start/startView.ts 머리)
import { GettingStarted, StartButton } from './start/GettingStarted';
import { t } from './i18n';
// Kanban tab (kanban plan v3 step 2) — the board of the selected workspace · the menu badge counts cards in review
import KanbanPage from './components/kanban/KanbanPage';
import { useKanbanReview } from './components/kanban/useKanbanReview';
import { useHubBoards } from './components/kanban/useHubBoards';
// Scenarios tab — only the door is here, the page is downloaded when it is opened
import ScenariosTab from './components/scenarios/ScenariosTab';
import { useHubScenarios } from './components/scenarios/useHubScenarios';
import { WorkspacePicker, type PickerChoice } from './nav/WorkspacePicker';
import { hashForTab } from './nav/menu';
import NewsPage from './news/NewsPage';

/** 머리줄 오류 문구 — 다시 닿거나 다시 받으면 그 문구만 걷는다(옛 "REST API에 연결할 수 없습니다 (port 4001)." 는 남았고 포트도 고정 글자였다)
 *  · 글 = 사전(i18n/ko/app.ts) · 언어를 바꾸면 앱을 새로 그려 남은 문구도 걷힌다 */
const HUB_DOWN = () => t().app.hubDown;
const FLOW_FAIL = () => t().app.flowFail;
/** 허브 부재 문구만 걷는다(Flow 실패 등 다른 문구는 그대로) — 목록이 닿을 때마다(onList · onBack) */
const clearHubDown = (e: string | null) => (e === HUB_DOWN() ? null : e);

export default function App() {
  const {
    workspaces, selectedWorkspace,
    setWorkspaces, setSelectedWorkspace,
    sseStatus, setSseStatus,
    kanbanAll, setKanbanAll,
    scenariosAll, setScenariosAll,
  } = useHubStore();

  const [error, setError] = useState<string | null>(null);
  // 허브 REST 가 닿나 — 하단 상태 바의 연결 판정(결정 ③ · frame/statusView.ts hubLink) · 워크스페이스 목록이 알린다
  const [rest, setRest] = useState<RestReach>('unknown');
  // 지금 탭 = 주소 `#/<탭>` — 새로고침 · 뒤로 가기 · 새 탭에서도 그 화면
  const [tab, setTab] = useHashTab();
  // 새 브라우저 MCP 로그인 승인 요청 — 머리 띠 · 탭 배지 · 브라우저 알림(2a-1 ⑤)
  const authWaiting = useAuthWaiting();
  // Kanban 배지 — 고른 워크스페이스의 결정 대기 카드 수(어느 탭에 있든 · store 로 레일 · 폰 막대가 읽는다)
  useKanbanReview(selectedWorkspace);
  // 모든 워크스페이스의 보드(칸반 탭에서만) — 고르기 창의 보드 수 · 결정 대기 수와 보드 목록이 같이 쓴다(칸반 기획 4판 M5 · M10)
  const hubBoards = useHubBoards(tab === 'kanban');
  // the scenarios of every workspace, the same way: the picker counts them, the Scenarios tab lists them
  const hubScenarios = useHubScenarios(tab === 'scenarios');
  const auth = useAuth();
  // 브랜드 배너 — 노출 방식(결정 ①) · Flow 탭만 · 접기 상태(frame/frameOptions.ts)
  const banner = useBrandBanner(tab);
  // 메인 화면(Flow 탭) 자료 — 날짜와 무관한 셋(에이전트 · 기다림 · 머신)과 날짜를 따르는 둘(줄기 · 히스토리 · null = 오늘)
  const [main, setMain] = useState<MainData>(EMPTY_MAIN);
  const [mainDate, setMainDate] = useState<string | null>(null);
  const mainRef = useRef<MainHandle | null>(null);
  const dayRef = useRef<MainHandle | null>(null);

  // 헤더의 SSE 점 — 연결은 live/changes.ts 가 소유하고 여기서는 상태만 받는다.
  useEffect(() => onLiveStatus(setSseStatus), [setSseStatus]);

  // ── 워크스페이스 목록 — 마운트 한 번이 아니라: 실패하면 다시 · 표가 바뀌면 다시 · 다시 닿으면 문구를 걷는다(live/workspaceList.ts) ──
  // 라벨 = 고른 워크스페이스(Flow 구독과 같은 EventSource 를 나눈다 — 따로 열지 않게)
  useEffect(
    () =>
      startWorkspaceList({
        label: selectedWorkspace,
        onList: (ids) => {
          setWorkspaces(ids);
          setRest('ok');
          // 닿았다 = 허브 부재 문구를 걷는다 — onBack 은 그 목록의 연속 실패 뒤에만 와서, 못 닿는 동안 워크스페이스를 바꿔 목록이 새로 시작되면
          // 그 첫 성공엔 안 온다(문구가 남았다 · 11-14 #2211 대시보드-6 · test/workspace-list.test.ts 재현)
          setError(clearHubDown);
          const cur = useHubStore.getState().selectedWorkspace;
          if (ids.length === 0 || (cur && ids.includes(cur))) return;
          // 기본 선택 = 이 브라우저에서 마지막으로 고른 것 › 최근 활동 › 목록 첫 번째(live/workspacePick.ts · 11-07 소유자)
          void chooseInitialWorkspace(ids, { remembered: loadLastWorkspace(), summary: fetchWorkspaceActivity }).then((ws) => {
            const now = useHubStore.getState().selectedWorkspace;
            if (ws && (!now || !ids.includes(now))) setSelectedWorkspace(ws); // 그사이 사용자가 고른 것은 덮지 않는다
          });
        },
        onDown: () => {
          setError(HUB_DOWN());
          setRest('down');
        },
        onBack: () => {
          setError(clearHubDown);
          setRest('ok');
          void refreshAuth(); // 못 닿던 동안 로그인 상태(계정 0개 안내 · 로그인 필요)를 못 읽었을 수 있다
        },
      }),
    [selectedWorkspace, setWorkspaces, setSelectedWorkspace],
  );

  // ── 메인 화면 자료(Flow 탭에서만) ─────────────────────────
  // ⚠️ 의존성에 `tab` 이 **있어야 한다**. 없던 동안(2026-09-18) Reports·Tech·Guides 를 보는 중에도 흐름 자료를 5초마다
  // 받아왔다 — 탭 하나당 188MB/시간 · 실제 이벤트는 시간당 약 2건(약 1,000배). 어느 탭이 이 자료를 읽는가는 pollPolicy.ts 가 소유한다.
  // 갱신 = changed 이벤트 + 60초 안전망 + 조건부 GET · 머신 잠금은 15초(components/main/mainData.ts).
  // 11-07 개편(기획 #2196): 옛 그래프 · 메시지 목록(/flow-graph · /messages?limit=50) 대신 /agents · /now · /machines + 그날 /threads · /history.
  useEffect(() => {
    if (!shouldPollFlow(tab, selectedWorkspace)) return;
    const h = startMainData(selectedWorkspace, {
      data: (patch) => {
        setMain((m) => ({ ...m, ...patch }));
        setError((e) => (e === FLOW_FAIL() ? null : e));
      },
      error: () => setError(FLOW_FAIL()),
    });
    mainRef.current = h;
    return () => {
      h.stop();
      mainRef.current = null;
      setMain((m) => ({ ...m, agents: null, now: null, machines: null }));
    };
  }, [selectedWorkspace, tab]);

  useEffect(() => {
    if (!shouldPollFlow(tab, selectedWorkspace)) return;
    const h = startDayData(selectedWorkspace, mainDate, {
      data: (patch) => {
        setMain((m) => ({ ...m, ...patch }));
        setError((e) => (e === FLOW_FAIL() ? null : e));
      },
      error: () => setError(FLOW_FAIL()),
    });
    dayRef.current = h;
    return () => {
      h.stop();
      dayRef.current = null;
      setMain((m) => ({ ...m, threads: null, history: null }));
    };
  }, [selectedWorkspace, tab, mainDate]);

  // Ctrl K(맥 ⌘K) → 찾기 — 이미 그 화면이면 칸에 초점(처음 열 때는 칸의 autoFocus · menu.ts isOpenSearchKey)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isOpenSearchKey(e)) return;
      e.preventDefault();
      const input = document.getElementById(SEARCH_INPUT_ID);
      if (input) input.focus();
      else setTab('search');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setTab]);

  // 브라우저 탭 · 뒤로 가기 목록에 화면 이름
  useEffect(() => {
    document.title = pageTitle(tab);
  }, [tab]);

  // A person picks a workspace — in the picker of the top bar, or by the head of a group in the list of scenarios · null = every one
  const chooseWorkspace = (choice: PickerChoice) => {
    if (tab === 'kanban' || tab === 'scenarios') {
      // back to the list: an open board or scenario is of one workspace · "every workspace" leaves the picked one as it is, Flow uses it
      (tab === 'kanban' ? setKanbanAll : setScenariosAll)(choice === null);
      if (window.location.hash !== hashForTab(tab)) window.location.hash = hashForTab(tab);
    }
    if (choice === null) return;
    saveLastWorkspace(choice); // 사용자가 고를 때만 기억한다(자동으로 고른 것은 안 쓴다)
    setSelectedWorkspace(choice);
  };

  // 계정 메뉴 — 넓은 화면 = 위 막대 오른쪽 · 폰 = 더보기 안
  const account = <AccountMenu onOpenDevices={() => setTab('devices')} />;
  const L = t().app;

  // 탭 → 화면 — 표(Record<Tab, …>)라 탭을 더하고 화면을 잊으면 타입 오류다. 옛 분기는 줄줄이 삼항의 마지막 else 가 Tech 라
  // 빠진 탭이 조용히 Tech 화면을 그렸다(11-14 #2211 대시보드-5 · 시험 test/nav-menu.test.ts "탭 → 화면 표") · 그리는 것은 지금 탭 하나만
  const screens: Record<Tab, () => ReactNode> = {
    flow: () => <MainPage workspace={selectedWorkspace} data={main} sseStatus={sseStatus} onDate={setMainDate} onOpenTab={(t) => setTab(t)} />,
    kanban: () => <Screen><KanbanPage workspace={selectedWorkspace} all={kanbanAll} hub={hubBoards.data} hubError={hubBoards.error} onBoardsChanged={hubBoards.reload} /></Screen>,
    scenarios: () => <Screen><ScenariosTab workspace={selectedWorkspace} all={scenariosAll} hub={hubScenarios.data} hubError={hubScenarios.error} none={rest === 'ok' && workspaces.length === 0} onWorkspace={chooseWorkspace} /></Screen>,
    explorer: () => <Screen><ExplorerPage /></Screen>,
    reports: () => <Screen><ReportsPage /></Screen>,
    files: () => <Screen><FilesPage /></Screen>,
    guides: () => <Screen><GuidesPage /></Screen>,
    machines: () => <Screen><MachinesPage /></Screen>,
    tech: () => <Screen><TechPage /></Screen>,
    tools: () => <Screen><ToolsPage /></Screen>,
    admin: () => <Screen><AdminPage onOpenTab={(t) => setTab(t)} /></Screen>,
    news: () => <Screen><NewsPage /></Screen>,
    devices: () => <Screen><DevicesPage /></Screen>,
    search: () => <Screen><SearchPage workspaces={workspaces} /></Screen>,
  };

  return (
    <div className="flex flex-col h-screen bg-gray-900 text-gray-100">
      <TopBar
        tab={tab}
        error={error}
        account={account}
        session={<SessionClock />}
        start={<StartButton />}
        bannerToggle={banner.collapsible ? <BannerToggle collapsed={banner.collapsed} onToggle={banner.toggle} /> : undefined}
        scope={
          tab === 'flow' || tab === 'kanban' || tab === 'scenarios' ? (
            <WorkspacePicker
              mode={tab}
              value={selectedWorkspace}
              all={tab === 'scenarios' ? scenariosAll : kanbanAll}
              workspaces={workspaces}
              boards={hubBoards.data?.boards ?? null}
              scenarios={hubScenarios.data?.scenarios ?? null}
              onPick={chooseWorkspace}
            />
          ) : undefined
        }
        actions={
          tab === 'flow' ? (
            <button
              type="button"
              title={L.refresh}
              aria-label={L.refresh}
              className={`${CONTROL} justify-center w-6.5 rounded-sm text-frame-muted hover:text-frame-strong hover:bg-frame-raised`}
              onClick={() => {
                mainRef.current?.reload();
                dayRef.current?.reload();
              }}
            >
              <NavIcon name="refresh" className="w-4 h-4" />
            </button>
          ) : undefined
        }
      />
      {/* 대시보드 새 판 — 이 탭이 옛 판이라 조각을 못 불러올 때(frame/newBuild.ts · 자동으로 새로 고치지 않는다) */}
      <NewBuildBand />
      <SetupBanner />
      <AuthWaitingBandView count={authWaiting} onOpen={() => setTab('devices')} />
      {banner.shown && <BrandBanner />}

      <div className="flex flex-1 min-h-0">
        <NavRail tab={tab} waiting={authWaiting.waiting + authWaiting.notices} />
        <div className="flex flex-col flex-1 min-w-0 min-h-0">
          {/* ── Main layout ── 지금 탭의 화면(위 screens 표) */}
          {screens[tab]()}
        </div>
      </div>
      {/* 하단 상태 바 — 모든 탭(Flow 자료 항목은 Flow 에서만 · 허브 공지 수는 로그인했을 때만) · 폰은 아래 메뉴 막대 바로 위 */}
      <StatusBar
        sse={sseStatus}
        rest={rest}
        flow={tab === 'flow' ? main : null}
        workspace={selectedWorkspace}
        notices={auth.authenticated ? authWaiting.waiting + authWaiting.notices : null}
      />
      <MobileBar tab={tab} waiting={authWaiting.waiting + authWaiting.notices} account={account} />
      {/* 자동으로 뜰지는 허브에 닿은 뒤 한 번(rest = 워크스페이스 목록이 알린다) · 열려 있으면 창 */}
      <GettingStarted rest={rest} />
    </div>
  );
}

/** Flow 밖 탭 화면의 본문 틀(Flow = MainPage 가 제 틀 · 위 screens 표) */
function Screen({ children }: { children: ReactNode }) {
  return <main className="flex-1 min-h-0 flex flex-col">{children}</main>;
}
