// Freshness = the whole point of feature guides, so it gets a loud color-coded badge.
// State comes from the server (git merge-base compare); we only map it to a pill.
// 상태 이름의 정본 = 서버 src/git/freshness-states.ts — 서버가 상태를 늘리면 hub-ui 시험 guide-freshness 가 이 표를 가리킨다.
// unknown = 판정 불가(2026-11-12 · 리포트 #2211 M4 — git 시간 초과 · 실패 · 그 전엔 🟢 fresh 로 보였다).
import { t } from '../../i18n';

type FreshnessState = 'fresh' | 'drift' | 'moved' | 'diverged' | 'bad_anchor' | 'no_repo' | 'unknown';

/** 표 한 줄 — 이름표는 읽을 때마다 지금 언어의 사전(i18n/ko/guides.ts badge.label)에서 */
const row = (state: FreshnessState, cls: string): { readonly label: string; cls: string } => ({
  get label() {
    return t().guides.badge.label[state];
  },
  cls,
});

const MAP: Record<FreshnessState, { readonly label: string; cls: string }> = {
  fresh: row('fresh', 'bg-green-900/40 text-green-300 border-green-700/50'),
  drift: row('drift', 'bg-yellow-900/40 text-yellow-300 border-yellow-700/50'),
  moved: row('moved', 'bg-orange-900/40 text-orange-300 border-orange-700/50'),
  diverged: row('diverged', 'bg-red-900/40 text-red-300 border-red-700/50'),
  bad_anchor: row('bad_anchor', 'bg-red-900/40 text-red-300 border-red-700/50'),
  no_repo: row('no_repo', 'bg-gray-800 text-red-300 border-red-800/50'),
  unknown: row('unknown', 'bg-gray-800 text-gray-300 border-gray-500'),
};

export default function FreshnessBadge({
  state,
  changedCount,
  missingCount,
}: {
  state: string;
  changedCount?: number;
  missingCount?: number;
}) {
  const L = t().guides.badge;
  const m = MAP[state as FreshnessState] ?? { label: state, cls: 'bg-gray-800 text-gray-300 border-gray-700' };
  const label =
    state === 'drift' && changedCount != null
      ? L.driftCount(changedCount)
      : state === 'moved' && missingCount != null
        ? L.movedCount(missingCount)
        : m.label;
  return <span className={`text-[10px] font-mono rounded px-1.5 py-0.5 border flex-shrink-0 ${m.cls}`}>{label}</span>;
}
