import { useEffect, useMemo, useState, type ReactNode } from 'react';
import axios from 'axios';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { NO_PROJECT as NONE, truncationNote, type ListState, type ReportListHead } from './reportList';
import Label from './Label';
import { StatusBadge, StatusEditor } from './StatusBits';
import { useStatusCatalog } from './useStatusCatalog';
import { matchesStatusView, statusCounts, type StatusRowFields } from './statusView';
import { categoryChips, categoryLabelOf, categoryOfRow, isChosen, matchesCategory } from './categoryView';
import KanbanReportChip from './KanbanReportChip';
import { useTemplateCatalog } from './useTemplateCatalog';
import { CategoryEditor } from './CategoryBits';
import { fmtDate, fmtDateTime } from '../../i18n/format';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';

interface ReportMeta extends StatusRowFields {
  id: number;
  workspaceId: string;
  agentId: string | null;
  template: string;
  name: string | null;
  title: string;
  createdAt: string | null;
  versions?: number;
  project?: string | null; // 등록 agent에서 유도(agent_id → project_id). 없으면 null(출처 미상)
  favorite?: number | boolean; // SQLite가 0/1로 주므로 숫자일 수 있음 → !!로 정규화
  /** 대분류(기획 #2785) — 서버가 정한 값(고른 줄 › 최신 판 템플릿 기본값) · 옛 서버엔 없다(= 일반) */
  category?: string | null;
  /** 사람이 고른 대분류인가(SQLite 0/1 · REST 목록만) */
  categoryChosen?: number | boolean | null;
  // 상태 칸(status · statusLabel · hidden · stalled …)은 StatusRowFields — 서버가 판정해 준 값만 쓴다.
}

interface Props {
  workspaceId: string;
  state: ListState;
  onStateChange: (next: ListState) => void;
  onSelect: (reportId: number, title: string) => void;
  /** Open the boards of the workspace's live kanban reports (the "Kanban" chip · shown only when a board has a card) */
  onOpenKanban?: () => void;
  /** 목록이 처음 그려졌을 때 1회 — 부모가 이때 스크롤을 복원한다(로딩 중엔 높이가 없어 실패). */
  onReady?: () => void;
}

// ★ 표시의 낙관적 갱신 — 서버 왕복 전에 즉시 반영하고, 폴링 응답이 우리가 쓴 값과
// 같아지면 그 항목을 버려서(렌더 중 정리 — repo 관례) 다른 클라이언트의 변경을 가리지 않는다.
function useOptimisticMark(items: ReportMeta[] | null, read: (r: ReportMeta) => boolean) {
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const settled = items
    ? Object.keys(pending).filter((n) => items.some((r) => r.name === n && read(r) === pending[n]))
    : [];
  if (settled.length > 0) {
    setPending((prev) => {
      const next = { ...prev };
      for (const n of settled) delete next[n];
      return next;
    });
  }
  return {
    value: (r: ReportMeta) => (r.name && r.name in pending ? pending[r.name] : read(r)),
    mark: (name: string, v: boolean) => setPending((p) => ({ ...p, [name]: v })),
    rollback: (name: string) =>
      setPending((p) => {
        const next = { ...p };
        delete next[name];
        return next;
      }),
    pending,
  };
}

export default function ReportCardList({
  workspaceId,
  state,
  onStateChange,
  onSelect,
  onReady,
  onOpenKanban,
}: Props) {
  const L = t().reports.cards;
  // 숨김 상태(종료·이관·대체·폐기·철회)까지 한 번에 받아 클라이언트에서 거른다 — 칩에 상태별 수를 보여 준다.
  // live: 리포트 · 상태 · ★ 가 바뀔 때 + 60초 안전망(2026-10-23 — 그 전엔 5초 폴링). 멈춤?·다시 볼 날 지남은
  // 시계로 뒤집혀 이벤트가 없다 — 안전망이 잡는다(서버는 이 목록에 싼 토큰을 안 건다).
  // ★ · 상태 바꾸기 뒤엔 reload() — URL 에 키를 실으면 구독이 다시 열려 그 틈의 변경을 놓친다(usePolledResource 머리).
  const { data: raw, error, reload } = usePolledResource<Omit<ReportListHead, 'data'> & { data: ReportMeta[] }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/reports?hidden=include&limit=500`,
    { errorMessage: L.loadFail, live: { workspace: workspaceId, tables: LIVE_DEPS.reports } },
  );
  const items = raw?.data ?? null;
  // 서버 상한(500)에서 잘렸으면 한 줄(M6) — 칩 · 즐겨찾기 수도 잘린 목록의 수다
  const cut = truncationNote(raw);

  const fav = useOptimisticMark(items, (r) => !!r.favorite);
  const catalog = useStatusCatalog();
  const [editing, setEditing] = useState<string | null>(null); // 상태 편집기를 연 카드의 name
  const [editingCat, setEditingCat] = useState<string | null>(null); // 대분류 편집기를 연 카드의 name(사람만 — 11-23 소유자 A안)
  const toneOf = (st: string | null | undefined) =>
    catalog?.states.find((s) => s.state === st)?.tone;

  // 데이터가 처음 도착해 목록이 실제로 그려진 뒤 부모에 알린다(스크롤 복원 타이밍).
  const ready = items != null;
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);

  // ★ 토글: 낙관적 반영 → 서버 반영 → 즉시 재조회. 실패 시 롤백.
  const toggleFav = async (r: ReportMeta, next: boolean) => {
    if (!r.name) return; // name 없는 리포트는 걸 키가 없다(버튼도 숨김)
    const name = r.name;
    fav.mark(name, next);
    try {
      const url = `/api/workspaces/${encodeURIComponent(workspaceId)}/reports/favorites`;
      if (next) await axios.put(url, { name });
      else await axios.delete(url, { data: { name } });
      reload(); // 서버 진실을 곧바로 다시 읽음(구독은 그대로)
    } catch {
      fav.rollback(name);
    }
  };

  // project별 버킷(칩): key=project_id(또는 NONE), count. 많은 순, '미상'은 맨 뒤.
  // 숨김 상태는 기본 목록에서 빠지므로 카운트에서도 제외한다(칩 숫자와 실제 표시가 어긋나지 않게).
  const buckets = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of items ?? []) {
      if (r.hidden) continue;
      const key = r.project ?? NONE;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    // 칩 이름('출처 미상')은 그릴 때 붙인다 — 메모 안에 두면 언어를 바꿔도 옛 글이 남는다.
    return [...m.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => (a.key === NONE ? 1 : b.key === NONE ? -1 : b.count - a.count));
  }, [items]);

  // 대분류 칩(기획 #2785) — 표 순서 · 글 = GET /reports/templates · 수 = 숨김 상태 뺀 줄 · 대분류가 하나뿐이면 칩 없음(categoryView.ts)
  const templateCatalog = useTemplateCatalog();
  const catChips = useMemo(() => categoryChips(items ?? [], templateCatalog), [items, templateCatalog]);

  const openItems = (items ?? []).filter((r) => !r.hidden);
  const favTotal = openItems.filter((r) => fav.value(r)).length;
  const counts = statusCounts(items ?? []);
  const hiddenLabels = (catalog?.states ?? [])
    .filter((s) => s.hidden)
    .map((s) => s.label)
    .join('·');
  const statusChips = (catalog?.states ?? []).filter(
    (s) => !s.hidden && (counts.byState[s.state] ?? 0) > 0,
  );
  const setView = (v: string) =>
    onStateChange({ ...state, statusView: state.statusView === v ? 'open' : v });

  // 필터 → 즐겨찾기 우선 정렬. 별도 고정 구역 없이 **같은 목록의 맨 위**로 올라온다.
  const filtered = useMemo(() => {
    const q = state.query.trim().toLowerCase();
    const list = (items ?? []).filter((r) => {
      // 숨김 상태는 기본 제외 — 상태 칩을 켜면 그 상태(또는 숨김 전체)만 본다(판정 = 서버가 준 hidden·stalled).
      if (!matchesStatusView(r, state.statusView)) return false;
      if (state.project != null && (r.project ?? NONE) !== state.project) return false;
      if (!matchesCategory(r, state.category)) return false;
      if (state.favOnly && !fav.value(r)) return false;
      if (q && !r.title.toLowerCase().includes(q) && !(r.name ?? '').toLowerCase().includes(q))
        return false;
      return true;
    });
    return list.sort((a, b) => {
      const fa = fav.value(a) ? 1 : 0;
      const fb = fav.value(b) ? 1 : 0;
      return fa !== fb ? fb - fa : b.id - a.id; // 서버 기본 정렬(id DESC) 유지
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, state.project, state.category, state.favOnly, state.statusView, state.query, fav.pending]);

  const favShown = filtered.filter((r) => fav.value(r)).length;

  if (error && !items) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!items) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;
  if (items.length === 0)
    return (
      <div className="p-6 text-xs text-gray-500">
        {onOpenKanban && (
          <div className="mb-3">
            <KanbanReportChip workspaceId={workspaceId} onOpen={onOpenKanban} />
          </div>
        )}
        {rich(L.empty, { tool: <code className="text-amber-300">register_report</code> })}
      </div>
    );

  return (
    <div className="p-6">
      {/* 툴바: 프로젝트 필터 · 즐겨찾기만 · 종료 · 검색 */}
      <div className="flex items-center gap-1.5 flex-wrap mb-4">
        {onOpenKanban && <KanbanReportChip workspaceId={workspaceId} onOpen={onOpenKanban} />}
        {buckets.length > 1 && (
          <>
            <span className="text-[11px] text-gray-500 mr-1">{L.project}</span>
            <FilterChip
              active={state.project == null}
              onClick={() => onStateChange({ ...state, project: null })}
              label={L.all}
              count={openItems.length}
            />
            {buckets.map((b) => (
              <FilterChip
                key={b.key}
                active={state.project === b.key}
                onClick={() => onStateChange({ ...state, project: b.key })}
                label={b.key === NONE ? L.unknownSource : b.key}
                count={b.count}
                muted={b.key === NONE}
              />
            ))}
          </>
        )}
        {catChips.length > 0 && (
          <>
            <span className="text-[11px] text-gray-500 mx-1">{L.category}</span>
            <FilterChip
              active={state.category == null}
              onClick={() => onStateChange({ ...state, category: null })}
              label={L.all}
              count={openItems.length}
            />
            {catChips.map((c) => (
              <FilterChip
                key={c.id}
                active={state.category === c.id}
                onClick={() => onStateChange({ ...state, category: c.id })}
                label={c.label}
                count={c.count}
              />
            ))}
          </>
        )}
        <button
          onClick={() => onStateChange({ ...state, favOnly: !state.favOnly })}
          title={L.favOnlyTitle}
          className={`text-[11px] rounded-full px-2.5 py-0.5 border transition ${
            state.favOnly
              ? 'bg-amber-900/60 border-amber-400 text-amber-300'
              : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-amber-300 hover:border-gray-500'
          }`}
        >
          {L.favOnly} <span className="opacity-60">{favTotal}</span>
        </button>
        {statusChips.map((s) => (
          <StatusChip
            key={s.state}
            active={state.statusView === s.state}
            onClick={() => setView(s.state)}
            label={s.label}
            count={counts.byState[s.state] ?? 0}
            title={s.meaning}
          />
        ))}
        {counts.stalled > 0 && (
          <StatusChip
            active={state.statusView === 'stalled'}
            onClick={() => setView('stalled')}
            label={L.stalled}
            count={counts.stalled}
            title={L.stalledTitle(catalog?.stallDays ?? 14)}
          />
        )}
        <StatusChip
          active={state.statusView === 'hidden'}
          onClick={() => setView('hidden')}
          label={L.hidden}
          count={counts.hidden}
          title={L.hiddenTitle(hiddenLabels || L.hiddenFallback)}
        />
        <div className="relative ml-auto flex items-center">
          <input
            type="search"
            value={state.query}
            onChange={(e) => onStateChange({ ...state, query: e.target.value })}
            placeholder={L.searchPlaceholder}
            className="text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1 pr-6 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500 w-56"
          />
          {state.query && (
            <button
              onClick={() => onStateChange({ ...state, query: '' })}
              title={L.clearSearch}
              className="absolute right-1 text-gray-500 hover:text-gray-300 text-xs px-1"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {cut && (
        <div className="text-[11px] text-amber-300 mb-3" role="status">
          ⚠ {cut}
        </div>
      )}

      {(state.query || state.favOnly || state.statusView !== 'open' || state.project != null || state.category != null) && (
        <div className="text-[11px] text-gray-500 mb-3">
          {rich(L.shownCount, { n: <b className="text-gray-300">{filtered.length}</b> })}
          {state.statusView !== 'open' && ` · ${viewLabel(state.statusView, catalog?.states)}`}
          {state.project != null &&
            L.projectFilter(state.project === NONE ? L.unknownSource : state.project)}
          {state.category != null && L.categoryFilter(categoryLabelOf(state.category, templateCatalog))}
          {state.favOnly && L.favFilter}
          {state.query && L.queryFilter(state.query)}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-6 text-xs text-gray-500">
          {state.query ? (
            rich(L.noMatch, { q: <b className="text-gray-300">{state.query}</b> })
          ) : state.statusView !== 'open' ? (
            L.noneInView(viewLabel(state.statusView, catalog?.states))
          ) : state.favOnly ? (
            L.noFavorites
          ) : (
            L.noneToShow
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((r, i) => (
            <ReportCard
              key={r.id}
              r={r}
              fav={fav.value(r)}
              tone={toneOf(r.status)}
              categoryLabel={categoryLabelOf(categoryOfRow(r), templateCatalog)}
              onOpen={() => onSelect(r.id, r.title)}
              onToggleFav={() => toggleFav(r, !fav.value(r))}
              onEditStatus={
                catalog && r.name
                  ? () => {
                      setEditingCat(null);
                      setEditing(editing === r.name ? null : r.name);
                    }
                  : undefined
              }
              onEditCategory={
                templateCatalog && r.name
                  ? () => {
                      setEditing(null);
                      setEditingCat(editingCat === r.name ? null : r.name);
                    }
                  : undefined
              }
              editor={
                templateCatalog && r.name && editingCat === r.name ? (
                  <CategoryEditor
                    workspaceId={workspaceId}
                    name={r.name}
                    current={categoryOfRow(r)}
                    chosen={isChosen(r)}
                    catalog={templateCatalog}
                    onCancel={() => setEditingCat(null)}
                    onDone={() => {
                      setEditingCat(null);
                      reload();
                    }}
                  />
                ) : catalog && r.name && editing === r.name ? (
                  <StatusEditor
                    workspaceId={workspaceId}
                    name={r.name}
                    catalog={catalog}
                    current={{
                      state: r.status ?? null,
                      reason: r.statusReason,
                      target: r.statusTarget,
                      decider: r.statusDecider,
                      reviewAt: r.statusReviewAt,
                    }}
                    onCancel={() => setEditing(null)}
                    onDone={() => {
                      setEditing(null);
                      reload();
                    }}
                  />
                ) : null
              }
              // 즐겨찾기가 끝나는 지점에만 얇은 점선 — 별도 섹션 헤더 없이 경계만 표시
              edgeAfter={i === favShown - 1 && favShown < filtered.length}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 카드 하나 — 내보내는 것은 시험(test/report-card-head.test.tsx)이 머리를 그려 보려고 */
export function ReportCard({
  r,
  fav,
  tone,
  onOpen,
  onToggleFav,
  onEditStatus,
  editor,
  edgeAfter,
  categoryLabel,
  onEditCategory,
}: {
  r: ReportMeta;
  fav: boolean;
  tone: string | undefined;
  /** 대분류 배지 글(서버 표의 이름 · 표를 못 받았으면 id) — 없으면 배지 없음 */
  categoryLabel?: string;
  /** 대분류 편집기 열기(name 있는 리포트 · 표를 받았을 때) — 없으면 배지는 글만 */
  onEditCategory?: () => void;
  onOpen: () => void;
  onToggleFav: () => void;
  onEditStatus?: () => void;
  editor: ReactNode;
  edgeAfter: boolean;
}) {
  const L = t().reports.cards;
  const muted = !!r.hidden;
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
        className={`relative text-left bg-gray-800 hover:bg-gray-700/60 hover:border-blue-500 border rounded-lg p-4 transition flex flex-col gap-2 cursor-pointer ${
          muted ? 'border-gray-700 opacity-75' : fav ? 'border-amber-400/40' : 'border-gray-700'
        }`}
      >
        {/* 머리 한 줄 = 제목 · #번호 · ★ · 상태. 옛 꼴은 ★ · 상태를 absolute 로 오른쪽 위에 띄우고 제목 줄엔 고정 여백(pr-12)만
            남겨, 단추 글이 길면(영어 'Status') ★ 가 번호 끝을 덮었다(11-14 소유자 화면). 이제 한 flex 줄 — 제목만 줄어들고
            (min-w-0 · 긴 낱말은 줄 바꿈) 번호 · 단추 묶음은 안 줄어든다: 폭 · 언어 · 글꼴이 어떻든 겹치지 않는다
            (시험 test/report-card-head.test.tsx — absolute · 음수 여백을 다시 들이면 빨강). */}
        <div className="flex items-start justify-between gap-2">
          <span className="flex-1 min-w-0 break-words text-sm font-semibold text-white line-clamp-2">
            <Label codeClassName="font-mono text-[0.9em] text-teal-300">{r.title}</Label>
          </span>
          <div className="flex items-center gap-0.5 flex-shrink-0">
            <span className="text-[10px] font-mono text-gray-500">#{r.id}</span>
            {r.name && !muted && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFav();
                }}
                aria-pressed={fav}
                title={fav ? L.unfav : L.pinFav}
                className={`text-sm leading-none p-1 rounded transition hover:scale-110 ${
                  fav ? 'text-amber-400' : 'text-gray-600 hover:text-amber-400'
                }`}
              >
                {fav ? '★' : '☆'}
              </button>
            )}
            {/* 상태 — 옛 종료 토글(✓)을 넓혔다: 초안·결정 대기·보류·확정·종료·이관·대체·폐기·철회.
                확정·종료는 여기(사용자)만 정한다 — 에이전트는 MCP set_report_status. */}
            {r.name && onEditStatus && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onEditStatus();
                }}
                title={L.editStatusTitle}
                className="text-[10px] leading-none px-1.5 py-1 rounded text-gray-500 hover:text-teal-300 hover:bg-gray-900"
              >
                {L.statusButton}
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {r.status && r.statusLabel && (
            <StatusBadge label={r.statusLabel} tone={tone} title={statusTitle(r)} />
          )}
          {r.stalled && <StatusBadge label={L.stalled} tone="warn" title={L.stalledBadgeTitle} />}
          {r.reviewOverdue && (
            <StatusBadge
              label={L.reviewOverdue}
              tone="warn"
              title={r.statusReviewAt ?? undefined}
            />
          )}
          {categoryLabel &&
            (onEditCategory ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onEditCategory();
                }}
                className={`text-[10px] bg-emerald-900/40 text-emerald-300 hover:bg-emerald-800/60 rounded px-1.5 py-0.5 ${
                  isChosen(r) ? 'ring-1 ring-emerald-400/70' : ''
                }`}
                title={`${isChosen(r) ? L.categoryChosenTitle(r.template) : L.categoryTitle(r.template)} · ${L.categoryEditTitle}`}
              >
                {categoryLabel}
              </button>
            ) : (
              <span
                className="text-[10px] bg-emerald-900/40 text-emerald-300 rounded px-1.5 py-0.5"
                title={isChosen(r) ? L.categoryChosenTitle(r.template) : L.categoryTitle(r.template)}
              >
                {categoryLabel}
              </span>
            ))}
          <span className="text-[10px] font-mono bg-gray-900 text-teal-300 rounded px-1.5 py-0.5">
            {r.template}
          </span>
          {r.project && (
            <span
              className="text-[10px] font-mono bg-indigo-900/40 text-indigo-300 rounded px-1.5 py-0.5"
              title={L.projectTitle(r.project)}
            >
              {r.project}
            </span>
          )}
          {r.name && (
            <span className="text-[10px] font-mono bg-gray-900 text-gray-400 rounded px-1.5 py-0.5">
              {r.name}
            </span>
          )}
          {r.versions != null && r.versions > 1 && (
            <span
              className="text-[10px] font-mono bg-blue-900/40 text-blue-300 rounded px-1.5 py-0.5"
              title={L.versionsTitle(r.versions)}
            >
              v{r.versions}
            </span>
          )}
        </div>
        {r.lapsedNotice && <div className="text-[10px] text-gray-500">{r.lapsedNotice}</div>}
        {editor}
        <div className="flex items-center justify-between text-[11px] text-gray-500 pt-2 border-t border-gray-700">
          <span className="truncate" title={r.agentId ?? undefined}>
            {r.agentId ?? <span className="italic text-gray-600">{L.unknownSource}</span>}
          </span>
          <span
            className="flex-shrink-0"
            title={r.createdAt ? fmtDateTime(r.createdAt) : undefined}
          >
            {r.createdAt ? fmtDate(r.createdAt) : '—'}
          </span>
        </div>
      </div>
      {edgeAfter && (
        <div className="col-span-full h-0 border-t border-dashed border-amber-400/25" />
      )}
    </>
  );
}

function FilterChip({
  active,
  onClick,
  label,
  count,
  muted,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  muted?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-[11px] rounded-full px-2.5 py-0.5 border transition ${
        active
          ? 'bg-blue-600 border-blue-500 text-white'
          : muted
            ? 'bg-gray-800 border-gray-700 text-gray-500 hover:text-gray-300'
            : 'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-500'
      }`}
    >
      {label} <span className="opacity-60">{count}</span>
    </button>
  );
}

function statusTitle(r: StatusRowFields): string | undefined {
  const L = t().reports.cards;
  const parts = [
    r.statusReason,
    r.statusTarget && L.targetPart(r.statusTarget),
    r.statusDecider && L.deciderPart(r.statusDecider),
  ];
  return parts.filter(Boolean).join(' · ') || undefined;
}

function StatusChip({
  active,
  onClick,
  label,
  count,
  title,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`text-[11px] rounded-full px-2.5 py-0.5 border transition ${
        active
          ? 'bg-slate-600 border-slate-400 text-white'
          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-gray-200 hover:border-gray-500'
      }`}
    >
      {label} <span className="opacity-60">{count}</span>
    </button>
  );
}

function viewLabel(view: string, states: { state: string; label: string }[] | undefined): string {
  const L = t().reports.cards;
  if (view === 'hidden') return L.hiddenView;
  if (view === 'stalled') return L.stalled;
  return states?.find((s) => s.state === view)?.label ?? view;
}
