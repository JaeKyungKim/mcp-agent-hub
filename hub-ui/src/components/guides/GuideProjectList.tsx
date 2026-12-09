import type { GuideMeta } from './GuideTree';
import { ALL_PROJECTS, projectKey, type ProjectMeta } from './projectScope';
import { t } from '../../i18n';

// Workspace → Project drill-down. The project list is the AUTHORITATIVE set from
// GET /workspaces/:ws/projects (so projects with no guides yet still show), with guide
// counts + a freshness rollup merged in from the guide list. Any guide whose project isn't
// in that list is still surfaced (union), so no guide is ever hidden. Matches the hub's
// 3-layer model (Workspace → Project → Agent). When there are ≥2 projects an extra "전체"
// card preserves the design's cross-project reading (see CLAUDE.md).

// freshness → severity for the rollup dot; -1 = the project has no guides yet (neutral).
// unknown(판정 불가 · #2211 M4) = no_repo 와 같이 "재지 못함" — ⚠️ 아래 `?? 0` 은 모르는 상태를 초록으로 친다: 서버가 상태를 늘리면 여기도(시험 guide-freshness).
const SEV: Record<string, number> = { fresh: 0, drift: 1, moved: 2, diverged: 2, bad_anchor: 2, no_repo: 2, unknown: 2 };
const DOT = ['bg-green-400', 'bg-yellow-400', 'bg-red-400'];
const dotClass = (sev: number) => (sev < 0 ? 'bg-gray-600' : DOT[sev]);

function ProjectCard({
  label,
  subtitle,
  count,
  sev,
  onClick,
}: {
  label: string;
  subtitle: string;
  count: number;
  sev: number;
  onClick: () => void;
}) {
  const L = t().guides.projects;
  return (
    <button
      onClick={onClick}
      className="text-left bg-gray-800 hover:bg-gray-700/60 hover:border-blue-500 border border-gray-700 rounded-lg p-4 transition flex flex-col gap-2"
    >
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${dotClass(sev)}`} />
        <span className="text-sm font-semibold text-white font-mono truncate">{label}</span>
      </div>
      <div className="text-[11px] text-gray-500 min-h-[1.25em]">{subtitle}</div>
      <div className="text-[11px] text-gray-500 pt-2 border-t border-gray-700">
        {count === 0 ? <span className="text-gray-600">{L.noGuides}</span> : (
          <>
            <span className="text-gray-300 font-medium">{count}</span> guides
          </>
        )}
      </div>
    </button>
  );
}

export default function GuideProjectList({
  projects,
  guides,
  onSelect,
}: {
  projects: ProjectMeta[];
  guides: GuideMeta[];
  onSelect: (project: string) => void;
}) {
  // seed all real projects (0 guides), then merge guide counts; a guide whose project isn't
  // registered still gets an entry (union) so nothing is hidden.
  const stats = new Map<string, { count: number; sev: number }>();
  for (const p of projects) stats.set(p.id, { count: 0, sev: -1 });
  for (const g of guides) {
    const key = projectKey(g);
    const cur = stats.get(key) ?? { count: 0, sev: -1 };
    cur.count += 1;
    cur.sev = Math.max(cur.sev, SEV[g.freshness] ?? 0);
    stats.set(key, cur);
  }
  const entries = [...stats.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const worst = guides.reduce((m, g) => Math.max(m, SEV[g.freshness] ?? 0), -1);
  const L = t().guides.projects;

  return (
    <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {entries.length >= 2 && (
        <ProjectCard
          label={L.all}
          subtitle={L.allSubtitle}
          count={guides.length}
          sev={worst}
          onClick={() => onSelect(ALL_PROJECTS)}
        />
      )}
      {entries.map(([proj, { count, sev }]) => (
        <ProjectCard
          key={proj}
          label={proj}
          subtitle={count === 0 ? L.noGuidesYet : L.project}
          count={count}
          sev={sev}
          onClick={() => onSelect(proj)}
        />
      ))}
    </div>
  );
}
