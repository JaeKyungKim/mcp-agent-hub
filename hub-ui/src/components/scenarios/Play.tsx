// A scenario being played, with everything around it: watch the demo, do it oneself, start again, and the panel that says where it stands.
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { t } from '../../i18n';
import { lang } from '../../i18n/state';
import { Glyph } from '../kanban/kanbanIcons';
import { btnLine } from '../kanban/kanbanStyle';
import { AppPlay } from './AppPlay';
import type { AppRun } from './appRun';
import { appStatus, gameStatus, sceneOf, screenOf, tell } from './engine';
import { Extras } from './extras';
import { GamePlay } from './GamePlay';
import type { GameRun } from './gameRun';
import type { GameScreen } from './gameScreen';
import type { Looks } from './looks';
import { Panel } from './Panel';
import { useRun, type Mode } from './run';
import { SceneRow } from './SceneRow';
import { segment, segments } from './scenarioStyle';
import { hashForScenario, hasInput, isTold, logLines } from './scenarioView';
import type { HubScenarioCard } from './wire';

const WORDS = 'flex-[1_1_14rem] text-sm leading-[22px] break-keep wrap-anywhere';

/** Demo or oneself, from the beginning, and how it is done */
function Controls({ run, orders, how, onPick }: { run: GameRun | AppRun; orders: number; how: ReactNode; /** a button was pressed — the focus goes back to the scenario */ onPick: () => void }) {
  const L = t().scenarios.play;
  const { next } = useContext(Extras);
  const pick = (mode: Mode) => () => {
    run.setMode(mode);
    onPick();
  };
  // to whoever has taken over it says how it is done again
  const state = run.mode !== 'demo' ? null : run.stuck ? L.stuck(tell(run.stuck, lang())) : run.demoOver ? L.demoOver : null;
  return (
    // on a phone above the scenario: what is right under it there is the pad
    <div className="max-md:order-first flex flex-wrap items-center gap-x-3 gap-y-2">
      <span role="group" aria-label={L.who} className={segments}>
        <button type="button" aria-pressed={run.mode === 'demo'} disabled={orders === 0} onClick={pick('demo')} className={segment(run.mode === 'demo')}>
          {L.demo}
        </button>
        <button type="button" aria-pressed={run.mode === 'play'} onClick={pick('play')} className={segment(run.mode === 'play')}>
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
      {/* what the demo came to stands where the instructions were, next to the buttons it speaks of */}
      <p id="scenario-how" className={state ? 'sr-only' : `${WORDS} text-frame-muted`}>
        {how}
      </p>
      <p role="status" className={state ? `${WORDS} ${run.stuck ? 'text-notice-text' : 'text-frame-primary'}` : 'sr-only'}>
        {state}
      </p>
      {next && isTold(run) && <NextPart to={next} />}
    </div>
  );
}

/** The story goes on in another scenario */
function NextPart({ to }: { to: HubScenarioCard }) {
  return (
    <a href={hashForScenario(to.name, { workspace: to.workspace })} className={`${btnLine} max-w-full`}>
      <span className="truncate">{t().scenarios.series.open(t().scenarios.series.next, to.title)}</span>
      <Glyph name="back" className="rotate-180" />
    </a>
  );
}

/** The scenes on the left, the panel on the right wherever there is room for all three. An app needs the width itself, so there the panel is under
 *  it until the window is a very wide one. On a phone everything is under the scenario. */
const Around = ({ children, row, side, app }: { children: ReactNode; row: ReactNode; side: ReactNode; app?: boolean }) => (
  <div className="@container/play px-4 md:px-6 pb-10">
    <div
      className={`grid gap-4 items-start grid-cols-[minmax(0,1fr)] @min-[48rem]/play:grid-cols-[9.25rem_minmax(0,1fr)] ${app ? '@min-[100rem]/play:grid-cols-[9.25rem_minmax(0,1fr)_18rem]' : '@min-[64rem]/play:grid-cols-[9.25rem_minmax(0,1fr)_18rem]'}`}
    >
      <div className="min-w-0 flex flex-col gap-3">{children}</div>
      <div className="min-w-0 @min-[48rem]/play:order-first @min-[48rem]/play:self-stretch @min-[48rem]/play:relative @min-[48rem]/play:min-h-80">{row}</div>
      <div className={`@container/side min-w-0 @min-[48rem]/play:col-span-2 ${app ? '@min-[100rem]/play:col-span-1' : '@min-[64rem]/play:col-span-1'}`}>{side}</div>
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
  const keys = (doc.use ?? []).map((_, i) => i + 1).join(' · ');
  return (
    <Around
      row={<SceneRow doc={doc} looks={looks} now={st.scene} />}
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
            <span className="pointer-coarse:hidden">
              {L.keys(tool)}
              {keys && ` ${L.keysToUse(keys)}`}
            </span>
            <span className="hidden pointer-coarse:inline">
              {L.fingers(tool)}
              {keys && ` ${L.fingersToUse}`}
            </span>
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
      row={<SceneRow doc={doc} looks={null} now={st.screen} />}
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
