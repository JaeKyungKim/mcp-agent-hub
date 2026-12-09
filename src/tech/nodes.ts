// tech-registry 커널 — 조직 전역 기술 노드의 공유 상수·필터·값 계산 (casing-neutral).
//
// MCP(snake_case)·REST(camelCase) 두 표면이 이 모듈의 값을 각자 edge에서 리네이밍한다
// (feature-guides/guide-view.ts 관례와 동일 — 값은 여기서 한 번, 표기는 표면에서). 그래서
// 필터·집계·직렬화 로직 수정이 한 곳에만 착지한다.
import { randomBytes } from 'node:crypto';
import { db } from '../db';
import { techNodes, techNodeCategories, techUsage, techGuideLinks, featureGuides } from '../db/schema';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getWorkspaceNodes, buildPathMap, subtreeIds, parseJsonArray } from '../feature-guides/nodes';
import { getAllCategoryNodes, normalizeCategoryPath, resolveCategoryPath, rootCategoryExists } from './category-nodes';

// LIKE 와일드카드(%, _, \)를 이스케이프해 사용자 입력을 **리터럴**로 매칭한다. 이스케이프 없이
// `%q%`/`cat/%`에 넣으면 'key_value'의 '_'나 '50%'의 '%'가 와일드카드가 되어 과매칭한다.
// 반환 패턴은 반드시 `... LIKE ? ESCAPE '\'`와 함께 써야 한다.
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// 루트 카테고리 — **런타임 진실은 DB(tech_categories, parent_id NULL)** 다: 루트 검증은 rootCategoryExists,
// 루트 목록은 listRootSlugs가 라이브로 준다(큐레이터가 set_tech_category로 추가/삭제 가능). 초기 6 루트 시드 = drizzle/0017
// (옛 문서용 상수 TOP_CATEGORIES 는 쓰는 곳이 없어 11-13 걷었다 · 리포트 #2211 하 3.9).

// 상태 링 — currency 신호(내구성 지식이라 git freshness 아님). 툴 레이어에서만 강제(DB CHECK 없음).
export const TECH_STATUSES = ['Adopt', 'Trial', 'Assess', 'Hold'] as const;
export type TechStatus = (typeof TECH_STATUSES)[number];

export type TechRow = typeof techNodes.$inferSelect;

/** 'tn_'+hex 안정 org-global id 발급 (feature_guides 'fg_' 관례와 대칭). */
export function genTechId(): string {
  return 'tn_' + randomBytes(9).toString('hex');
}

/** category 경로 정규화: '/'-구분, 세그먼트 트림, 빈 세그먼트 제거 — 정본 = category-nodes.ts normalizeCategoryPath(같은 규칙 하나). */
export function normalizeCategory(cat: string): string {
  return normalizeCategoryPath(cat);
}

/** 루트 세그먼트가 실재 루트 카테고리 노드인지 (DB 근거 — 하드코딩 대신 tech_categories). */
export function categoryRootOk(cat: string): boolean {
  const root = normalizeCategory(cat).split('/')[0];
  return rootCategoryExists(root);
}

/** tech_key 정규화 — 소문자 플랫 슬러그. 공백·'/'는 '-'로 접어 REST /tech/:key(단일 세그먼트)
 *  라우트가 항상 매칭되게 한다(tech_key는 category와 달리 계층이 아님). */
export function normalizeTechKey(key: string): string {
  return String(key ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s/]+/g, '-');
}

/** 서버 오늘 날짜 YYYY-MM-DD (UTC). review_date는 날짜만 저장하므로 시간대는 무시. */
export function todayYMD(): string {
  return new Date().toISOString().slice(0, 10);
}

/** review_date가 오늘보다 이전이면 overdue(검토 지남). YYYY-MM-DD 문자열 비교 = 시간순.
 *  currency 링의 "검토일" 축을 읽기 시점에 활성화 — 저장하지 않고 read-time 계산(freshness 관례와 대칭). */
export function isReviewOverdue(reviewDate: string | null | undefined, today: string = todayYMD()): boolean {
  return !!reviewDate && reviewDate < today;
}

// ─── 배치 로더 (N+1 회피) ─────────────────────────────────

/** 여러 노드의 카테고리를 한 번에 로드 → Map<techId, string[]>(정렬).
 *  멤버십은 category_id(불변) 저장 → 경로는 tech_categories 노드 체인에서 파생(buildPathMap). */
export function batchCategories(ids: string[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  if (!ids.length) return m;
  const rows = db.select().from(techNodeCategories).where(inArray(techNodeCategories.techId, ids)).all();
  if (!rows.length) return m;
  const pm = buildPathMap(getAllCategoryNodes());
  for (const r of rows) {
    const p = pm.get(r.categoryId);
    if (!p) continue; // 노드 사라짐(경합/스크럽) — 방어
    const arr = m.get(r.techId) ?? [];
    arr.push(p);
    m.set(r.techId, arr);
  }
  for (const v of m.values()) v.sort((a, b) => a.localeCompare(b));
  return m;
}

/** 여러 노드의 usage 스코프(ws/project 쌍)를 한 번에 → Map<techId, {workspace,project}[]>.
 *  FE가 이 쌍들의 합집합으로 ws/project 필터 facet을 클라이언트에서 구성한다(단일 fetch). */
export function batchUsage(ids: string[]): Map<string, { workspace: string; project: string }[]> {
  const m = new Map<string, { workspace: string; project: string }[]>();
  if (!ids.length) return m;
  const rows = db.select().from(techUsage).where(inArray(techUsage.techId, ids)).all();
  for (const r of rows) {
    const arr = m.get(r.techId) ?? [];
    arr.push({ workspace: r.workspaceId, project: r.project });
    m.set(r.techId, arr);
  }
  return m;
}

// ─── 단건 값 계산 ─────────────────────────────────────────

/** 노드의 카테고리 목록(정렬) — category_id → 경로 파생. */
export function loadCategories(techId: string): string[] {
  const rows = db.select().from(techNodeCategories).where(eq(techNodeCategories.techId, techId)).all();
  if (!rows.length) return [];
  const pm = buildPathMap(getAllCategoryNodes());
  return rows
    .map((r) => pm.get(r.categoryId))
    .filter((p): p is string => !!p)
    .sort((a, b) => a.localeCompare(b));
}

/** 노드의 usage 목록(누가 쓰나). */
export function loadUsage(techId: string) {
  return db
    .select()
    .from(techUsage)
    .where(eq(techUsage.techId, techId))
    .all()
    .map((u) => ({ workspace: u.workspaceId, project: u.project, note: u.note, createdAt: u.createdAt }));
}

/** supersedes 대상(이 기술이 대체하는 기존 노드)의 표시용 요약 — 디테일 '현재 대안'.
 *  supersedes_id가 없거나 대상이 삭제됐으면 null(delete_tech가 포인터를 NULL로 끊음). */
export function loadSupersedes(
  supersedesId: string | null,
): { techKey: string; title: string; status: string } | null {
  if (!supersedesId) return null;
  const s = db.select().from(techNodes).where(eq(techNodes.id, supersedesId)).get();
  return s ? { techKey: s.techKey, title: s.title, status: s.status } : null;
}

/** related(관련 기술) 링크 목록 — 저장된 tech_id 순서를 보존해 현재 techKey/title/status로 해석.
 *  삭제된 대상 id는 스킵(related는 FK 아닌 JSON이라 dangling이 무해; delete_tech가 누적을 스크럽).
 *  배치 조회로 N+1 회피(loadSupersedes의 배열판). */
export function loadRelated(relatedJson: string | null): { techKey: string; title: string; status: string }[] {
  const ids = parseJsonArray<string>(relatedJson);
  if (!ids.length) return [];
  const rows = db.select().from(techNodes).where(inArray(techNodes.id, ids)).all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is TechRow => !!r)
    .map((r) => ({ techKey: r.techKey, title: r.title, status: r.status }));
}

/** 링크된 feature_guide 목록 — 현재 경로/제목으로 해석(대상 이동에도 id 링크라 생존). */
export function loadGuideLinks(techId: string) {
  const links = db.select().from(techGuideLinks).where(eq(techGuideLinks.techId, techId)).all();
  const pmCache = new Map<string, Map<string, string>>();
  return links.map((l) => {
    const g = db.select().from(featureGuides).where(eq(featureGuides.id, l.featureGuideId)).get();
    if (!g) return { id: l.featureGuideId, workspace: null, path: null, title: null, exists: false };
    let pm = pmCache.get(g.workspaceId);
    if (!pm) {
      pm = buildPathMap(getWorkspaceNodes(g.workspaceId));
      pmCache.set(g.workspaceId, pm);
    }
    return { id: g.id, workspace: g.workspaceId, path: pm.get(g.id) ?? g.slug, title: g.title ?? null, exists: true };
  });
}

/** casing-neutral 상세 값 (node + 카테고리 + usage + 가이드 링크). edge에서 리네이밍. */
export function assembleTechDetail(row: TechRow) {
  return {
    id: row.id,
    techKey: row.techKey,
    title: row.title,
    summary: row.summary,
    rationale: row.rationale,
    tradeoffs: row.tradeoffs,
    refs: parseJsonArray<string>(row.refs),
    status: row.status,
    reviewDate: row.reviewDate,
    reviewOverdue: isReviewOverdue(row.reviewDate),
    supersedesId: row.supersedesId,
    supersedes: loadSupersedes(row.supersedesId),
    related: loadRelated(row.related),
    author: row.author,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    categories: loadCategories(row.id),
    usage: loadUsage(row.id),
    guideLinks: loadGuideLinks(row.id),
  };
}

// ─── 리스트/검색 쿼리 ─────────────────────────────────────

export interface TechQuery {
  category?: string; // 정확 일치 또는 하위(startsWith category+'/')
  status?: string;
  workspace?: string; // usage 기반: 이 워크스페이스가 쓰는 기술
  project?: string; // usage 기반
  q?: string; // title/summary/rationale/tradeoffs/tech_key LIKE
  limit?: number;
}

/** 필터 적용 후 노드 행 목록(updatedAt 최신순). category·usage 필터는 조인 테이블 기반. */
export function queryTechNodes(query: TechQuery): TechRow[] {
  const conds = [];
  if (query.status) conds.push(eq(techNodes.status, query.status));
  if (query.q) {
    const p = `%${escapeLike(query.q)}%`;
    conds.push(
      or(
        sql`${techNodes.title} like ${p} escape '\\'`,
        sql`${techNodes.techKey} like ${p} escape '\\'`,
        sql`${techNodes.summary} like ${p} escape '\\'`,
        sql`${techNodes.rationale} like ${p} escape '\\'`,
        sql`${techNodes.tradeoffs} like ${p} escape '\\'`,
      ),
    );
  }
  let rows = db
    .select()
    .from(techNodes)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(techNodes.updatedAt))
    .all();

  if (query.category) {
    // 경로 → 노드 → 서브트리 id(자기 + 하위). 멤버십은 category_id 저장이므로 "정확 + 하위"를
    // 노드 서브트리로 해석(과거 문자열 prefix LIKE와 동일 의미, rename에도 견고).
    const node = resolveCategoryPath(normalizeCategory(query.category));
    if (!node) {
      rows = []; // 미존재 카테고리 → 매칭 없음
    } else {
      const subIds = subtreeIds(getAllCategoryNodes(), node.id);
      const catRows = db
        .select()
        .from(techNodeCategories)
        .where(inArray(techNodeCategories.categoryId, subIds))
        .all();
      const ids = new Set(catRows.map((c) => c.techId));
      rows = rows.filter((r) => ids.has(r.id));
    }
  }

  if (query.workspace || query.project) {
    const uconds = [];
    if (query.workspace) uconds.push(eq(techUsage.workspaceId, query.workspace));
    if (query.project) uconds.push(eq(techUsage.project, query.project));
    const usedIds = new Set(
      db.select().from(techUsage).where(and(...uconds)).all().map((u) => u.techId),
    );
    rows = rows.filter((r) => usedIds.has(r.id));
  }

  if (query.limit && query.limit > 0) rows = rows.slice(0, query.limit);
  return rows;
}

/** casing-neutral 요약 값 목록 (리스트/트리용 — 카테고리 + usage 스코프 배치). */
export function assembleTechSummaries(rows: TechRow[]) {
  const ids = rows.map((r) => r.id);
  const cats = batchCategories(ids);
  const usage = batchUsage(ids);
  const today = todayYMD(); // 한 번 스냅샷 → 목록 전체에 동일 기준 적용
  return rows.map((r) => {
    const u = usage.get(r.id) ?? [];
    return {
      id: r.id,
      techKey: r.techKey,
      title: r.title,
      summary: r.summary,
      status: r.status,
      reviewDate: r.reviewDate,
      reviewOverdue: isReviewOverdue(r.reviewDate, today),
      categories: cats.get(r.id) ?? [],
      usage: u,
      usageCount: u.length,
      updatedAt: r.updatedAt,
    };
  });
}

/** 전체 카테고리 경로 + 건수 (모든 노드 포함 — 빈 루트/카테고리도 0으로 노출; 관리 패널이 타깃).
 *  경로는 tech_categories 노드 트리에서 파생, count는 **하위포함** distinct tech 수 —
 *  queryTechNodes의 category 필터(자기 + 서브트리)와 의미 일치. 멤버십의 category 노드에서 루트까지
 *  올라가며 각 조상 경로에 techId를 기여(노드 단위 dedup). */
export function allCategories(): { category: string; count: number; title: string | null }[] {
  const nodes = getAllCategoryNodes();
  const pm = buildPathMap(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const counts = new Map<string, Set<string>>(); // path -> distinct techId (하위포함)
  const memberships = db.select().from(techNodeCategories).all();
  for (const mrow of memberships) {
    let cur: string | null = mrow.categoryId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const p = pm.get(cur);
      if (p) {
        let s = counts.get(p);
        if (!s) {
          s = new Set();
          counts.set(p, s);
        }
        s.add(mrow.techId);
      }
      cur = byId.get(cur)?.parentId ?? null;
    }
  }
  return nodes
    .map((n) => {
      const p = pm.get(n.id) ?? n.slug;
      return { category: p, count: counts.get(p)?.size ?? 0, title: n.title };
    })
    .sort((a, b) => a.category.localeCompare(b.category));
}
