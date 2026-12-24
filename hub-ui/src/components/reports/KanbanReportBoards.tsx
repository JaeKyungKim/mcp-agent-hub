// The boards of a workspace on the Reports tab — the "Kanban" chip opens this list and a board opens its live report (plan M6).
// The same list and cards as the Kanban tab, read only: no new board here, and a card leads to the report instead of the board.
import { useState } from 'react';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { hashForKanbanReport } from '../../nav/menu';
import { t } from '../../i18n';
import { BoardListView } from '../kanban/BoardList';
import { boardName, type HubBoardList } from '../kanban/kanbanView';

export default function KanbanReportBoards({ workspace, onOpen }: { workspace: string; onOpen: (board: number, name: string) => void }) {
  const [showArchived, setShowArchived] = useState(false);
  const { data, error } = usePolledResource<HubBoardList>(
    `/api/workspaces/${encodeURIComponent(workspace)}/kanban/boards?archived=1&limit=500`,
    { errorMessage: t().kanban.boards.loadFail, live: { workspace, tables: LIVE_DEPS['kanban/boards'] } },
  );
  return (
    <>
      {error && <div className="px-4 py-2 text-xs text-red-400">{error}</div>}
      {data ? (
        <KanbanReportBoardsView
          hub={data}
          workspace={workspace}
          showArchived={showArchived}
          onToggleArchived={() => setShowArchived((v) => !v)}
          onOpen={onOpen}
        />
      ) : (
        !error && <p className="p-4 text-xs text-gray-500">{t().kanban.page.loading}</p>
      )}
    </>
  );
}

/** The list itself — pure (tests draw it) */
export function KanbanReportBoardsView({
  hub,
  workspace,
  showArchived,
  onToggleArchived,
  onOpen,
}: {
  hub: HubBoardList;
  workspace: string;
  showArchived: boolean;
  onToggleArchived: () => void;
  onOpen: (board: number, name: string) => void;
}) {
  const L = t().reports.kanban;
  return (
    <div>
      <p className="px-4 md:px-6 pt-4 text-sm text-frame-muted">{L.boardsHint}</p>
      <BoardListView
        hub={hub}
        workspace={workspace}
        showArchived={showArchived}
        onToggleArchived={onToggleArchived}
        link={{ href: (b) => hashForKanbanReport(b.workspace, b.id), label: L.openReport, onOpen: (b) => onOpen(b.id, boardName(b)) }}
      />
    </div>
  );
}
