// Kanban tab — the board list, the tab's first screen (kanban plan v4 M5): boards by workspace with their progress and what waits
// for a person, a search (a card number finds that card, in any workspace), chips by state, and cards or one line each. A person
// makes a board here. Filtering, order and counts are
// pure (kanbanView.ts boardListing). BoardListView is also the board list of the Reports tab, without the tools (KanbanReportBoards.tsx).
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { BoardFormDialog } from './Boards';
import { CardHit } from './CardHit';
import { Glyph } from './kanbanIcons';
import { btnLine, choice, personTag, searchField, selectField, stickyRow, tag } from './kanbanStyle';
import {
  BOARD_PICKS,
  BOARD_SORTS,
  LIST_VIEW,
  boardListing,
  boardName,
  boardState,
  cardNoIn,
  columnsFor,
  hashForBoard,
  ownerName,
  progressText,
  shortAgent,
  type BoardListing,
  type BoardSort,
  type BoardSummary,
  type CardLookup,
  type HubBoardList,
  type ListView,
} from './kanbanView';
import { LaneMeter } from './LaneMeter';
import { openOnEnter, useCardLookup } from './useCardLookup';

/** The boards of the selected workspace, or of every workspace (grouped) — with a person's "new board". */
export function BoardList({
  workspace,
  all,
  hub,
  error,
  view,
  onView,
  onBoardsChanged,
}: {
  workspace: string | null;
  all: boolean;
  hub: HubBoardList | null;
  error: string | null;
  view: ListView;
  onView: (v: ListView) => void;
  onBoardsChanged: () => void;
}) {
  const L = t().kanban.boards;
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  // a card number finds its card in every workspace, whichever one is picked
  const look = useCardLookup(cardNoIn(view.query));
  const scope = all ? null : workspace;
  if (!all && !workspace) return <p className="p-6 text-[15px] text-frame-muted">{L.pick}</p>;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-frame-base">
      {error && <div className="px-4 md:px-6 py-2 text-sm text-red-400">{error}</div>}
      {hub ? (
        <BoardListView
          hub={hub}
          workspace={scope}
          showArchived={showArchived}
          onToggleArchived={() => setShowArchived((v) => !v)}
          onNew={scope ? () => setCreating(true) : undefined}
          view={view}
          onView={onView}
          look={look}
        />
      ) : (
        !error && <p className="p-6 text-sm text-frame-muted">{t().kanban.page.loading}</p>
      )}
      {creating && scope && (
        <BoardFormDialog
          workspace={scope}
          board={null}
          onClose={() => setCreating(false)}
          onSaved={(b) => {
            setCreating(false);
            onBoardsChanged();
            window.location.hash = hashForBoard(scope, b.id);
          }}
        />
      )}
    </div>
  );
}

/** Where a board of the list leads — absent = the board itself on the Kanban tab (the Reports tab lists reports with it). */
export interface BoardLink {
  href: (b: BoardSummary) => string;
  label: (name: string) => string;
  /** A plain click calls this instead of following the address (which may already be this one — no hash change would come);
   *  a click for a new tab or window still follows it */
  onOpen?: (b: BoardSummary) => void;
}

/** One line per board needs this much room; below it the list shows cards */
const ROWS_FROM = 740;

/** The width of the list, measured — how many card columns fit (before the first measure, a desktop's three). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The list itself — pure but for its width (tests draw it). `workspace` null = every workspace, grouped. No `onView` = no tools. */
export function BoardListView({
  hub,
  workspace,
  showArchived,
  onToggleArchived,
  onNew,
  link,
  view = LIST_VIEW,
  onView,
  look,
}: {
  hub: Pick<HubBoardList, 'boards' | 'truncated'>;
  workspace: string | null;
  showArchived: boolean;
  onToggleArchived: () => void;
  onNew?: () => void;
  link?: BoardLink;
  view?: ListView;
  onView?: (v: ListView) => void;
  /** the card whose number is in the search */
  look?: CardLookup | null;
}) {
  const L = t().kanban.boards;
  const [ref, width] = useWidth();
  const list = boardListing(hub.boards, workspace, view);
  const cols = columnsFor(width);
  const rows = view.rows && width >= ROWS_FROM;
  const fold = (ws: string) => onView?.({ ...view, folded: view.folded.includes(ws) ? view.folded.filter((x) => x !== ws) : [...view.folded, ws] });
  const boards = (items: BoardSummary[], span: number, withWorkspace = false) =>
    rows ? (
      <div className="rounded-md border border-frame-line overflow-clip divide-y divide-frame-line">
        {items.map((b) => (
          <BoardRow key={b.id} board={b} link={link} withWorkspace={withWorkspace} />
        ))}
      </div>
    ) : (
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))` }}>
        {items.map((b) => (
          <BoardCard key={b.id} board={b} link={link} withWorkspace={withWorkspace} />
        ))}
      </div>
    );
  return (
    <section aria-label={L.list}>
      <div className="bg-frame-surface px-4 md:px-6 pt-5 pb-[17px] flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-2xl md:text-[28px] leading-tight font-bold text-frame-strong">{L.list}</h2>
        <p role="status" className="text-sm text-frame-muted tabular-nums">
          {list.shown === list.total ? (workspace === null ? L.sumAll(list.workspaces, list.total) : L.sum(list.total)) : L.sumOf(list.shown, list.total)}
        </p>
      </div>
      {onView && <ListTools list={list} view={view} onView={onView} onNew={onNew} canRows={width >= ROWS_FROM} look={look} />}
      <div className="px-4 md:px-6 pt-3 pb-12">
        <div ref={ref} />
        {look && (
          <div className="pt-1 pb-6">
            <CardHit look={look} />
          </div>
        )}
        {list.total === 0 ? (
          <p className="py-3 text-[15px] text-frame-muted">{workspace && onNew ? L.empty : L.emptyAll}</p>
        ) : list.shown === 0 && look?.state === 'found' ? null : list.shown === 0 ? (
          <p className="py-3 flex flex-wrap items-center gap-3 text-[15px] text-frame-muted">
            {L.noMatch}
            <button type="button" onClick={() => onView?.({ ...view, query: '', pick: 'all' })} className={btnLine}>
              {L.clear}
            </button>
          </p>
        ) : (
          <div className="grid gap-x-3 gap-y-6 items-start" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {list.groups.map((g) => {
              const shut = workspace === null && view.folded.includes(g.workspace);
              const span = workspace === null && !rows ? Math.min(cols, shut ? 1 : g.boards.length) : cols;
              return (
                <div key={g.workspace} data-group={g.workspace} style={{ gridColumn: `span ${span}` }}>
                  {workspace === null && (
                    <h3 className={`z-[5] bg-frame-base ${onView ? 'sticky top-[61px]' : ''}`}>
                      <button
                        type="button"
                        aria-expanded={!shut}
                        onClick={() => fold(g.workspace)}
                        className={`group w-full min-h-11 flex items-center gap-2 text-left text-[15px] font-semibold text-frame-strong ${FRAME_FOCUS}`}
                      >
                        <Glyph name="down" className={`text-frame-muted group-hover:text-frame-strong ${shut ? '-rotate-90' : ''}`} />
                        <span className="truncate">{g.workspace}</span>
                        <span className="font-medium text-frame-muted tabular-nums">{g.boards.length}</span>
                        {g.review > 0 && <span className="ml-auto text-[13px] whitespace-nowrap text-notice-text">{L.groupReview(g.review)}</span>}
                      </button>
                    </h3>
                  )}
                  {!shut && boards(g.boards, span)}
                </div>
              );
            })}
          </div>
        )}
        {list.archived.length > 0 && (
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={showArchived}
              onClick={onToggleArchived}
              className={`self-start min-h-11 flex items-center gap-2 text-sm text-frame-muted hover:text-frame-strong ${FRAME_FOCUS}`}
            >
              <Glyph name="down" className={showArchived ? '' : '-rotate-90'} />
              {L.archivedFold(list.archived.length)}
            </button>
            {showArchived && <div className="opacity-75">{boards(list.archived, cols, workspace === null)}</div>}
          </div>
        )}
        {hub.truncated && <p className="mt-4 text-sm text-frame-muted">{L.truncated(hub.boards.length)}</p>}
      </div>
    </section>
  );
}

/** Search, order, cards or lines, a new board — and the chips, which stay on top while the list scrolls. */
function ListTools({ list, view, onView, onNew, canRows, look }: { list: BoardListing; view: ListView; onView: (v: ListView) => void; onNew?: () => void; canRows: boolean; look?: CardLookup | null }) {
  const L = t().kanban.boards;
  const shape = (rows: boolean) =>
    `inline-flex items-center gap-2 min-h-[42px] px-3.5 text-sm ${view.rows === rows ? 'bg-frame-raised text-frame-strong font-semibold' : 'text-frame-secondary hover:text-frame-strong'} ${FRAME_FOCUS}`;
  return (
    <>
      <div className="-mt-px bg-frame-surface px-4 md:px-6 pb-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <span className="relative flex-[1_1_16rem] md:max-w-[340px]">
          <Glyph name="search" className="absolute left-3.5 top-3.5 text-frame-muted" />
          <input type="search" aria-label={L.search} placeholder={L.searchHint} value={view.query} onChange={(e) => onView({ ...view, query: e.target.value })} onKeyDown={openOnEnter(look)} className={searchField} />
        </span>
        <label className="flex items-center gap-2.5 text-sm text-frame-muted">
          {L.sort}
          <select value={view.sort} onChange={(e) => onView({ ...view, sort: e.target.value as BoardSort })} className={selectField}>
            {BOARD_SORTS.map((s) => (
              <option key={s} value={s}>
                {L.sorts[s]}
              </option>
            ))}
          </select>
        </label>
        <span className="md:ml-auto flex items-center gap-2">
          {canRows && (
            <span role="group" aria-label={L.shape} className="flex rounded-md border border-frame-line divide-x divide-frame-line overflow-clip">
              <button type="button" aria-pressed={!view.rows} onClick={() => onView({ ...view, rows: false })} className={shape(false)}>
                <Glyph name="cards" />
                {L.asCards}
              </button>
              <button type="button" aria-pressed={view.rows} onClick={() => onView({ ...view, rows: true })} className={shape(true)}>
                <Glyph name="rows" />
                {L.asRows}
              </button>
            </span>
          )}
          {onNew && (
            <button type="button" onClick={onNew} className={btnLine}>
              <Glyph name="plus" />
              {L.newBoard}
            </button>
          )}
        </span>
      </div>
      <div role="group" aria-label={L.pickLabel} className={stickyRow}>
        {BOARD_PICKS.map((k) => {
          const n = list.picks[k];
          const hot = (k === 'review' || k === 'stalled') && n > 0;
          return (
            <button key={k} type="button" data-pick={k} aria-pressed={view.pick === k} onClick={() => onView({ ...view, pick: k })} className={choice(view.pick === k, hot)}>
              {L.picks[k]}
              <span className={`tabular-nums ${hot ? 'font-bold text-amber-500' : 'font-normal text-frame-muted'}`}>{n}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

interface BoardProps {
  board: BoardSummary;
  withWorkspace?: boolean;
  link?: BoardLink;
}

/** The whole card or line is the link to the board (or to what `link` says) */
function linkProps(board: BoardSummary, link?: BoardLink) {
  return {
    href: link ? link.href(board) : hashForBoard(board.workspace, board.id),
    'aria-label': (link?.label ?? t().kanban.boards.open)(boardName(board)),
    'data-board': board.id,
    onClick: (e: React.MouseEvent) => {
      if (!link?.onOpen || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      link.onOpen(board);
    },
  };
}

function Name({ board, withWorkspace }: { board: BoardSummary; withWorkspace?: boolean }) {
  const L = t().kanban.boards;
  return (
    <span className="min-w-0 text-base leading-6 font-semibold text-frame-strong break-keep wrap-anywhere">
      {boardName(board)}
      {board.isDefault && (
        <span title={L.defaultHint} className={`${tag} ml-2 inline-block`}>
          {L.defaultTag}
        </span>
      )}
      {board.archived && <span className={`${tag} ml-2 inline-block`}>{L.archived}</span>}
      {withWorkspace && <span className="block text-[13px] leading-5 font-normal text-frame-muted">{board.workspace}</span>}
    </span>
  );
}

function Percent({ board, className }: { board: BoardSummary; className: string }) {
  const p = board.progress.percent;
  const colour = boardState(board) === 'end' ? 'text-success' : p ? 'text-frame-strong' : 'text-frame-muted';
  return (
    <span className={`font-bold tabular-nums text-right ${colour} ${className}`}>
      {p ?? 0}
      <span className="ml-px text-sm font-semibold">%</span>
    </span>
  );
}

/** Done of all, then what waits for a person, then what is going on */
function Status({ board, className }: { board: BoardSummary; className: string }) {
  const L = t().kanban.boards;
  return (
    <span className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-[22px] text-frame-secondary tabular-nums ${className}`}>
      <span>{progressText(board.progress)}</span>
      {board.counts.review > 0 && <span className={personTag}>{L.review(board.counts.review)}</span>}
      {board.stalledCount > 0 && <span className={personTag}>{L.stalled(board.stalledCount)}</span>}
      {board.counts.doing > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="w-2 h-2 rounded-xs bg-frame-primary" />
          {L.doing(board.counts.doing)}
        </span>
      )}
    </span>
  );
}

function People({ board, className }: { board: BoardSummary; className: string }) {
  const L = t().kanban.boards;
  return (
    <span className={`flex gap-3.5 text-[13px] leading-5 text-frame-muted whitespace-nowrap ${className}`}>
      <span title={board.owner} className="truncate">
        {L.owner(ownerName(shortAgent(board.owner, board.workspace)))}
      </span>
      <span className="flex-none">{L.participants(board.participants.length)}</span>
    </span>
  );
}

const waits = (b: BoardSummary) => b.counts.review > 0 || b.stalledCount > 0;

/** One board as a card */
export function BoardCard({ board, withWorkspace, link }: BoardProps) {
  return (
    <a
      {...linkProps(board, link)}
      className={`group rounded-md border bg-frame-surface p-4 pt-3.5 flex flex-col hover:bg-frame-raised hover:border-control-line ${waits(board) ? 'border-notice-line' : 'border-frame-raised'} ${FRAME_FOCUS}`}
    >
      <span className="flex items-start justify-between gap-3">
        <Name board={board} withWorkspace={withWorkspace} />
        <Percent board={board} className="flex-none text-xl leading-6" />
      </span>
      <span className={`mt-1.5 mb-3.5 text-sm leading-[21px] min-h-[42px] line-clamp-2 break-keep wrap-anywhere ${board.purpose ? 'text-frame-secondary' : 'text-frame-muted'}`}>
        {board.purpose ?? t().kanban.boards.noPurpose}
      </span>
      <LaneMeter counts={board.counts} className="mt-auto h-2" />
      <Status board={board} className="mt-2" />
      <People board={board} className="mt-1.5" />
    </a>
  );
}

/** One board as a line — the purpose and the people only where the line is wide */
export function BoardRow({ board, withWorkspace, link }: BoardProps) {
  return (
    <a
      {...linkProps(board, link)}
      className={`group grid items-center gap-x-5 min-h-12 px-4 py-2 bg-frame-surface hover:bg-frame-raised grid-cols-[minmax(0,1fr)_120px_52px_290px] min-[85rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_140px_52px_290px_minmax(0,1fr)] ${waits(board) ? 'shadow-[inset_3px_0_var(--color-amber-500)]' : ''} focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
    >
      <Name board={board} withWorkspace={withWorkspace} />
      <span className="hidden min-[85rem]:block truncate text-sm text-frame-secondary">{board.purpose}</span>
      <LaneMeter counts={board.counts} className="h-2" />
      <Percent board={board} className="text-base" />
      <Status board={board} className="" />
      <People board={board} className="hidden min-[85rem]:flex justify-between" />
    </a>
  );
}
