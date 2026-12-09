// 리포트 대분류 칩 · 고르기 — 순수(그리기 없음 · 시험 test/report-category-view.test.ts · 그리기 = CategoryBits.tsx).
// 대분류는 서버가 정해 준 값만 쓴다(목록 행의 category = 고른 줄 › 최신 판 템플릿의 기본값 · src/reports/category-sql.ts) — 화면에서 템플릿 →
// 대분류를 다시 짜지 않는다. 칩 순서 · 글 = GET /reports/templates 의 categories(요청 언어 · src/reports/catalog.ts categoryList).

/** GET /reports/templates — 대분류 표 · 템플릿 목록(이름 · 대분류 · 한 줄) · clear = 고른 값 지우기 값(상태 표의 clear 와 같은 꼴) */
export interface TemplateCatalog {
  categories: { id: string; label: string }[];
  templates: { id: string; category: string; title: string; description: string }[];
  clear?: string;
}

/** 서버가 category 를 안 실은 줄(배포 창의 옛 서버) = 일반 — 서버의 목록 밖 기본값과 같다 */
export const FALLBACK_CATEGORY = 'general';

export const categoryOfRow = (r: { category?: string | null }): string => r.category || FALLBACK_CATEGORY;

/** 이 줄이 고른 대분류에 드나 — null = 전체 */
export function matchesCategory(r: { category?: string | null }, picked: string | null): boolean {
  return picked == null || categoryOfRow(r) === picked;
}

/**
 * 칩 — 표 순서대로 · 수가 있는 대분류만(숨김 상태 줄은 세지 않는다 — 기본 목록과 칩 수가 어긋나지 않게 · 프로젝트 칩과 같은 결).
 * 표에 없는 대분류(서버가 더 새것)는 뒤에 그 id 로. 대분류가 하나뿐이면 빈 배열(거를 것이 없다).
 */
export function categoryChips(
  rows: readonly { category?: string | null; hidden?: boolean }[],
  catalog: TemplateCatalog | null,
): { id: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (r.hidden) continue;
    const c = categoryOfRow(r);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  if (counts.size < 2) return [];
  const known = catalog?.categories ?? [];
  const out = known.filter((c) => counts.has(c.id)).map((c) => ({ id: c.id, label: c.label, count: counts.get(c.id) ?? 0 }));
  for (const [id, count] of counts) if (!known.some((c) => c.id === id)) out.push({ id, label: id, count });
  return out;
}

// ── 고르기(사람만 · 대시보드 카드 · 11-23 소유자 A안) — 서버 = PUT /workspaces/:ws/reports/category(src/api/routes/reports.ts) ──

/** 고르기 주소 */
export const categoryUrl = (workspaceId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}/reports/category`;

/** 고르기 본문 — 표의 대분류 id */
export const categoryBody = (name: string, category: string) => ({ name, category });

/**
 * 지우기 본문 — 값은 서버 표의 clear(화면이 글자를 다시 짜지 않는다 · 상태 편집기가 catalog.clear 를 쓰는 것과 같다).
 * 표에 clear 가 없으면(배포 창의 옛 서버 — 그 서버엔 고르는 길도 없다) null = 지우기 단추를 안 그린다.
 */
export function clearBody(name: string, catalog: TemplateCatalog | null): { name: string; category: string } | null {
  return catalog?.clear ? { name, category: catalog.clear } : null;
}

/** 고른 줄이 있나 — 서버 목록 칸 categoryChosen(SQLite 0 · 1) · 칸 없음(옛 서버) = 없음 */
export const isChosen = (r: { categoryChosen?: number | boolean | null }): boolean => !!r.categoryChosen;

/** 대분류 이름(그때 언어) — 표를 아직 못 받았거나 모르면 id */
export function categoryLabelOf(id: string, catalog: TemplateCatalog | null): string {
  return catalog?.categories.find((c) => c.id === id)?.label ?? id;
}
