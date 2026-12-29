// Kanban tab — the boards of a workspace and one board at a time (kanban plan v3 step 2 · v4 step 2d). The tab opens on the board
// list (BoardList.tsx · the workspace picker in the top bar picks one workspace or every workspace). A board shows one lane at a
// time — it opens on what waits for a person — and, on the right, the panel of the open card (CardPanel.tsx).
// Agents move cards with MCP tools; a person decides here: approve · reject · drop a card in review, reopen a closed card,
// unstall a stalled one, add an instruction card, take cards to another board (one from its panel, or several picked in the
// lanes — MoveDialog.tsx), and create, edit or archive a board. Every move is a button (no drag and drop) and the server
// decides whether it is allowed (src/kanban/rules.ts) — this page only draws what the server sent and shows its refusal
// text. An archived board is read only.
//
// Addresses (kanbanView.ts kanbanRoute): `#/kanban` = the board list · `#/kanban/board/<ws>/<board>` = a board ·
// `…/<card>` = with that card's panel · `#/kanban/<card>` = a card whose board is looked up first (Flow's waiting list) —
// in whichever workspace it is.
// Data: GET /workspaces/:ws/kanban?board=<id> (no change token — stall marks read the clock) refreshed on the kanban_cards ·
// kanban_boards change events and the 60 s safety net · the panel reads GET /workspaces/:ws/kanban/cards/:id again whenever
// the board changes.
import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import axios from 'axios';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { hashForKanbanReport, hashForTab } from '../../nav/menu';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { useHubStore } from '../../store/useHubStore';
import { loadFlag, saveFlag } from '../../util/rememberedFlag';
import { ageText } from '../main/mainView';
import {
  IMAGE_TYPES,
  LANES,
  LANE_TABS,
  LIST_VIEW,
  NO_FILTER,
  agentsOf,
  askOf,
  boardName,
  cardNo,
  cardNoIn,
  elsewhere,
  firstTab,
  hashForBoard,
  hashForPlace,
  isPersonTag,
  isProposal,
  kanbanRoute,
  laneName,
  pickImages,
  serverMessage,
  shortAgent,
  splitTitle,
  tabsOf,
  tagsOf,
  waitingAfter,
  wipText,
  type BoardInfo,
  type BoardView,
  type CardDetail,
  type CardImageRef,
  type CardLookup,
  type CardSummary,
  type Filter,
  type HubBoardList,
  type KanbanRoute,
  type LaneTab,
  type ListView,
} from './kanbanView';
import { API, btnLine, btnMain, btnQuiet, choice, field, personTag, searchField, selectField, stickyRow, tag } from './kanbanStyle';
import { BoardList } from './BoardList';
import { ArchiveDialog, BoardFormDialog, BoardHead } from './Boards';
import { CardHit } from './CardHit';
import { AskTag } from './AskTag';
import { Lightbox, TileThumbs, type OpenImages } from './CardImages';
import { CardPanel } from './CardPanel';
import { MoveDialog, type MovingCard } from './MoveDialog';
import { filesIn, uploadImages } from './cardUpload';
import { Glyph } from './kanbanIcons';
import { openOnEnter, useCardLookup } from './useCardLookup';

/** One line per board instead of cards — remembered by this browser */
const ROWS_KEY = 'mcphub.dashboard.kanbanRows';

export default function KanbanPage({
  workspace,
  all,
  hub,
  hubError,
  onBoardsChanged,
}: {
  workspace: string | null;
  all: boolean;
  hub: HubBoardList | null;
  hubError: string | null;
  onBoardsChanged: () => void;
}) {
  const [route, setRoute] = useState<KanbanRoute>(() => kanbanRoute(window.location.hash));
  // kept here, so the list is as it was when a person comes back from a board
  const [list, setList] = useState<ListView>(() => ({ ...LIST_VIEW, rows: loadFlag(ROWS_KEY, false) }));
  useEffect(() => {
    const onHash = () => setRoute(kanbanRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (route.kind === 'board')
    return (
      <BoardScreen
        key={`${route.workspace}/${route.board}`}
        workspace={route.workspace}
        boardId={route.board}
        card={route.card}
        onBoardsChanged={onBoardsChanged}
      />
    );
  if (route.kind === 'card') return <CardFinder card={route.card} />;
  const onView = (v: ListView) => {
    if (v.rows !== list.rows) saveFlag(ROWS_KEY, v.rows);
    setList(v);
  };
  return <BoardList workspace={workspace} all={all} hub={hub} error={hubError} view={list} onView={onView} onBoardsChanged={onBoardsChanged} />;
}

/** `#/kanban/<card>` — find the card's board, in whichever workspace it is, and go there, the card's panel open. */
function CardFinder({ card }: { card: number }) {
  const look = useCardLookup(card, 0);
  const href = look?.state === 'found' ? hashForPlace(look.place) : null;
  useEffect(() => {
    if (href) window.location.replace(href);
  }, [href]);
  if (!look) return null;
  return (
    <div className="p-6 flex flex-col items-start gap-3">
      <CardHit look={look} />
      {look.state !== 'asking' && !href && (
        <a href={hashForTab('kanban')} className={btnLine}>
          <Glyph name="back" />
          {t().kanban.head.back}
        </a>
      )}
    </div>
  );
}

function BoardScreen({
  workspace,
  boardId,
  card,
  onBoardsChanged,
}: {
  workspace: string;
  boardId: number;
  card: number | null;
  onBoardsChanged: () => void;
}) {
  const L = t().kanban.page;
  const w = encodeURIComponent(workspace);
  const { data, error, reload } = usePolledResource<BoardView>(`${API}/workspaces/${w}/kanban?board=${boardId}`, {
    errorMessage: L.loadFail,
    live: { workspace, tables: LIVE_DEPS.kanban },
  });
  // The top bar names the workspace of the board that is open (a card found by its number may be in another one) — once per board,
  // so picking a workspace while it is open is not undone. "Every workspace" stays: the workspace picked before is Flow's.
  const found = data !== null;
  useEffect(() => {
    const hub = useHubStore.getState();
    if (found && !hub.kanbanAll && hub.selectedWorkspace !== workspace) hub.setSelectedWorkspace(workspace);
  }, [found, workspace]);
  const changed = () => {
    reload();
    onBoardsChanged();
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-frame-base">
      {error && (
        <div className="px-4 md:px-6 py-2 flex items-center gap-3 text-sm text-red-400">
          {error}
          <a href={hashForTab('kanban')} className={btnLine}>
            <Glyph name="back" />
            {t().kanban.head.back}
          </a>
        </div>
      )}
      {data ? <LoadedBoard view={data} boardId={boardId} card={card} onChanged={changed} /> : !error && <div className="p-6 text-sm text-frame-muted">{L.loading}</div>}
    </div>
  );
}

/** A board whose cards are here — what is open, filtered and picked. The first tab is chosen once: a decision that empties the
 *  lane does not move the person to another one. */
function LoadedBoard({ view, boardId, card, onChanged }: { view: BoardView; boardId: number; card: number | null; onChanged: () => void }) {
  const workspace = view.workspace;
  const [tab, setTab] = useState<LaneTab>(() => firstTab(view, card));
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [creating, setCreating] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'archive' | null>(null);
  // the images shown large, over the board and the panel
  const [large, setLarge] = useState<{ no: string; images: readonly CardImageRef[]; at: number } | null>(null);
  const openImages: OpenImages = (c, at) => setLarge({ no: cardNo(c.id), images: c.images, at });
  const [notice, setNotice] = useState<{ card: number; text: string } | null>(null);
  // several cards for another board: null = not picking · what left the board meanwhile is not picked any more
  const [picked, setPicked] = useState<readonly number[] | null>(null);
  const chosen = picked ? view.cards.filter((c) => picked.includes(c.id)) : [];
  const [moving, setMoving] = useState<{ from: number; cards: readonly MovingCard[] } | null>(null);
  const [moved, setMoved] = useState<{ count: number; board: BoardInfo } | null>(null);
  const board = view.board;
  const readOnly = !!board?.archived;
  const open = (id: number) => {
    window.location.hash = hashForBoard(workspace, boardId, id);
  };
  const close = () => {
    window.location.hash = hashForBoard(workspace, boardId);
    // the keyboard goes back to the card the panel was opened from
    if (card !== null) document.querySelector<HTMLElement>(`[data-card="${card}"]`)?.focus({ preventScroll: true });
  };
  const picking: Picking | undefined = readOnly
    ? undefined
    : {
        picked: picked && chosen.map((c) => c.id),
        moved,
        onStart: () => {
          setMoved(null);
          setPicked([]);
          if (card !== null) window.location.hash = hashForBoard(workspace, boardId);
        },
        onToggle: (id) => setPicked((p) => (p?.includes(id) ? p.filter((x) => x !== id) : [...(p ?? []), id])),
        onStop: () => {
          setPicked(null);
          setMoved(null);
        },
        onMove: () => setMoving({ from: boardId, cards: chosen }),
      };
  const waiting = card === null ? [] : waitingAfter(view.cards, card);
  // a number that is not on this board is looked for on the others
  const look = useCardLookup(elsewhere(view.cards, filter.query));
  return (
    <div className="relative flex-1 min-h-0 flex">
      <div className="flex-1 min-w-0 flex flex-col">
        <KanbanBoard
          board={view}
          filter={filter}
          onFilter={setFilter}
          tab={tab}
          onTab={setTab}
          selected={card}
          onOpen={open}
          onNewCard={readOnly ? undefined : () => setCreating(true)}
          onEdit={() => setDialog('edit')}
          onArchive={() => setDialog('archive')}
          look={look}
          onImages={openImages}
          picking={picking}
        />
        {picking && <PickBar {...picking} />}
      </div>
      {card !== null && (
        <CardPanel
          key={card}
          workspace={workspace}
          board={boardId}
          id={card}
          boardAt={view.at}
          readOnly={readOnly}
          waiting={waiting.length}
          onNext={() => open(waiting[0].id)}
          onClose={close}
          onDone={onChanged}
          onImages={openImages}
          onMove={(c) => setMoving({ from: c.boardId ?? boardId, cards: [c] })}
          notice={notice?.card === card ? notice.text : null}
        />
      )}
      {creating && (
        <NewCardDialog
          workspace={workspace}
          board={boardId}
          onClose={() => setCreating(false)}
          onCreated={(id, failed) => {
            setCreating(false);
            setNotice(failed ? { card: id, text: failed } : null);
            setTab('todo');
            onChanged();
            open(id);
          }}
        />
      )}
      {moving && (
        <MoveDialog
          workspace={workspace}
          board={moving.from}
          cards={moving.cards}
          onClose={() => {
            setMoving(null);
            document.querySelector<HTMLElement>('[data-move]')?.focus({ preventScroll: true });
          }}
          onMoved={(r) => {
            setMoving(null);
            // picked in the lanes: say where they went · from the panel: the panel says it
            if (picked) {
              setPicked(null);
              setMoved({ count: r.moved.length, board: r.board });
            }
            onChanged();
          }}
        />
      )}
      {large && <Lightbox no={large.no} images={large.images} start={large.at} onClose={() => setLarge(null)} />}
      {dialog === 'edit' && board && (
        <BoardFormDialog
          workspace={workspace}
          board={board}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
      {dialog === 'archive' && board && (
        <ArchiveDialog
          workspace={workspace}
          board={board}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/** Picking cards to take to another board */
export interface Picking {
  /** null = not picking */
  picked: readonly number[] | null;
  /** what the last move did, until it is closed */
  moved: { count: number; board: BoardInfo } | null;
  onStart: () => void;
  onToggle: (id: number) => void;
  onStop: () => void;
  onMove: () => void;
}

/** The head, the tools, the lane tabs and the cards of the picked lane — pure (tests render it). */
export function KanbanBoard({
  board,
  filter,
  onFilter,
  tab,
  onTab,
  selected,
  onOpen,
  onNewCard,
  onEdit,
  onArchive,
  look,
  onImages,
  picking,
}: {
  board: BoardView;
  filter: Filter;
  onFilter: (f: Filter) => void;
  tab: LaneTab;
  onTab: (tab: LaneTab) => void;
  selected: number | null;
  onOpen: (id: number) => void;
  /** absent = no new card (an archived board) */
  onNewCard?: () => void;
  onEdit: () => void;
  onArchive: () => void;
  /** the number in the search is no card of this board — the card it names elsewhere */
  look?: CardLookup | null;
  onImages: OpenImages;
  /** absent = the cards stay on this board (an archived one) */
  picking?: Picking;
}) {
  const L = t().kanban.page;
  // ages ("in review 2 days") are measured against the board's own time — the server's clock when it was read
  const nowMs = Date.parse(board.at);
  const cards = tabsOf(board.cards, filter);
  const wip = wipText(board.wip);
  const total = LANES.reduce((n, l) => n + board.counts[l], 0);
  const finding = filter.query.trim() !== '';
  // a number is a card of this board, or `look` has it from another one
  const here = cardNoIn(filter.query);
  // the server counts every card, also those over the loading limit — with a filter only what is here can be counted
  const count = (k: LaneTab) => (filter.who || finding ? cards[k].length : k === 'stalled' ? board.stalledCount : board.counts[k]);
  const lane = (k: LaneTab) => (
    <LaneCards key={k} lane={k} count={count(k)} cards={cards[k]} filtered={filter.who !== ''} selected={selected} onOpen={onOpen} onImages={onImages} nowMs={nowMs} workspace={board.workspace} picking={picking} canStart={!finding} />
  );
  const found = LANES.filter((l) => cards[l].length > 0);
  return (
    <section className="flex-1 min-w-0 overflow-y-auto">
      <div className="bg-frame-surface">
        {board.board && <BoardHead board={board.board} counts={board.counts} progress={board.progress} onEdit={onEdit} onArchive={onArchive} />}
        <div className="px-4 md:px-6 pb-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <span className="relative flex-[1_1_16rem] md:max-w-[340px]">
            <Glyph name="search" className="absolute left-3.5 top-3.5 text-frame-muted" />
            <input type="search" aria-label={L.search} placeholder={L.searchHint} value={filter.query} onChange={(e) => onFilter({ ...filter, query: e.target.value })} onKeyDown={openOnEnter(look, here === null ? null : () => onOpen(here))} className={searchField} />
          </span>
          <WhoFilter board={board} who={filter.who} onWho={(who) => onFilter({ ...filter, who })} />
          <span className="md:ml-auto flex flex-wrap items-center gap-2">
            <a href={hashForKanbanReport(board.workspace, board.board?.id)} title={L.reportTitle} className={btnQuiet}>
              {L.report}
            </a>
            {onNewCard && (
              <button type="button" onClick={onNewCard} className={btnLine}>
                <Glyph name="plus" />
                {L.newCard}
              </button>
            )}
          </span>
          {wip && (
            <p className="basis-full text-sm text-yellow-300" title={L.wipNote}>
              {wip}
            </p>
          )}
          {board.truncated && <p className="basis-full text-sm text-frame-muted">{L.truncated(board.cards.length)}</p>}
        </div>
      </div>
      {total === 0 ? (
        <p className="p-4 md:px-6 text-[15px] text-frame-muted border-t border-frame-line">{L.empty}</p>
      ) : (
        <>
          {finding ? (
            <div role="status" className={`${stickyRow} items-center text-[15px] text-frame-primary`}>
              {L.found(found.reduce((n, l) => n + cards[l].length, 0))}
              <button type="button" onClick={() => onFilter({ ...filter, query: '' })} className={btnLine}>
                {L.clearFind}
              </button>
            </div>
          ) : (
            <div role="group" aria-label={L.lanes} className={stickyRow}>
              {LANE_TABS.map((k) => {
                const n = count(k);
                const hot = (k === 'review' || k === 'stalled') && n > 0;
                return (
                  <button key={k} type="button" data-tab={k} aria-pressed={tab === k} onClick={() => onTab(k)} className={choice(tab === k, hot)}>
                    {k === 'stalled' ? L.stalledTab : laneName(k)}
                    <span className={`tabular-nums ${hot ? 'font-bold text-amber-500' : 'font-normal text-frame-muted'}`}>{n}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="px-4 md:px-6 pt-5 pb-10 flex flex-col gap-7">
            {!finding ? lane(tab) : found.length ? found.map(lane) : look ? <CardHit look={look} away={look.state === 'found' && look.place.board?.id !== board.board?.id} /> : <p className="text-[15px] text-frame-muted">{L.noMatch}</p>}
          </div>
        </>
      )}
    </section>
  );
}

/** Under the board while cards are picked — how many, and where to with them — and after a move, where they went. */
export function PickBar({ picked, moved, onStop, onMove }: Picking) {
  const M = t().kanban.move;
  if (!picked && !moved) return null;
  const n = picked?.length ?? 0;
  return (
    <div className="flex-none flex flex-wrap items-center gap-x-3 gap-y-2 px-4 md:px-6 py-3 bg-frame-surface border-t border-control-line">
      <p role="status" className="flex-1 min-w-[10rem] text-[15px] font-semibold text-frame-strong break-keep wrap-anywhere">
        {picked ? M.picked(n) : moved && M.done(moved.count, boardName(moved.board))}
      </p>
      {picked ? (
        <>
          <button type="button" onClick={onStop} className={btnQuiet}>
            {M.stop}
          </button>
          <button type="button" disabled={n === 0} onClick={onMove} className={btnMain}>
            {M.open}
          </button>
        </>
      ) : (
        moved && (
          <>
            <button type="button" onClick={onStop} className={btnQuiet}>
              {M.cancel}
            </button>
            <a href={hashForBoard(moved.board.workspace, moved.board.id)} className={btnLine}>
              {M.go}
            </a>
          </>
        )
      )}
    </div>
  );
}

/** Whose cards — the tags agents write in front of titles, and the agents that hold or raised a card. */
function WhoFilter({ board, who, onWho }: { board: BoardView; who: string; onWho: (who: string) => void }) {
  const L = t().kanban.page;
  const tags = tagsOf(board.cards);
  const agents = agentsOf(board.cards);
  const name = who.slice(who.indexOf(':') + 1);
  // what was picked may leave the board while it is picked — it stays in the menu, so the filter is seen and can be taken off
  const gone = who !== '' && !(who.startsWith('tag:') ? tags : agents).includes(name);
  return (
    <label className="flex items-center gap-2.5 min-w-0 text-sm text-frame-muted">
      {L.who}
      <select value={who} onChange={(e) => onWho(e.target.value)} className={`${selectField} min-w-0 max-w-[15rem]`}>
        <option value="">{L.whoAll}</option>
        {gone && <option value={who}>{shortAgent(name, board.workspace)}</option>}
        {tags.length > 0 && (
          <optgroup label={L.whoTags}>
            {tags.map((x) => (
              <option key={x} value={`tag:${x}`}>
                {x}
              </option>
            ))}
          </optgroup>
        )}
        {agents.length > 0 && (
          <optgroup label={L.whoAgents}>
            {agents.map((a) => (
              <option key={a} value={`agent:${a}`}>
                {shortAgent(a, board.workspace)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

function LaneCards({
  lane,
  count,
  cards,
  filtered,
  selected,
  onOpen,
  onImages,
  nowMs,
  workspace,
  picking,
  canStart,
}: {
  lane: LaneTab;
  count: number;
  cards: CardSummary[];
  filtered: boolean;
  selected: number | null;
  onOpen: (id: number) => void;
  onImages: OpenImages;
  nowMs: number;
  workspace: string;
  picking?: Picking;
  /** the lane has the button that starts picking (not among the matches of a search) */
  canStart: boolean;
}) {
  const L = t().kanban.page;
  const name = lane === 'stalled' ? L.stalledTab : laneName(lane);
  const hot = (lane === 'review' || lane === 'stalled') && cards.length > 0;
  const hint = (L.laneHint as Partial<Record<LaneTab, string>>)[lane];
  return (
    <section aria-label={`${name} ${count}`} className={hot ? 'rounded-md border border-notice-line bg-notice-bg p-3.5' : ''}>
      <div className="flex items-center gap-3">
        <h3 className={`flex-1 text-[15px] leading-6 font-semibold ${hot ? 'text-notice-text' : 'text-frame-strong'}`}>
          {name} <span className={`ml-1 font-medium tabular-nums ${hot ? '' : 'text-frame-muted'}`}>{count}</span>
        </h3>
        {picking && !picking.picked && canStart && cards.length > 1 && (
          <button type="button" onClick={picking.onStart} className={`${btnQuiet} -my-2.5`}>
            {t().kanban.move.start}
          </button>
        )}
      </div>
      {hint && cards.length > 0 && <p className={`mt-0.5 text-[13px] ${hot ? 'text-notice-text' : 'text-frame-muted'}`}>{hint}</p>}
      {cards.length === 0 ? (
        <p className="py-2 text-sm text-frame-muted">{filtered ? L.noMatch : L.emptyLane}</p>
      ) : (
        <ul className="mt-3 grid gap-2.5 items-start grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]">
          {cards.map((c) => (
            <li key={c.id}>
              <CardTile card={c} selected={c.id === selected} onOpen={onOpen} onImages={onImages} nowMs={nowMs} workspace={workspace} picking={picking} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Checklist marks — one per line, or a bar when there are many lines */
const PIPS = 12;

/** One card: the button that opens it, and under it — not inside, a button holds no buttons — its images */
function CardTile({ card, selected: open, onOpen, onImages, nowMs, workspace, picking }: { card: CardSummary; selected: boolean; onOpen: (id: number) => void; onImages: OpenImages; nowMs: number; workspace: string; picking?: Picking }) {
  const L = t().kanban.card;
  const { tags, text } = splitTitle(card.title);
  const waits = card.lane === 'review';
  const ask = askOf(card);
  const [done, lines] = [card.checklistDone, card.checklistTotal];
  // while cards are picked the tile is a check box, and opens nothing
  const picked = picking?.picked?.includes(card.id) ?? null;
  const selected = picked ?? open;
  return (
    <div
      className={`group rounded-md border bg-frame-surface flex flex-col hover:bg-frame-raised ${
        selected ? 'border-accent' : waits || card.stalled ? 'border-notice-line' : 'border-frame-raised hover:border-control-line'
      }`}
    >
      <button
        type="button"
        data-card={card.id}
        onClick={() => (picked === null ? onOpen(card.id) : picking?.onToggle(card.id))}
        {...(picked === null ? { 'aria-pressed': selected } : { role: 'checkbox', 'aria-checked': picked })}
        aria-label={picked === null ? `${ask ? `${L.ask[ask]} · ` : ''}${L.open(cardNo(card.id), card.title)}` : t().kanban.move.pick(cardNo(card.id), card.title)}
        className={`w-full text-left rounded-md px-4 py-3 flex flex-col gap-1.5 ${FRAME_FOCUS}`}
      >
        <span className="flex items-start gap-3">
          {picked !== null && (
            <span aria-hidden="true" className={`flex-none grid place-items-center w-5 h-5 mt-px rounded border ${picked ? 'border-accent bg-accent text-frame-base' : 'border-control-line'}`}>
              {picked && <Glyph name="check" className="w-3.5 h-3.5" />}
            </span>
          )}
          <span className={`flex-1 min-w-0 text-[15px] leading-[22px] font-semibold break-keep wrap-anywhere ${card.lane === 'dropped' ? 'text-frame-muted' : 'text-frame-strong'}`}>{text}</span>
          <AskTag card={card} />
        </span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] leading-[22px] text-frame-muted">
          <span className="tabular-nums">{cardNo(card.id)}</span>
          {waits && <span className="font-semibold text-notice-text">{L.waiting(ageText(card.laneAt, nowMs))}</span>}
          {card.stalled && <span className={personTag}>{card.silentHours === null ? L.stalled : L.silent(card.silentHours)}</span>}
          {card.origin === 'user' && <span className={personTag}>{L.human}</span>}
          {tags.map((x) => (
            <span key={x} className={isPersonTag(x) ? personTag : tag}>
              {x}
            </span>
          ))}
          {(card.lane === 'todo' || card.lane === 'doing') && lines > 0 && (
            <span className="ml-auto inline-flex items-center gap-2 tabular-nums">
              <span aria-hidden="true" className="flex gap-[3px]">
                {lines <= PIPS ? (
                  Array.from({ length: lines }, (_, i) => <span key={i} className={`w-2.5 h-1.5 rounded-xs ${i < done ? 'bg-frame-primary' : 'bg-frame-line'}`} />)
                ) : (
                  <span className="w-24 h-1.5 rounded-xs bg-frame-line">
                    <span className="block h-1.5 rounded-xs bg-frame-primary" style={{ width: `${(done / lines) * 100}%` }} />
                  </span>
                )}
              </span>
              <span className="sr-only">{L.checklist}</span>
              {done}/{lines}
            </span>
          )}
        </span>
        {card.holder && (
          <span title={card.holder} className="truncate text-[13px] leading-5 text-frame-muted">
            {(isProposal(card) ? L.proposedBy : L.heldBy)(shortAgent(card.holder, workspace))}
          </span>
        )}
      </button>
      {card.images.length > 0 && picked === null && <TileThumbs id={card.id} no={cardNo(card.id)} images={card.images} onOpen={onImages} />}
    </div>
  );
}

/** A person's instruction card (plan Q1) — lands in todo on this board; a participant of the board claims it. */
function NewCardDialog({
  workspace,
  board,
  onClose,
  onCreated,
}: {
  workspace: string;
  board: number;
  onClose: () => void;
  /** `failed` = the images that could not be added — the card is there */
  onCreated: (id: number, failed: string | null) => void;
}) {
  const L = t().kanban.create;
  const Im = t().kanban.images;
  const w = encodeURIComponent(workspace);
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const add = (chosen: File[]) => {
    if (!chosen.length || busy) return;
    const { take, refused } = pickImages(chosen, files.length);
    const more = take.map((file) => ({ file, url: URL.createObjectURL(file) }));
    urls.current.push(...more.map((m) => m.url));
    setFiles((l) => [...l, ...more]);
    setErr(refused.length ? refused.join('\n') : null);
  };
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const checklist = lines.split('\n').map((s) => s.trim()).filter(Boolean);
      const r = await axios.post<CardDetail>(`${API}/workspaces/${w}/kanban/cards`, { board, title, why, checklist });
      // the card first, then its images — an image that fails is told on the card's panel, and can be added again there
      const id = r.data.card.id;
      const up = await uploadImages(workspace, id, files.map((f) => f.file), (n) => setSending(Im.uploading(n, files.length)));
      onCreated(id, up.failed.length ? up.failed.join('\n') : null);
    } catch (e) {
      setErr(serverMessage(e, L.fail));
    } finally {
      setSending(null);
      setBusy(false);
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    const pasted = filesIn(e.clipboardData, e.target);
    if (!pasted.length) return;
    e.preventDefault();
    add(pasted);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={L.title}
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-lg border border-frame-line bg-frame-surface p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
        onPaste={onPaste}
      >
        <h2 className="text-lg font-bold text-frame-strong">{L.title}</h2>
        <p className="text-sm text-frame-muted">{L.hint}</p>
        <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
          {L.cardTitle}
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
          {L.why}
          <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
          {L.checklist}
          <textarea rows={3} value={lines} onChange={(e) => setLines(e.target.value)} className={field} />
        </label>
        <div className="flex flex-col gap-2 text-sm text-frame-secondary">
          {Im.title}
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={f.url} className="relative">
                  <img src={f.url} alt={f.file.name} className="w-24 h-[4.5rem] object-cover rounded border border-control-line bg-frame-base" />
                  <button type="button" disabled={busy} aria-label={Im.remove(i + 1)} title={Im.remove(i + 1)} onClick={() => setFiles((l) => l.filter((x) => x !== f))} className={`absolute top-1 right-1 grid place-items-center w-7 h-7 rounded bg-black/70 text-white hover:bg-black ${FRAME_FOCUS}`}>
                    <Glyph name="close" className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" disabled={busy} onClick={() => picker.current?.click()} className={btnLine}>
              <Glyph name="plus" />
              {Im.add}
            </button>
            <span className="flex-1 min-w-[12rem] text-[13px] leading-5 text-frame-muted">{Im.addHint}</span>
          </span>
          <input
            ref={picker}
            type="file"
            accept={IMAGE_TYPES.join(',')}
            multiple
            hidden
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])];
              e.target.value = '';
              add(chosen);
            }}
          />
        </div>
        {err && <div className="text-sm text-red-400 whitespace-pre-line wrap-anywhere">{err}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnLine}>
            {L.cancel}
          </button>
          <button type="button" disabled={busy || !title.trim() || !why.trim()} onClick={() => void send()} className={btnMain}>
            {sending ?? L.submit}
          </button>
        </div>
      </div>
    </div>
  );
}
