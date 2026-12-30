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
import { see } from './engine';
import { useRun } from './run';
import { ShadowBox } from './ShadowBox';

export function AppPlay({ run }: { run: AppRun }) {
  useRun(run);
  const hidden = usePageHidden();
  const [box, width] = useWidth<HTMLDivElement>(1000);
  const { doc, st } = run;
  const phone = doc.device === 'phone';

  // its time goes by while a person can see it: not behind another tab of the browser, and not while its map or its objects stand here
  useEffect(() => {
    run.watch(!hidden);
    return () => run.watch(false);
  }, [run, hidden]);

  const hands: Hands = useMemo(() => ({ onTap: (id, at) => run.tap(id, at), onType: (id, text) => run.type(id, text) }), [run]);
  return (
    <div ref={box} data-frame="" className={`w-full mx-auto rounded-md border-2 border-control-line overflow-clip ${phone ? 'max-w-[394px]' : ''}`}>
      <NotReal hub={doc.device === 'hub'} />
      {/* on a desk the controls under it are in the window too · on a phone held sideways it is not higher than the window */}
      <div className="h-[clamp(min(26rem,100dvh-8rem),100dvh-19rem,46rem)] md:h-[clamp(min(26rem,100dvh-8rem),100dvh-22.5rem,46rem)]">
        <ShadowBox style={{ height: '100%' }}>
          <AppView doc={doc} st={st} view={see(doc, st)} narrow={phone || width <= NARROW} hands={hands} aim={run.aim} aimAt={run.aimAt} follow={run.mode === 'play'} still={run.paused || hidden} />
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
