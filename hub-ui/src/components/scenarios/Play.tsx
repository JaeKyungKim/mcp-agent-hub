// A scenario being played, with everything around it: watch the demo, do it oneself, start again, and the panel that says where it stands.
import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '../../i18n';
import { lang } from '../../i18n/state';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { btnLine } from '../kanban/kanbanStyle';
import { AppPlay } from './AppPlay';
import type { AppRun } from './appRun';
import { appStatus, gameStatus, sceneOf, screenOf, tell } from './engine';
import { GamePlay } from './GamePlay';
import type { GameRun } from './gameRun';
import type { GameScreen } from './gameScreen';
import type { Looks } from './looks';
import { Panel } from './Panel';
import { useRun, type Mode, type Run } from './run';
import { hasInput, logLines } from './scenarioView';

/** Demo or oneself, from the beginning, and how it is done */
function Controls({ run, orders, how, onPick }: { run: Run; orders: number; how: ReactNode; /** a button was pressed — the focus goes back to the scenario */ onPick: () => void }) {
  const L = t().scenarios.play;
  const pick = (mode: Mode) => () => {
    run.setMode(mode);
    onPick();
  };
  const half = (on: boolean) =>
    `min-h-11 px-4 text-sm whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'bg-frame-raised text-frame-strong font-semibold' : 'text-frame-secondary hover:text-frame-strong'} ${FRAME_FOCUS}`;
  const state = run.stuck ? L.stuck(tell(run.stuck, lang())) : run.mode === 'demo' && run.demoOver ? L.demoOver : null;
  return (
    // on a phone above the scenario: what is right under it there is the pad
    <div className="max-md:order-first flex flex-wrap items-center gap-x-3 gap-y-2">
      <span role="group" aria-label={L.who} className="flex rounded-md border border-control-line divide-x divide-control-line overflow-clip">
        <button type="button" aria-pressed={run.mode === 'demo'} disabled={orders === 0} onClick={pick('demo')} className={half(run.mode === 'demo')}>
          {L.demo}
        </button>
        <button type="button" aria-pressed={run.mode === 'play'} onClick={pick('play')} className={half(run.mode === 'play')}>
          {L.self}
        </button>
      </span>
      <button
        type="button"
        onClick={() => {
          run.restart();
          onPick();
        }}
        className={btnLine}
      >
        {L.again}
      </button>
      <p id="scenario-how" className="flex-[1_1_14rem] text-sm leading-[22px] text-frame-muted break-keep">
        {how}
      </p>
      <p role="status" className={`basis-full text-sm break-keep ${run.stuck ? 'text-notice-text' : 'text-frame-secondary'} ${state ? '' : 'sr-only'}`}>
        {state}
      </p>
    </div>
  );
}

/** The panel stands beside a game wherever there is room for both. An app needs the width itself, so there the panel is under it until the window
 *  is a very wide one. */
const Around = ({ children, side, app }: { children: ReactNode; side: ReactNode; app?: boolean }) => (
  <div className="@container/play px-4 md:px-6 pb-10">
    <div className={`grid gap-4 items-start grid-cols-[minmax(0,1fr)] ${app ? '@min-[90rem]/play:grid-cols-[minmax(0,1fr)_18rem]' : '@min-[60rem]/play:grid-cols-[minmax(0,1fr)_18rem]'}`}>
      <div className="min-w-0 flex flex-col gap-3">{children}</div>
      <div className="@container/side min-w-0">{side}</div>
    </div>
  </div>
);

export function PlayGame({ run, looks, calm, onScreen }: { run: GameRun; looks: Looks | null; calm: boolean; onScreen: (s: GameScreen | null) => void }) {
  useRun(run);
  const L = t().scenarios.play;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => run.setCalm(calm), [run, calm]);
  const { doc, st } = run;
  const scene = sceneOf(doc, st.scene);
  const { hero } = doc.cast;
  const id = hero.blade === undefined ? undefined : (hero.needs ?? hero.blade);
  const tool = id === undefined ? null : (doc.names?.[id] ?? id);
  return (
    <Around
      side={
        <Panel
          kind="game"
          now={{ name: scene.name ?? scene.id, about: scene.about }}
          status={gameStatus(doc, st, lang())}
          orders={doc.demo ?? []}
          at={run.mode === 'demo' ? run.at : null}
          log={logLines(st.log)}
        />
      }
    >
      <div ref={box}>{looks && <GamePlay run={run} looks={looks} calm={calm} onScreen={onScreen} />}</div>
      <Controls
        run={run}
        orders={doc.demo?.length ?? 0}
        how={
          <>
            <span className="pointer-coarse:hidden">{L.keys(tool)}</span>
            <span className="hidden pointer-coarse:inline">{L.fingers(tool)}</span>
          </>
        }
        onPick={() => box.current?.querySelector<HTMLElement>('[data-stage]')?.focus({ preventScroll: true })}
      />
    </Around>
  );
}

export function PlayApp({ run }: { run: AppRun }) {
  useRun(run);
  const L = t().scenarios.play;
  const { doc, st } = run;
  const screen = screenOf(doc, st);
  return (
    <Around
      app={doc.device !== 'phone'}
      side={
        <Panel
          kind="app"
          now={{ name: screen.name ?? screen.id, about: screen.about }}
          status={appStatus(doc, st, lang())}
          orders={doc.demo ?? []}
          at={run.mode === 'demo' ? run.at : null}
          log={logLines(st.log)}
        />
      }
    >
      <AppPlay run={run} />
      <Controls run={run} orders={doc.demo?.length ?? 0} how={hasInput(doc) ? L.pressAndType : L.press} onPick={() => undefined} />
    </Around>
  );
}
