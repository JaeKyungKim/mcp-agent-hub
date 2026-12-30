// A game on the page: the canvas, the keys, the buttons of what the hero can use and, for fingers, a pad of directions with one button.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { useWidth } from '../../hooks/useWidth';
import { btnLine } from '../kanban/kanbanStyle';
import { gameKey, keyOf, pointsTo } from './gameKeys';
import type { GameRun, Key } from './gameRun';
import { GameScreen } from './gameScreen';
import { stageSize } from './gameStage';
import type { Looks } from './looks';
import { useRun } from './run';
import { usesOf, wordsOf } from './uses';

/** Letters grow by this much when the picture is shown at this fraction of its size */
const largerAt = (k: number): number => (k >= 0.8 ? 1 : k >= 0.6 ? 1.3 : k >= 0.43 ? 1.7 : 2.1);

export function GamePlay({ run, looks, calm, onScreen }: { run: GameRun; looks: Looks; calm: boolean; /** the canvas is there, or gone */ onScreen: (s: GameScreen | null) => void }) {
  const L = t().scenarios.play;
  const stage = useRef<HTMLDivElement>(null);
  const [host, width] = useWidth<HTMLDivElement>(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [turn, setTurn] = useState(0);
  const size = stageSize(run.doc);
  const k = width / size.width;
  const ui = largerAt(k);
  const resolution = Math.min(2, Math.max(1, Math.ceil(k * (globalThis.devicePixelRatio || 1) * 2) / 2));
  const measured = width > 0;
  // as high as the window has room for with what is around it · on a phone held sideways it has the window for itself
  const wide = `max(18rem, calc(max(100dvh - ${run.doc.use?.length ? 23.25 : 19}rem, min(100dvh - 5rem, 22rem)) * ${size.width / size.height}))`;

  useEffect(() => {
    if (!host.current || !measured) return;
    let screen: GameScreen | null = null;
    let gone = false;
    const words = { won: L.won, lost: L.lost, again: L.tryAgain, times: L.times, secs: (n: number) => t().scenarios.panel.secs(String(n)) };
    GameScreen.open(host.current, run, looks, { ui, calm, resolution, words }).then(
      (s) => {
        if (gone) return s.close();
        screen = s;
        setState('ready');
        onScreen(s);
      },
      () => {
        if (!gone) setState('failed');
      },
    );
    return () => {
      gone = true;
      screen?.close();
      onScreen(null);
    };
  }, [host, measured, run, looks, ui, calm, resolution, turn, onScreen, L]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const key = run.paused ? null : gameKey(e, e.target instanceof Element ? e.target : null, stage.current, run.doc.use?.length);
      if (key === null) return;
      e.preventDefault();
      if (e.repeat) return;
      if (typeof key === 'string') run.press(key);
      else if (run.doc.use) run.use(run.doc.use[key].id);
    };
    const onUp = (e: KeyboardEvent) => {
      const key = keyOf(e);
      if (key) run.release(key);
    };
    const onBlur = () => run.releaseAll();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [run]);

  const { say } = run.st;
  const by = say?.by ? (run.doc.names?.[say.by] ?? say.by) : null;
  return (
    <div className="flex flex-col items-center gap-4">
      <div
        ref={stage}
        data-stage=""
        role="application"
        aria-label={L.stage(run.doc.title)}
        aria-describedby="scenario-how"
        tabIndex={0}
        // a press on the picture turns the page of a speech
        onClick={() => {
          stage.current?.focus({ preventScroll: true });
          if (run.st.say && run.mode === 'play') {
            run.press('act');
            run.release('act');
          }
        }}
        className={`relative rounded-md overflow-hidden border border-frame-line bg-frame-base ${FRAME_FOCUS}`}
        style={{ width: `min(100%, ${wide})`, aspectRatio: `${size.width} / ${size.height}` }}
      >
        <div ref={host} className="w-full h-full" />
        {state !== 'ready' && (
          <div role="status" className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-sm text-frame-secondary">
            {state === 'loading' ? L.loading : L.failed}
            {state === 'failed' && (
              <button
                type="button"
                className={btnLine}
                onClick={() => {
                  setState('loading');
                  setTurn(turn + 1);
                }}
              >
                {t().scenarios.retry}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {say && (by ? `${by}: ${say.text}` : say.text)}
      </p>
      <UseRow run={run} width={`min(100%, max(38rem, ${wide}))`} onPressed={() => stage.current?.focus({ preventScroll: true })} />
      <Pad run={run} />
    </div>
  );
}

/** Held down, Enter would press a button that has the focus again and again */
const onePress = (e: { repeat: boolean; preventDefault: () => void }) => {
  if (e.repeat) e.preventDefault();
};
const lookOf = (faint: boolean) => (faint ? 'border-frame-line text-frame-muted cursor-default' : 'border-control-line bg-frame-raised text-frame-strong hover:border-frame-muted active:bg-frame-line');

/** What the hero can use, in a row right under the picture (for fingers it is part of the pad): the key, the name, how often, and why not while it
 *  cannot be used. It says so with `aria-disabled` and is never `disabled`: whoever has come to it with the keyboard would lose the place.
 *  `onPressed` = with a mouse: the keys are the game's again. */
function UseRow({ run, width, onPressed }: { run: GameRun; width: string; onPressed: () => void }) {
  useRun(run);
  const uses = usesOf(run.doc, run.st);
  if (!uses.length) return null;
  return (
    <div role="group" aria-label={t().scenarios.play.uses} style={{ width }} className="pointer-coarse:hidden flex flex-wrap justify-center gap-2 -mt-1.5">
      {uses.map((u, i) => {
        const { times, note, all } = wordsOf(run.doc, u);
        return (
          <button
            key={u.id}
            type="button"
            data-use=""
            aria-disabled={!u.ready}
            aria-label={all}
            aria-keyshortcuts={String(i + 1)}
            onKeyDown={onePress}
            onClick={(e) => {
              run.use(u.id);
              if (e.detail > 0) onPressed();
            }}
            className={`flex-[1_1_9rem] max-w-64 min-w-0 h-13 flex items-center gap-2.5 px-3 rounded-md border text-left ${lookOf(u.faint)} ${FRAME_FOCUS}`}
          >
            <kbd className="flex-none grid place-items-center w-6 h-6 rounded border border-control-line bg-frame-base font-sans text-[13px] font-semibold">{i + 1}</kbd>
            <span className="flex-1 min-w-0">
              <span className={`${note ? 'line-clamp-1' : 'line-clamp-2'} text-[15px] leading-5 font-semibold break-keep wrap-anywhere`}>{u.label}</span>
              {note && <span className="block truncate text-[13px] leading-[18px] text-frame-secondary tabular-nums">{note}</span>}
            </span>
            {times && <span className="flex-none text-[15px] font-semibold tabular-nums">{times}</span>}
          </button>
        );
      })}
    </div>
  );
}

const ARROWS = { up: 'M8 3.5 13 11H3z', left: 'M3.5 8 11 3v10z', right: 'M12.5 8 5 3v10z', down: 'M8 12.5 3 5h10z' } as const;
const PLACES = { up: 'col-start-2 row-start-1', left: 'col-start-1 row-start-2', right: 'col-start-3 row-start-2', down: 'col-start-2 row-start-3' } as const;
const DIRECTIONS = ['up', 'left', 'right', 'down'] as const;
/** A direction pressed without holding it (a screen reader's double tap) walks about one cell */
const ONE_CELL = 230;

/** For fingers: directions on the left, the one button on the right, and between them what can be used. A finger slides from one direction to the next
 *  without lifting. */
function Pad({ run }: { run: GameRun }) {
  useRun(run);
  const L = t().scenarios.play;
  const cross = useRef<HTMLDivElement>(null);
  const [going, setGoing] = useState<Key | null>(null);
  const turn = (to: Key | null) => {
    if (to === going) return;
    if (going) run.release(going);
    if (to) run.press(to);
    setGoing(to);
  };
  const onPoint = (e: PointerEvent) => {
    const r = cross.current?.getBoundingClientRect();
    if (r) turn(pointsTo(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width / 8));
  };
  const { hero } = run.doc.cast;
  const armed = hero.blade !== undefined && (hero.needs === undefined || Boolean(run.st.has[hero.needs]));
  const tool = hero.needs ?? hero.blade;
  const act = run.st.say ? L.next : armed && tool ? (run.doc.names?.[tool] ?? tool) : L.act;
  const uses = usesOf(run.doc, run.st);
  const face = 'grid place-items-center select-none border border-control-line bg-frame-raised text-frame-strong active:bg-frame-line';
  return (
    // with something to use it takes the margins of the page as well: on the smallest phone there is just room for all of it
    <div className={`hidden pointer-coarse:flex max-md:flex max-w-md items-center justify-between ${uses.length ? 'w-[calc(100%+1rem)] -mx-2 gap-2' : 'w-full px-2'}`}>
      <div
        ref={cross}
        role="group"
        aria-label={L.pad}
        className="flex-none grid grid-cols-[repeat(3,3.25rem)] grid-rows-[repeat(3,3.25rem)] touch-none"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          onPoint(e);
        }}
        onPointerMove={(e) => e.buttons > 0 && onPoint(e)}
        onPointerUp={() => turn(null)}
        onPointerCancel={() => turn(null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {DIRECTIONS.map((d) => (
          <button
            key={d}
            type="button"
            aria-label={L.go[d]}
            onClick={(e) => {
              if (e.detail !== 0) return; // a finger has already done it
              run.press(d);
              setTimeout(() => run.release(d), ONE_CELL);
            }}
            className={`${face} rounded ${PLACES[d]} ${going === d ? 'bg-frame-line' : ''} ${FRAME_FOCUS}`}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className="w-5 h-5 fill-current">
              <path d={ARROWS[d]} />
            </svg>
          </button>
        ))}
      </div>
      {uses.length > 0 && (
        <div role="group" aria-label={L.uses} className="hidden pointer-coarse:flex flex-1 min-w-0 max-w-44 self-stretch flex-col justify-center gap-2">
          {uses.map((u) => {
            const { brief, all } = wordsOf(run.doc, u);
            return (
              <button
                key={u.id}
                type="button"
                data-use=""
                aria-disabled={!u.ready}
                aria-label={all}
                onKeyDown={onePress}
                // at once, and also while another finger holds a direction: a click would not come then
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (e.button === 0) run.use(u.id);
                }}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (e.detail === 0) run.use(u.id);
                }}
                className={`flex-1 min-h-11 max-h-16 min-w-0 flex flex-col items-center justify-center rounded-md border touch-none select-none text-xs leading-[15px] text-center ${lookOf(u.faint)} ${FRAME_FOCUS}`}
              >
                <span className="max-w-full px-1 line-clamp-2 font-semibold break-keep wrap-anywhere">{u.label}</span>
                {brief && <span className="max-w-full px-1 truncate leading-[14px] tabular-nums">{brief}</span>}
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          run.press('act');
        }}
        onPointerUp={() => run.release('act')}
        onPointerCancel={() => run.release('act')}
        onPointerLeave={() => run.release('act')}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (e.detail !== 0) return;
          run.press('act');
          run.release('act');
        }}
        className={`${face} ${uses.length ? 'flex-none size-[clamp(4rem,26vw-1.25rem,6rem)] p-1 text-[13px] min-[380px]:text-[15px]' : 'w-24 h-24 p-2 text-[15px]'} rounded-full touch-none leading-tight font-bold text-center break-keep wrap-anywhere ${FRAME_FOCUS}`}
      >
        {act}
      </button>
    </div>
  );
}
