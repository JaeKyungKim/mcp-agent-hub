// Scenarios tab — the list, or one scenario (the address says which: scenarioView.ts). Downloaded when the tab is opened (ScenariosTab.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { useHubStore } from '../../store/useHubStore';
import { listUrl } from './scenarioData';
import { ScenarioListView, type Folds } from './ScenarioList';
import { SampleScreen, StoredScreen } from './ScenarioScreen';
import { SAMPLE, scenarioFromHash } from './scenarioView';
import type { ScenarioList } from './wire';
import type { ScenariosProps } from './ScenariosTab';

const pane = 'flex-1 min-h-0 overflow-y-auto bg-frame-base';

export default function ScenariosPage({ workspace, none }: ScenariosProps) {
  const [route, setRoute] = useState(() => scenarioFromHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(scenarioFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // an address that names its workspace opens there, and the top bar follows — as the Kanban tab does with a board
  const named = route?.workspace ?? null;
  useEffect(() => {
    const hub = useHubStore.getState();
    if (named !== null && hub.selectedWorkspace !== named) hub.setSelectedWorkspace(named);
  }, [named]);

  // Once it has been shown the list stays, hidden behind the open scenario: a person comes back to the same place, on the line they came from
  const inList = route === null;
  const [listed, setListed] = useState(inList);
  if (inList && !listed) setListed(true);
  const [folds, setFolds] = useState<Folds>({ archived: false, samples: false });
  const listBox = useRef<HTMLDivElement>(null);
  const listTop = useRef(0);
  const last = useRef<string | null>(route?.name ?? null);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = route?.name ?? null;
    if (!inList || !listBox.current) return;
    listBox.current.scrollTop = listTop.current;
    if (from !== null) listBox.current.querySelector<HTMLElement>(`[data-scenario="${from}"]`)?.focus({ preventScroll: true });
  }, [inList, route?.name]);

  const ws = named ?? workspace;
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
          {ws !== null ? (
            <WorkspaceList key={ws} workspace={ws} folds={folds} onFolds={setFolds} />
          ) : none ? (
            <ScenarioListView workspace={null} list={null} folds={folds} onFolds={setFolds} />
          ) : (
            <Waiting />
          )}
        </div>
      )}
      {route && (
        <div key={`${ws}/${route.name}/${route.version}`} className={pane}>
          {route.name.startsWith(SAMPLE) ? <SampleScreen route={route} /> : ws !== null ? <StoredScreen workspace={ws} route={route} /> : <Waiting />}
        </div>
      )}
    </>
  );
}

const Waiting = () => <p className="p-6 text-sm text-frame-muted">{t().scenarios.loading}</p>;

function WorkspaceList({ workspace, folds, onFolds }: { workspace: string; folds: Folds; onFolds: (f: Folds) => void }) {
  const { data, error } = usePolledResource<ScenarioList>(listUrl(workspace, folds.archived), {
    errorMessage: t().scenarios.list.loadFail,
    live: { workspace, tables: LIVE_DEPS.scenarios },
  });
  return (
    <>
      {error && <p className="px-4 md:px-6 py-2 text-sm text-red-400">{error}</p>}
      {data ? <ScenarioListView workspace={workspace} list={data} folds={folds} onFolds={onFolds} /> : !error && <Waiting />}
    </>
  );
}
