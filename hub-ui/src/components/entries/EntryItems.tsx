// Items of an entry that uses item numbers (hub: src/entries/items.ts) — the number, whose turn it is, the status line and what was
// closed. Drawn in the two places that show an entry: the Explorer window and the Flow panel. An entry written as plain text has no
// `items` and is drawn as a plain list there, as before.
import { t } from '../../i18n';

export interface EntryItemView {
  id: string;
  text?: string;
  now?: string;
  turn?: string;
  ask?: string;
  closes?: string[];
  /** The entry that holds the text, when the item was carried on from it */
  from?: number;
}
export interface EntryNumbered {
  items?: { decided: EntryItemView[] | null; pending: EntryItemView[] | null; nextActions: EntryItemView[] | null };
  changes?: { previous: number | null; new: number; updated: number; same: number; closed: number; missing: string[]; missing_more?: number };
}

export function EntryItemList({ items }: { items: EntryItemView[] }) {
  const L = t().explorer.items;
  return (
    <ul className="space-y-1.5">
      {items.map((it) => (
        <li key={it.id} className="border-l-2 border-gray-700 pl-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-mono text-gray-500">{it.id}</span>
            {it.from !== undefined && <span className="text-gray-500">{L.carried(it.from)}</span>}
            {it.turn && (
              <span className={`px-1 rounded ${it.turn === 'user' ? 'bg-amber-900/60 text-amber-200' : 'bg-gray-800 text-gray-300'}`} title={L.turnTitle}>
                {it.turn === 'user' ? L.turnUser : it.turn === 'receiver' ? L.turnReceiver : L.turnOther(it.turn)}
              </span>
            )}
          </div>
          {it.text !== undefined && <div className="whitespace-pre-wrap">{it.text}</div>}
          {it.now && <div className="text-teal-300">{L.now(it.now)}</div>}
          {it.ask && <div className="text-amber-200">{L.ask(it.ask)}</div>}
          {it.closes && it.closes.length > 0 && <div className="text-gray-400">{L.closes(it.closes.join(' · '))}</div>}
        </li>
      ))}
    </ul>
  );
}

/** One line at the head of the entry — what changed since the one before */
export function EntryChanges({ changes: c }: { changes: NonNullable<EntryNumbered['changes']> }) {
  const L = t().explorer.items;
  const missing = c.missing.length + (c.missing_more ?? 0);
  return (
    <div className="text-[11px] text-gray-400">
      {L.changes(c.previous, c.new, c.updated, c.same, c.closed)}
      {missing > 0 && <span className="text-amber-200">{L.missing(missing, c.missing.join(' · '))}</span>}
    </div>
  );
}
