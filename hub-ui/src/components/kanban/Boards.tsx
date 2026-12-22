// Kanban tab — the board list (the tab's first screen · kanban plan v4 M5), the head of one board, and a person's board
// dialogs: create, edit (name · purpose · participants) and archive or unarchive (M1 · M2 · M7). Who may do what is decided
// by the server (src/kanban/rules.ts); refusals show the server's text. Pure parts (BoardListView · BoardCard · BoardHead) are
// exported for the tests.
import { useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { t } from '../../i18n';
import { hashForTab } from '../../nav/menu';
import {
  boardGroups,
  boardName,
  hashForBoard,
  laneName,
  laneShares,
  memberDiff,
  ownerName,
  progressText,
  serverMessage,
  type BoardInfo,
  type BoardSummary,
  type HubBoardList,
} from './kanbanView';
import { API, LANE_BAR, btnLine, btnMain, field } from './kanbanStyle';

// ─── The board list ─────────────────────────────

/** The boards of the selected workspace, or of every workspace (grouped) — with a person's "new board". */
export function BoardList({
  workspace,
  all,
  hub,
  error,
  onBoardsChanged,
}: {
  workspace: string | null;
  all: boolean;
  hub: HubBoardList | null;
  error: string | null;
  onBoardsChanged: () => void;
}) {
  const L = t().kanban.boards;
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const scope = all ? null : workspace;
  if (!all && !workspace) return <p className="p-4 text-sm text-gray-400">{L.pick}</p>;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      {error && <div className="px-4 py-2 text-xs text-red-400">{error}</div>}
      {hub ? (
        <BoardListView
          hub={hub}
          workspace={scope}
          showArchived={showArchived}
          onToggleArchived={() => setShowArchived((v) => !v)}
          onNew={scope ? () => setCreating(true) : undefined}
        />
      ) : (
        !error && <p className="p-4 text-xs text-gray-500">{t().kanban.page.loading}</p>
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

/** The list itself — pure (tests draw it). `workspace` null = every workspace, grouped by workspace. */
export function BoardListView({
  hub,
  workspace,
  showArchived,
  onToggleArchived,
  onNew,
  link,
}: {
  hub: Pick<HubBoardList, 'boards' | 'truncated'>;
  workspace: string | null;
  showArchived: boolean;
  onToggleArchived: () => void;
  onNew?: () => void;
  link?: BoardLink;
}) {
  const L = t().kanban.boards;
  const { groups, archived } = boardGroups(hub.boards, workspace);
  const open = groups.reduce((n, g) => n + g.boards.length, 0);
  return (
    <section aria-label={L.list} className="p-3 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-white">
          {L.list} <span className="text-gray-400 tabular-nums">{open}</span>
        </h2>
        {onNew && (
          <button type="button" onClick={onNew} className={`${btnLine} ml-auto`}>
            {L.newBoard}
          </button>
        )}
      </div>
      {open === 0 && <p className="text-sm text-gray-400">{workspace && onNew ? L.empty : L.emptyAll}</p>}
      {groups.map((g) => (
        <div key={g.workspace} className="flex flex-col gap-2">
          {workspace === null && <h3 className="text-xs font-semibold text-gray-300">{g.workspace}</h3>}
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
            {g.boards.map((b) => (
              <BoardCard key={b.id} board={b} link={link} />
            ))}
          </div>
        </div>
      ))}
      {archived.length > 0 && (
        <div className="flex flex-col gap-2">
          <button type="button" aria-expanded={showArchived} onClick={onToggleArchived} className="self-start text-xs text-gray-400 hover:text-gray-200">
            {L.archivedFold(archived.length)} {showArchived ? '▾' : '▸'}
          </button>
          {showArchived && (
            <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] opacity-75">
              {archived.map((b) => (
                <BoardCard key={b.id} board={b} withWorkspace={workspace === null} link={link} />
              ))}
            </div>
          )}
        </div>
      )}
      {hub.truncated && <p className="text-xs text-gray-500">{L.truncated(hub.boards.length)}</p>}
    </section>
  );
}

/** One board in the list — the whole card opens the board (or what `link` says). */
export function BoardCard({ board, withWorkspace = false, link }: { board: BoardSummary; withWorkspace?: boolean; link?: BoardLink }) {
  const L = t().kanban.boards;
  const name = boardName(board);
  const shares = laneShares(board.counts);
  const total = shares.reduce((n, s) => n + s.n, 0);
  return (
    <a
      href={link ? link.href(board) : hashForBoard(board.workspace, board.id)}
      onClick={(e) => {
        if (!link?.onOpen || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        link.onOpen(board);
      }}
      aria-label={(link?.label ?? L.open)(name)}
      data-board={board.id}
      className="rounded border border-gray-700 bg-gray-800 px-3 py-2.5 flex flex-col gap-2 hover:bg-gray-700 hover:border-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-semibold text-white truncate">{name}</span>
        {board.isDefault && (
          <span title={L.defaultHint} className="text-[10px] px-1 rounded bg-gray-700 text-gray-200">
            {L.defaultName}
          </span>
        )}
        {board.archived && <span className="text-[10px] px-1 rounded bg-gray-700 text-gray-300">{L.archived}</span>}
        <span className="ml-auto flex gap-1">
          {board.counts.review > 0 && (
            <span className="text-[11px] px-1.5 rounded-full bg-amber-500 text-black font-bold tabular-nums">{L.review(board.counts.review)}</span>
          )}
          {board.stalledCount > 0 && (
            <span className="text-[11px] px-1.5 rounded border border-amber-800 bg-amber-950/60 text-amber-100 tabular-nums">{L.stalled(board.stalledCount)}</span>
          )}
        </span>
      </span>
      {withWorkspace && <span className="text-[11px] text-gray-400">{board.workspace}</span>}
      {board.purpose && <span className="text-xs text-gray-300 line-clamp-2">{board.purpose}</span>}
      <span
        role="img"
        aria-label={shares.map((s) => `${laneName(s.lane)} ${s.n}`).join(' · ')}
        className="flex h-2 rounded overflow-hidden bg-gray-900"
      >
        {total > 0 && shares.map((s) => s.n > 0 && <span key={s.lane} className={LANE_BAR[s.lane]} style={{ width: `${s.pct}%` }} />)}
      </span>
      <span className="flex flex-wrap gap-x-2 text-[11px] text-gray-400">
        <span>{L.cards(total)}</span>
        <span>{progressText(board.progress)}</span>
      </span>
      <span className="flex flex-wrap gap-x-2 text-[11px] text-gray-400">
        <span>{L.owner(ownerName(board.owner))}</span>
        <span>{L.participants(board.participants.length)}</span>
      </span>
    </a>
  );
}

// ─── One board's head ─────────────────────────────

const SHOWN_PARTICIPANTS = 6;

/** Name · owner · participants · purpose, and a person's edit and archive — pure (tests draw it). */
export function BoardHead({ board, onEdit, onArchive }: { board: BoardInfo; onEdit: () => void; onArchive: () => void }) {
  const H = t().kanban.head;
  const B = t().kanban.boards;
  const shown = board.participants.slice(0, SHOWN_PARTICIPANTS);
  const more = board.participants.length - shown.length;
  return (
    <div className="px-3 py-2 border-b border-gray-700 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <a href={hashForTab('kanban')} className={btnLine}>
        {H.back}
      </a>
      <h2 className="text-sm font-semibold text-white">{boardName(board)}</h2>
      {board.isDefault && (
        <span title={B.defaultHint} className="text-[10px] px-1 rounded bg-gray-700 text-gray-200">
          {B.defaultName}
        </span>
      )}
      {board.archived && <span className="text-[10px] px-1 rounded bg-gray-700 text-gray-300">{B.archived}</span>}
      <span className="text-xs text-gray-400">{board.workspace}</span>
      <span className="text-xs text-gray-300">
        <span className="text-gray-400">{H.owner}</span> {ownerName(board.owner)}
      </span>
      <span className="text-xs text-gray-300" data-participants={board.participants.join(',')}>
        <span className="text-gray-400">{H.participants}</span> {shown.length ? shown.join(', ') : H.noParticipants}
        {more > 0 && ` +${more}`}
      </span>
      <span className="ml-auto flex gap-2">
        {!board.archived && (
          <button type="button" onClick={onEdit} className={btnLine}>
            {H.edit}
          </button>
        )}
        <button type="button" onClick={onArchive} className={btnLine}>
          {board.archived ? H.unarchive : H.archive}
        </button>
      </span>
      {board.purpose && (
        <span className="w-full text-xs text-gray-300">
          <span className="text-gray-400">{H.purpose}</span> {board.purpose}
        </span>
      )}
      {board.archived && <span className="w-full text-xs text-amber-200">{H.archivedNote}</span>}
    </div>
  );
}

// ─── A person's dialogs ─────────────────────────────

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-xl sm:rounded-lg border border-gray-700 bg-gray-900 p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-white">{label}</h2>
        {children}
      </div>
    </div>
  );
}

/** New board (`board` null) or edit one: name · purpose · participants from the agents of the workspace. */
export function BoardFormDialog({
  workspace,
  board,
  onClose,
  onSaved,
}: {
  workspace: string;
  board: BoardInfo | null;
  onClose: () => void;
  onSaved: (b: BoardInfo) => void;
}) {
  const F = t().kanban.boardForm;
  const w = encodeURIComponent(workspace);
  const [name, setName] = useState(board?.name ?? '');
  const [purpose, setPurpose] = useState(board?.purpose ?? '');
  const [chosen, setChosen] = useState<string[]>(board?.participants ?? []);
  const [agents, setAgents] = useState<string[] | null>(null);
  const [agentsErr, setAgentsErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const owner = board?.owner ?? 'user';

  useEffect(() => {
    let alive = true;
    axios
      .get<{ id: string }[]>(`${API}/agents?workspace=${w}`)
      .then((r) => {
        if (alive) setAgents(r.data.map((a) => a.id));
      })
      .catch(() => {
        if (alive) setAgentsErr(F.agentsFail);
      });
    return () => {
      alive = false;
    };
  }, [w, F.agentsFail]);

  // a participant whose agent is gone still shows, so it can be removed
  const rows = [...new Set([...(agents ?? []), ...(board?.participants ?? [])])].sort();
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (!board) {
        const r = await axios.post<{ board: BoardInfo }>(`${API}/workspaces/${w}/kanban/boards`, { name, purpose, participants: chosen });
        onSaved(r.data.board);
      } else {
        const diff = memberDiff(board.participants, chosen, board.owner);
        const r = await axios.patch<{ board: BoardInfo }>(`${API}/workspaces/${w}/kanban/boards/${board.id}`, {
          ...(name.trim() !== board.name ? { name } : {}),
          ...(purpose.trim() !== (board.purpose ?? '') ? { purpose } : {}),
          ...(diff.add.length ? { add: diff.add } : {}),
          ...(diff.remove.length ? { remove: diff.remove } : {}),
        });
        onSaved(r.data.board);
      }
    } catch (e) {
      setErr(serverMessage(e, F.fail));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog label={board ? F.editTitle : F.newTitle} onClose={onClose}>
      <p className="text-xs text-gray-400">{F.hint}</p>
      <label className="flex flex-col gap-1 text-xs text-gray-300">
        {F.name}
        <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-gray-300">
        {F.purpose}
        <input value={purpose} onChange={(e) => setPurpose(e.target.value)} className={field} />
      </label>
      <fieldset className="flex flex-col gap-1 text-xs text-gray-300">
        <legend className="mb-1">{F.participants}</legend>
        {agentsErr && <span className="text-red-400">{agentsErr}</span>}
        {agents && rows.length === 0 && <span className="text-gray-500">{F.noAgents}</span>}
        {!agents && !agentsErr && <span className="text-gray-500">{t().kanban.page.loading}</span>}
        <div className="max-h-48 overflow-y-auto flex flex-col gap-0.5">
          {rows.map((id) => {
            const fixed = id === owner;
            return (
              <label key={id} className="flex items-center gap-2 py-0.5">
                <input type="checkbox" checked={fixed || chosen.includes(id)} disabled={fixed} onChange={() => toggle(id)} />
                <span className="truncate">{id}</span>
                {fixed && <span className="text-[10px] text-gray-400">{F.ownerFixed}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
      {err && <div className="text-xs text-red-400">{err}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnLine}>
          {F.cancel}
        </button>
        <button type="button" disabled={busy || !name.trim()} onClick={() => void save()} className={btnMain}>
          {board ? F.save : F.create}
        </button>
      </div>
    </Dialog>
  );
}

/** Archive (read only from then on) or take out of the archive — a person's, any board. */
export function ArchiveDialog({
  workspace,
  board,
  onClose,
  onDone,
}: {
  workspace: string;
  board: BoardInfo;
  onClose: () => void;
  onDone: () => void;
}) {
  const F = t().kanban.boardForm;
  const unarchive = board.archived;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await axios.post(`${API}/workspaces/${encodeURIComponent(workspace)}/kanban/boards/${board.id}/${unarchive ? 'unarchive' : 'archive'}`, note.trim() ? { note: note.trim() } : {});
      onDone();
    } catch (e) {
      setErr(serverMessage(e, F.fail));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog label={unarchive ? F.unarchiveTitle : F.archiveTitle} onClose={onClose}>
      <p className="text-xs text-gray-400">
        <span className="text-gray-200">{boardName(board)}</span> — {unarchive ? F.unarchiveHint : F.archiveHint}
      </p>
      {!unarchive && (
        <label className="flex flex-col gap-1 text-xs text-gray-300">
          {F.archiveNote}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
      )}
      {err && <div className="text-xs text-red-400">{err}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnLine}>
          {F.cancel}
        </button>
        <button type="button" disabled={busy} onClick={() => void send()} className={btnMain}>
          {unarchive ? F.unarchiveDo : F.archiveDo}
        </button>
      </div>
    </Dialog>
  );
}
