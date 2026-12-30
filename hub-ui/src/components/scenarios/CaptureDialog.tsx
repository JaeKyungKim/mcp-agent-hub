// The window of a capture. Nothing has left the page when it opens: it shows the picture and everything that goes along, first of all the texts
// that were typed. One press downloads the picture and keeps it at the hub; then the number is here to copy for an agent.
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { lang } from '../../i18n/state';
import { btnLine, btnMain, btnQuiet } from '../kanban/kanbanStyle';
import { serverMessage } from '../kanban/kanbanView';
import { fileNameOf, fits, jsonOf, requestOf, typedTexts, type Moment } from './capture';
import { appStatus, gameStatus, type AppState, type GameState, type ScenarioDoc, type StatusLine } from './engine';
import { sendCapture } from './scenarioData';
import { hasInput, placeName } from './scenarioView';
import type { CaptureReply } from './wire';

export type Stage =
  | { at: 'ask' }
  | { at: 'saving' }
  | { at: 'saved'; reply: CaptureReply }
  /** a sample: there is nothing at the hub to add a capture to */
  | { at: 'downloaded'; fileName: string }
  | { at: 'failed'; why: string; tooLarge: boolean };

export interface CaptureViewProps {
  doc: ScenarioDoc;
  moment: Moment;
  /** null = a sample */
  version: number | null;
  stage: Stage;
  copied: boolean | null;
  onSave: (withPicture: boolean) => void;
  /** the element that holds the number */
  onCopy: (number: HTMLElement) => void;
  onClose: () => void;
}

export function CaptureView({ doc, moment, version, stage, copied, onSave, onCopy, onClose }: CaptureViewProps) {
  const L = t().scenarios.capture;
  const done = stage.at === 'saved' || stage.at === 'downloaded';
  const number = useRef<HTMLParagraphElement>(null);
  return (
    <>
      <h2 className="text-lg font-bold text-frame-strong">{L.title}</h2>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {moment.picture ? (
          <img src={moment.picture} alt={L.alt(placeName(doc, moment.place))} className="w-full max-h-[40vh] object-contain object-top rounded border border-frame-line bg-frame-base" />
        ) : (
          <p className="rounded border border-frame-line bg-frame-base p-4 text-sm leading-[22px] text-frame-secondary break-keep">{L.noPicture}</p>
        )}
        {!done && <Contents doc={doc} moment={moment} version={version} />}
        {stage.at === 'saved' && (
          <div className="flex flex-col items-start gap-3 text-[15px] leading-6 text-frame-secondary break-keep">
            <p>{L.saved}</p>
            <p ref={number} className="font-mono text-base font-bold text-frame-strong select-all wrap-anywhere">
              {stage.reply.fileId}
            </p>
            <button type="button" autoFocus onClick={() => number.current && onCopy(number.current)} className={btnMain}>
              {L.copy}
            </button>
            <p className="text-sm text-frame-muted wrap-anywhere">{stage.reply.fileName}</p>
          </div>
        )}
        {stage.at === 'downloaded' && <p className="text-[15px] leading-6 text-frame-secondary break-keep wrap-anywhere">{L.downloaded(stage.fileName)}</p>}
      </div>
      <p role="status" className={`text-sm break-keep ${stage.at === 'failed' ? 'text-red-400' : 'text-frame-secondary'}`}>
        {stage.at === 'saving' ? L.saving : stage.at === 'failed' ? stage.why : copied === null ? '' : copied ? L.copied : L.copyFail}
      </p>
      {!done && <p className="text-sm leading-[22px] text-frame-muted break-keep">{version === null ? L.sample : L.where}</p>}
      {/* always in sight, however much is above */}
      <div className="sticky bottom-0 -mx-5 -mb-5 px-5 py-3 flex flex-wrap justify-end gap-2 border-t border-frame-line bg-frame-surface">
        <button type="button" onClick={onClose} className={done ? btnLine : btnQuiet}>
          {done || stage.at === 'failed' ? L.close : L.cancel}
        </button>
        {stage.at === 'failed' && stage.tooLarge && moment.picture && (
          <button type="button" onClick={() => onSave(false)} className={btnMain}>
            {L.withoutPicture}
          </button>
        )}
        {!done && !(stage.at === 'failed' && stage.tooLarge) && (
          <button type="button" data-first="" disabled={stage.at === 'saving'} onClick={() => onSave(true)} className={btnMain}>
            {stage.at === 'failed' ? L.again : version === null ? L.download : L.save}
          </button>
        )}
      </div>
    </>
  );
}

/** Everything that goes along with the picture */
function Contents({ doc, moment, version }: Pick<CaptureViewProps, 'doc' | 'moment' | 'version'>) {
  const L = t().scenarios.capture;
  const values: StatusLine[] = doc.kind === 'game' ? gameStatus(doc, moment.state as GameState, lang()) : appStatus(doc, moment.state as AppState, lang());
  const typed = doc.kind === 'app' ? typedTexts(doc, moment.state as AppState) : [];
  return (
    <div className="min-w-0 flex flex-col gap-3 text-sm">
      <section>
        <h3 className="text-[13px] leading-5 font-semibold text-frame-muted">{L.contents}</h3>
        <dl className="mt-1 divide-y divide-frame-raised">
          {[{ key: ':place', name: doc.kind === 'game' ? L.scene : L.screen, value: `${placeName(doc, moment.place)}${version === null ? '' : ` · ${t().scenarios.version(version)}`}` }, ...values, { key: ':log', name: L.log, value: L.lines(moment.state.log.length) }].map((v) => (
            <div key={v.key} className="flex justify-between gap-4 py-1">
              <dt className="flex-none max-w-1/2 text-frame-muted wrap-anywhere">{v.name}</dt>
              <dd className="min-w-0 text-right font-semibold text-frame-strong tabular-nums wrap-anywhere line-clamp-3">{v.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {doc.kind === 'app' && hasInput(doc) && (
        <section className={typed.length ? 'rounded border border-notice-line bg-notice-bg p-3 text-notice-text' : 'text-frame-muted'}>
          {typed.length > 0 ? (
            <>
              <h3 className="font-semibold">{L.typed}</h3>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {typed.map((x) => (
                  <li key={x.text} className="wrap-anywhere whitespace-pre-wrap">
                    {x.hint} — {x.text}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            L.nothingTyped
          )}
        </section>
      )}
      <details>
        <summary className="cursor-pointer text-frame-secondary hover:text-frame-strong">{L.exactly}</summary>
        <pre tabIndex={0} className="mt-1.5 max-h-48 overflow-auto rounded border border-frame-line bg-frame-base p-2 font-mono text-xs leading-4 text-frame-secondary whitespace-pre-wrap wrap-anywhere">
          {JSON.stringify(moment.state, null, 1)}
        </pre>
      </details>
    </div>
  );
}

/** Copies the words of an element. Where the page may not write to the clipboard by itself (plain HTTP), they are selected and copied as by hand
 *  — and stay selected, so that a person can do it. */
async function copyFrom(el: HTMLElement): Promise<boolean> {
  try {
    if (window.isSecureContext) {
      await navigator.clipboard.writeText(el.textContent ?? '');
      return true;
    }
  } catch {
    // refused — the other way
  }
  const all = document.createRange();
  all.selectNodeContents(el);
  const chosen = window.getSelection();
  chosen?.removeAllRanges();
  chosen?.addRange(all);
  return document.execCommand('copy');
}

function download(fileName: string, moment: Moment, json: string): void {
  const a = document.createElement('a');
  const url = moment.picture ?? URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.href = url;
  a.download = fileName;
  a.click();
  if (!moment.picture) setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function CaptureDialog({ doc, moment, name, version, workspace, onClose }: Pick<CaptureViewProps, 'doc' | 'moment' | 'version' | 'onClose'> & { name: string; workspace: string | null }) {
  const box = useRef<HTMLDialogElement>(null);
  const [stage, setStage] = useState<Stage>({ at: 'ask' });
  const [copied, setCopied] = useState<boolean | null>(null);
  // the page's own window: the rest cannot be reached meanwhile, Escape closes it, and the focus goes back to where it was
  useEffect(() => {
    const el = box.current;
    const before = document.activeElement;
    if (el && !el.open) el.showModal();
    el?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
    // the browser went to the first thing that takes the focus; on a small phone that is below the picture
    if (el) el.scrollTop = 0;
    return () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  const fetched = useRef(false);
  const save = async (withPicture: boolean) => {
    const m = withPicture ? moment : { ...moment, picture: null };
    const fileName = fileNameOf(name, version, m);
    // once — also when the hub has to be asked a second time
    if (!fetched.current) download(fileNameOf(name, version, moment), moment, jsonOf(name, version, moment));
    fetched.current = true;
    if (version === null || workspace === null) return setStage({ at: 'downloaded', fileName });
    const L = t().scenarios.capture;
    const request = requestOf(m, version);
    if (!fits(request)) return setStage({ at: 'failed', why: L.tooLarge, tooLarge: true });
    setStage({ at: 'saving' });
    try {
      setStage({ at: 'saved', reply: await sendCapture(workspace, name, request) });
    } catch (e) {
      const tooLarge = (e as { response?: { status?: number } } | null)?.response?.status === 413;
      setStage({ at: 'failed', why: tooLarge ? L.tooLarge : serverMessage(e, L.failed), tooLarge });
    }
  };
  return (
    <dialog
      ref={box}
      aria-label={t().scenarios.capture.title}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto w-[min(46rem,calc(100vw-1.5rem))] max-h-[90dvh] overflow-y-auto rounded-lg border border-frame-line bg-frame-surface text-frame-primary backdrop:bg-black/60"
    >
      <div className="p-5 flex flex-col gap-4">
        <CaptureView doc={doc} moment={moment} version={version} stage={stage} copied={copied} onSave={(p) => void save(p)} onCopy={(el) => void copyFrom(el).then(setCopied)} onClose={onClose} />
      </div>
    </dialog>
  );
}
