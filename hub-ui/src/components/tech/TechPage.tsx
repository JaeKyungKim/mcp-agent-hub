import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import TechTree from './TechTree';
import TechView from './TechView';
import TaxonomyManager from './TaxonomyManager';
import { ringOf, inCategory, usesScope, STATUS_ORDER, techTruncationNote } from './techScope';
import type { TechListResponse } from './techScope';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';

// Tech 탭 — 조직 전역이라 Guides와 달리 워크스페이스 선택 게이트가 없다(첫 화면에 전 조직 Tech
// Radar). workspace/project는 usage 기반 필터 facet(사용자 요구 "필터링으로 ws/project 제공").
// 좌: 택소노미 트리(category) · 우: 툴바(검색·상태·ws/project) + 카드 그리드 또는 상세. 읽기 전용
// (쓰기는 MCP 큐레이터/usage 툴). 단일 fetch(GET /api/tech) + 전 클라이언트 필터.
export default function TechPage() {
  // 택소노미 CRUD 후 즉시 갱신 = 두 자원의 reload(). ⛔ URL 에 키를 싣지 마라(옛 RepoManager 관례) — 구독이 다시
  // 열려 그 틈의 변경을 놓친다(usePolledResource 머리 · 2026-10-23).
  const [showTaxonomy, setShowTaxonomy] = useState(false);
  // 글 = 사전(i18n/ko/tech.ts page) — 아래 콜백의 `t` 는 기술 한 줄(TechSummary)이다(사전 t() 는 여기서만 부른다).
  const L = t().tech.page;
  // live: tech_* 가 바뀔 때 + 60초 안전망(2026-10-23 — 그 전엔 5초 폴링). 조직 전역이라 라벨 없이(`*`).
  // 검토일 지남은 날이 바뀌어 뒤집혀 이벤트가 없다 — 안전망이 잡는다(서버는 /tech 에 싼 토큰을 안 건다).
  const { data: raw, error, reload: reloadTech } = usePolledResource<TechListResponse>(
    `/api/tech?limit=500`,
    { errorMessage: L.loadFail, live: { workspace: null, tables: LIVE_DEPS.tech } },
  );

  const items = raw?.data ?? null;
  const roots = raw?.categoriesTop ?? [];
  const cut = techTruncationNote(raw);

  // 카테고리 노드의 표시명(title) — 트리에 slug와 함께 노출(빈 카테고리 포함 authoritative 목록).
  const { data: catRaw, reload: reloadCats } = usePolledResource<{ data: { category: string; count: number; title: string | null }[] }>(
    `/api/tech/categories`,
    { errorMessage: L.catLoadFail, live: { workspace: null, tables: LIVE_DEPS['tech/categories'] } },
  );
  const catTitles = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of catRaw?.data ?? []) if (c.title) m[c.category] = c.title;
    return m;
  }, [catRaw]);

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedTech, setSelectedTech] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [ws, setWs] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [prevWs, setPrevWs] = useState<string | null>(null);

  // 워크스페이스 필터가 바뀌면 project 필터 리셋 (render-time 비교 — setState-in-effect 회피).
  if (ws !== prevWs) {
    setPrevWs(ws);
    setProject(null);
  }

  const all = useMemo(() => items ?? [], [items]);
  const workspaceFacets = useMemo(
    () => [...new Set(all.flatMap((t) => t.usage.map((u) => u.workspace)))].sort(),
    [all],
  );

  // ws 필터가 설정됐는데 usage가 사라져 facet에서 빠지면(예: 마지막 usage 제거로 select 언마운트)
  // 필터를 지울 컨트롤이 없어 레지스트리가 빈 것처럼 보인다 → 데이터 로드 후 자동 해제.
  if (items && ws && !workspaceFacets.includes(ws)) {
    setWs(null);
  }
  const projectFacets = useMemo(
    () =>
      ws
        ? [...new Set(all.flatMap((t) => t.usage.filter((u) => u.workspace === ws).map((u) => u.project)))].sort()
        : [],
    [all, ws],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (t) =>
        inCategory(t, selectedCategory) &&
        (!status || t.status === status) &&
        usesScope(t, ws, project) &&
        (!q ||
          t.title.toLowerCase().includes(q) ||
          t.techKey.toLowerCase().includes(q) ||
          (t.summary ?? '').toLowerCase().includes(q)),
    );
  }, [all, selectedCategory, status, ws, project, query]);

  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      {/* header */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-700 flex-shrink-0">
        <span className="text-sm font-semibold text-white">Tech Registry</span>
        <span className="text-[11px] text-gray-500 hidden sm:inline">{L.scopeNote}</span>
        <button
          onClick={() => setShowTaxonomy((v) => !v)}
          title={L.taxonomyTitle}
          className={`ml-auto text-[11px] rounded px-2 py-1 border transition ${
            showTaxonomy
              ? 'bg-blue-600 border-blue-500 text-white'
              : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white hover:border-gray-600'
          }`}
        >
          {L.taxonomy}
        </button>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={L.searchPh}
          className="text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500 w-64"
        />
      </div>

      {showTaxonomy && (
        <TaxonomyManager
          onChanged={() => {
            reloadTech();
            reloadCats();
          }}
        />
      )}

      {cut && (
        <div className="px-4 py-1 text-[11px] text-amber-300 border-b border-gray-800 flex-shrink-0" role="status">
          ⚠ {cut}
        </div>
      )}

      {/* body */}
      {error && !items ? (
        <div className="p-6 text-xs text-red-400">{error}</div>
      ) : !items ? (
        <div className="p-6 text-xs text-gray-500">{L.loading}</div>
      ) : (
        <div className="flex flex-1 min-h-0">
          <aside className="w-64 flex-shrink-0 border-r border-gray-700 bg-gray-900/50 min-h-0">
            <TechTree
              items={all}
              roots={roots}
              titles={catTitles}
              selected={selectedCategory}
              onSelect={(c) => {
                setSelectedCategory(c);
                setSelectedTech(null);
              }}
            />
          </aside>

          <main className="flex-1 min-h-0 overflow-auto">
            {selectedTech ? (
              <TechView techKey={selectedTech} onBack={() => setSelectedTech(null)} onSelectTech={setSelectedTech} />
            ) : (
              <div className="flex flex-col h-full">
                {/* toolbar: status chips + ws/project facets */}
                <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-800 flex-wrap flex-shrink-0">
                  <Chip active={status === null} onClick={() => setStatus(null)}>
                    {L.allStatus}
                  </Chip>
                  {STATUS_ORDER.map((s) => (
                    <Chip key={s} active={status === s} onClick={() => setStatus(status === s ? null : s)}>
                      <span className={`w-1.5 h-1.5 rounded-full inline-block mr-1 ${ringOf(s).dot}`} />
                      {s}
                    </Chip>
                  ))}
                  {workspaceFacets.length > 0 && (
                    <select
                      value={ws ?? ''}
                      onChange={(e) => setWs(e.target.value || null)}
                      className="ml-auto text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 focus:outline-none"
                    >
                      <option value="">{L.allWorkspaces}</option>
                      {workspaceFacets.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  )}
                  {ws && projectFacets.length > 0 && (
                    <select
                      value={project ?? ''}
                      onChange={(e) => setProject(e.target.value || null)}
                      className="text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 focus:outline-none"
                    >
                      <option value="">{L.allProjects}</option>
                      {projectFacets.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* cards */}
                {all.length === 0 ? (
                  <div className="p-6 text-xs text-gray-500">
                    {rich(L.empty, { tool: <code className="text-gray-400">set_tech</code> })}
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="p-6 text-xs text-gray-500">{L.noMatch}</div>
                ) : (
                  <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {filtered.map((t) => {
                      const ring = ringOf(t.status);
                      return (
                        <button
                          key={t.techKey}
                          onClick={() => setSelectedTech(t.techKey)}
                          className="text-left bg-gray-800 hover:bg-gray-700/60 hover:border-blue-500 border border-gray-700 rounded-lg p-4 transition flex flex-col gap-2"
                        >
                          {/* header: 상태 dot + 제목 + 상태 뱃지 */}
                          <div className="flex items-start gap-2">
                            <span className={`w-2 h-2 rounded-full flex-shrink-0 mt-1 ${ring.dot}`} />
                            <span className="font-semibold text-sm text-gray-100 leading-snug flex-1 min-w-0 break-words">
                              {t.title}
                            </span>
                            <span className={`text-[10px] font-mono rounded px-1.5 py-0.5 border flex-shrink-0 ${ring.cls}`}>
                              {ring.label}
                            </span>
                          </div>
                          {/* 요약 */}
                          {t.summary && <p className="text-xs text-gray-400 line-clamp-2">{t.summary}</p>}
                          {/* footer: 카테고리 · 사용건수 · 재검토 */}
                          <div className="flex items-center gap-1.5 flex-wrap mt-auto pt-1 text-[10px]">
                            {t.categories.slice(0, 2).map((c) => (
                              <span key={c} className="font-mono bg-gray-900/60 text-gray-400 rounded px-1 py-0.5">
                                {c}
                              </span>
                            ))}
                            <span className="ml-auto flex items-center gap-2 flex-shrink-0 text-gray-500">
                              {t.usageCount > 0 && <span>{L.usage(t.usageCount)}</span>}
                              {t.reviewDate && (
                                <span
                                  className={t.reviewOverdue ? 'text-red-400' : 'text-gray-600'}
                                  title={
                                    t.reviewOverdue
                                      ? L.overdueTitle(t.reviewDate)
                                      : L.reviewTitle
                                  }
                                >
                                  {t.reviewOverdue ? '⚠ ' : '🗓 '}
                                  {t.reviewDate}
                                </span>
                              )}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`text-[11px] rounded-full px-2.5 py-0.5 border transition ${
        active
          ? 'bg-blue-600 border-blue-500 text-white'
          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white hover:border-gray-600'
      }`}
    >
      {children}
    </button>
  );
}
