// Scenarios tab — the door. The page behind it (the engine, the samples, everything that draws) is a part of the build of its own and is
// downloaded the first time the tab is opened, so the first screen of the dashboard stays as light as it was.
import { useEffect, useState, type ComponentType } from 'react';
import { t } from '../../i18n';
import { btnLine } from '../kanban/kanbanStyle';
import { once } from './loadPixi';
import type { HubScenarios } from './wire';

export interface ScenariosProps {
  /** the workspace that is picked · null = not known yet, or there is none */
  workspace: string | null;
  /** the list shows every workspace, not only the picked one */
  all: boolean;
  /** the scenarios of every workspace (useHubScenarios.ts) · null = not here yet */
  hub: HubScenarios | null;
  /** why they are not here */
  hubError: string | null;
  /** the hub has answered, and it has no workspace */
  none: boolean;
  /** a person picks a workspace on the page, or every one again (null) — the same as in the picker of the top bar */
  onWorkspace: (choice: string | null) => void;
}

const loadPage = once(() => import('./ScenariosPage'));

export default function ScenariosTab(props: ScenariosProps) {
  const [page, setPage] = useState<{ Page: ComponentType<ScenariosProps> } | 'failed' | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    loadPage().then(
      (m) => {
        if (alive) setPage({ Page: m.default });
      },
      () => {
        if (alive) setPage('failed');
      },
    );
    return () => {
      alive = false;
    };
  }, [turn]);
  if (page === null) return <div className="flex-1 bg-frame-base p-6 text-sm text-frame-muted">{t().scenarios.loading}</div>;
  if (page === 'failed')
    return (
      <div className="flex-1 bg-frame-base p-6 flex flex-col items-start gap-3 text-sm text-red-400">
        {t().scenarios.pageFail}
        <button
          type="button"
          className={btnLine}
          onClick={() => {
            setPage(null);
            setTurn(turn + 1);
          }}
        >
          {t().scenarios.retry}
        </button>
      </div>
    );
  return <page.Page {...props} />;
}
