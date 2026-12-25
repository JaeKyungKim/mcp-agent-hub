// Images on a kanban card, drawn: small ones on a tile and in the card panel, and the large view — a see-through dark cover with the
// image in the middle, and previous · next when there are several. TileThumbs and PanelImages are pure (tests draw them); which image
// is open is kept by the board (KanbanPage.tsx LoadedBoard).
import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { Glyph } from './kanbanIcons';
import { btnLine, btnQuiet } from './kanbanStyle';
import { imageUrl, stepImage, thumbUrl, thumbsOf, type CardImage, type CardImageRef } from './kanbanView';

/** Opens the large view of a card's images at one of them */
export type OpenImages = (card: { id: number; images: readonly CardImageRef[] }, at: number) => void;

const thumb = `relative block overflow-hidden rounded border border-control-line bg-frame-base hover:border-frame-muted ${FRAME_FOCUS}`;

/** The first images of a card, under its title on the board */
export function TileThumbs({ id, no, images, onOpen }: { id: number; no: string; images: readonly CardImageRef[]; onOpen: OpenImages }) {
  const L = t().kanban.images;
  const { shown, more } = thumbsOf(images);
  return (
    <span className="grid grid-cols-3 gap-2 px-4 pb-3">
      {shown.map((img, i) => (
        <button key={img.id} type="button" data-thumb={img.id} aria-label={L.open(no, i + 1, img.caption)} onClick={() => onOpen({ id, images }, i)} className={`${thumb} w-full h-16`}>
          <img src={thumbUrl(img.id)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
          {more > 0 && i === shown.length - 1 && <span className="absolute inset-0 grid place-items-center bg-black/60 text-[15px] font-semibold text-white tabular-nums">+{more}</span>}
        </button>
      ))}
    </span>
  );
}

/** Every image of the card in its panel; a person adds images and takes them off here. */
export function PanelImages({
  id,
  no,
  images,
  onOpen,
  edit,
}: {
  id: number;
  no: string;
  images: readonly CardImage[];
  onOpen: OpenImages;
  /** absent = read only (an archived board) */
  edit?: { busy: string | null; removing: string | null; onPick: () => void; onRemoving: (id: string | null) => void; onRemove: (id: string) => void };
}) {
  const L = t().kanban.images;
  if (!images.length && !edit) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] text-frame-muted">{images.length ? L.count(images.length) : L.title}</span>
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {images.map((img, i) => (
            <li key={img.id} className="relative">
              <button type="button" data-thumb={img.id} aria-label={L.open(no, i + 1, img.caption)} onClick={() => onOpen({ id, images }, i)} className={`${thumb} w-full h-24`}>
                <img src={thumbUrl(img.id)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
              </button>
              {img.caption && <span className="block mt-1 text-[13px] leading-[18px] text-frame-secondary line-clamp-2 wrap-anywhere">{img.caption}</span>}
              {edit && edit.removing !== img.id && (
                <button type="button" disabled={!!edit.busy} aria-label={L.remove(i + 1)} title={L.remove(i + 1)} onClick={() => edit.onRemoving(img.id)} className={`absolute top-1 right-1 grid place-items-center w-7 h-7 rounded bg-black/70 text-white hover:bg-black ${FRAME_FOCUS}`}>
                  <Glyph name="close" className="w-3.5 h-3.5" />
                </button>
              )}
              {edit && edit.removing === img.id && (
                <span className="absolute inset-x-0 top-0 h-24 rounded bg-black/85 flex flex-col items-center justify-center gap-1.5 text-[13px] text-white">
                  {L.removeAsk}
                  <span className="flex gap-1.5">
                    <button type="button" disabled={!!edit.busy} onClick={() => edit.onRemove(img.id)} className={`min-h-8 px-2.5 rounded bg-white font-semibold text-black ${FRAME_FOCUS}`}>
                      {L.removeDo}
                    </button>
                    <button type="button" onClick={() => edit.onRemoving(null)} className={`min-h-8 px-2.5 rounded border border-white/60 ${FRAME_FOCUS}`}>
                      {t().kanban.panel.cancel}
                    </button>
                  </span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" disabled={!!edit.busy} onClick={edit.onPick} className={btnLine}>
            <Glyph name="plus" />
            {edit.busy ?? L.add}
          </button>
          <span className="flex-1 min-w-[12rem] text-[13px] leading-5 text-frame-muted">{L.addHint}</span>
        </div>
      )}
    </div>
  );
}

const FAR = 48;

/** The large view. Arrow keys and a swipe move between images, Escape or a click beside the image closes it. */
export function Lightbox({ no, images, start, onClose }: { no: string; images: readonly (CardImageRef & Partial<CardImage>)[]; start: number; onClose: () => void }) {
  const L = t().kanban.images;
  const [i, setI] = useState(start);
  const [state, setState] = useState<{ id: string; is: 'ready' | 'failed' } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef<number | null>(null);
  const many = images.length > 1;
  const img = images[Math.min(i, images.length - 1)];
  const go = (d: 1 | -1) => setI((n) => stepImage(n, images.length, d));
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  // the next one is asked for while this one is looked at
  useEffect(() => {
    if (!many) return;
    new Image().src = imageUrl(images[stepImage(i, images.length, 1)].id);
  }, [i, images, many]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (many && e.key === 'ArrowRight') go(1);
    else if (many && e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Tab') {
      // the keyboard stays inside while the view is open
      const stops = [...(box.current?.querySelectorAll<HTMLElement>('a, button') ?? [])];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onTouchEnd = (e: TouchEvent) => {
    const dx = touched.current === null ? 0 : e.changedTouches[0].clientX - touched.current;
    touched.current = null;
    if (many && Math.abs(dx) > FAR) go(dx < 0 ? 1 : -1);
  };
  const beside = (e: { target: EventTarget; currentTarget: EventTarget }) => {
    if (e.target === e.currentTarget) onClose();
  };
  const arrow = `absolute top-1/2 -translate-y-1/2 z-10 grid place-items-center w-12 h-12 rounded-full border border-white/30 bg-black/60 text-white hover:bg-black/85 ${FRAME_FOCUS}`;
  if (!img) return null;
  const is = state?.id === img.id ? state.is : null;
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={L.dialog(no)} tabIndex={-1} onKeyDown={onKey} className="fixed inset-0 z-50 flex flex-col bg-black/75 text-white outline-none">
      <div className="flex-none flex items-center gap-3 min-h-14 pl-4 md:pl-6 pr-2 bg-black/75">
        <span className="font-semibold tabular-nums">{no}</span>
        {many && (
          <span role="status" className="text-sm text-white/80 tabular-nums">
            {L.of(i + 1, images.length)}
          </span>
        )}
        <a href={imageUrl(img.id)} target="_blank" rel="noreferrer" className={`ml-auto ${btnQuiet} text-white/90! hover:bg-white/15!`}>
          <Glyph name="out" />
          <span className="max-md:sr-only">{L.original}</span>
        </a>
        <button type="button" onClick={onClose} aria-label={L.close} className={`${btnQuiet} w-11 text-white/90! hover:bg-white/15!`}>
          <Glyph name="close" />
        </button>
      </div>
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center px-3 md:px-20 py-3"
        onClick={beside}
        onTouchStart={(e) => {
          touched.current = e.touches.length === 1 ? e.touches[0].clientX : null;
        }}
        onTouchEnd={onTouchEnd}
      >
        {is === 'failed' ? (
          <p className="text-[15px]">{L.loadFail}</p>
        ) : (
          <img
            key={img.id}
            src={imageUrl(img.id)}
            width={img.width}
            height={img.height}
            alt={img.caption ?? L.open(no, i + 1, null)}
            onLoad={() => setState({ id: img.id, is: 'ready' })}
            onError={() => setState({ id: img.id, is: 'failed' })}
            className="w-auto h-auto max-w-full max-h-full object-contain rounded-md bg-frame-base shadow-[0_12px_48px_rgb(0_0_0/0.6)]"
          />
        )}
        {many && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label={L.prev} className={`${arrow} left-2 md:left-5`}>
              <Glyph name="back" className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={L.next} className={`${arrow} right-2 md:right-5`}>
              <Glyph name="back" className="w-5 h-5 rotate-180" />
            </button>
          </>
        )}
      </div>
      <p className="flex-none min-h-14 px-4 md:px-6 py-3 bg-black/75 text-center text-[15px] leading-6 wrap-anywhere">
        {img.caption}
        {img.by && img.at && <span className="block text-[13px] leading-5 text-white/70">{L.by(img.by === 'user' ? t().kanban.panel.userMaker : img.by, fmtDateTime(img.at))}</span>}
      </p>
    </div>
  );
}
