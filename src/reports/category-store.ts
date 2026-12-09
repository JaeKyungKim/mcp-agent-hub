// 리포트 대분류 서비스 — 읽기 · 쓰기 한 곳(drizzle/0049 report_categories · 기획 리포트 #2785 P2 · P3).
// 규칙(대분류 이름 · 템플릿 기본값)은 templates.ts — 여기는 읽고 쓰는 자리다. 목록 SQL 조각은 category-sql.ts(store.ts 가 붙인다).
//
// 대분류 = 고른 줄(이 표) › 그 name 최신 판의 템플릿 기본값. 등록은 이 표에 쓰지 않는다(템플릿을 고르면 대분류가 따라온다 — 줄이 없으면
// 다음 판의 템플릿이 정한다). 쓰는 곳 = 이 파일 하나(immediate 트랜잭션) — 부르는 길 둘:
//   · 사람 = 대시보드 리포트 카드 → REST PUT /workspaces/:ws/reports/category(11-23 소유자 "A안 대시보드만" · set_by 'user' · via dashboard ·
//     ip · ua 로그 — 상태 PUT 과 같은 꼴) · 고른 값 지우기 = category 'default'(CATEGORY_DEFAULT — 상태의 active 와 같은 꼴)
//   · 옛 문서 분류 넣기 = scripts/import-report-categories.ts → importReportCategories(via import)
// ⛔ MCP 툴은 없다(B안 아님) — 에이전트는 템플릿(register_report template)으로만 정한다.
import { db, sqlite } from '../db';
import { CATEGORY_DEFAULT, REPORT_CATEGORIES, categoryOfTemplate, isCategory, type ReportCategory } from './templates';
import { tr } from '../i18n';

export interface CategoryRow {
  category: ReportCategory;
  setBy: string;
  setVia: string;
  setAt: string;
}

export type CategoryVia = 'import' | 'dashboard';

function readRow(ws: string, name: string): CategoryRow | null {
  const r = sqlite
    .prepare('SELECT category, set_by AS setBy, set_via AS setVia, set_at AS setAt FROM report_categories WHERE workspace_id = ? AND name = ?')
    .get(ws, name) as { category: string; setBy: string; setVia: string; setAt: string } | undefined;
  // 표 밖 이름(손으로 넣은 줄)은 없는 셈 — 템플릿 기본값으로(목록 SQL 은 그대로 싣지만 서비스는 표의 이름만 돌려준다)
  return r && isCategory(r.category) ? { ...r, category: r.category } : null;
}

const latestOf = (ws: string, name: string) =>
  sqlite.prepare('SELECT id, template FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT 1').get(ws, name) as
    | { id: number; template: string }
    | undefined;

/** 그 name 최신 판의 템플릿 — 없으면 null(register_report 가 template 을 뺐을 때 이어받는 값) */
export function latestTemplateOf(ws: string, name: string): string | null {
  return latestOf(ws, name)?.template ?? null;
}

/** 지금 대분류 — 고른 줄 › 최신 판 템플릿의 기본값 · 리포트가 없으면 null(목록 SQL 의 CATEGORY_SQL 과 같은 규칙 — 시험이 둘을 견준다) */
export function categoryOf(ws: string, name: string): ReportCategory | null {
  const latest = latestOf(ws, name);
  if (!latest) return null;
  return readRow(ws, name)?.category ?? categoryOfTemplate(latest.template);
}

export type SetCategoryResult =
  | {
      ok: true;
      changed: boolean;
      workspace: string;
      name: string;
      /** 바꾸기 전 대분류(고른 줄 › 템플릿 기본값) */
      before: ReportCategory;
      /** 바꾼 뒤 대분류(지우기면 템플릿 기본값) */
      category: ReportCategory;
      /** 바꾼 뒤 고른 줄이 있나(false = 템플릿 기본값을 따라간다) */
      chosen: boolean;
    }
  | { ok: false; code: 'category_invalid' | 'report_not_found'; message: string };

/**
 * 한 트랜잭션 안에서(부르는 쪽이 연다) — 같은 값이면 쓰지 않는다 · 고른 값 = 줄(템플릿 기본값과 같아도 고른 것이면 줄로 남긴다) ·
 * CATEGORY_DEFAULT = 줄을 지운다(없으면 쓰기 0).
 */
function setInTx(ws: string, name: string, category: string, actor: { id: string; via: CategoryVia }, at: string): SetCategoryResult {
  const clear = category === CATEGORY_DEFAULT;
  if (!clear && !isCategory(category)) {
    return { ok: false, code: 'category_invalid', message: tr`대분류 ${JSON.stringify(category)} 는 없습니다 — ${REPORT_CATEGORIES.join(' · ')} 중에서.` };
  }
  const latest = latestOf(ws, name);
  if (!latest) return { ok: false, code: 'report_not_found', message: tr`${ws} 에 name="${name}" 리포트가 없습니다.` };
  const row = readRow(ws, name);
  const fallback = categoryOfTemplate(latest.template);
  const before = row?.category ?? fallback;
  if (clear) {
    if (!row) return { ok: true, changed: false, workspace: ws, name, before, category: fallback, chosen: false };
    sqlite.prepare('DELETE FROM report_categories WHERE workspace_id = ? AND name = ?').run(ws, name);
    return { ok: true, changed: true, workspace: ws, name, before, category: fallback, chosen: false };
  }
  if (row && row.category === category) return { ok: true, changed: false, workspace: ws, name, before, category, chosen: true };
  sqlite
    .prepare(
      `INSERT INTO report_categories (workspace_id, name, category, set_by, set_via, set_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, name) DO UPDATE SET category = excluded.category, set_by = excluded.set_by, set_via = excluded.set_via, set_at = excluded.set_at`,
    )
    .run(ws, name, category, actor.id, actor.via, at);
  return { ok: true, changed: true, workspace: ws, name, before, category: category as ReportCategory, chosen: true };
}

/** 대분류 고르기 · 지우기(CATEGORY_DEFAULT) — 그 name 의 리포트가 있어야 한다 · 같은 값이면 쓰지 않는다(changed=false) */
export function setReportCategory(ws: string, name: string, category: string, actor: { id: string; via: CategoryVia }): SetCategoryResult {
  const at = new Date().toISOString();
  return db.transaction(() => setInTx(ws, name, category, actor, at), { behavior: 'immediate' });
}

// ── 옛 문서 분류 넣기(P3 · 어림 분류표를 소유자가 고친 뒤 한 번에) ─────────────────────────────────────────────────
export interface ImportRow {
  /** 표의 줄 번호(1 = 머리 다음 첫 줄 · 알리기용) */
  line: number;
  workspace: string;
  name: string;
  /** 정리된 대분류 이름 · 못 읽었으면 null(raw 에 원래 글) */
  category: ReportCategory | null;
  raw: string;
}

export type ImportOutcome =
  | 'set' // 새로 고름(줄 없음 · 템플릿 기본값과 다름)
  | 'change' // 고른 줄이 있는데 다른 값
  | 'same' // 고른 줄이 같은 값
  | 'default' // 줄 없음 · 템플릿 기본값과 같음 → 쓰지 않는다(다음 판의 템플릿을 따라가게 남긴다)
  | 'not_found' // 그 name 의 리포트가 없다
  | 'bad_category' // 대분류를 못 읽음
  | 'duplicate'; // 같은 문서가 표에 두 번(뒤 줄) — 앞 줄이 이긴다

export interface ImportSummary {
  applied: boolean;
  rows: number;
  counts: Record<ImportOutcome, number>;
  /** 대분류별 쓸(쓴) 수 */
  byCategory: Partial<Record<ReportCategory, number>>;
  /** 알릴 줄(못 읽음 · 없음 · 겹침) — 앞 50 */
  problems: { line: number; workspace: string; name: string; outcome: ImportOutcome; raw?: string }[];
}

function planOne(r: ImportRow): ImportOutcome {
  if (!r.category) return 'bad_category';
  const latest = latestOf(r.workspace, r.name);
  if (!latest) return 'not_found';
  const row = readRow(r.workspace, r.name);
  if (row) return row.category === r.category ? 'same' : 'change';
  return categoryOfTemplate(latest.template) === r.category ? 'default' : 'set';
}

/**
 * 분류표 넣기 — `apply` 가 아니면 읽기만(말림 · 무엇을 쓸지 센다). `apply` 면 **한 immediate 트랜잭션**에서 다시 세고 쓴다(셈과 쓰기 사이에
 * 남이 끼지 않게 · 하나라도 던지면 아무것도 안 쓴다). ⛔ 못 읽은 대분류가 하나라도 있으면 쓰지 않는다(표를 고치고 다시 — 부르는 쪽이 본다).
 * 멱등 — 같은 표를 다시 넣으면 모두 same · default(쓰기 0).
 */
export function importReportCategories(rows: readonly ImportRow[], opts: { apply: boolean; actor?: string }): ImportSummary {
  const run = (write: boolean): ImportSummary => {
    const counts = { set: 0, change: 0, same: 0, default: 0, not_found: 0, bad_category: 0, duplicate: 0 } satisfies Record<ImportOutcome, number>;
    const byCategory: Partial<Record<ReportCategory, number>> = {};
    const problems: ImportSummary['problems'] = [];
    const seen = new Set<string>();
    const at = new Date().toISOString();
    for (const r of rows) {
      const key = JSON.stringify([r.workspace, r.name]);
      let o: ImportOutcome = seen.has(key) ? 'duplicate' : planOne(r);
      seen.add(key);
      if ((o === 'set' || o === 'change') && write) {
        const res = setInTx(r.workspace, r.name, r.category as string, { id: opts.actor ?? 'import', via: 'import' }, at);
        if (!res.ok) o = res.code === 'report_not_found' ? 'not_found' : 'bad_category';
      }
      counts[o]++;
      if (o === 'set' || o === 'change') byCategory[r.category as ReportCategory] = (byCategory[r.category as ReportCategory] ?? 0) + 1;
      if ((o === 'not_found' || o === 'bad_category' || o === 'duplicate') && problems.length < 50) {
        problems.push({ line: r.line, workspace: r.workspace, name: r.name, outcome: o, ...(o === 'bad_category' ? { raw: r.raw } : {}) });
      }
    }
    return { applied: write, rows: rows.length, counts, byCategory, problems };
  };
  if (!opts.apply) return run(false);
  if (rows.some((r) => !r.category)) return run(false); // 못 읽은 대분류 — 쓰지 않는다(applied=false)
  return db.transaction(() => run(true), { behavior: 'immediate' });
}
