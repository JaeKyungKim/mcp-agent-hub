// The drawings a game uses: picture, name, how it is written and where it came from. What nobody has drawn yet stands here too, as the box with
// its name that the game shows in its place.
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { useWidth } from '../../hooks/useWidth';
import type { LookObject } from './engine';
import type { Frame, Looks } from './looks';
import { objectLines } from './scenarioView';

/** Points across a picture of the list */
const PICTURE = 72;
/** From this width on, how the chosen one is written stands beside the list — else right under it, among the others */
const BESIDE = 900;
/** What has just opened under a picture is brought into sight */
const intoSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

/** One frame, each of its points enlarged to a whole number of points so that all are the same size */
function Drawn({ frame, size }: { frame: Frame; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = frame.width;
    c.height = frame.height;
    c.getContext('2d')?.drawImage(frame, 0, 0);
  }, [frame]);
  const k = Math.max(1, Math.floor(size / Math.max(frame.width, frame.height)));
  const fits = Math.min(size / frame.width, size / frame.height, k);
  return <canvas ref={ref} aria-hidden="true" style={{ width: frame.width * fits, height: frame.height * fits, imageRendering: 'pixelated' }} />;
}

export interface ObjectsProps {
  objects: readonly LookObject[];
  /** the names nobody has drawn yet */
  missing: readonly string[];
  looks: Looks | null;
  /** where one came from — null when it is not known */
  from: (name: string) => string | null;
  /** said once for all of them, and then not on every picture again */
  note?: string;
}

export function ObjectList({ objects, missing, looks, from, note }: ObjectsProps) {
  const L = t().scenarios.objects;
  const all = objectLines(objects, missing, from);
  const [box, width] = useWidth<HTMLElement>(1160);
  const beside = width >= BESIDE;
  // beside the list one is always open, at first one that is written in letters
  const [chosen, setChosen] = useState<string | null>(null);
  const open = chosen ?? (beside ? (objects.find((o) => o.how === 'pixels') ?? objects[0])?.name : undefined);
  const shown = objects.find((o) => o.name === open);
  const written = shown && <Written key={shown.name} object={shown} from={from(shown.name)} looks={looks} />;
  if (!all.length) return <p className="mx-4 md:mx-6 max-w-[72ch] rounded-md border border-frame-line bg-frame-surface p-4 text-[15px] leading-6 text-frame-secondary break-keep">{L.none}</p>;
  return (
    <section ref={box} aria-label={t().scenarios.ways.objects} className="px-4 md:px-6 pb-10">
      {note && <p className="pb-4 text-sm leading-[22px] text-frame-muted break-keep">{note}</p>}
      <div className={`grid gap-4 items-start ${beside ? 'grid-cols-[minmax(0,1fr)_20rem]' : 'grid-cols-[minmax(0,1fr)]'}`}>
        <ul className="grid grid-flow-row-dense gap-2.5 grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))]">
          {all.map((o) => (
            // its own box is not there: the button and what opens under it are both cells of the grid
            <li key={o.name} className="contents">
              <button
                type="button"
                aria-pressed={o.how === null ? undefined : o.name === open}
                disabled={o.how === null}
                onClick={() => setChosen(!beside && o.name === open ? null : o.name)}
                className={`flex flex-col items-center gap-0.5 px-2 pt-3 pb-2.5 rounded-md border bg-frame-surface text-center text-[13px] leading-5 text-frame-muted ${o.name === open ? 'border-accent' : 'border-frame-line enabled:hover:border-frame-muted'} ${FRAME_FOCUS}`}
              >
                <span className="grid place-items-center mb-1.5" style={{ width: PICTURE, height: PICTURE }}>
                  {looks && <Drawn frame={looks.frame(o.name, { still: true, box: { words: o.name, size: 1 } })} size={PICTURE} />}
                </span>
                <b className="text-[15px] leading-5 text-frame-strong break-keep wrap-anywhere">{o.label ?? o.name}</b>
                {o.label && <span className="max-w-full font-mono text-xs leading-4 wrap-anywhere">{o.name}</span>}
                <span className="break-keep">{o.how === null ? L.missing : L.how(o.how, o.frames)}</span>
                {o.from && !note && <span className="max-w-full break-keep wrap-anywhere">{o.from}</span>}
              </button>
              {!beside && o.name === open && (
                <div ref={intoSight} className="col-span-full min-w-0">
                  {written}
                </div>
              )}
            </li>
          ))}
        </ul>
        {beside && <div className="min-w-0 sticky top-4">{written}</div>}
      </div>
    </section>
  );
}

/** How one object is written: all of its frames, and the letters or the cells they come from */
function Written({ object: o, from, looks }: { object: LookObject; from: string | null; looks: Looks | null }) {
  const L = t().scenarios.objects;
  const poses = Object.entries(looks?.get(o.name)?.poses ?? {});
  const name = o.label ?? o.name;
  return (
    <aside aria-label={name} aria-live="polite" className="min-w-0 rounded-md border border-frame-line bg-frame-surface p-4 flex flex-col gap-3 text-sm text-frame-secondary">
      <h3 className="text-base font-bold text-frame-strong break-keep wrap-anywhere">{o.how === 'pixels' ? L.letters(name) : L.cells(name)}</h3>
      {poses.map(([pose, frames]) => (
        <div key={pose}>
          <p className="font-mono text-xs text-frame-muted">{pose}</p>
          <p className="mt-1 flex flex-wrap gap-2">
            {frames.map((f, i) => (
              <Drawn key={i} frame={f} size={48} />
            ))}
          </p>
        </div>
      ))}
      {o.how === 'pixels' ? (
        <>
          <pre className="overflow-x-auto font-mono text-[13px] leading-4 tracking-[0.35em] text-red-300">{(o.poses.idle ?? Object.values(o.poses)[0])[0].join('\n')}</pre>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-xs">
            {Object.entries(o.palette).map(([letter, colour]) => (
              <li key={letter} className="flex items-center gap-1.5">
                <i aria-hidden="true" className="w-3.5 h-3.5 rounded-sm border border-control-line" style={{ backgroundColor: colour }} />
                {letter} {colour}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="break-keep wrap-anywhere">{L.sheet(o.image, o.cell[0], o.cell[1])}</p>
      )}
      {from && <p className="text-frame-muted break-keep wrap-anywhere">{L.from(from)}</p>}
    </aside>
  );
}
