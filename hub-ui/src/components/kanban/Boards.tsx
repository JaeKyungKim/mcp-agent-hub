// Kanban tab — the head of one board and a person's board dialogs: create, edit (name · purpose · participants) and archive or
// unarchive (M1 · M2 · M7). Who may do what is decided by the server (src/kanban/rules.ts); refusals show the server's text.
// BoardHead is pure (tests draw it). The board list is BoardList.tsx.
import { useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { hashForTab } from '../../nav/menu';
import { Glyph } from './kanbanIcons';
import { API, btnLine, btnMain, btnQuiet, field, tag } from './kanbanStyle';
import { boardName, memberDiff, ownerName, progressText, serverMessage, shortAgent, type BoardInfo, type BoardView } from './kanbanView';
import { LaneMeter } from './LaneMeter';

// ─── One board's head ─────────────────────────────

const SHOWN_PARTICIPANTS = 6;

/** Name · owner · participants · progress · purpose, and a person's edit and archive — pure (tests draw it). */
export function BoardHead({
  board,
  counts,
  progress,
  onEdit,
  onArchive,
}: {
  board: BoardInfo;
  counts: BoardView['counts'];
  progress: BoardView['progress'];
  onEdit: () => void;
  onArchive: () => void;
}) {
  const H = t().kanban.head;
  const B = t().kanban.boards;
  const shown = board.participants.slice(0, SHOWN_PARTICIPANTS).map((a) => shortAgent(a, board.workspace));
  const more = board.participants.length - shown.length;
  return (
    <header className="px-4 md:px-6 pt-3 pb-4 flex flex-wrap items-end gap-x-12 gap-y-4">
      <div className="flex-[1_1_24rem] min-w-0">
        <div className="-ml-3 flex items-center gap-1">
          <a href={hashForTab('kanban')} className={btnQuiet}>
            <Glyph name="back" />
            {H.back}
          </a>
          <span className="flex-1" />
          {!board.archived && (
            <button type="button" onClick={onEdit} className={btnQuiet}>
              {H.edit}
            </button>
          )}
          <button type="button" onClick={onArchive} className={btnQuiet}>
            {board.archived ? H.unarchive : H.archive}
          </button>
        </div>
        <h2 className="text-2xl md:text-[28px] leading-tight font-bold text-frame-strong break-keep wrap-anywhere">
          {boardName(board)}
          {board.isDefault && (
            <span title={B.defaultHint} className={`${tag} ml-3 inline-block align-middle`}>
              {B.defaultTag}
            </span>
          )}
          {board.archived && <span className={`${tag} ml-3 inline-block align-middle`}>{B.archived}</span>}
        </h2>
        <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-frame-muted">
          <span>{board.workspace}</span>
          <span title={board.owner}>
            {H.owner} <span className="text-frame-secondary">{ownerName(shortAgent(board.owner, board.workspace))}</span>
          </span>
          <span title={board.participants.join('\n')}>
            {H.participants}{' '}
            <span className="text-frame-secondary">
              {shown.length ? shown.join(', ') : H.noParticipants}
              {more > 0 && ` +${more}`}
            </span>
          </span>
        </p>
      </div>
      <div className="flex-[0_1_25rem] min-w-[16rem]">
        <p className="flex flex-wrap items-baseline gap-x-2.5 text-sm text-frame-secondary">
          {progress.percent !== null && <b className="text-[28px] leading-tight text-frame-strong tabular-nums">{progress.percent}%</b>}
          {progressText(progress)}
        </p>
        <LaneMeter counts={counts} className="mt-2.5 h-3" />
        <p className="mt-2 text-[13px] text-frame-muted">{H.progressNote}</p>
      </div>
      {board.purpose && (
        <details className="group basis-full -my-2 text-sm">
          <summary className={`min-h-11 inline-flex items-center gap-1.5 cursor-pointer list-none text-frame-secondary hover:text-frame-strong [&::-webkit-details-marker]:hidden ${FRAME_FOCUS}`}>
            {H.purpose}
            <Glyph name="down" className="group-open:rotate-180" />
          </summary>
          <p className="max-w-[72ch] pb-2 leading-6 whitespace-pre-wrap break-keep wrap-anywhere text-frame-secondary">{board.purpose}</p>
        </details>
      )}
      {board.archived && <p className="basis-full text-sm text-notice-text">{H.archivedNote}</p>}
    </header>
  );
}

// ─── A person's dialogs ─────────────────────────────

export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-xl sm:rounded-lg border border-frame-line bg-frame-surface p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold text-frame-strong">{label}</h2>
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
      <p className="text-sm text-frame-muted">{F.hint}</p>
      <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
        {F.name}
        <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
        {F.purpose}
        <input value={purpose} onChange={(e) => setPurpose(e.target.value)} className={field} />
      </label>
      <fieldset className="flex flex-col gap-1.5 text-sm text-frame-secondary">
        <legend className="mb-1">{F.participants}</legend>
        {agentsErr && <span className="text-red-400">{agentsErr}</span>}
        {agents && rows.length === 0 && <span className="text-frame-muted">{F.noAgents}</span>}
        {!agents && !agentsErr && <span className="text-frame-muted">{t().kanban.page.loading}</span>}
        <div className="max-h-48 overflow-y-auto flex flex-col gap-0.5">
          {rows.map((id) => {
            const fixed = id === owner;
            return (
              <label key={id} className="flex items-center gap-2.5 min-h-8">
                <input type="checkbox" checked={fixed || chosen.includes(id)} disabled={fixed} onChange={() => toggle(id)} />
                <span className="truncate">{id}</span>
                {fixed && <span className="text-[13px] text-frame-muted">{F.ownerFixed}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
      {err && <div className="text-sm text-red-400">{err}</div>}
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
      <p className="text-sm text-frame-muted">
        <span className="text-frame-primary">{boardName(board)}</span> — {unarchive ? F.unarchiveHint : F.archiveHint}
      </p>
      {!unarchive && (
        <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
          {F.archiveNote}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
      )}
      {err && <div className="text-sm text-red-400">{err}</div>}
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
