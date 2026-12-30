// The scenarios of every workspace (GET /scenarios · the archived ones too) while the Scenarios tab is open — the workspace picker counts them and
// the list of the tab shows them, so the two never disagree. A new version and a move into or out of the archive change the watched table: the list
// is asked for again at once (usePolledResource). Off on the other tabs.
import { usePolledResource } from '../../hooks/usePolledResource';
import { t } from '../../i18n';
import { LIVE_DEPS } from '../../live/changes';
import type { HubScenarios } from './wire';

export const useHubScenarios = (active: boolean): { data: HubScenarios | null; error: string | null } =>
  usePolledResource<HubScenarios>(active ? '/api/scenarios?archived=1' : null, {
    errorMessage: t().scenarios.list.loadFail,
    live: { workspace: null, tables: LIVE_DEPS.scenarios },
  });
