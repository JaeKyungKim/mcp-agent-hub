// Top of the Flow tab — what waits for the user in every workspace (GET /waiting). The list below it shows one workspace only.
// A line opens the report; the status is changed there. Nothing is drawn when nothing waits.
import { useState } from 'react';
import { ageText, type UserWaiting } from './mainView';
import { labelText } from '../reports/labelParts';
import { hashForReport } from '../../nav/menu';
import { loadFlag, saveFlag } from '../../util/rememberedFlag';
import { t } from '../../i18n';

const KEY = 'mcphub.flow.waitingFolded';

export default function UserWaitingPanel({ waiting, nowMs }: { waiting: UserWaiting | null; nowMs: number }) {
  const [folded, setFolded] = useState(() => loadFlag(KEY, false));
  const rows = waiting?.reports ?? [];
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
        <span className="text-[10px] text-gray-500 truncate">{L.waitingHint(new Set(rows.map((r) => r.workspace)).size)}</span>
        <span className="ml-auto text-[10px] text-amber-300">{rows.length}</span>
      </button>
      {!folded && (
        <ul className="overflow-y-auto min-h-0 border-t border-gray-800">
          {rows.map((r) => (
            <li key={r.reportId}>
              <a href={hashForReport(r.reportId)} title={labelText(r.title)} className="block px-3 py-1.5 hover:bg-gray-800 border-b border-gray-800/60" data-waiting={r.reportId}>
                <div className="flex items-baseline gap-2">
                  <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-300 flex-shrink-0">{r.workspace}</span>
                  <span className="text-xs text-gray-100 truncate">{labelText(r.title)}</span>
                  <span className="ml-auto text-[10px] text-gray-500 flex-shrink-0">{ageText(r.setAt, nowMs)}</span>
                </div>
                {r.reason && <div className="text-[10px] text-gray-400 truncate">{labelText(r.reason)}</div>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
