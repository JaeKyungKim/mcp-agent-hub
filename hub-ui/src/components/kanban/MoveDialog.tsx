// Kanban tab — the window in which a person picks the board that cards go to. What moves and who joins the board is the server's
// answer (POST …/cards/move with `dry`, src/kanban/store.ts transferCards), not worked out here. MoveDialogView is pure (tests draw it).
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { t } from '../../i18n';
import { Dialog } from './Boards';
import { API, btnLine, btnMain, field } from './kanbanStyle';
import { boardName, boardsToMoveTo, cardNo, laneName, serverMessage, shortAgent, type BoardSummary, type CardSummary, type TransferResult } from './kanbanView';

export type MovingCard = Pick<CardSummary, 'id' | 'title'>;

export function MoveDialog({
  workspace,
  board,
  cards,
  onClose,
  onMoved,
}: {
  workspace: string;
  /** the board the cards are on */
  board: number;
  cards: readonly MovingCard[];
  onClose: () => void;
  onMoved: (r: TransferResult) => void;
}) {
  const L = t().kanban.move;
  const w = `${API}/workspaces/${encodeURIComponent(workspace)}/kanban`;
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [joined, setJoined] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const asked = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  // the keyboard goes into the window when its boards are there, and Escape closes it (not while a Korean syllable is being put together)
  useEffect(() => {
    if (boards) box.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [boards]);
  useEffect(() => {
    let alive = true;
    axios
      .get<{ boards: BoardSummary[] }>(`${w}/boards?limit=500`)
      .then((r) => {
        if (alive) setBoards(boardsToMoveTo(r.data.boards, board));
      })
      .catch((e: unknown) => {
        if (alive) setErr(serverMessage(e, L.loadFail));
      });
    return () => {
      alive = false;
    };
  }, [w, board, L.loadFail]);

  const body = (to: number) => ({ cards: cards.map((c) => c.id), board: to });
  const pick = (to: number) => {
    setTarget(to);
    setJoined([]);
    setErr(null);
    // an answer that comes after another board was picked is not shown
    const no = ++asked.current;
    axios
      .post<TransferResult>(`${w}/cards/move`, { ...body(to), dry: true })
      .then((r) => {
        if (no === asked.current) setJoined(r.data.joined);
      })
      .catch((e: unknown) => {
        if (no === asked.current) setErr(serverMessage(e, L.fail));
      });
  };
  const send = async () => {
    if (target === null) return;
    asked.current += 1;
    setBusy(true);
    setErr(null);
    try {
      const r = await axios.post<TransferResult>(`${w}/cards/move`, { ...body(target), ...(note.trim() ? { note: note.trim() } : {}) });
      onMoved(r.data);
    } catch (e) {
      setErr(serverMessage(e, L.fail));
      setBusy(false);
    }
  };
  return (
    <div ref={box} onKeyDown={(e) => e.key === 'Escape' && !e.nativeEvent.isComposing && onClose()}>
      <MoveDialogView
        workspace={workspace}
        cards={cards}
        boards={boards}
        target={target}
        onPick={pick}
        joined={joined}
        note={note}
        onNote={setNote}
        busy={busy}
        err={err}
        onSend={() => void send()}
        onClose={onClose}
      />
    </div>
  );
}

export function MoveDialogView({
  workspace,
  cards,
  boards,
  target,
  onPick,
  joined,
  note,
  onNote,
  busy,
  err,
  onSend,
  onClose,
}: {
  workspace: string;
  cards: readonly MovingCard[];
  /** null = still loading */
  boards: readonly BoardSummary[] | null;
  target: number | null;
  onPick: (board: number) => void;
  joined: readonly string[];
  note: string;
  onNote: (s: string) => void;
  busy: boolean;
  err: string | null;
  onSend: () => void;
  onClose: () => void;
}) {
  const L = t().kanban.move;
  return (
    <Dialog label={L.title} onClose={onClose}>
      <div className="flex flex-col gap-1 text-sm">
        <p className="text-[15px] leading-6 text-frame-primary break-keep wrap-anywhere">
          {cards.length === 1 ? L.one(cardNo(cards[0].id), cards[0].title) : L.many(cards.length, cards.map((c) => cardNo(c.id)).join(', '))}
        </p>
        <p className="text-frame-muted">{L.keeps}</p>
      </div>
      {!boards ? (
        !err && <p className="text-sm text-frame-muted">{t().kanban.page.loading}</p>
      ) : boards.length === 0 ? (
        <p className="text-sm text-frame-secondary">{L.none}</p>
      ) : (
        <fieldset className="min-w-0 flex flex-col gap-2">
          <legend className="mb-2 text-sm text-frame-secondary">{L.to}</legend>
          <div className="max-h-72 overflow-y-auto flex flex-col gap-2">
            {boards.map((b) => (
              <label
                key={b.id}
                className="flex items-start gap-3 rounded-md border border-frame-line px-3.5 py-2.5 cursor-pointer hover:border-frame-muted has-checked:border-accent has-checked:bg-frame-raised"
              >
                <input type="radio" name="move-to" value={b.id} checked={b.id === target} disabled={busy} onChange={() => onPick(b.id)} className="mt-1 w-4 h-4 accent-accent" />
                <span className="min-w-0">
                  <span className="block text-[15px] leading-6 text-frame-primary break-keep wrap-anywhere">{boardName(b)}</span>
                  <span className="block text-[13px] text-frame-muted tabular-nums">{(['todo', 'doing'] as const).map((l) => `${laneName(l)} ${b.counts[l]}`).join(' · ')}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <p role="status" className={joined.length ? 'rounded-md bg-frame-raised px-3.5 py-2.5 text-sm text-frame-primary break-keep wrap-anywhere' : 'sr-only'}>
        {joined.length > 0 && L.joins(joined.map((a) => shortAgent(a, workspace)).join(', '))}
      </p>
      {boards && boards.length > 0 && (
        <label className="flex flex-col gap-1.5 text-sm text-frame-secondary">
          {L.note}
          <input value={note} onChange={(e) => onNote(e.target.value)} className={field} />
        </label>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-400 whitespace-pre-line wrap-anywhere">
          {err}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnLine}>
          {L.cancel}
        </button>
        <button type="button" disabled={busy || target === null} onClick={onSend} className={btnMain}>
          {busy ? t().kanban.panel.busy : L.send}
        </button>
      </div>
    </Dialog>
  );
}
