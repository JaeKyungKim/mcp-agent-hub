// Kanban report on the Reports tab — the server builds the blocks (src/kanban/report.ts · plan section 09); this turns its
// reply into the ReportData the shared renderer (ReportBody) draws, counts the board for the "Kanban" chip and names the
// downloaded file. Pure — the tests read it.
import type { ReportData } from './ReportView';
import type { Block } from './blocks';

/** GET /workspaces/:ws/kanban/report */
export interface KanbanReportReply {
  workspace: string;
  at: string;
  title: string;
  data: { meta: ReportData['meta']; blocks: Block[] };
}

/** The reply as a report the renderer draws — no number, name, status or versions: it is never stored (plan K1). */
export function kanbanReportData(r: KanbanReportReply): ReportData {
  return {
    id: 0,
    workspaceId: r.workspace,
    agentId: null,
    template: 'kanban',
    name: null,
    title: r.title,
    meta: r.data.meta,
    blocks: r.data.blocks,
    createdAt: null,
  };
}

/** Cards on the board in every lane — the chip shows only when there is one. An older hub without counts = 0. */
export function boardTotal(counts: Record<string, number> | null | undefined): number {
  if (!counts) return 0;
  return Object.values(counts).reduce((n, v) => n + (typeof v === 'number' && Number.isFinite(v) ? v : 0), 0);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** HH:MM:SS of the report's moment in the reader's time ('' for a broken date) */
export function clockOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** kanban-<workspace>-YYYYMMDD-HHMM.html — the moment is in the name, since the report changes with every card move */
export function kanbanFileName(ws: string, iso: string): string {
  const d = new Date(iso);
  const stamp = Number.isNaN(d.getTime())
    ? 'now'
    : `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  const safe = ws.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
  return `kanban-${safe}-${stamp}.html`;
}
