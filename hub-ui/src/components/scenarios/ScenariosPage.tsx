// Scenarios tab — the list, or one scenario (the address says which: scenarioView.ts). Downloaded when the tab is opened (ScenariosTab.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { useHubStore } from '../../store/useHubStore';
import { ScenarioListView, type Folds } from './ScenarioList';
import { SampleScreen, StoredScreen } from './ScenarioScreen';
import { LIST_VIEW, SAMPLE, scenarioFromHash, type ListView, type Route } from './scenarioView';
import type { HubScenarios } from './wire';
import type { ScenariosProps } from './ScenariosTab';

const pane = 'flex-1 min-h-0 overflow-y-auto bg-frame-base';
const NOTHING: HubScenarios = { scenarios: [], archived: 0 };

export default function ScenariosPage({ workspace, all, hub, hubError, none, onWorkspace }: ScenariosProps) {
  const [route, setRoute] = useState(() => scenarioFromHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(scenarioFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // An address that names its workspace opens there, and the top bar follows — as the Kanban tab does with a board. "Every workspace" stays: the
  // workspace picked before is Flow's.
  const named = route?.workspace ?? null;
  useEffect(() => {
    const store = useHubStore.getState();
    if (named !== null && !store.scenariosAll && store.selectedWorkspace !== named) store.setSelectedWorkspace(named);
  }, [named]);
  const ws = named ?? workspace;

  // Once it has been shown the list stays, hidden behind the open scenario: a person comes back to the same list — what they searched for, picked
  // and unfolded — at the same place, on the line they came from
  const inList = route === null;
  const [listed, setListed] = useState(inList);
  if (inList && !listed) setListed(true);
  const [view, setView] = useState<ListView>(LIST_VIEW);
  const [folds, setFolds] = useState<Folds>({ archived: false, samples: false });
  const listBox = useRef<HTMLDivElement>(null);
  const listTop = useRef(0);
  // the list of another workspace, or of every one, is read from its top
  const scope = all ? null : ws;
  const lastScope = useRef(scope);
  useLayoutEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    listTop.current = 0;
    if (listBox.current) listBox.current.scrollTop = 0;
  }, [scope]);
  const last = useRef<Route | null>(route);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = route;
    if (!inList || !listBox.current) return;
    listBox.current.scrollTop = listTop.current;
    if (from === null) return;
    const lines = [...listBox.current.querySelectorAll<HTMLElement>('[data-scenario]')];
    lines.find((l) => l.dataset.scenario === from.name && (from.workspace === null || l.dataset.workspace === from.workspace))?.focus({ preventScroll: true });
  }, [inList, route]);

  const list = hub ?? (none ? NOTHING : null);
  return (
    <>
      {listed && (
        <div
          ref={listBox}
          hidden={!inList}
          onScroll={(e) => {
            if (inList) listTop.current = e.currentTarget.scrollTop;
          }}
          className={pane}
        >
          {hubError && <p className="px-4 md:px-6 py-2 text-sm text-red-400">{hubError}</p>}
          {list && (all || ws !== null || none) ? (
            <ScenarioListView hub={list} workspace={scope} none={none} view={view} onView={setView} folds={folds} onFolds={setFolds} onWorkspace={onWorkspace} />
          ) : (
            !hubError && <Waiting />
          )}
        </div>
      )}
      {route && (
        <div key={`${ws}/${route.name}/${route.version}`} className={pane}>
          {route.name.startsWith(SAMPLE) ? <SampleScreen route={route} /> : ws !== null ? <StoredScreen workspace={ws} route={route} all={(hub ?? NOTHING).scenarios} /> : <Waiting />}
        </div>
      )}
    </>
  );
}

const Waiting = () => <p className="p-6 text-sm text-frame-muted">{t().scenarios.loading}</p>;
