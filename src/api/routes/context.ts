import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { sharedContext } from '../../db/schema';
import { eq, and } from 'drizzle-orm';
import { requireWorkspace } from '../helpers';
import { notModified } from '../change-token';
import { contextRows } from '../../context/rows';

export function registerContextRoutes(app: FastifyInstance) {
  // ─── GET /context?workspace= ────────────────────────────
  app.get<{ Querystring: { workspace?: string } }>('/context', async (req, reply) => {
    const workspace = requireWorkspace(req.query.workspace, reply);
    if (!workspace) return { error: 'workspace query parameter is required' };

    // 싼 변경 토큰. ⚠️ 이 라우트는 셋 중 가장 싸다(실측 3ms) — 그래도 무는 이유는 Explorer
    // 상세가 5초마다 셋을 **함께** 부르기 때문이다. 세 요청이 한 프로세스에서 줄을 서므로
    // 하나만 남겨도 나머지의 지연이 그만큼 남는다.
    // ⚠️ `value` 덮어쓰기는 행 수도 최대 id 도 안 바꾼다 — 세대 카운터만 그걸 본다.
    if (notModified(req, reply, `context:${workspace}`, ['shared_context'])) return '';

    // rowid order = the order this route has always answered in (contextRows reads in key order)
    const rows = contextRows(workspace).sort((a, b) => a.rid - b.rid);
    return rows.map((r) => ({
      key: r.key,
      workspaceId: workspace,
      summary: r.summary,
      // 요약이 마지막으로 바뀐 시점(0024). null = 모름. updatedAt 과 벌어지면 요약이 낡았을 후보다.
      summaryUpdatedAt: r.summaryUpdatedAt,
      ownerId: r.ownerId,
      updatedAt: r.updatedAt,
      size: r.size,
    }));
  });

  // ─── GET /context/:key?workspace= ───────────────────────
  app.get<{ Params: { key: string }; Querystring: { workspace?: string } }>(
    '/context/:key',
    async (req, reply) => {
      const workspace = requireWorkspace(req.query.workspace, reply);
      if (!workspace) return { error: 'workspace query parameter is required' };
      const row = db
        .select()
        .from(sharedContext)
        .where(and(eq(sharedContext.key, req.params.key), eq(sharedContext.workspaceId, workspace)))
        .get();
      if (!row) {
        reply.status(404);
        return { error: `Context ${req.params.key} not found in workspace ${workspace}` };
      }
      return row;
    },
  );
}
