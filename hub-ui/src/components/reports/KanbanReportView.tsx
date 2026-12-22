// Kanban report of one board — read only (plan section 09 · K1 · M6). The server draws it from the board each time; this
// shows it with the same renderer and the same HTML download as every report, and re-reads when a card moves (kanban_cards)
// — no change token, it reads the clock. No status, versions or category: it is never stored. Cards change only on the
// Kanban tab.
import { useEffect, useRef } from 'react';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { useHubStore } from '../../store/useHubStore';
import { boardName, hashForBoard } from '../kanban/kanbanView';
import { t } from '../../i18n';
import { REPORT_CSS } from './reportCss';
import { ReportBody, buildStandaloneHtml } from './ReportView';
import { labelText } from './labelParts';
import { clockOf, kanbanFileName, kanbanReportData, type KanbanReportReply } from './kanbanReport';

export default function KanbanReportView({
  workspace,
  board,
  onLoaded,
}: {
  workspace: string;
  board: number;
  /** The board's name, for the breadcrumb */
  onLoaded?: (name: string) => void;
}) {
  const L = t().reports.kanban;
  const V = t().reports.view;
  const pick = useHubStore((s) => s.setSelectedWorkspace);
  const rootRef = useRef<HTMLDivElement>(null);
  const { data, error } = usePolledResource<KanbanReportReply>(
    `/api/workspaces/${encodeURIComponent(workspace)}/kanban/boards/${board}/report`,
    { errorMessage: L.loadFail, live: { workspace, tables: LIVE_DEPS.kanban } },
  );
  const report = data && data.workspace === workspace && data.board.id === board ? kanbanReportData(data) : null;
  const name = report && data ? boardName(data.board) : null;
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });
  useEffect(() => {
    if (name) onLoadedRef.current?.(name);
  }, [name, board, workspace]);

  // Self-contained .html — the rendered .report-root + scoped CSS, like every report's download
  const download = () => {
    const root = rootRef.current;
    if (!root || !report || !data) return;
    const blob = new Blob([buildStandaloneHtml(labelText(report.title), root.outerHTML, report.meta?.theme ?? 'dark')], {
      type: 'text/html;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = kanbanFileName(workspace, board, data.at);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-gray-700 bg-gray-950 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs text-gray-300 truncate">{report ? labelText(report.title) : L.crumb}</span>
          <span
            className="text-[11px] rounded-full px-2 py-0.5 border border-gray-600 text-gray-400 flex-shrink-0"
            title={L.readOnlyTitle}
          >
            {L.readOnly}
          </span>
          {data && <span className="text-[11px] text-gray-500 flex-shrink-0">{L.at(clockOf(data.at))}</span>}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <a
            href={hashForBoard(workspace, board)}
            onClick={() => pick(workspace)}
            className="text-xs rounded px-3 py-1 border bg-gray-800 border-gray-600 text-gray-300 hover:text-white hover:border-gray-500"
          >
            {L.openBoard}
          </a>
          <button
            onClick={download}
            disabled={!report}
            className="text-xs bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded px-3 py-1"
          >
            {V.download}
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        <style>{REPORT_CSS}</style>
        {report ? (
          <ReportBody report={report} rootRef={rootRef} />
        ) : error ? (
          <div className="p-6 text-xs text-red-400">{error}</div>
        ) : (
          <div className="p-6 text-xs text-gray-500">{V.loading}</div>
        )}
      </div>
    </div>
  );
}
