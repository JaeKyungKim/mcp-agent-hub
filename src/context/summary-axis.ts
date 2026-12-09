// 요약 축(shared_context.summary_updated_at)은 요약이 실제로 바뀌면 **반드시 오른다** — 같은 밀리초에 두 번 바뀌면 시각이 같아져
// "요약이 안 바뀌었다" 로 읽힌다(12-02 CI 러너: 빠른 기계에서 set_context 두 번이 같은 ms → test/context-summary.test.ts 실패).
// 앞 값보다 늦지 않으면 앞 값 + 1ms. 읽는 곳 = set_context · set_context_summary(요약을 바꾸는 두 길).
export function nextSummaryAxis(prev: string | null | undefined, now: string): string {
  if (!prev) return now;
  const p = Date.parse(prev);
  const n = Date.parse(now);
  if (!Number.isFinite(p) || !Number.isFinite(n) || n > p) return now;
  return new Date(p + 1).toISOString();
}

/** 두 ISO 시각 중 늦은 것(같은 꼴 · 문자열 비교) — updated_at 이 요약 축보다 앞서지 않게 */
export const laterIso = (a: string, b: string): string => (a > b ? a : b);
