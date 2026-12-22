// Workspace picker — the button in the top bar of the Flow and Kanban tabs (kanban plan v4 · M10), in place of the select:
// a search, the workspaces by name and — on the Kanban tab — each workspace's open boards and cards waiting for a person,
// an "every workspace" row and the workspaces without a board folded under one line. On a phone the list is a sheet from
// the bottom. Keys: type to search · ↑ ↓ · Enter picks · Esc closes. Rows and folding come from workspacePickerView.ts.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../i18n';
import { CONTROL } from '../frame/frameStyle';
import { moveActive, pickerOptions, pickerRows, splitRows, totalsOf, type PickerBoard, type PickerMode, type PickerRow } from './workspacePickerView';

/** null = every workspace (Kanban tab only) */
export type PickerChoice = string | null;

export function WorkspacePicker({
  mode,
  value,
  all,
  workspaces,
  boards,
  onPick,
}: {
  mode: PickerMode;
  value: string | null;
  /** the Kanban tab shows every workspace */
  all: boolean;
  workspaces: readonly string[];
  boards: readonly PickerBoard[] | null;
  onPick: (choice: PickerChoice) => void;
}) {
  const L = t().app.picker;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [unfold, setUnfold] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const rows = useMemo(() => pickerRows(workspaces, mode === 'kanban' ? boards : null), [workspaces, boards, mode]);
  const everything = mode === 'kanban' && all;
  const current = everything ? L.all : (value ?? L.none);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const options = pickerOptions(rows, query, mode, unfold);
  const pick = (row: PickerRow | null) => {
    setOpen(false);
    onPick(row ? row.id : null);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => moveActive(i, e.key === 'ArrowDown' ? 1 : -1, options.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // no active row: a search picks its first match
      const o = active >= 0 ? options[active] : query.trim() ? options[0] : undefined;
      if (o !== undefined) pick(o);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={L.open(current)}
        onClick={() => {
          // a fresh list each time it opens
          setQuery('');
          setUnfold(false);
          setActive(-1);
          setOpen((o) => !o);
        }}
        className={`${CONTROL} gap-1.5 bg-frame-raised border border-control-line rounded-md px-2 text-frame-primary min-w-0 max-w-[40vw]`}
      >
        <span className="hidden over960:inline text-frame-muted font-normal">{L.label}</span>
        <span className="truncate">{current}</span>
        <span aria-hidden="true" className="text-frame-muted">
          ▾
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50 sm:hidden" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-0 bottom-0 z-50 max-h-[70vh] rounded-t-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-1 sm:w-80 sm:max-h-[60vh] sm:rounded-lg border border-gray-700 bg-gray-900 shadow-xl flex flex-col">
            <div className="p-2 border-b border-gray-800">
              <input
                ref={input}
                type="search"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                aria-label={L.search}
                placeholder={L.search}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(-1);
                }}
                onKeyDown={onKey}
                className="w-full rounded border border-gray-700 bg-gray-950 px-2 py-1.5 text-sm text-gray-100 placeholder:text-gray-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
              />
            </div>
            <PickerList
              listId={listId}
              rows={rows}
              query={query}
              mode={mode}
              unfold={unfold}
              active={active}
              value={value}
              all={everything}
              onPick={pick}
              onActive={setActive}
              onUnfold={() => setUnfold(true)}
            />
          </div>
        </>
      )}
    </div>
  );
}

/** The list of the open picker — pure (tests draw it). */
export function PickerList({
  listId,
  rows,
  query,
  mode,
  unfold,
  active,
  value,
  all,
  onPick,
  onActive,
  onUnfold,
}: {
  listId: string;
  rows: readonly PickerRow[];
  query: string;
  mode: PickerMode;
  unfold: boolean;
  active: number;
  value: string | null;
  all: boolean;
  onPick: (row: PickerRow | null) => void;
  onActive: (i: number) => void;
  onUnfold: () => void;
}) {
  const L = t().app.picker;
  const { folded } = splitRows(rows, query, mode);
  const options = pickerOptions(rows, query, mode, unfold);
  const firstFolded = options.length - (unfold ? folded.length : 0);
  const sum = totalsOf(rows);
  const option = (row: PickerRow | null, i: number) => {
    const chosen = row === null ? all : !all && row.id === value;
    const boards = row ? row.boards : sum.boards;
    const review = row ? row.review : sum.review;
    return (
      <li
        key={row ? row.id : ' all'}
        id={`${listId}-${i}`}
        role="option"
        aria-selected={chosen}
        data-picker-row={row ? row.id : ''}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(row)}
        onMouseEnter={() => onActive(i)}
        className={`flex items-center gap-2 px-3 py-2 sm:py-1.5 text-sm cursor-pointer ${i === active ? 'bg-gray-800' : ''} ${
          chosen ? 'text-white font-semibold' : 'text-gray-200'
        }`}
      >
        <span className="truncate flex-1">{row ? row.id : L.all}</span>
        {mode === 'kanban' && <span className="text-[11px] text-gray-400 tabular-nums whitespace-nowrap">{L.boards(boards)}</span>}
        {mode === 'kanban' && review > 0 && (
          <span className="text-[11px] px-1.5 rounded-full bg-amber-500 text-black font-bold tabular-nums whitespace-nowrap">{L.review(review)}</span>
        )}
      </li>
    );
  };
  return (
    <ul id={listId} role="listbox" aria-label={L.list} className="flex-1 min-h-0 overflow-y-auto py-1">
      {options.slice(0, firstFolded).map((row, i) => option(row, i))}
      {folded.length > 0 && !unfold && (
        <li role="presentation">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onUnfold}
            className="w-full text-left px-3 py-2 sm:py-1.5 text-xs text-gray-400 hover:bg-gray-800"
          >
            {L.folded(folded.length)} ▸
          </button>
        </li>
      )}
      {options.slice(firstFolded).map((row, i) => option(row, firstFolded + i))}
      {options.length === 0 && <li className="px-3 py-2 text-xs text-gray-500">{L.noMatch}</li>}
    </ul>
  );
}
