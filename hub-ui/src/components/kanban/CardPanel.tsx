// Kanban tab — the panel of one card: what the card says, and under it — always in view — what a person can do with it. Approve is
// one click; reject, drop and reopen open one text box each (what was typed for one is never sent with another). A card its agent
// proposes to drop is dropped with one click (the reason is on the card) or kept with a comment. The server decides (src/kanban/rules.ts) and its refusal is shown. There is no undo: a reject has already told the agent, and a closed card is
// reopened with a reason. The board line takes the card to another board (MoveDialog.tsx); a card that is on another board than the one on
// the screen says so. CardPanelView is pure (tests draw it).
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import axios from 'axios';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { AskTag } from './AskTag';
import { PanelImages, type OpenImages } from './CardImages';
import { filesIn, uploadImages } from './cardUpload';
import { Glyph } from './kanbanIcons';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { API, btnDecide, btnLine, btnQuiet, field, personTag, tag } from './kanbanStyle';
import {
  IMAGE_TYPES,
  NO_NOTES,
  actionsFor,
  boardElsewhere,
  boardName,
  cardNo,
  eventKey,
  hashForBoard,
  isPersonTag,
  isProposal,
  laneName,
  noteOf,
  pickImages,
  serverMessage,
  splitTitle,
  summaryIsDropReason,
  transferText,
  type CardDetail,
  type CardView,
  type NoteAction,
  type Notes,
  type PersonAction,
} from './kanbanView';

/** Reads the card, draws it (CardPanelView) and sends a person's move. */
export function CardPanel({
  workspace,
  board,
  id,
  boardAt,
  readOnly: onReadOnly,
  waiting,
  onNext,
  onClose,
  onDone,
  onImages,
  onMove,
  notice = null,
}: {
  workspace: string;
  /** the board on the screen — the card may be on another one */
  board: number;
  id: number;
  boardAt: string;
  /** the board on the screen is archived */
  readOnly: boolean;
  /** other cards of the board waiting for a person */
  waiting: number;
  onNext: () => void;
  onClose: () => void;
  onDone: () => void;
  onImages: OpenImages;
  /** a person takes the card to another board */
  onMove: (card: CardView) => void;
  /** what went wrong before the panel opened (an image of a new card that could not be added) */
  notice?: string | null;
}) {
  const L = t().kanban.panel;
  const base = `${API}/workspaces/${encodeURIComponent(workspace)}/kanban/cards/${id}`;
  const panel = useRef<HTMLElement>(null);
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Notes>(NO_NOTES);
  const [form, setForm] = useState<NoteAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(notice ? { ok: false, text: notice } : null);
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  // its own board says whether it can change
  const readOnly = detail?.board ? detail.board.archived : onReadOnly;

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    let alive = true;
    axios
      .get<CardDetail>(base)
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
  }, [base, boardAt, L.loadFail]);

  const act = async (action: PersonAction) => {
    setBusy(true);
    setMsg(null);
    try {
      const note = noteOf(action, notes);
      const body = note ? { note } : {};
      const r =
        action === 'approve' || action === 'reject' || action === 'drop'
          ? await axios.post<{ card: CardView }>(`${base}/decide`, { verdict: action, ...body })
          : await axios.post<{ card: CardView }>(`${base}/${action}`, body);
      // the reply has the card but not its history — that comes when the board is read again
      setDetail((d) => (d ? { ...d, card: r.data.card } : d));
      setNotes(NO_NOTES);
      setForm(null);
      // the button that was pressed is gone — without this the keyboard would leave the panel
      panel.current?.focus({ preventScroll: true });
      const kept = action === 'reject' && !!detail && isProposal(detail.card);
      setMsg({ ok: true, text: L.sent(t().kanban.event[kept ? 'keep' : action], cardNo(id), laneName(r.data.card.lane)) });
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: serverMessage(e, L.sendFail) });
    } finally {
      setBusy(false);
    }
  };
  const open = (f: NoteAction | null) => {
    setMsg(null);
    setForm(f);
    if (f === null) panel.current?.focus({ preventScroll: true });
  };
  const addImages = async (files: File[]) => {
    if (!files.length || sending || !detail) return;
    const { take, refused } = pickImages(files, detail.card.images.length);
    setMsg(null);
    let failed: string[] = [];
    if (take.length) {
      setSending(t().kanban.images.uploading(1, take.length));
      const r = await uploadImages(workspace, id, take, (n) => setSending(t().kanban.images.uploading(n, take.length)));
      setSending(null);
      failed = r.failed;
      const card = r.card;
      if (card) {
        setDetail((d) => (d ? { ...d, card } : d));
        onDone();
      }
    }
    if (refused.length || failed.length) setMsg({ ok: false, text: [...refused, ...failed].join('\n') });
  };
  const removeImage = async (image: string) => {
    setMsg(null);
    setSending(t().kanban.panel.busy);
    try {
      const r = await axios.delete<{ card: CardView }>(`${base}/images/${encodeURIComponent(image)}`);
      setDetail((d) => (d ? { ...d, card: r.data.card } : d));
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: serverMessage(e, L.sendFail) });
    } finally {
      setSending(null);
      setRemoving(null);
    }
  };
  // a copied screen pasted anywhere on the panel (text pasted in a box is left alone)
  const onPaste = (e: ClipboardEvent) => {
    const files = readOnly ? [] : filesIn(e.clipboardData, e.target);
    if (!files.length) return;
    e.preventDefault();
    void addImages(files);
  };
  // Escape closes the text box first, then the panel (not while a Korean syllable is being put together)
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.stopPropagation();
    if (form) open(null);
    else onClose();
  };
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={L.label}
      onKeyDown={onKey}
      onPaste={onPaste}
      className="fixed inset-0 z-40 flex flex-col bg-frame-surface outline-none md:absolute md:left-auto md:w-[30rem] md:border-l md:border-frame-line md:shadow-[-24px_0_48px_rgb(0_0_0/0.45)] min-[85rem]:static min-[85rem]:flex-none min-[85rem]:shadow-none"
    >
      <CardPanelView
        detail={detail}
        error={loadError}
        notes={notes}
        onNote={(action, text) => setNotes((n) => ({ ...n, [action]: text }))}
        form={form}
        onForm={open}
        busy={busy}
        msg={msg}
        onAct={(a) => void act(a)}
        onClose={onClose}
        waiting={waiting}
        onNext={onNext}
        readOnly={readOnly}
        onScreen={board}
        onMove={readOnly || !detail ? undefined : () => onMove(detail.card)}
        onImages={onImages}
        imageEdit={readOnly ? undefined : { busy: sending, removing, onPick: () => picker.current?.click(), onRemoving: setRemoving, onRemove: (image) => void removeImage(image) }}
      />
      <input
        ref={picker}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ''; // the same file can be picked again
          void addImages(files);
        }}
      />
    </aside>
  );
}

interface PanelProps {
  detail: CardDetail | null;
  error: string | null;
  notes: Notes;
  onNote: (action: NoteAction, text: string) => void;
  /** the open text box */
  form: NoteAction | null;
  onForm: (form: NoteAction | null) => void;
  busy: boolean;
  msg: { ok: boolean; text: string } | null;
  onAct: (a: PersonAction) => void;
  onClose: () => void;
  waiting: number;
  onNext: () => void;
  /** a card of an archived board — no buttons */
  readOnly?: boolean;
  /** the board on the screen */
  onScreen?: number;
  /** absent = the card stays on its board */
  onMove?: () => void;
  onImages: OpenImages;
  imageEdit?: Parameters<typeof PanelImages>[0]['edit'];
}

/** The panel body — pure but for the "write something first" mark (tests render it with a card the server would send). */
export function CardPanelView(p: PanelProps) {
  const L = t().kanban.panel;
  const c = p.detail?.card;
  return (
    <>
      <div className="flex-none flex items-center gap-2.5 min-h-[60px] pl-5 pr-2 py-2">
        {c && (
          <>
            <span className="font-semibold text-frame-secondary tabular-nums">{cardNo(c.id)}</span>
            <span className={c.lane === 'review' ? personTag : tag}>{laneName(c.lane)}</span>
            <AskTag card={c} />
            {c.stalled && <span className={personTag}>{t().kanban.card.stalled}</span>}
          </>
        )}
        <button type="button" onClick={p.onClose} aria-label={L.close} className={`${btnQuiet} ml-auto w-11`}>
          <Glyph name="close" />
        </button>
      </div>
      {!p.detail ? (
        <p className="px-5 py-2 text-sm text-frame-muted">{p.error ?? t().kanban.page.loading}</p>
      ) : (
        <>
          <Elsewhere detail={p.detail} onScreen={p.onScreen} />
          <CardBody detail={p.detail} onImages={p.onImages} imageEdit={p.imageEdit} onMove={p.onMove} />
          <Decision {...p} card={p.detail.card} />
        </>
      )}
    </>
  );
}

/** The card is on another board than the one on the screen — it was just moved, or the address is an old one. */
function Elsewhere({ detail, onScreen }: { detail: CardDetail; onScreen?: number }) {
  const M = t().kanban.move;
  const b = onScreen === undefined ? null : boardElsewhere(detail, onScreen);
  if (!b) return null;
  return (
    <p role="status" className="flex-none mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-control-line bg-frame-raised px-3.5 py-2 text-sm text-frame-primary">
      <span className="flex-1 min-w-[12rem] break-keep wrap-anywhere">{M.away(boardName(b))}</span>
      <a href={hashForBoard(b.workspace, b.id, detail.card.id)} className={`font-semibold text-frame-strong underline underline-offset-4 ${FRAME_FOCUS}`}>
        {M.goCard}
      </a>
    </p>
  );
}

function CardBody({ detail, onImages, imageEdit, onMove }: { detail: CardDetail } & Pick<PanelProps, 'onImages' | 'imageEdit' | 'onMove'>) {
  const L = t().kanban.panel;
  const E = t().kanban.event as Record<string, string>;
  const c = detail.card;
  const { tags, text } = splitTitle(c.title);
  const proposal = isProposal(c);
  // the reason of a drop proposal reads as one while a person decides and once dropped — a card that was kept has it in its history
  const dropWhy = summaryIsDropReason(detail.events);
  const summary: [string, string | null] = [dropWhy ? L.dropWhy : L.summary, dropWhy && !proposal && c.lane !== 'dropped' ? null : c.summary];
  // a proposal opens with its reason — that is what a person decides on
  const first = proposal ? [summary] : [];
  const rows: [string, string | null][] = [
    [L.maker, c.origin === 'user' ? L.userMaker : L.agentMaker(c.createdBy)],
    [proposal ? L.proposer : L.holder, c.holder ?? L.nobody],
    [L.why, c.why],
    [L.body, c.body],
    ...(proposal ? [] : [summary]),
  ];
  const line = ([name, value]: [string, string | null]) =>
    value && (
      <div key={name} className="contents">
        <dt className="text-frame-muted">{name}</dt>
        <dd className="text-frame-primary whitespace-pre-wrap break-keep wrap-anywhere">{value}</dd>
      </div>
    );
  const label = 'text-[13px] text-frame-muted';
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-6 flex flex-col gap-4 text-sm leading-[22px]">
      <div>
        <h2 className="text-xl leading-snug font-bold text-frame-strong break-keep wrap-anywhere">{text}</h2>
        {tags.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((x) => (
              <span key={x} className={isPersonTag(x) ? personTag : tag}>
                {x}
              </span>
            ))}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 pt-4 border-t border-frame-raised">
        {first.map(line)}
        {detail.board && (
          <div className="contents">
            <dt className="self-center text-frame-muted">{t().kanban.move.board}</dt>
            <dd className="flex items-center gap-3">
              <span className="flex-1 min-w-0 text-frame-primary break-keep wrap-anywhere">{boardName(detail.board)}</span>
              {onMove && (
                <button type="button" onClick={onMove} data-move={c.id} className={`${btnLine} -my-1`}>
                  {t().kanban.move.open}
                </button>
              )}
            </dd>
          </div>
        )}
        {rows.map(line)}
      </dl>
      <PanelImages id={c.id} no={cardNo(c.id)} images={c.images} onOpen={onImages} edit={imageEdit} />
      {c.evidence.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className={label}>{L.evidence}</span>
          <span className="flex flex-wrap gap-1.5">
            {c.evidence.map((x) => (
              <span key={x} className="px-2 py-px rounded bg-frame-raised text-[13px] text-frame-primary">
                {x}
              </span>
            ))}
          </span>
        </div>
      )}
      {c.links.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className={label}>{L.links}</span>
          <ul className="list-disc pl-4 text-frame-primary">
            {c.links.map((x) => (
              <li key={x} className="wrap-anywhere">
                {x}
              </li>
            ))}
          </ul>
        </div>
      )}
      {c.checklist.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className={label}>{L.checklist(c.checklistDone, c.checklistTotal)}</span>
          <ul className="flex flex-col gap-1">
            {c.checklist.map((x, i) => (
              <li key={i} className={x.done ? 'text-frame-muted' : 'text-frame-primary'}>
                {x.done ? '☑' : '☐'} {x.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-1.5 pt-4 border-t border-frame-raised">
        <span className={label}>{L.history}</span>
        <ol className="flex flex-col gap-0.5 text-[13px] text-frame-secondary">
          {detail.events.map((e, i) => (
            <li key={i}>
              <span className="tabular-nums text-frame-muted">{fmtDateTime(e.at)}</span> {E[eventKey(detail.events, i)] ?? e.action} · {e.actor === 'user' ? L.userMaker : e.actor}
              {transferText(e) && <span className="block pl-3">{transferText(e)}</span>}
              {e.note && <span className="block pl-3 text-frame-muted whitespace-pre-wrap">{e.note}</span>}
            </li>
          ))}
        </ol>
        {detail.eventsTruncated && <span className={label}>{L.historyCut}</span>}
      </div>
    </div>
  );
}

/** What a person can do with the card, under the body and always in view — or the text box of the move they chose. */
function Decision({ card: c, notes, onNote, form, onForm, busy, msg, onAct, waiting, onNext, readOnly }: PanelProps & { card: CardView }) {
  const L = t().kanban.panel;
  const a = actionsFor(c);
  const note = 'text-[13px] leading-5 text-frame-muted';
  const buttons = 'mt-2.5 flex flex-wrap gap-2';
  const drop = (
    <button type="button" disabled={busy} onClick={() => onForm('drop')} className={btnQuiet}>
      {L.drop}
    </button>
  );
  if (readOnly) return <p className="flex-none px-5 py-4 bg-frame-base border-t border-frame-line text-sm text-notice-text">{L.readOnly}</p>;
  return (
    <div className={`flex-none px-5 pt-3.5 pb-4 bg-frame-base border-t ${a.decide || a.proposal || a.unstall ? 'border-notice-line' : 'border-frame-line'}`}>
      {msg && (
        <div role="status" className="mb-3 flex items-center gap-3">
          <p className={`flex-1 text-[15px] font-semibold whitespace-pre-line wrap-anywhere ${msg.ok ? 'text-frame-strong' : 'text-red-400'}`}>{msg.text}</p>
          {msg.ok && waiting > 0 && c.lane !== 'review' && (
            <button type="button" onClick={onNext} className={btnDecide}>
              {L.next(waiting)}
            </button>
          )}
        </div>
      )}
      {form ? (
        <NoteForm key={form} action={form} keepIn={form === 'reject' && c.dropFrom ? laneName(c.dropFrom) : undefined} text={notes[form]} onText={(s) => onNote(form, s)} busy={busy} onSend={() => onAct(form)} onCancel={() => onForm(null)} />
      ) : a.proposal ? (
        <>
          <h3 className="text-[15px] font-semibold text-frame-strong">{L.askDrop}</h3>
          <div className={buttons}>
            <button type="button" disabled={busy} onClick={() => onAct('drop')} className={`${btnDecide} flex-1`}>
              {L.drop}
            </button>
            <button type="button" disabled={busy} onClick={() => onForm('reject')} className={`${btnLine} flex-1`}>
              {L.keep}
            </button>
          </div>
          <p className={`mt-2.5 ${note}`}>{L.dropNote}</p>
        </>
      ) : a.decide ? (
        <>
          <h3 className="text-[15px] font-semibold text-frame-strong">{L.ask}</h3>
          <div className={buttons}>
            <button type="button" disabled={busy} onClick={() => onAct('approve')} className={`${btnDecide} flex-1`}>
              {L.approve}
            </button>
            <button type="button" disabled={busy} onClick={() => onForm('reject')} className={btnLine}>
              {L.reject}
            </button>
            {drop}
          </div>
          <p className={`mt-2.5 ${note}`}>{L.approveNote}</p>
        </>
      ) : a.reopen ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => onForm('reopen')} className={`${btnLine} flex-1`}>
            {L.reopen(laneName(a.reopen))}
          </button>
          {a.drop && drop}
        </div>
      ) : a.unstall ? (
        <>
          <p className="text-sm text-notice-text">{L.stalledLine(c.silentHours ?? 0)}</p>
          <div className={buttons}>
            <button type="button" disabled={busy} onClick={() => onAct('unstall')} className={`${btnLine} flex-1`}>
              {L.unstall}
            </button>
            {drop}
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3">
          <p className={`flex-1 ${note}`}>{c.lane === 'todo' ? L.unclaimed : L.working}</p>
          {drop}
        </div>
      )}
    </div>
  );
}

/** One text box — the button is always on, and says what is missing when nothing was written */
function NoteForm({
  action,
  keepIn,
  text,
  onText,
  busy,
  onSend,
  onCancel,
}: {
  action: NoteAction;
  /** keeping a card its agent proposed to drop (sent as a reject) — the lane it goes back to */
  keepIn?: string;
  text: string;
  onText: (s: string) => void;
  busy: boolean;
  onSend: () => void;
  onCancel: () => void;
}) {
  const L = t().kanban.panel;
  const F = keepIn ? { ...L.form.keep, note: L.form.keep.note(keepIn) } : L.form[action];
  const box = useRef<HTMLTextAreaElement>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    box.current?.focus();
  }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) return onSend();
    setMissing(true);
    box.current?.focus();
  };
  return (
    <form noValidate data-form={action} onSubmit={send}>
      <label className="flex flex-col gap-2 text-[15px] font-semibold text-frame-strong">
        {F.label}
        <textarea
          ref={box}
          rows={3}
          value={text}
          placeholder={F.hint}
          aria-invalid={missing}
          onChange={(e) => {
            setMissing(false);
            onText(e.target.value);
          }}
          className={`${field} font-normal resize-y`}
        />
      </label>
      {missing && (
        <p role="alert" className="mt-1.5 text-sm text-yellow-300">
          {F.missing}
        </p>
      )}
      <div className="mt-2.5 flex gap-2">
        <button type="submit" disabled={busy} className={`${action === 'drop' ? btnLine : btnDecide} flex-1`}>
          {busy ? L.busy : F.send}
        </button>
        <button type="button" onClick={onCancel} className={btnQuiet}>
          {L.cancel}
        </button>
      </div>
      <p className="mt-2.5 text-[13px] leading-5 text-frame-muted">{F.note}</p>
    </form>
  );
}
