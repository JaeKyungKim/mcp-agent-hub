// Tech 카테고리 위키모델 커널 — 노드/경로 DB 프리미티브 (tools · REST · 백필 스크립트 공유).
//
// feature_guides 노드 모델(src/feature-guides/nodes.ts)의 tech 판: 안정 id 노드(id·parent_id·slug),
// 경로는 parent 체인 파생(저장 안 함). feature_guides와 달리 workspace 축 없음(조직 전역)·콘텐츠
// 없음(구조 라벨). 순수 tree 계산(buildPathMap·subtreeIds·wouldCycle)은 feature-guides/nodes.ts의
// PathNode-제네릭 함수를 그대로 재사용한다(중복 제거) — tech_categories 행이 PathNode 최소형을 만족.
import { randomBytes } from 'node:crypto';
import { db } from '../db';
import { techCategories, techNodeCategories } from '../db/schema';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { buildPathMap, slugSegments, subtreeIds, wouldCycle } from '../feature-guides/nodes';
import { tr } from '../i18n';

export type CategoryNode = typeof techCategories.$inferSelect;

// 경로 정규화 — '/'-구분, 트림, 빈 세그먼트 제거 후 재결합. 세그먼트 나누기는 기능 가이드 경로와 같은 함수 하나
// (feature-guides/nodes.ts slugSegments — 리포트 #2211 §05 · 묶음 G3) · tech/nodes.ts normalizeCategory 는 이 함수를 부른다
// (그쪽이 이 모듈을 가져오므로 반대 방향은 순환 import).
export function normalizeCategoryPath(path: string): string {
  return slugSegments(path).join('/');
}

// CRUD 서비스 결과 — MCP(snake)·REST(camel) 두 표면이 각자 매핑. ok=성공 payload, 아니면 code+message(+extra).
export type CatResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: string; message: string; extra?: Record<string, unknown> };

// 'tc_' + 18 hex 안정 정체성 id. 6고정 루트 시드는 'tc_<slug>'(0017) — 둘 다 'tc_' 접두(무해한 혼재).
export function genCategoryId(): string {
  return 'tc_' + randomBytes(9).toString('hex');
}

// 전체 카테고리 노드(1회 로드 → 메모리 tree 계산용 — 조직 전역 소규모).
export function getAllCategoryNodes(): CategoryNode[] {
  return db.select().from(techCategories).all();
}

// (parent, slug) 자식 1개 — parent=null은 IS NULL로 매칭(루트). 형제 유일 인덱스와 대응.
export function findCatChild(parentId: string | null, slug: string): CategoryNode | undefined {
  return db
    .select()
    .from(techCategories)
    .where(
      and(
        parentId === null ? isNull(techCategories.parentId) : eq(techCategories.parentId, parentId),
        eq(techCategories.slug, slug),
      ),
    )
    .get();
}

// 경로 → 노드(정확 매칭). 중간에 끊기면 null.
export function resolveCategoryPath(path: string): CategoryNode | null {
  const segs = slugSegments(path);
  if (!segs.length) return null;
  let parentId: string | null = null;
  let node: CategoryNode | undefined;
  for (const seg of segs) {
    node = findCatChild(parentId, seg);
    if (!node) return null;
    parentId = node.id;
  }
  return node ?? null;
}

// 경로의 모든 세그먼트를 노드로 보장(없으면 생성) → leaf 노드 id 반환. 루트 세그먼트도 자동 생성하므로,
// "기존 루트만 허용"이 필요한 호출측(set_tech)은 categoryRootOk로 루트를 먼저 게이트한 뒤 호출한다.
// slug만 채운다(title은 선택 — CRUD 툴에서 설정). db 직접 사용(멱등·트랜잭션 밖에서 노드 미리 확보용).
export function ensureCategoryPath(path: string): string | null {
  const segs = slugSegments(path);
  if (!segs.length) return null;
  let parentId: string | null = null;
  for (const seg of segs) {
    const existing = findCatChild(parentId, seg);
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const id = genCategoryId();
    const now = new Date().toISOString();
    db.insert(techCategories).values({ id, parentId, slug: seg, createdAt: now, updatedAt: now }).run();
    parentId = id;
  }
  return parentId;
}

// 루트 slug(parent_id NULL) 존재 여부 — categoryRootOk의 DB 근거. 루트 세그먼트가 실재 루트 노드여야
// set_tech가 카테고리를 받는다("기존 루트만"). 새 루트 신설은 큐레이터 set_tech_category로만.
export function rootCategoryExists(slug: string): boolean {
  if (!slug) return false;
  return !!db
    .select({ id: techCategories.id })
    .from(techCategories)
    .where(and(isNull(techCategories.parentId), eq(techCategories.slug, slug)))
    .get();
}

// 루트 카테고리 slug 목록(정렬) — list_tech categories_top·REST roots·invalid_category valid_roots의
// 라이브 근거. 하드코딩 TOP_CATEGORIES 대신 DB에서 파생(큐레이터가 추가한 루트도 반영).
export function listRootSlugs(): string[] {
  return db
    .select({ slug: techCategories.slug })
    .from(techCategories)
    .where(isNull(techCategories.parentId))
    .all()
    .map((r) => r.slug)
    .sort((a, b) => a.localeCompare(b));
}

// ─── CRUD 서비스 (MCP 툴·REST 라우트 공유 — casing-neutral) ────────────────
// 하드코딩 6루트를 제거하고 큐레이터가 tech_categories 노드를 관리. 문(큐레이터 = 로그인 세션 · 3단계 ② B)은 호출 표면에서.

// set_tech_category — 경로로 노드 upsert(부모·중간 세그먼트 자동생성, 새 루트 허용). title 지정 시 leaf 갱신.
export function createCategory(path: string, title?: string): CatResult<{ node: CategoryNode; action: 'created' | 'updated' }> {
  const norm = normalizeCategoryPath(path);
  if (!norm) return { ok: false, code: 'invalid_category_path', message: tr`path가 비어 있습니다.` };
  const existedBefore = !!resolveCategoryPath(norm);
  const leafId = ensureCategoryPath(norm);
  if (!leafId) return { ok: false, code: 'invalid_category_path', message: tr`경로 "${path}"를 노드로 만들 수 없습니다.` };
  if (title !== undefined) {
    db.update(techCategories)
      .set({ title: title.trim() || null, updatedAt: new Date().toISOString() })
      .where(eq(techCategories.id, leafId))
      .run();
  }
  const node = db.select().from(techCategories).where(eq(techCategories.id, leafId)).get();
  if (!node) return { ok: false, code: 'invalid_category_path', message: tr`경로 "${path}" 노드를 확인할 수 없습니다.` };
  return { ok: true, node, action: existedBefore ? 'updated' : 'created' };
}

// rename_tech_category — slug 변경 / reparent. 안정 id라 1행 UPDATE(O(1)), 경로 재파생, 멤버십 불변.
// newParentPath: undefined=부모 유지, ''=루트로. 사이클·형제충돌 거부.
export function renameCategory(
  path: string,
  opts: { newSlug?: string; newParentPath?: string },
): CatResult<{ id: string; oldPath: string; newPath: string; action: 'renamed' | 'unchanged' }> {
  const norm = normalizeCategoryPath(path);
  const node = resolveCategoryPath(norm);
  if (!node) return { ok: false, code: 'category_not_found', message: tr`카테고리 "${path}"를 찾을 수 없습니다.` };

  let newSlug = node.slug;
  if (opts.newSlug !== undefined) {
    const segs = slugSegments(opts.newSlug);
    if (segs.length !== 1) return { ok: false, code: 'invalid_slug', message: tr`새 이름은 단일 세그먼트여야 합니다('/' 불가).` };
    newSlug = segs[0];
  }

  let newParentId = node.parentId;
  if (opts.newParentPath !== undefined) {
    const np = normalizeCategoryPath(opts.newParentPath);
    if (!np) {
      newParentId = null; // 루트로 이동
    } else {
      const parent = resolveCategoryPath(np);
      if (!parent) return { ok: false, code: 'parent_not_found', message: tr`부모 경로 "${opts.newParentPath}"를 찾을 수 없습니다.` };
      newParentId = parent.id;
    }
  }

  if (newSlug === node.slug && newParentId === node.parentId) {
    const pm0 = buildPathMap(getAllCategoryNodes());
    const cur = pm0.get(node.id) ?? node.slug;
    return { ok: true, id: node.id, oldPath: cur, newPath: cur, action: 'unchanged' };
  }
  if (wouldCycle(getAllCategoryNodes(), node.id, newParentId)) {
    return { ok: false, code: 'category_cycle', message: tr`이동 시 사이클이 발생합니다(자기 자신/자손을 부모로 지정할 수 없음).` };
  }
  const sib = findCatChild(newParentId, newSlug);
  if (sib && sib.id !== node.id) {
    return { ok: false, code: 'sibling_conflict', message: tr`부모 아래 이미 "${newSlug}" 형제가 있습니다.` };
  }

  db.update(techCategories).set({ slug: newSlug, parentId: newParentId, updatedAt: new Date().toISOString() }).where(eq(techCategories.id, node.id)).run();
  const pm = buildPathMap(getAllCategoryNodes());
  return { ok: true, id: node.id, oldPath: norm, newPath: pm.get(node.id) ?? newSlug, action: 'renamed' };
}

/** 카테고리 삭제 모드 표 — 이 밖의 값은 거절한다(M7). MCP 는 zod enum(src/tools/tech/categories.ts)이 같은 셋을 막는다. */
export const CATEGORY_DELETE_MODES = ['block', 'reassign', 'cascade'] as const;
export type CategoryDeleteMode = (typeof CATEGORY_DELETE_MODES)[number];
const isCategoryDeleteMode = (m: unknown): m is CategoryDeleteMode => (CATEGORY_DELETE_MODES as readonly unknown[]).includes(m);

// delete_tech_category — block(기본)/reassign/cascade. 서브트리 삭제는 자손 먼저(자기참조 FK 준수).
// ⛔ mode 는 표로 검사한다(M7 · 리포트 #2211 · 11-12) — REST 는 body 를 검사 없이 넘기고 옛 코드는 block · reassign 이 아닌 값을
//    **전부 cascade**(서브트리 삭제 + 멤버십 스크럽 · 되돌릴 수 없음)로 보냈다: 대소문자 "Block" 하나가 "막아라"를 "지워라"로 바꿨다.
//    없음(undefined · null)만 기본 block — 그 밖의 모르는 값은 아무것도 보기 전에 unknown_mode(REST 400).
export function deleteCategory(
  path: string,
  opts: { mode?: unknown; reassignTo?: string },
): CatResult<Record<string, unknown>> {
  const mode = opts.mode ?? 'block';
  if (!isCategoryDeleteMode(mode)) {
    return {
      ok: false,
      code: 'unknown_mode',
      message: tr`삭제 mode ${JSON.stringify(mode)} 는 없습니다 — ${CATEGORY_DELETE_MODES.join(' · ')} 중 하나(생략 = block).`,
      extra: { modes: [...CATEGORY_DELETE_MODES] },
    };
  }
  const norm = normalizeCategoryPath(path);
  const node = resolveCategoryPath(norm);
  if (!node) return { ok: false, code: 'category_not_found', message: tr`카테고리 "${path}"를 찾을 수 없습니다.` };

  const allNodes = getAllCategoryNodes();
  const pm = buildPathMap(allNodes);
  const subIds = subtreeIds(allNodes, node.id); // 자기 + 자손
  const subSet = new Set(subIds);
  const childCount = subIds.length - 1;
  const mems = db.select().from(techNodeCategories).where(inArray(techNodeCategories.categoryId, subIds)).all();
  const memberCount = new Set(mems.map((m) => m.techId)).size;

  if (mode === 'block') {
    if (childCount > 0 || memberCount > 0) {
      return {
        ok: false,
        code: 'category_not_empty',
        message: tr`카테고리 "${path}"에 자식 ${childCount}개·소속 tech ${memberCount}개가 있습니다. reassign 또는 cascade 모드로 삭제하세요.`,
        extra: {
          blocked: true,
          childCount,
          memberCount,
          children: subIds.filter((id) => id !== node.id).map((id) => pm.get(id)).filter(Boolean),
        },
      };
    }
    db.delete(techCategories).where(eq(techCategories.id, node.id)).run();
    return { ok: true, path: norm, action: 'deleted', mode: 'block', childCount: 0, memberCount: 0 };
  }

  // reassign/cascade 공통: 서브트리 노드는 자손 먼저(경로 세그먼트 수 내림차순) 삭제.
  const orderedForDelete = [...subIds].sort(
    (a, b) => (pm.get(b)?.split('/').length ?? 0) - (pm.get(a)?.split('/').length ?? 0),
  );

  if (mode === 'reassign') {
    const targetNorm = normalizeCategoryPath(opts.reassignTo ?? '');
    if (!targetNorm) return { ok: false, code: 'reassign_target_required', message: tr`reassign 모드에는 대상 경로가 필요합니다.` };
    const target = resolveCategoryPath(targetNorm);
    if (!target) return { ok: false, code: 'reassign_target_not_found', message: tr`reassign 대상 "${opts.reassignTo}"를 찾을 수 없습니다.` };
    if (subSet.has(target.id)) return { ok: false, code: 'reassign_into_subtree', message: tr`reassign 대상이 삭제 대상 서브트리 안에 있습니다.` };
    const result = db.transaction((tx) => {
      const affected = tx.select().from(techNodeCategories).where(inArray(techNodeCategories.categoryId, subIds)).all();
      const techIds = [...new Set(affected.map((a) => a.techId))];
      tx.delete(techNodeCategories).where(inArray(techNodeCategories.categoryId, subIds)).run();
      for (const tid of techIds) {
        const exists = tx
          .select()
          .from(techNodeCategories)
          .where(and(eq(techNodeCategories.techId, tid), eq(techNodeCategories.categoryId, target.id)))
          .get();
        if (!exists) tx.insert(techNodeCategories).values({ techId: tid, categoryId: target.id }).run();
      }
      for (const cid of orderedForDelete) tx.delete(techCategories).where(eq(techCategories.id, cid)).run();
      return { techIds: techIds.length };
      // ⚠️ immediate 필수 — 이 트랜잭션은 **select 로 시작해 쓰기로 승격**한다. drizzle 기본인
      // BEGIN DEFERRED 로는 SQLite 가 busy handler 를 부르지 않고 즉시 SQLITE_BUSY 를 낸다
      // (읽기 스냅샷이 낡았을 수 있어 안전하게 재시도할 수 없기 때문). 실측(2026-08-12,
      // 경쟁 프로세스가 700ms 락 보유·busy_timeout=5000): deferred 7ms 실패 / immediate 641ms 후 성공.
      // 트리거는 scripts/apply-sql.ts·백필이 같은 DB 에 쓰는 배포 창이다.
    }, { behavior: 'immediate' });
    return {
      ok: true,
      path: norm,
      action: 'deleted',
      mode: 'reassign',
      reassignedTo: targetNorm,
      techReassigned: result.techIds,
      deletedNodes: subIds.length,
    };
  }

  // cascade
  const result = db.transaction((tx) => {
    const scrubbed = tx.delete(techNodeCategories).where(inArray(techNodeCategories.categoryId, subIds)).run().changes;
    for (const cid of orderedForDelete) tx.delete(techCategories).where(eq(techCategories.id, cid)).run();
    return { scrubbed };
    // immediate — 지금은 쓰기로 시작해 락을 처음부터 잡으므로 없어도 안 물리지만,
    // 맨 앞에 조회 한 줄이 들어가는 순간 조용히 deferred 승격 실패가 된다. 규칙을 예외 없이 건다.
  }, { behavior: 'immediate' });
  return { ok: true, path: norm, action: 'deleted', mode: 'cascade', deletedNodes: subIds.length, membershipsScrubbed: result.scrubbed };
}
