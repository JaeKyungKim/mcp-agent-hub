// A game on the page: the canvas, the keys and, for fingers, a pad of directions with one button.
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

  useEffect(() => {
    if (!host.current || !measured) return;
    let screen: GameScreen | null = null;
    let gone = false;
    const words = { won: L.won, lost: L.lost, again: L.tryAgain };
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
      const key = run.paused ? null : gameKey(e, e.target instanceof Element ? e.target : null, stage.current);
      if (!key) return;
      e.preventDefault();
      if (!e.repeat) run.press(key);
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
        // as wide as there is room, and never higher than the window · on a phone held sideways it has the window for itself
        style={{ width: `min(100%, max(18rem, calc(max(100dvh - 19rem, min(100dvh - 5rem, 22rem)) * ${size.width / size.height})))`, aspectRatio: `${size.width} / ${size.height}` }}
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
      <Pad run={run} />
    </div>
  );
}

const ARROWS = { up: 'M8 3.5 13 11H3z', left: 'M3.5 8 11 3v10z', right: 'M12.5 8 5 3v10z', down: 'M8 12.5 3 5h10z' } as const;
const PLACES = { up: 'col-start-2 row-start-1', left: 'col-start-1 row-start-2', right: 'col-start-3 row-start-2', down: 'col-start-2 row-start-3' } as const;
const DIRECTIONS = ['up', 'left', 'right', 'down'] as const;
/** A direction pressed without holding it (a screen reader's double tap) walks about one cell */
const ONE_CELL = 230;

/** For fingers: directions on the left, the one button on the right. A finger slides from one direction to the next without lifting. */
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
  const face = 'grid place-items-center select-none border border-control-line bg-frame-raised text-frame-strong active:bg-frame-line';
  return (
    <div className="hidden pointer-coarse:flex max-md:flex w-full max-w-md items-center justify-between px-2">
      <div
        ref={cross}
        role="group"
        aria-label={L.pad}
        className="grid grid-cols-[repeat(3,3.25rem)] grid-rows-[repeat(3,3.25rem)] touch-none"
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
        className={`${face} w-24 h-24 rounded-full p-2 touch-none text-[15px] leading-tight font-bold text-center break-keep wrap-anywhere ${FRAME_FOCUS}`}
      >
        {act}
      </button>
    </div>
  );
}
