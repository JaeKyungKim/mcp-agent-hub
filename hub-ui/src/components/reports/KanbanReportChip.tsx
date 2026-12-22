// The "Kanban" chip at the front of the report list (plan section 09) — opens the workspace's boards, each with its live
// report (M6). Shown only when a board has a card; an older hub without boards answers an error, and the chip stays hidden.
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { t } from '../../i18n';
import { boardTotal } from './kanbanReport';

export default function KanbanReportChip({ workspaceId, onOpen }: { workspaceId: string; onOpen: () => void }) {
  const L = t().reports.kanban;
  const { data } = usePolledResource<{ counts?: Record<string, number> }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/kanban?limit=1`,
    { live: { workspace: workspaceId, tables: LIVE_DEPS.kanban } },
  );
  const n = boardTotal(data?.counts);
  if (n === 0) return null;
  return <KanbanChipButton count={n} title={L.chipTitle} label={L.chip(n)} onOpen={onOpen} />;
}

/** The chip itself — exported so the tests draw it without a server */
export function KanbanChipButton({ count, title, label, onOpen }: { count: number; title: string; label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={title}
      data-count={count}
      className="text-[11px] rounded-full px-2.5 py-0.5 border bg-amber-900/40 border-amber-500/70 text-amber-200 hover:border-amber-300 hover:text-amber-100 transition"
    >
      ▦ {label}
    </button>
  );
}
