// The boards of every workspace (GET /kanban/boards · archived ones too) while the Kanban tab is open — the workspace picker
// counts boards and cards in review from it, and the board list draws it. Refreshed on the kanban_boards · kanban_cards change
// events and by the 60 s safety net; no change token (stall marks read the clock). Off on the other tabs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { startLiveResource, type LiveResource } from '../../hooks/liveResource';
import { LIVE_DEPS } from '../../live/changes';
import { SAFETY_NET_MS } from '../../pollPolicy';
import { t } from '../../i18n';
import type { HubBoardList } from './kanbanView';

export function useHubBoards(active: boolean): { data: HubBoardList | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<HubBoardList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handle = useRef<LiveResource | null>(null);
  useEffect(() => {
    if (!active) return;
    const h = startLiveResource<HubBoardList>({
      url: '/api/kanban/boards?archived=1',
      intervalMs: SAFETY_NET_MS,
      live: { workspace: null, tables: LIVE_DEPS['kanban/boards'] },
      onData: (d) => {
        setData(d);
        setError(null);
      },
      onError: () => setError(t().kanban.boards.loadFail),
    });
    handle.current = h;
    return () => {
      h.stop();
      handle.current = null;
    };
  }, [active]);
  const reload = useCallback(() => handle.current?.reload(), []);
  return { data, error, reload };
}
