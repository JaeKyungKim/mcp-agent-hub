// 리포트 대분류 — 목록 SQL 조각(순수 · DB 를 열지 않는다). REST /workspaces/:ws/reports 와 MCP list_reports 가 같은 조각을 쓴다(store.ts 의
// REPORT_MARK_JOINS · REPORT_MARK_COLS 에 붙는다 — 두 표면이 같은 규칙).
// 대분류 = report_categories 의 줄(고른 것 · drizzle/0049) › 그 행(= 그 name 의 최신 판)의 템플릿 기본값(templates.ts — 목록 밖 = 일반).
// 대분류 · 템플릿 이름은 표(REPORT_CATEGORIES · TEMPLATE_RULES)에서만 SQL 로 들어간다 — 모르는 이름은 부르는 쪽이 unknownCategories 로 먼저 거절한다.
import { GENERAL_CATEGORY, REPORT_CATEGORIES, TEMPLATE_RULES } from './templates';

/** 쓰는 쪽: `FROM reports r … ${CATEGORY_JOIN}` — r 은 목록의 그 행(그 name 의 최신본 · name 없는 행은 줄이 없어 템플릿 기본값) */
export const CATEGORY_JOIN = `LEFT JOIN report_categories rc ON rc.workspace_id = r.workspace_id AND rc.name = r.name`;

const SAFE = /^[a-z][a-z0-9-]*$/;
const lit = (s: string) => {
  // 표의 이름만 들어온다 — 그래도 따옴표 하나 섞이면 SQL 이 바뀌니 꼴을 본다(던지면 기동 · 시험에서 바로 보인다)
  if (!SAFE.test(s)) throw new Error(`category-sql: 안전하지 않은 이름 ${JSON.stringify(s)}`);
  return `'${s}'`;
};

/** 템플릿 → 기본 대분류(CASE) — 목록 밖 템플릿 = 일반 */
export const TEMPLATE_CATEGORY_SQL = `CASE r.template ${TEMPLATE_RULES.map((t) => `WHEN ${lit(t.id)} THEN ${lit(t.category)}`).join(' ')} ELSE ${lit(GENERAL_CATEGORY)} END`;

/** 지금 대분류 — 고른 줄 › 템플릿 기본값 */
export const CATEGORY_SQL = `COALESCE(rc.category, ${TEMPLATE_CATEGORY_SQL})`;

/** 목록 칸 — category(지금 대분류 · 한 칸만 — 줄마다 붙어 MCP list_reports 응답이 커지지 않게) */
export const CATEGORY_COLS = `${CATEGORY_SQL} AS category`;

/**
 * 고른 줄이 있나(1) · 템플릿 기본값(0) — **REST 목록만** 싣는다(대시보드 카드의 "템플릿 기본값으로" 단추 · 배지 설명).
 * MCP list_reports 는 싣지 않는다(줄마다 붙어 응답이 커진다 · 에이전트는 바꾸는 길이 없다 — 11-23 소유자 A안).
 */
export const CATEGORY_CHOSEN_COL = `CASE WHEN rc.category IS NULL THEN 0 ELSE 1 END AS categoryChosen`;

/** 목록 거르개 — 주면 그 대분류만(빈 배열 = 거르지 않음) · 표에 있는 이름만 SQL 에 들어간다 */
export function categoryFilterSql(categories: readonly string[] | undefined): string {
  if (!categories || categories.length === 0) return '';
  const ok = categories.filter((c) => (REPORT_CATEGORIES as readonly string[]).includes(c));
  return ok.length ? `AND ${CATEGORY_SQL} IN (${ok.map(lit).join(', ')})` : 'AND 0';
}

/** 모르는 대분류 이름 — 거르개 인자 검사(조용히 버리지 않는다) */
export function unknownCategories(categories: readonly string[]): string[] {
  return categories.filter((c) => !(REPORT_CATEGORIES as readonly string[]).includes(c));
}
