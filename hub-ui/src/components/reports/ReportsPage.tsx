import { useCallback, useEffect, useRef, useState } from 'react';
import WorkspaceCardList from '../explorer/WorkspaceCardList';
import ReportCardList from './ReportCardList';
import { EMPTY_LIST_STATE, type ListState } from './reportList';
import ReportView from './ReportView';
import KanbanReportBoards from './KanbanReportBoards';
import KanbanReportView from './KanbanReportView';
import { hashForKanbanReport, kanbanReportFromHash, reportIdFromHash } from '../../nav/menu';
import { t } from '../../i18n';

type View =
  | { kind: 'workspaces' }
  | { kind: 'reports'; workspaceId: string }
  // 주소(#/reports/<id>)로 들어온 판은 받기 전까지 워크스페이스 · 제목을 모른다(null · '') — 본문이 오면 채운다(onLoaded)
  | { kind: 'report'; workspaceId: string | null; reportId: number; reportTitle: string }
  // the live kanban reports of a workspace (`#/reports/kanban/<ws>` = its boards · `…/<board>` = one board's report · never
  // stored, so no report number) — the board's name comes with the report (onLoaded)
  | { kind: 'kanban'; workspaceId: string; board: number | null; boardName: string };

/** 주소 `#/reports/<id>` 면 그 판 · 아니면 워크스페이스 고르기(11-14 #2211 대시보드-1 — Search "열기" · 새 탭 · 즐겨찾기) */
function viewFromHash(hash: string): View {
  const kanban = kanbanReportFromHash(hash);
  if (kanban !== null) return { kind: 'kanban', workspaceId: kanban.workspace, board: kanban.board, boardName: '' };
  const id = reportIdFromHash(hash);
  return id === null ? { kind: 'workspaces' } : { kind: 'report', workspaceId: null, reportId: id, reportTitle: '' };
}

export default function ReportsPage() {
  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));

  // 이 탭을 보는 중에 주소가 다른 판을 가리키면(주소 칸 · 링크) 그 판으로 — 판 번호가 없는 해시(목록 `#/reports` · 목차 닻)는 그대로 둔다
  useEffect(() => {
    const onHash = () => {
      const kanban = kanbanReportFromHash(window.location.hash);
      if (kanban !== null) {
        const { workspace, board } = kanban;
        setView((v) =>
          v.kind === 'kanban' && v.workspaceId === workspace && v.board === board ? v : { kind: 'kanban', workspaceId: workspace, board, boardName: '' },
        );
        return;
      }
      const id = reportIdFromHash(window.location.hash);
      if (id === null) return;
      setView((v) => (v.kind === 'report' && v.reportId === id ? v : { kind: 'report', workspaceId: null, reportId: id, reportTitle: '' }));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // 목록의 필터/검색 상태는 **여기서** 산다. ReportCardList에 두면 리포트를 여는 순간
  // (아래 `view.kind === 'reports'` 조건이 거짓이 되어) 언마운트되면서 선택이 통째로 날아갔다
  // — 돌아올 때마다 "전체"로 풀리던 원인. 이 컴포넌트는 리포트 열람 중에도 계속 마운트돼 있다.
  const [listState, setListState] = useState<ListState>(EMPTY_LIST_STATE);

  // 스크롤 위치도 같이 복원 — 57장짜리 목록에서 아래쪽 카드를 열면 맨 위로 되돌아가던 문제.
  // 목록으로 "돌아온 순간"에 바로 복원하면 안 된다: 그때는 아직 로딩 중이라 내용이 짧아
  // scrollTop이 0으로 클램프된다. 목록이 실제로 그려진 뒤(onReady)에 복원한다.
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef(0);
  const restorePending = useRef(false);

  useEffect(() => {
    if (view.kind === 'reports') restorePending.current = true;
  }, [view.kind]);

  const handleListReady = useCallback(() => {
    if (!restorePending.current) return;
    restorePending.current = false;
    if (scrollRef.current) scrollRef.current.scrollTop = savedScroll.current;
  }, []);

  const openReport = (reportId: number, reportTitle: string, workspaceId: string) => {
    savedScroll.current = scrollRef.current?.scrollTop ?? 0;
    setView({ kind: 'report', workspaceId, reportId, reportTitle });
  };

  // The boards of the live kanban reports, or one board's report — the address follows, so Back returns from a report to the
  // boards. The view is set here too: the address may already be this one, and then no hashchange comes.
  const openKanban = (workspaceId: string, board: number | null, boardName = '') => {
    setView({ kind: 'kanban', workspaceId, board, boardName });
    window.location.hash = hashForKanbanReport(workspaceId, board);
  };

  // 빵부스러기의 워크스페이스 칸 — 주소로 들어온 판은 본문이 오기 전까지 모른다(그동안 안 그린다)
  const crumbWs = view.kind === 'workspaces' ? null : view.workspaceId;

  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      {/* breadcrumb */}
      <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-700 text-xs flex-shrink-0">
        <button className="text-gray-400 hover:text-white" onClick={() => setView({ kind: 'workspaces' })}>
          Workspaces
        </button>
        {crumbWs !== null && (
          <>
            <span className="text-gray-600">/</span>
            <button
              className="text-gray-400 hover:text-white"
              onClick={() => setView({ kind: 'reports', workspaceId: crumbWs })}
            >
              {crumbWs}
            </button>
          </>
        )}
        {view.kind === 'report' && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium truncate">{view.reportTitle}</span>
          </>
        )}
        {view.kind === 'kanban' && (
          <>
            <span className="text-gray-600">/</span>
            {view.board === null ? (
              <span className="text-white font-medium truncate">{t().reports.kanban.crumb}</span>
            ) : (
              <button className="text-gray-400 hover:text-white" onClick={() => openKanban(view.workspaceId, null)}>
                {t().reports.kanban.crumb}
              </button>
            )}
          </>
        )}
        {view.kind === 'kanban' && view.board !== null && view.boardName && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium truncate">{view.boardName}</span>
          </>
        )}
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto">
        {view.kind === 'workspaces' && (
          <WorkspaceCardList
            onSelect={(workspaceId) => {
              // 워크스페이스를 새로 고르는 건 명시적 재진입 → 필터 초기화(스크롤도 맨 위).
              setListState(EMPTY_LIST_STATE);
              savedScroll.current = 0;
              setView({ kind: 'reports', workspaceId });
            }}
          />
        )}
        {view.kind === 'reports' && (
          <ReportCardList
            workspaceId={view.workspaceId}
            state={listState}
            onStateChange={setListState}
            onReady={handleListReady}
            onSelect={(reportId, reportTitle) => openReport(reportId, reportTitle, view.workspaceId)}
            onOpenKanban={() => {
              savedScroll.current = scrollRef.current?.scrollTop ?? 0;
              openKanban(view.workspaceId, null);
            }}
          />
        )}
        {view.kind === 'kanban' && view.board === null && (
          <KanbanReportBoards key={view.workspaceId} workspace={view.workspaceId} onOpen={(id, name) => openKanban(view.workspaceId, id, name)} />
        )}
        {view.kind === 'kanban' && view.board !== null && (
          <KanbanReportView
            key={`${view.workspaceId}/${view.board}`}
            workspace={view.workspaceId}
            board={view.board}
            onLoaded={(boardName) => setView((v) => (v.kind === 'kanban' && v.board === view.board ? { ...v, boardName } : v))}
          />
        )}
        {view.kind === 'report' && (
          <ReportView
            reportId={view.reportId}
            // 판 전환 = 같은 문서의 다른 판을 여는 것. 빵부스러기·제목이 여기 살아 있으므로
            // id 를 이 위에서 갈아끼운다(목록으로 돌아가지 않는다 — 스크롤·필터가 그대로 유지된다).
            onOpenVersion={(reportId, reportTitle) =>
              setView({ kind: 'report', workspaceId: view.workspaceId, reportId, reportTitle })
            }
            // 주소로 들어온 판 — 받은 본문의 워크스페이스 · 제목으로 빵부스러기를 채운다(그사이 다른 판을 열었으면 그대로)
            onLoaded={(r) =>
              setView((v) =>
                v.kind === 'report' && v.reportId === r.id && (v.workspaceId === null || !v.reportTitle)
                  ? { ...v, workspaceId: v.workspaceId ?? r.workspaceId, reportTitle: v.reportTitle || r.title }
                  : v,
              )
            }
          />
        )}
      </div>
    </div>
  );
}
