// Top of the Flow tab — what waits for the user in every workspace (GET /waiting). The list below it shows one workspace only.
// A line opens the report (the status is changed there) or the kanban card (decided on the Kanban tab — opening it also picks
// that card's workspace). Reports and cards are one list, oldest first. Nothing is drawn when nothing waits.
import { useState } from 'react';
import { ageText, type UserWaiting, type WaitingCard, type WaitingReport } from './mainView';
import { hashForCard, cardNo } from '../kanban/kanbanView';
import { useHubStore } from '../../store/useHubStore';
import { labelText } from '../reports/labelParts';
import { hashForReport } from '../../nav/menu';
import { loadFlag, saveFlag } from '../../util/rememberedFlag';
import { t } from '../../i18n';

const KEY = 'mcphub.flow.waitingFolded';

export default function UserWaitingPanel({ waiting, nowMs }: { waiting: UserWaiting | null; nowMs: number }) {
  const [folded, setFolded] = useState(() => loadFlag(KEY, false));
  const pick = useHubStore((s) => s.setSelectedWorkspace);
  const rows: ({ kind: 'report'; at: string; r: WaitingReport } | { kind: 'card'; at: string; c: WaitingCard })[] = [
    ...(waiting?.reports ?? []).map((r) => ({ kind: 'report' as const, at: r.setAt, r })),
    ...(waiting?.cards ?? []).map((c) => ({ kind: 'card' as const, at: c.laneAt, c })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  if (rows.length === 0) return null;
  const L = t().main.page;
  const toggle = () => {
    setFolded(!folded);
    saveFlag(KEY, !folded);
  };
  return (
    <section className="flex-shrink-0 md:max-h-[30%] flex flex-col min-h-0 border-b border-gray-700 bg-emerald-950/20" aria-label={L.waitingTitle}>
      <button type="button" onClick={toggle} aria-expanded={!folded} className="w-full text-left flex items-center gap-2 px-3 py-2 hover:bg-gray-800/60">
        <span className="text-[10px] text-gray-400" aria-hidden>
          {folded ? '▸' : '▾'}
        </span>
        <span className="text-xs font-semibold text-gray-200 whitespace-nowrap">{L.waitingTitle}</span>
        <span className="text-[10px] text-gray-500 truncate">{L.waitingHint(new Set(rows.map((x) => (x.kind === 'report' ? x.r.workspace : x.c.workspace))).size)}</span>
        <span className="ml-auto text-[10px] text-amber-300">{rows.length}</span>
      </button>
      {!folded && (
        <ul className="overflow-y-auto min-h-0 border-t border-gray-800">
          {rows.map((x) =>
            x.kind === 'card' ? (
              <li key={`c${x.c.cardId}`}>
                <a href={hashForCard(x.c.cardId)} onClick={() => pick(x.c.workspace)} title={x.c.title} className="block px-3 py-1.5 hover:bg-gray-800 border-b border-gray-800/60" data-waiting-card={x.c.cardId}>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[9px] px-1 rounded bg-amber-950 text-amber-100 flex-shrink-0">{L.waitingCard}</span>
                    <span className={`text-[9px] px-1 rounded border flex-shrink-0 ${x.c.dropFrom ? 'border-amber-200 text-amber-100' : 'border-gray-600 text-gray-200'}`}>{t().kanban.card.ask[x.c.dropFrom ? 'drop' : 'approve']}</span>
                    <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-300 flex-shrink-0">{x.c.workspace}</span>
                    <span className="text-xs text-gray-100 truncate">
                      {cardNo(x.c.cardId)} {x.c.title}
                    </span>
                    <span className="ml-auto text-[10px] text-gray-500 flex-shrink-0">{ageText(x.c.laneAt, nowMs)}</span>
                  </div>
                  {x.c.holder && <div className="text-[10px] text-gray-400 truncate">{x.c.holder}</div>}
                </a>
              </li>
            ) : (
              <WaitingReportRow key={x.r.reportId} r={x.r} nowMs={nowMs} />
            ),
          )}
        </ul>
      )}
    </section>
  );
}

function WaitingReportRow({ r, nowMs }: { r: WaitingReport; nowMs: number }) {
  return (
    <li>
      <a href={hashForReport(r.reportId)} title={labelText(r.title)} className="block px-3 py-1.5 hover:bg-gray-800 border-b border-gray-800/60" data-waiting={r.reportId}>
        <div className="flex items-baseline gap-2">
          <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-300 flex-shrink-0">{r.workspace}</span>
          <span className="text-xs text-gray-100 truncate">{labelText(r.title)}</span>
          <span className="ml-auto text-[10px] text-gray-500 flex-shrink-0">{ageText(r.setAt, nowMs)}</span>
        </div>
        {r.reason && <div className="text-[10px] text-gray-400 truncate">{labelText(r.reason)}</div>}
      </a>
    </li>
  );
}
