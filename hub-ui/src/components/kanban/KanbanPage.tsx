// Kanban tab — the boards of a workspace and one board at a time (kanban plan v3 step 2 · v4 step 2d). The tab opens on the board
// list (BoardList.tsx · the workspace picker in the top bar picks one workspace or every workspace). A board shows one lane at a
// time — it opens on what waits for a person — and, on the right, the panel of the open card (CardPanel.tsx).
// Agents move cards with MCP tools; a person decides here: approve · reject · drop a card in review, reopen a closed card,
// unstall a stalled one, add an instruction card, and create, edit or archive a board. Every move is a button (no drag and
// drop) and the server decides whether it is allowed (src/kanban/rules.ts) — this page only draws what the server sent and
// shows its refusal text. An archived board is read only.
//
// Addresses (kanbanView.ts kanbanRoute): `#/kanban` = the board list · `#/kanban/board/<ws>/<board>` = a board ·
// `…/<card>` = with that card's panel · `#/kanban/<card>` = a card whose board is looked up first (Flow's waiting list) —
// in whichever workspace it is.
// Data: GET /workspaces/:ws/kanban?board=<id> (no change token — stall marks read the clock) refreshed on the kanban_cards ·
// kanban_boards change events and the 60 s safety net · the panel reads GET /workspaces/:ws/kanban/cards/:id again whenever
// the board changes.
import { useEffect, useState } from 'react';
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
  LANES,
  LANE_TABS,
  LIST_VIEW,
  NO_FILTER,
  agentsOf,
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
  serverMessage,
  shortAgent,
  splitTitle,
  tabsOf,
  tagsOf,
  waitingAfter,
  wipText,
  type BoardView,
  type CardDetail,
  type CardLookup,
  type CardSummary,
  type Filter,
  type HubBoardList,
  type KanbanRoute,
  type LaneTab,
  type ListView,
} from './kanbanView';
import { API, btnLine, btnMain, btnQuiet, choice, dropTag, field, personTag, searchField, selectField, stickyRow, tag } from './kanbanStyle';
import { BoardList } from './BoardList';
import { ArchiveDialog, BoardFormDialog, BoardHead } from './Boards';
import { CardHit } from './CardHit';
import { CardPanel } from './CardPanel';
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
  const waiting = card === null ? [] : waitingAfter(view.cards, card);
  // a number that is not on this board is looked for on the others
  const look = useCardLookup(elsewhere(view.cards, filter.query));
  return (
    <div className="relative flex-1 min-h-0 flex">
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
      />
      {card !== null && (
        <CardPanel
          key={card}
          workspace={workspace}
          id={card}
          boardAt={view.at}
          readOnly={readOnly}
          waiting={waiting.length}
          onNext={() => open(waiting[0].id)}
          onClose={close}
          onDone={onChanged}
        />
      )}
      {creating && (
        <NewCardDialog
          workspace={workspace}
          board={boardId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setTab('todo');
            onChanged();
            open(id);
          }}
        />
      )}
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
    <LaneCards key={k} lane={k} count={count(k)} cards={cards[k]} filtered={filter.who !== ''} selected={selected} onOpen={onOpen} nowMs={nowMs} workspace={board.workspace} />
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
  nowMs,
  workspace,
}: {
  lane: LaneTab;
  count: number;
  cards: CardSummary[];
  filtered: boolean;
  selected: number | null;
  onOpen: (id: number) => void;
  nowMs: number;
  workspace: string;
}) {
  const L = t().kanban.page;
  const name = lane === 'stalled' ? L.stalledTab : laneName(lane);
  const hot = (lane === 'review' || lane === 'stalled') && cards.length > 0;
  const hint = (L.laneHint as Partial<Record<LaneTab, string>>)[lane];
  return (
    <section aria-label={`${name} ${count}`} className={hot ? 'rounded-md border border-notice-line bg-notice-bg p-3.5' : ''}>
      <h3 className={`text-[15px] leading-6 font-semibold ${hot ? 'text-notice-text' : 'text-frame-strong'}`}>
        {name} <span className={`ml-1 font-medium tabular-nums ${hot ? '' : 'text-frame-muted'}`}>{count}</span>
      </h3>
      {hint && cards.length > 0 && <p className={`mt-0.5 text-[13px] ${hot ? 'text-notice-text' : 'text-frame-muted'}`}>{hint}</p>}
      {cards.length === 0 ? (
        <p className="py-2 text-sm text-frame-muted">{filtered ? L.noMatch : L.emptyLane}</p>
      ) : (
        <ul className="mt-3 grid gap-2.5 items-start grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))]">
          {cards.map((c) => (
            <li key={c.id}>
              <CardTile card={c} selected={c.id === selected} onOpen={onOpen} nowMs={nowMs} workspace={workspace} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Checklist marks — one per line, or a bar when there are many lines */
const PIPS = 12;

function CardTile({ card, selected, onOpen, nowMs, workspace }: { card: CardSummary; selected: boolean; onOpen: (id: number) => void; nowMs: number; workspace: string }) {
  const L = t().kanban.card;
  const { tags, text } = splitTitle(card.title);
  const waits = card.lane === 'review';
  const [done, lines] = [card.checklistDone, card.checklistTotal];
  return (
    <button
      type="button"
      data-card={card.id}
      onClick={() => onOpen(card.id)}
      aria-pressed={selected}
      aria-label={L.open(cardNo(card.id), card.title)}
      className={`group w-full text-left rounded-md border bg-frame-surface px-4 py-3 flex flex-col gap-1.5 hover:bg-frame-raised ${
        selected ? 'border-accent' : waits || card.stalled ? 'border-notice-line' : 'border-frame-raised hover:border-control-line'
      } ${FRAME_FOCUS}`}
    >
      <span className="flex items-start gap-3">
        <span className={`flex-1 min-w-0 text-[15px] leading-[22px] font-semibold break-keep wrap-anywhere ${card.lane === 'dropped' ? 'text-frame-muted' : 'text-frame-strong'}`}>{text}</span>
        {waits && <span className="flex-none px-2.5 rounded border border-control-line bg-frame-raised text-[13px] leading-6 font-semibold text-frame-primary">{L.decide}</span>}
      </span>
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] leading-[22px] text-frame-muted">
        <span className="tabular-nums">{cardNo(card.id)}</span>
        {isProposal(card) && <span className={dropTag}>{L.dropProposal}</span>}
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
  onCreated: (id: number) => void;
}) {
  const L = t().kanban.create;
  const w = encodeURIComponent(workspace);
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const checklist = lines.split('\n').map((s) => s.trim()).filter(Boolean);
      const r = await axios.post<CardDetail>(`${API}/workspaces/${w}/kanban/cards`, { board, title, why, checklist });
      onCreated(r.data.card.id);
    } catch (e) {
      setErr(serverMessage(e, L.fail));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={L.title}
        className="w-full max-w-lg rounded-lg border border-frame-line bg-frame-surface p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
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
        {err && <div className="text-sm text-red-400">{err}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnLine}>
            {L.cancel}
          </button>
          <button type="button" disabled={busy || !title.trim() || !why.trim()} onClick={() => void send()} className={btnMain}>
            {L.submit}
          </button>
        </div>
      </div>
    </div>
  );
}
