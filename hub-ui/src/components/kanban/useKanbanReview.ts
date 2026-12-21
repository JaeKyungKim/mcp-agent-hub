// The Kanban menu badge — how many cards in the selected workspace wait in review (a person's turn).
// One small read of the board (lane=review, limit=1 — counts always cover the whole board), refreshed on the
// kanban_cards change event and by the 60 s safety net. Errors keep the last number (a badge is a hint, not a gate).
import { useEffect } from 'react';
import { startLiveResource } from '../../hooks/liveResource';
import { LIVE_DEPS } from '../../live/changes';
import { SAFETY_NET_MS } from '../../pollPolicy';
import { useHubStore } from '../../store/useHubStore';
import type { BoardView } from './kanbanView';

export function useKanbanReview(workspace: string | null): void {
  const setReview = useHubStore((s) => s.setKanbanReview);
  useEffect(() => {
    if (!workspace) {
      setReview(0);
      return;
    }
    const w = encodeURIComponent(workspace);
    const r = startLiveResource<BoardView>({
      url: `/api/workspaces/${w}/kanban?lane=review&limit=1`,
      intervalMs: SAFETY_NET_MS,
      live: { workspace, tables: LIVE_DEPS.kanban },
      onData: (b) => setReview(b.counts?.review ?? 0),
      onError: () => undefined,
    });
    return () => r.stop();
  }, [workspace, setReview]);
}
