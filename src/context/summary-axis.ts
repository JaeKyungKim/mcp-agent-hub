// The two time columns of a shared_context row (updated_at = value axis, summary_updated_at = summary axis) must rise on every
// change. Two changes in the same millisecond would get the same time and read as "unchanged": on a fast CI runner two
// set_context calls left the summary axis where it was (12-02), and set_context followed by patch_context left the value
// axis where it was, which hides the "value is newer than its summary" signal (12-10). test/context-summary.test.ts.
// Rule: if now is not later than the previous time, use the previous time + 1 ms.
export function nextAfter(prev: string | null | undefined, now: string): string {
  if (!prev) return now;
  const p = Date.parse(prev);
  const n = Date.parse(now);
  if (!Number.isFinite(p) || !Number.isFinite(n) || n > p) return now;
  return new Date(p + 1).toISOString();
}

/** The later of two ISO times (same format, so a string comparison) */
export const laterIso = (a: string, b: string): string => (a > b ? a : b);

/**
 * The time to write when a row changes — always later than both of the row's axes. Used by set_context, patch_context and
 * set_context_summary. A write that changes the summary puts this same time on both axes (the summary describes the current
 * value); a value-only write moves the value axis only (value axis later than summary axis = the summary is stale).
 */
export const nextRowTime = (
  prevUpdated: string | null | undefined,
  prevSummary: string | null | undefined,
  now: string,
): string => nextAfter(laterIso(prevUpdated ?? '', prevSummary ?? ''), now);
