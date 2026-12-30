// An app on the page. It is drawn inside a box it cannot leave: a shadow tree that clips whatever it draws. Above the box, where a scenario
// cannot reach, stands what this is — an app that looks like the hub is still not the hub.
import { useEffect, useMemo } from 'react';
import { t } from '../../i18n';
import { usePageHidden } from '../../hooks/usePageHidden';
import { useWidth } from '../../hooks/useWidth';
import { NavIcon } from '../../nav/icons';
import type { AppRun } from './appRun';
import { NARROW } from './appStyle';
import { AppView, type Hands } from './AppView';
import { APP_SECS, see } from './engine';
import { useRun } from './run';
import { ShadowBox } from './ShadowBox';

export function AppPlay({ run }: { run: AppRun }) {
  const turn = useRun(run);
  const hidden = usePageHidden();
  const [box, width] = useWidth<HTMLDivElement>(1000);
  const { doc, st } = run;
  const phone = doc.device === 'phone';

  // the demo: one order after another, with time to see what it is about to press
  useEffect(() => {
    if (run.mode !== 'demo' || run.demoOver || run.paused || hidden) return;
    const id = setTimeout(() => run.next(), APP_SECS * 1000);
    return () => clearTimeout(id);
  }, [run, turn, hidden]);

  const hands: Hands = useMemo(() => ({ onTap: (id) => run.tap(id), onType: (id, text) => run.type(id, text) }), [run]);
  return (
    <div ref={box} data-frame="" className={`w-full mx-auto rounded-md border-2 border-control-line overflow-clip ${phone ? 'max-w-[394px]' : ''}`}>
      <NotReal hub={doc.device === 'hub'} />
      {/* on a desk the controls under it are in the window too · on a phone held sideways it is not higher than the window */}
      <div className="h-[clamp(min(26rem,100dvh-8rem),100dvh-19rem,46rem)] md:h-[clamp(min(26rem,100dvh-8rem),100dvh-22.5rem,46rem)]">
        <ShadowBox style={{ height: '100%' }}>
          <AppView doc={doc} st={st} view={see(doc, st)} narrow={phone || width <= NARROW} hands={hands} aim={run.aim} follow={run.mode === 'play'} />
        </ShadowBox>
      </div>
    </div>
  );
}

/** Stays in sight as long as any of the app is */
export function NotReal({ hub }: { hub: boolean }) {
  const L = t().scenarios.notReal;
  return (
    <p className="sticky top-0 z-10 flex items-center gap-2 px-3 py-1.5 bg-frame-raised border-b border-control-line text-[13px] leading-5 text-frame-primary break-keep">
      <NavIcon name="scenarios" className="flex-none w-4 h-4 text-frame-muted" />
      <span>
        <b className="font-semibold text-frame-strong">{hub ? L.hub : L.app}</b> {L.onlyHere}
      </span>
    </p>
  );
}
