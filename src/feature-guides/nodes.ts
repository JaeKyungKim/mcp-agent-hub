// Feature Guide 위키모델 — 노드/경로 공용 로직 (툴 · REST · 백필 스크립트가 공유).
//
// 저장은 안정 ID 노드(id·parent_id·slug), 사람/에이전트 인터페이스는 경로("report/blocks").
// 이 모듈이 그 둘 사이를 오간다:
//   • 경로 → 노드      : resolvePathToNode (부모 체인을 slug로 따라 내려감)
//   • 경로 → 부모 보장 : ensureAncestors (중간 세그먼트를 folder 노드로 자동생성)
//   • 노드 → 경로      : buildPathMap (parent 체인 역산, 저장 안 함)
//   • 서브트리/사이클  : subtreeIds(cascade delete) · wouldCycle(move 방어)
//   • 링크 렌더        : resolveRelated (저장된 node id → 현재 경로. 대상 이동에도 생존)
// 순수 계산(pathMap/subtree/cycle/related)은 미리 로드한 rows 배열에서 동작(작은 규모 —
// 워크스페이스 노드를 한 번 읽어 메모리에서 처리). DB 접근 함수는 db를 직접 쓴다.
import { randomBytes } from 'node:crypto';
import { db } from '../db';
import { featureGuides } from '../db/schema';
import { eq, and, isNull } from 'drizzle-orm';

export type GuideNode = typeof featureGuides.$inferSelect;

// 트리 계산용 최소 노드 형태 — feature_guides·tech_categories가 공유(둘 다 id·parent_id·slug 안정
// 노드). 순수 함수 buildPathMap/subtreeIds/wouldCycle는 이 형태만 요구하므로 두 노드형이 함께 쓴다.
export interface PathNode {
  id: string;
  parentId: string | null;
  slug: string;
}

// key_files 항목 형태 — freshness 감시 대상 파일 + 역할 한 줄(선택). MCP·REST 직렬화 공용.
export interface KeyFile {
  path: string;
  role?: string;
}

// 저장된 JSON 배열 컬럼(key_files·entry_points·gotchas·related)을 안전 파싱. 깨진/누락은 [].
// MCP 툴과 REST 라우트가 손복제하던 것을 단일화(직렬화 DRY).
export function parseJsonArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

/** related 링크를 고치는 방식 — link_feature_guide · link_tech 의 mode(생략 = replace) */
export type LinkMode = 'replace' | 'add' | 'remove';

/**
 * related 링크의 다음 집합(순수) — 기능 가이드(link_feature_guide)와 tech(link_tech)가 같이 쓴다(리포트 #2211 §05 · 묶음 G3 —
 * 두 툴이 주석까지 같은 10줄을 베꼈다). add = 지금 것 뒤에 새것(겹침 없이) · remove = 지금 것에서 뺌 · replace = 새것만(겹침 없이 · 준 순서).
 */
export function nextLinkIds(current: string[], resolvedIds: string[], mode: LinkMode): string[] {
  if (mode === 'add') return [...new Set([...current, ...resolvedIds])];
  if (mode === 'remove') {
    const drop = new Set(resolvedIds);
    return current.filter((id) => !drop.has(id));
  }
  return [...new Set(resolvedIds)]; // replace
}

// "실제 가이드 노드인가?" — guide kind + anchor 보유. folder(구조 전용)나 anchor 없는 노드는
// git freshness 계산 대상이 아니다(가드 없으면 folder가 bad_anchor로 오배너). MCP·REST 공용.
export function isGuideNode(r: GuideNode): boolean {
  return r.kind === 'guide' && !!r.anchorCommit;
}

// 불변 정체성 id. 'fg_' + 18 hex(≈72bit) — 0009.sql의 flat 백필 id 포맷과 동일.
export function newNodeId(): string {
  return 'fg_' + randomBytes(9).toString('hex');
}

// 경로 → 세그먼트. '/'만 구분자, 세그먼트 내 '-'·'_' 등은 그대로. 공백/빈칸 제거.
export function slugSegments(path: string): string[] {
  return String(path ?? '')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// 워크스페이스 전체 노드(1회 로드 → 메모리 계산용).
export function getWorkspaceNodes(workspace: string): GuideNode[] {
  return db.select().from(featureGuides).where(eq(featureGuides.workspaceId, workspace)).all();
}

// (workspace, parent, slug) 자식 1개 — parent=null은 IS NULL로 매칭(루트).
export function findChild(workspace: string, parentId: string | null, slug: string): GuideNode | undefined {
  return db
    .select()
    .from(featureGuides)
    .where(
      and(
        eq(featureGuides.workspaceId, workspace),
        parentId === null ? isNull(featureGuides.parentId) : eq(featureGuides.parentId, parentId),
        eq(featureGuides.slug, slug),
      ),
    )
    .get();
}

// 경로 → 노드(정확 매칭). 중간에 끊기면 null. 폴더/가이드 구분 없이 경로의 그 노드를 반환.
export function resolvePathToNode(workspace: string, path: string): GuideNode | null {
  const segs = slugSegments(path);
  if (!segs.length) return null;
  let parentId: string | null = null;
  let node: GuideNode | undefined;
  for (const seg of segs) {
    node = findChild(workspace, parentId, seg);
    if (!node) return null;
    parentId = node.id;
  }
  return node ?? null;
}

// 조상 세그먼트들을 folder 노드로 보장(없으면 생성) → 리프가 붙을 parent id 반환.
// ancestorSegs가 비면(=리프가 최상위) null 반환. 이미 존재하는 노드가 guide여도 그대로
// 부모로 재사용(folder로 강등하지 않음 — 내부-경로 가이드가 컨테이너 겸함).
export function ensureAncestors(
  workspace: string,
  ancestorSegs: string[],
  project: string | null,
  authorId: string | null,
): string | null {
  let parentId: string | null = null;
  for (const seg of ancestorSegs) {
    const existing = findChild(workspace, parentId, seg);
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const id = newNodeId();
    const now = new Date().toISOString();
    db.insert(featureGuides)
      .values({
        id,
        workspaceId: workspace,
        parentId,
        slug: seg,
        kind: 'folder',
        project: project ?? null,
        authorAgentId: authorId ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    parentId = id;
  }
  return parentId;
}

// id → 파생 경로 맵(parent 체인 역산, 메모). 끊긴 부모는 그 지점까지만.
// PathNode 최소형만 요구 → feature_guides·tech_categories 노드 공용.
export function buildPathMap(rows: readonly PathNode[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const memo = new Map<string, string>();
  const walk = (id: string, seen: Set<string>): string => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const r = byId.get(id);
    if (!r || seen.has(id)) return ''; // 없거나 사이클 방어
    seen.add(id);
    const parentPath = r.parentId ? walk(r.parentId, seen) : '';
    const p = parentPath ? `${parentPath}/${r.slug}` : r.slug;
    memo.set(id, p);
    return p;
  };
  for (const r of rows) walk(r.id, new Set());
  return memo;
}

// 루트 + 모든 자손 id(cascade delete 대상). parent_id 인접리스트 DFS.
export function subtreeIds(rows: readonly PathNode[], rootId: string): string[] {
  const childrenOf = new Map<string, PathNode[]>();
  for (const r of rows) {
    const k = r.parentId ?? '';
    const arr = childrenOf.get(k);
    if (arr) arr.push(r);
    else childrenOf.set(k, [r]);
  }
  const out: string[] = [];
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop() as string;
    out.push(id);
    for (const c of childrenOf.get(id) ?? []) stack.push(c.id);
  }
  return out;
}

// nodeId를 newParentId 아래로 옮기면 사이클이 생기나? (newParentId가 nodeId 자신이거나
// 그 자손이면 true). move 방어.
export function wouldCycle(rows: readonly PathNode[], nodeId: string, newParentId: string | null): boolean {
  if (!newParentId) return false;
  if (newParentId === nodeId) return true;
  const byId = new Map(rows.map((r) => [r.id, r]));
  let cur: string | null = newParentId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === nodeId) return true;
    if (seen.has(cur)) break;
    seen.add(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}

export interface ResolvedLink {
  id: string;
  path: string | null;
  title: string | null;
  summary: string | null;
  kind: string | null;
  exists: boolean;
}

// 저장된 related node id[] → 현재 경로/제목으로 렌더(대상이 이동했어도 최신 경로). 사라진
// id는 exists:false(방어 — delete는 스크럽하지만 경합/과거 데이터 대비).
export function resolveRelated(rows: GuideNode[], ids: string[]): ResolvedLink[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pm = buildPathMap(rows);
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r) return { id, path: null, title: null, summary: null, kind: null, exists: false };
    return {
      id,
      path: pm.get(id) ?? r.slug,
      title: r.title,
      summary: r.summary,
      kind: r.kind,
      exists: true,
    };
  });
}
