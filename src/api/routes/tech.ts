// Tech Registry REST — hub-ui Tech 탭의 읽기 전용 표면 (쓰기는 전부 MCP 큐레이터/usage 툴).
//
// 노드는 조직 전역(워크스페이스 게이트 없음). workspace/project는 usage 기반 필터 facet.
// 값 계산은 src/tech/nodes.ts 커널을 REST·MCP가 공유(커널은 camelCase 반환 → REST는 그대로,
// 타임스탬프는 index.ts의 전역 preSerialization 훅이 ISO+Z로 정규화). 응답 envelope = { data }.
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { techNodes } from '../../db/schema';
import { clampLimit } from '../../util/limit';
import {
  normalizeTechKey,
  queryTechNodes,
  assembleTechSummaries,
  assembleTechDetail,
  allCategories,
  loadUsage,
} from '../../tech/nodes';
import { listRootSlugs, createCategory, renameCategory, deleteCategory } from '../../tech/category-nodes';
import { notModified } from '../change-token';

// 카테고리 CRUD 에러 코드 → HTTP 상태.
function catErrStatus(code: string): number {
  if (code === 'category_not_found' || code === 'parent_not_found' || code === 'reassign_target_not_found') return 404;
  if (code === 'sibling_conflict' || code === 'category_cycle' || code === 'category_not_empty' || code === 'reassign_into_subtree') return 409;
  return 400;
}


export function registerTechRoutes(app: FastifyInstance) {
  // 목록 (faceted) — category/status/workspace/project. workspace·project는 usage 기반.
  // ⛔ 싼 변경 토큰(notModified)을 걸지 않는다 — `reviewOverdue` 가 **오늘(UTC 날짜)** 을 읽는다(todayYMD). DB 가 가만히
  //    있어도 날이 바뀌면 표시가 뒤집힌다(src/api/change-token.ts 머리). 본문 해시 ETag(3단계)는 그대로 듣고, 대시보드는
  //    tech_* 변경 이벤트 + 60초 안전망으로 다시 가져온다(LIVE_DEPS.tech).
  app.get<{
    Querystring: { category?: string; status?: string; workspace?: string; project?: string; limit?: string };
  }>('/tech', async (req) => {
    const n = clampLimit(req.query.limit, 200, 500);
    // The query reads every matching row anyway — cut here, so the answer can say it was cut (audit #3780 D-5 · same fields as the report list)
    const all = queryTechNodes({
      category: req.query.category,
      status: req.query.status,
      workspace: req.query.workspace,
      project: req.query.project,
    });
    const rows = all.slice(0, n);
    return { data: assembleTechSummaries(rows), categoriesTop: listRootSlugs(), total: all.length, limit: n, truncated: all.length > rows.length };
  });

  // 검색 (q LIKE). 정적 경로라 /tech/:key 파라미터보다 우선 매칭.
  app.get<{ Querystring: { q?: string; limit?: string } }>('/tech/search', async (req, reply) => {
    const q = (req.query.q ?? '').trim();
    if (!q) {
      reply.status(400);
      return { error: 'q query parameter is required' };
    }
    const n = clampLimit(req.query.limit, 100, 500);
    const rows = queryTechNodes({ q, limit: n });
    return { data: assembleTechSummaries(rows) };
  });

  // 파생 택소노미 — 전체 카테고리 경로 + 건수(빈 루트/카테고리도 0으로 포함).
  // 싼 변경 토큰(2026-10-23) — DB 만 읽는다(tech_categories 노드 + tech_node_categories 멤버십 · 시계 없음).
  app.get('/tech/categories', async (req, reply) => {
    if (notModified(req, reply, 'tech/categories', ['tech_categories', 'tech_node_categories'])) return '';
    return { data: allCategories(), roots: listRootSlugs() };
  });

  // ─── 카테고리 택소노미 CRUD (curator-gated, MCP set/rename/delete_tech_category와 커널 공유) ──
  // 하드코딩 6루트 제거의 REST 표면 — hub-ui ⚙ 택소노미 패널이 소비. 문 = 사람 로그인 세션(관문 src/auth/gate.ts · 접근 표 session ·
  // 옛 HUB_TOKEN 키 문은 3단계 ② B 에서 걷음). 로직은 category-nodes.ts 서비스, 여기선 HTTP 상태 매핑만.

  // 생성/upsert — 새 루트 또는 하위 경로(부모 자동생성). body {path, title?}
  app.post<{ Body: { path?: string; title?: string } }>('/tech/categories', async (req, reply) => {
    const r = createCategory((req.body?.path ?? '').trim(), req.body?.title);
    if (!r.ok) {
      reply.status(catErrStatus(r.code));
      return { ok: false, error: r.code, message: r.message, ...(r.extra ?? {}) };
    }
    return { ok: true, id: r.node.id, slug: r.node.slug, title: r.node.title, parentId: r.node.parentId, action: r.action };
  });

  // 이름변경/이동 — body {path, newSlug?, newParentPath?}. newParentPath=""(빈문자)=루트로.
  app.patch<{ Body: { path?: string; newSlug?: string; newParentPath?: string } }>('/tech/categories', async (req, reply) => {
    const r = renameCategory((req.body?.path ?? '').trim(), {
      newSlug: req.body?.newSlug,
      newParentPath: req.body?.newParentPath,
    });
    if (!r.ok) {
      reply.status(catErrStatus(r.code));
      return { ok: false, error: r.code, message: r.message };
    }
    return { ok: true, id: r.id, oldPath: r.oldPath, newPath: r.newPath, action: r.action };
  });

  // 삭제 — body {path, mode?(block|reassign|cascade), reassignTo?}. 기본 block(비어있지 않으면 409).
  // mode 는 받은 그대로 서비스에 넘긴다 — 모르는 값은 서비스가 표로 거절한다(unknown_mode → 400 · M7 · 그동안 cascade 로 실행됐다).
  app.delete<{ Body: { path?: string; mode?: unknown; reassignTo?: string } }>(
    '/tech/categories',
    async (req, reply) => {
      const r = deleteCategory((req.body?.path ?? '').trim(), { mode: req.body?.mode, reassignTo: req.body?.reassignTo });
      if (!r.ok) {
        reply.status(catErrStatus(r.code));
        return { ok: false, error: r.code, message: r.message, ...(r.extra ?? {}) };
      }
      return r;
    },
  );

  // 상세 — node + 카테고리 + usage + 링크된 feature_guide.
  app.get<{ Params: { key: string } }>('/tech/:key', async (req, reply) => {
    const key = normalizeTechKey(req.params.key);
    const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
    if (!node) {
      reply.status(404);
      return { error: `tech ${req.params.key} not found` };
    }
    return { data: assembleTechDetail(node) };
  });

  // 상세 usage만 (누가 쓰나).
  app.get<{ Params: { key: string } }>('/tech/:key/usage', async (req, reply) => {
    const key = normalizeTechKey(req.params.key);
    const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
    if (!node) {
      reply.status(404);
      return { error: `tech ${req.params.key} not found` };
    }
    return { data: loadUsage(node.id) };
  });
}
