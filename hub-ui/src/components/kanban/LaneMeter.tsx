// The progress bar of a board — one part per lane, as long as its share of the cards (dropped cards are not counted).
import { LANE_BAR } from './kanbanStyle';
import { METER_LANES, meterText, type Lane } from './kanbanView';

export function LaneMeter({ counts, className = '' }: { counts: Record<Lane, number>; className?: string }) {
  const parts = METER_LANES.filter((l) => counts[l] > 0);
  return (
    <span role="img" aria-label={meterText(counts)} className={`flex gap-0.5 ${className}`}>
      {parts.length === 0 ? (
        <span className="flex-1 rounded-sm bg-frame-line" />
      ) : (
        parts.map((l) => <span key={l} data-lane={l} className={`min-w-1 rounded-sm ${LANE_BAR[l]}`} style={{ flex: `${counts[l]} 1 0` }} />)
      )}
    </span>
  );
}
