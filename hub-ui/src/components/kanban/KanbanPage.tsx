// Kanban tab — the boards of a workspace and one board at a time (kanban plan v3 step 2 · v4 step 2d · design canvas
// "칸반 보드 디자인 시안"). The tab opens on the board list (Boards.tsx · the workspace picker in the top bar picks one
// workspace or every workspace); a board shows its five lanes and, on the right, the panel of the open card.
// Agents move cards with MCP tools; a person decides here: approve · reject · drop a card in review, reopen a closed card,
// unstall a stalled one, add an instruction card, and create, edit or archive a board. Every move is a button (no drag and
// drop) and the server decides whether it is allowed (src/kanban/rules.ts) — this page only draws what the server sent and
// shows its refusal text. An archived board is read only.
//
// Addresses (kanbanView.ts kanbanRoute): `#/kanban` = the board list · `#/kanban/board/<ws>/<board>` = a board ·
// `…/<card>` = with that card's panel · `#/kanban/<card>` = a card whose board is looked up first (Flow's waiting list).
// Data: GET /workspaces/:ws/kanban?board=<id> (no change token — stall marks read the clock) refreshed on the kanban_cards ·
// kanban_boards change events and the 60 s safety net · the panel reads GET /workspaces/:ws/kanban/cards/:id again whenever
// the board changes.
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { hashForKanbanReport, hashForTab } from '../../nav/menu';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { ageText } from '../main/mainView';
import {
  LANES,
  NO_FILTER,
  NO_NOTES,
  actionsFor,
  agentsOf,
  cardNo,
  hashForBoard,
  kanbanRoute,
  laneName,
  lanesOf,
  needsNote,
  noteBoxOf,
  progressText,
  serverMessage,
  wipText,
  type BoardView,
  type CardDetail,
  type CardSummary,
  type Filter,
  type HubBoardList,
  type KanbanRoute,
  type Lane,
  type Mode,
  type NoteBox,
  type Notes,
  type PersonAction,
} from './kanbanView';
import { API, btn, btnHuman, btnLine, btnMain, field } from './kanbanStyle';
import { ArchiveDialog, BoardFormDialog, BoardHead, BoardList } from './Boards';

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
  if (route.kind === 'card') return <CardFinder workspace={workspace} card={route.card} />;
  return <BoardList workspace={workspace} all={all} hub={hub} error={hubError} onBoardsChanged={onBoardsChanged} />;
}

/** `#/kanban/<card>` — find the card's board (in the selected workspace) and go there, the card's panel open. */
function CardFinder({ workspace, card }: { workspace: string | null; card: number }) {
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!workspace) return;
    let alive = true;
    axios
      .get<CardDetail>(`${API}/workspaces/${encodeURIComponent(workspace)}/kanban/cards/${card}`)
      .then((r) => {
        if (!alive) return;
        const b = r.data.board;
        if (b) window.location.replace(hashForBoard(b.workspace, b.id, card));
        else setErr(t().kanban.head.notFound);
      })
      .catch((e: unknown) => {
        if (alive) setErr(serverMessage(e, t().kanban.panel.loadFail));
      });
    return () => {
      alive = false;
    };
  }, [workspace, card]);
  if (!workspace) return <div className="p-4 text-sm text-gray-400">{t().kanban.page.noWorkspace}</div>;
  return (
    <div className="p-4 flex flex-col items-start gap-2 text-xs text-gray-400">
      <span>{err ?? t().kanban.head.findingCard}</span>
      {err && (
        <a href={hashForTab('kanban')} className={btnLine}>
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
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [creating, setCreating] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'archive' | null>(null);
  const open = (id: number) => {
    window.location.hash = hashForBoard(workspace, boardId, id);
  };
  const close = () => {
    window.location.hash = hashForBoard(workspace, boardId);
  };
  const changed = () => {
    reload();
    onBoardsChanged();
  };
  const board = data?.board ?? null;
  const readOnly = !!board?.archived;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {error && (
        <div className="px-4 py-2 flex items-center gap-2 text-xs text-red-400">
          {error}
          <a href={hashForTab('kanban')} className={btnLine}>
            {t().kanban.head.back}
          </a>
        </div>
      )}
      {!data ? (
        !error && <div className="p-4 text-xs text-gray-500">{L.loading}</div>
      ) : (
        <>
          {board && <BoardHead board={board} onEdit={() => setDialog('edit')} onArchive={() => setDialog('archive')} />}
          <div className="flex-1 min-h-0 flex flex-wrap md:flex-nowrap">
            <KanbanBoard
              board={data}
              filter={filter}
              onFilter={setFilter}
              selected={card}
              onOpen={open}
              onNewCard={readOnly ? undefined : () => setCreating(true)}
            />
            {card !== null && (
              <CardPanel key={card} workspace={workspace} id={card} boardAt={data.at} readOnly={readOnly} onClose={close} onDone={changed} />
            )}
          </div>
        </>
      )}
      {creating && (
        <NewCardDialog
          workspace={workspace}
          board={boardId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            changed();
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
            changed();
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
            changed();
          }}
        />
      )}
    </div>
  );
}

/** The toolbar, the WIP line and the five lanes — pure (tests render it). */
export function KanbanBoard({
  board,
  filter,
  onFilter,
  selected,
  onOpen,
  onNewCard,
}: {
  board: BoardView;
  filter: Filter;
  onFilter: (f: Filter) => void;
  selected: number | null;
  onOpen: (id: number) => void;
  /** absent = no new card (an archived board) */
  onNewCard?: () => void;
}) {
  const L = t().kanban.page;
  // ages ("in review 2 days") are measured against the board's own time — the server's clock when it was read
  const nowMs = Date.parse(board.at);
  const lanes = lanesOf(board.cards, filter);
  const agents = agentsOf(board.cards);
  const wip = wipText(board.wip);
  const total = LANES.reduce((n, l) => n + board.counts[l], 0);
  const modes: [Mode, string, string][] = [
    ['all', L.filterAll(total), 'border-blue-500 text-white'],
    ['review', L.filterReview(board.counts.review), 'border-amber-600 text-amber-100'],
    ['stalled', L.filterStalled(board.stalledCount), 'border-amber-600 text-amber-100'],
  ];
  return (
    <section className="flex-1 min-w-0 min-h-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-700">
        <input
          type="search"
          aria-label={L.search}
          placeholder={L.search}
          value={filter.query}
          onChange={(e) => onFilter({ ...filter, query: e.target.value })}
          className={`${field} max-w-72`}
        />
        <div role="group" aria-label={L.filterLabel} className="flex gap-1">
          {modes.map(([m, label, on]) => (
            <button
              key={m}
              type="button"
              aria-pressed={filter.mode === m}
              onClick={() => onFilter({ ...filter, mode: m })}
              className={`${btn} border ${filter.mode === m ? `bg-gray-800 ${on}` : 'border-gray-700 text-gray-300 hover:bg-gray-800'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-xs text-gray-400">
          {L.agent}
          <select
            value={filter.agent}
            onChange={(e) => onFilter({ ...filter, agent: e.target.value })}
            className="rounded border border-gray-700 bg-gray-900 px-1.5 py-1 text-xs text-gray-100"
          >
            <option value="">{L.agentAll}</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <span className="text-xs text-gray-400">{progressText(board.progress)}</span>
        <a href={hashForKanbanReport(board.workspace, board.board?.id)} title={L.reportTitle} className={`${btnLine} ml-auto`}>
          {L.report}
        </a>
        {onNewCard && (
          <button type="button" onClick={onNewCard} className={btnLine}>
            {L.newCard}
          </button>
        )}
      </div>
      {wip && (
        <div className="px-3 py-1 text-xs text-yellow-300 border-b border-gray-800" title={L.wipNote}>
          {wip}
        </div>
      )}
      {board.truncated && <div className="px-3 py-1 text-xs text-gray-400">{L.truncated(board.cards.length)}</div>}
      {total === 0 ? (
        <p className="p-4 text-sm text-gray-400">{L.empty}</p>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto p-3">
          <div role="list" aria-label={L.lanes} className="grid grid-cols-[repeat(5,minmax(11rem,1fr))] gap-2 h-full min-w-[58rem]">
            {LANES.map((lane) => (
              <LaneColumn key={lane} lane={lane} count={board.counts[lane]} cards={lanes[lane]} selected={selected} onOpen={onOpen} nowMs={nowMs} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function LaneColumn({
  lane,
  count,
  cards,
  selected,
  onOpen,
  nowMs,
}: {
  lane: Lane;
  count: number;
  cards: CardSummary[];
  selected: number | null;
  onOpen: (id: number) => void;
  nowMs: number;
}) {
  const human = lane === 'review';
  return (
    <section role="listitem" aria-label={`${laneName(lane)} ${count}`} className="min-h-0 flex flex-col rounded border border-gray-700 bg-gray-950">
      <div className={`flex items-center gap-2 px-2.5 py-2 rounded-t border-b ${human ? 'bg-amber-950/60 border-amber-800 text-amber-100' : 'bg-gray-900 border-gray-700 text-gray-100'}`}>
        <span className="text-xs font-semibold">{laneName(lane)}</span>
        <span className={`ml-auto min-w-5 px-1.5 rounded-full text-center text-[11px] font-bold ${human ? 'bg-amber-500 text-black' : 'bg-gray-800 text-gray-300'}`}>{count}</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
        {cards.length === 0 ? (
          <span className="text-[11px] text-gray-600">{t().kanban.page.emptyLane}</span>
        ) : (
          cards.map((c) => <CardTile key={c.id} card={c} selected={c.id === selected} onOpen={onOpen} nowMs={nowMs} />)
        )}
      </div>
    </section>
  );
}

function CardTile({ card, selected, onOpen, nowMs }: { card: CardSummary; selected: boolean; onOpen: (id: number) => void; nowMs: number }) {
  const L = t().kanban.card;
  const pct = card.checklistTotal ? Math.round((card.checklistDone / card.checklistTotal) * 100) : 0;
  const foot =
    card.lane === 'todo'
      ? `${L.madeBy(card.origin === 'user' ? t().kanban.panel.userMaker : card.createdBy)} · ${L.anyone}`
      : card.stalled && card.silentHours !== null
        ? `${card.holder ?? ''} · ${L.silent(card.silentHours)}`
        : (card.holder ?? '');
  return (
    <button
      type="button"
      onClick={() => onOpen(card.id)}
      aria-pressed={selected}
      aria-label={L.open(cardNo(card.id), card.title)}
      className={`text-left w-full rounded bg-gray-800 px-2.5 py-2 flex flex-col gap-1.5 hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 ${
        selected ? 'ring-2 ring-blue-500' : 'border border-gray-700'
      }`}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-gray-400 tabular-nums">{cardNo(card.id)}</span>
        {card.origin === 'user' && <span className="text-[10px] px-1 rounded bg-purple-950 text-purple-200">{L.human}</span>}
        {card.lane === 'review' && <span className="text-[10px] px-1 rounded border border-amber-800 bg-amber-950/60 text-amber-100">{L.waiting(ageText(card.laneAt, nowMs))}</span>}
        {card.stalled && <span className="text-[10px] px-1 rounded border border-amber-800 bg-amber-950/60 text-amber-100">{L.stalled}</span>}
      </span>
      <span className={`text-xs font-semibold ${card.lane === 'dropped' ? 'text-gray-400' : 'text-gray-100'}`}>{card.title}</span>
      {(card.lane === 'todo' || card.lane === 'doing') && card.checklistTotal > 0 && (
        <span className="flex items-center gap-1.5">
          <span className="flex-1 h-1 rounded bg-gray-700">
            <span className="block h-1 rounded bg-gray-300" style={{ width: `${pct}%` }} />
          </span>
          <span className="text-[10px] text-gray-400 tabular-nums">
            {card.checklistDone}/{card.checklistTotal}
          </span>
        </span>
      )}
      {foot && <span className="text-[11px] text-gray-400">{foot}</span>}
    </button>
  );
}

/** The right panel — reads the card, draws it (CardPanelView) and sends a person's move. */
function CardPanel({
  workspace,
  id,
  boardAt,
  readOnly,
  onClose,
  onDone,
}: {
  workspace: string;
  id: number;
  boardAt: string;
  readOnly: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const L = t().kanban.panel;
  const w = encodeURIComponent(workspace);
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Notes>(NO_NOTES);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    axios
      .get<CardDetail>(`${API}/workspaces/${w}/kanban/cards/${id}`)
      .then((r) => {
        if (alive) {
          setDetail(r.data);
          setLoadError(null);
        }
      })
      .catch((e: unknown) => {
        if (alive) setLoadError(serverMessage(e, L.loadFail));
      });
    return () => {
      alive = false;
    };
  }, [w, id, boardAt, L.loadFail]);

  const act = useCallback(
    async (action: PersonAction, lane: Lane) => {
      setBusy(true);
      setMsg(null);
      const base = `${API}/workspaces/${w}/kanban/cards/${id}`;
      try {
        const box = noteBoxOf(action, lane);
        const note = box ? notes[box].trim() : '';
        const body = note ? { note } : {};
        const r =
          action === 'approve' || action === 'reject' || action === 'drop'
            ? await axios.post<CardDetail>(`${base}/decide`, { verdict: action, ...body })
            : await axios.post<CardDetail>(`${base}/${action}`, body);
        setNotes(NO_NOTES);
        setMsg({ ok: true, text: L.sent(t().kanban.event[action], cardNo(id), laneName(r.data.card.lane)) });
        onDone();
      } catch (e) {
        setMsg({ ok: false, text: serverMessage(e, L.sendFail) });
      } finally {
        setBusy(false);
      }
    },
    [w, id, notes, onDone, L],
  );

  return (
    <aside
      aria-label={L.label}
      className="fixed inset-0 z-40 bg-gray-900 overflow-y-auto md:static md:z-auto md:w-[26rem] md:flex-shrink-0 md:border-l md:border-gray-700"
    >
      <CardPanelView
        detail={detail}
        error={loadError}
        notes={notes}
        onNote={(box, text) => setNotes((n) => ({ ...n, [box]: text }))}
        busy={busy}
        msg={msg}
        onAct={act}
        onClose={onClose}
        readOnly={readOnly}
      />
    </aside>
  );
}

/** The panel body — pure (tests render it with a card the server would send). */
export function CardPanelView({
  detail,
  error,
  notes,
  onNote,
  busy,
  msg,
  onAct,
  onClose,
  readOnly = false,
}: {
  detail: CardDetail | null;
  error: string | null;
  notes: Notes;
  onNote: (box: NoteBox, text: string) => void;
  busy: boolean;
  msg: { ok: boolean; text: string } | null;
  onAct: (a: PersonAction, lane: Lane) => void;
  onClose: () => void;
  /** a card of an archived board — no buttons */
  readOnly?: boolean;
}) {
  const L = t().kanban.panel;
  const E = t().kanban.event as Record<string, string>;
  const head = (
    <div className="flex items-center justify-end px-3 pt-2">
      <button type="button" onClick={onClose} className={btnLine} aria-label={L.close}>
        ×
      </button>
    </div>
  );
  if (!detail) return <>{head}<p className="px-4 py-2 text-xs text-gray-400">{error ?? t().kanban.page.loading}</p></>;
  const c = detail.card;
  const a = readOnly ? { decide: false, drop: false, reopen: null, unstall: false } : actionsFor(c);
  const off = (x: PersonAction) => {
    const box = noteBoxOf(x, c.lane);
    return busy || (needsNote(x) && !(box && notes[box].trim()));
  };
  const act = (x: PersonAction) => onAct(x, c.lane);
  return (
    <>
      {head}
      <div className="px-4 pb-6 flex flex-col gap-3">
        {msg && (
          <div role="status" className={`rounded px-2.5 py-1.5 text-xs ${msg.ok ? 'bg-gray-800 text-gray-100' : 'bg-red-950/60 text-red-300'}`}>
            {msg.text}
          </div>
        )}
        <div className="flex items-center gap-2 text-[11px] text-gray-400">
          <span className="tabular-nums">{cardNo(c.id)}</span>
          <span className="px-1.5 rounded bg-gray-700 text-gray-100">{laneName(c.lane)}</span>
        </div>
        <h2 className="text-base font-semibold text-white">{c.title}</h2>
        <dl className="grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1.5 text-xs">
          <dt className="text-gray-400">{L.maker}</dt>
          <dd className="text-gray-100">{c.origin === 'user' ? L.userMaker : L.agentMaker(c.createdBy)}</dd>
          <dt className="text-gray-400">{L.holder}</dt>
          <dd className="text-gray-100">{c.holder ?? L.nobody}</dd>
          <dt className="text-gray-400">{L.why}</dt>
          <dd className="text-gray-100 whitespace-pre-wrap">{c.why}</dd>
          {c.body && (
            <>
              <dt className="text-gray-400">{L.body}</dt>
              <dd className="text-gray-100 whitespace-pre-wrap">{c.body}</dd>
            </>
          )}
          {c.summary && (
            <>
              <dt className="text-gray-400">{L.summary}</dt>
              <dd className="text-gray-100 whitespace-pre-wrap">{c.summary}</dd>
            </>
          )}
        </dl>
        {c.evidence.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-400">{L.evidence}</span>
            <span className="flex flex-wrap gap-1">
              {c.evidence.map((x) => (
                <span key={x} className="text-[11px] px-2 rounded bg-gray-800 text-gray-200">
                  {x}
                </span>
              ))}
            </span>
          </div>
        )}
        {c.links.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-400">{L.links}</span>
            <ul className="text-xs text-gray-200 list-disc pl-4">
              {c.links.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {c.checklist.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-400">{L.checklist(c.checklistDone, c.checklistTotal)}</span>
            <ul className="text-xs flex flex-col gap-0.5">
              {c.checklist.map((x, i) => (
                <li key={i} className={x.done ? 'text-gray-400 line-through' : 'text-gray-100'}>
                  {x.done ? '☑' : '☐'} {x.text}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-col gap-1 border-t border-gray-700 pt-2">
          <span className="text-[11px] text-gray-400">{L.history}</span>
          <ol className="flex flex-col gap-0.5 text-[11px] text-gray-300">
            {detail.events.map((e, i) => (
              <li key={i}>
                <span className="tabular-nums text-gray-400">{fmtDateTime(e.at)}</span> {E[e.action] ?? e.action} · {e.actor === 'user' ? L.userMaker : e.actor}
                {e.note && <span className="block pl-3 text-gray-400 whitespace-pre-wrap">{e.note}</span>}
              </li>
            ))}
          </ol>
          {detail.eventsTruncated && <span className="text-[11px] text-gray-500">{L.historyCut}</span>}
        </div>
        {a.unstall && (
          <div className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            <span className="text-xs text-amber-100">{L.stalledLine(c.silentHours ?? 0)}</span>
            <button type="button" disabled={off('unstall')} onClick={() => act('unstall')} className={`${btnHuman} h-11`}>
              {L.unstall}
            </button>
          </div>
        )}
        {a.decide && (
          <div className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            <label className="text-[11px] text-gray-400" htmlFor="kanban-note">
              {L.noteLabel}
            </label>
            <textarea id="kanban-note" rows={3} value={notes.decide} placeholder={L.notePlaceholder} onChange={(e) => onNote('decide', e.target.value)} className={field} />
            <div className="grid grid-cols-3 gap-2">
              <button type="button" disabled={busy} onClick={() => act('approve')} className={`${btn} h-11 bg-amber-500 text-black font-bold hover:bg-amber-400`}>
                {L.approve}
              </button>
              <button type="button" disabled={off('reject')} onClick={() => act('reject')} className={`${btnHuman} h-11`}>
                {L.reject}
              </button>
              <button type="button" disabled={off('drop')} onClick={() => act('drop')} className={`${btnLine} h-11`}>
                {L.drop}
              </button>
            </div>
            <span className="text-[11px] text-gray-400">{L.approveNote}</span>
          </div>
        )}
        {a.reopen && (
          <div className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            <label className="text-[11px] text-gray-400" htmlFor="kanban-reopen">
              {L.reopenLabel}
            </label>
            <textarea id="kanban-reopen" rows={2} value={notes.reopen} onChange={(e) => onNote('reopen', e.target.value)} className={field} />
            <button type="button" disabled={off('reopen')} onClick={() => act('reopen')} className={`${btnHuman} h-11`}>
              {L.reopen(laneName(a.reopen))}
            </button>
            <span className="text-[11px] text-gray-400">{L.reopenNote}</span>
          </div>
        )}
        {a.drop && !a.decide && (
          <div className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            {(c.lane === 'todo' || c.lane === 'doing') && !a.unstall && <span className="text-[11px] text-gray-400">{L.working}</span>}
            <label className="text-[11px] text-gray-400" htmlFor="kanban-drop">
              {L.dropLabel}
            </label>
            <textarea id="kanban-drop" rows={2} value={notes.drop} onChange={(e) => onNote('drop', e.target.value)} className={field} />
            <button type="button" disabled={off('drop')} onClick={() => act('drop')} className={`${btnLine} h-11`}>
              {L.drop}
            </button>
          </div>
        )}
        {readOnly && <span className="border-t border-gray-700 pt-3 text-[11px] text-amber-200">{L.readOnly}</span>}
        {busy && <span className="text-[11px] text-gray-400">{L.busy}</span>}
      </div>
    </>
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
        className="w-full max-w-md rounded-lg border border-gray-700 bg-gray-900 p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-white">{L.title}</h2>
        <p className="text-xs text-gray-400">{L.hint}</p>
        <label className="flex flex-col gap-1 text-xs text-gray-300">
          {L.cardTitle}
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-300">
          {L.why}
          <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-300">
          {L.checklist}
          <textarea rows={3} value={lines} onChange={(e) => setLines(e.target.value)} className={field} />
        </label>
        {err && <div className="text-xs text-red-400">{err}</div>}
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
