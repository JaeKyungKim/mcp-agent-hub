// Tech registry FE 타입 + 헬퍼 + 상수 — 컴포넌트 파일 밖에 둬 react-refresh/only-export-components를
// 만족시킨다(projectScope.ts 관례). 값 계산은 서버 커널(src/tech/nodes.ts)이 하고, 여기선 wire 타입만.
import { liveTable, t } from '../../i18n';
import { fmtNum } from '../../i18n/format';

/** GET /tech — total · truncated are missing on an older hub */
export interface TechListResponse {
  data: TechSummary[];
  categoriesTop: string[];
  total?: number;
  limit?: number;
  truncated?: boolean;
}

/** One line when the hub cut the list at its limit — null when nothing is missing or the hub does not say (audit #3780 D-5) */
export function techTruncationNote(res: Pick<TechListResponse, 'data' | 'total' | 'truncated'> | null | undefined): string | null {
  if (!res?.truncated || typeof res.total !== 'number') return null;
  const shown = res.data.length;
  return t().tech.page.truncated(fmtNum(shown), fmtNum(res.total), fmtNum(res.total - shown));
}

export interface TechUsageRef {
  workspace: string;
  project: string;
}

export interface TechSummary {
  id: string;
  techKey: string;
  title: string;
  summary: string | null;
  status: string;
  reviewDate: string | null;
  reviewOverdue: boolean;
  categories: string[];
  usage: TechUsageRef[];
  usageCount: number;
  updatedAt: string | null;
}

export interface TechUsageRow {
  workspace: string;
  project: string;
  note: string | null;
  createdAt: string | null;
}

export interface TechGuideLink {
  id: string;
  workspace: string | null;
  path: string | null;
  title: string | null;
  exists: boolean;
}

// supersedes 대상(이 기술이 대체하는 기존 노드) — 디테일 '대체 대상'. 커널 assembleTechDetail 조인.
export interface TechSupersedes {
  techKey: string;
  title: string;
  status: string;
}

// related(관련 기술·see-also) — supersedes와 같은 표시 형태지만 방향 없는 "관련" 링크(계보 아님).
// 커널 loadRelated 조인(저장 순서 보존, 삭제 대상은 스킵).
export interface TechRelated {
  techKey: string;
  title: string;
  status: string;
}

export interface TechDetail {
  id: string;
  techKey: string;
  title: string;
  summary: string | null;
  rationale: string | null;
  tradeoffs: string | null;
  refs: string[];
  status: string;
  reviewDate: string | null;
  reviewOverdue: boolean;
  // supersedesId(raw)는 FE에서 안 씀 — 'supersedes' 조인 객체가 유일 소비처(대체 대상 렌더).
  // 원시 id는 REST/MCP wire엔 여전히 있으나(supersedes_id) FE 타입엔 dead라 제외.
  supersedes: TechSupersedes | null;
  related: TechRelated[];
  author: string | null;
  categories: string[];
  usage: TechUsageRow[];
  guideLinks: TechGuideLink[];
  createdAt: string | null;
  updatedAt: string | null;
}

// 상태 링 pill — currency 신호(FreshnessBadge의 Record-map 관례). git freshness 아님.
export const STATUS_RING: Record<string, { label: string; cls: string; dot: string }> = {
  Adopt: { label: 'Adopt', cls: 'bg-green-900/40 text-green-300 border-green-700/50', dot: 'bg-green-400' },
  Trial: { label: 'Trial', cls: 'bg-blue-900/40 text-blue-300 border-blue-700/50', dot: 'bg-blue-400' },
  Assess: { label: 'Assess', cls: 'bg-yellow-900/40 text-yellow-300 border-yellow-700/50', dot: 'bg-yellow-400' },
  Hold: { label: 'Hold', cls: 'bg-red-900/40 text-red-300 border-red-700/50', dot: 'bg-red-400' },
};
export const STATUS_ORDER = ['Adopt', 'Trial', 'Assess', 'Hold'];

// 디테일 사이드바의 세로 상태 링 스테퍼 순서 — 성숙도 진행(평가→시험→채택), Hold(보류·지양)는 말미.
// STATUS_ORDER(리스트 칩·채택 우선)와 별개: 스테퍼는 "지금 이 기술이 링의 어디쯤인가"를 보여준다.
export const STATUS_STEPPER = ['Assess', 'Trial', 'Adopt', 'Hold'];

// 각 상태 링의 한 줄 의미 — 사이드바 '상태' 헤드라인 보조. currency stance(git freshness 아님).
// 글 = 사전(i18n/ko/tech.ts scope.statusMeaning) · 읽을 때마다 지금 언어(liveTable — 키 · in · entries 는 표 그대로).
export const STATUS_MEANING: Record<string, string> = liveTable((d) => d.tech.scope.statusMeaning);

export function ringOf(status: string): { label: string; cls: string; dot: string } {
  return STATUS_RING[status] ?? { label: status, cls: 'bg-gray-800 text-gray-300 border-gray-700', dot: 'bg-gray-500' };
}

export function meaningOf(status: string): string {
  return STATUS_MEANING[status] ?? status;
}

/** tech가 category(정확 또는 하위 경로)에 속하는가. */
export function inCategory(t: TechSummary, category: string | null): boolean {
  if (!category) return true;
  return t.categories.some((c) => c === category || c.startsWith(`${category}/`));
}

/** tech가 (workspace[, project]) usage 스코프에 매칭되는가 (usage 기반 facet 필터). */
export function usesScope(t: TechSummary, workspace: string | null, project: string | null): boolean {
  if (!workspace) return true;
  return t.usage.some((u) => u.workspace === workspace && (!project || u.project === project));
}
