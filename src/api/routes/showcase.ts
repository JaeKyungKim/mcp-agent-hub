import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { hubProjects } from '../../db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { parseJsonArray } from '../../feature-guides/nodes';

// ─── 쇼케이스 프로젝트 REST (IF-MCP-HUB, 읽기 전용) ────────
// 공개 읽기(사람 로그인 3단계 ② B · 계획 리포트 #2584 Q3 "공개 읽기" · 11-23) — 외부 쇼케이스 사이트가 읽는다(8일 2번 · 읽기만).
// 옛 HUB_TOKEN 키 문(Bearer · ?token=)은 걷었다 — 접근 표 등급 public.

// hub_projects row → camelCase DTO (Showcase DTO 정합, 매핑 0)
function toHubProjectDto(r: typeof hubProjects.$inferSelect) {
  // JSON 배열 칸 — 못 읽으면 [] (src/feature-guides/nodes.ts parseJsonArray · 서버의 정본 하나) · 항목은 글자로
  const parseArr = (v: string | null): string[] => parseJsonArray<unknown>(v).map(String);
  return {
    workspaceId: r.workspaceId,
    projectKey: r.projectKey,
    title: r.title,
    description: r.description,
    features: parseArr(r.features),
    subtitle: r.subtitle,
    systemRequirements: r.systemRequirements,
    tags: parseArr(r.tags),
    registeredBy: r.registeredBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function registerShowcaseRoutes(app: FastifyInstance) {
  // GET /workspaces/:ws/showcase-projects → { data: [HubProject...] }
  app.get<{ Params: { ws: string } }>(
    '/workspaces/:ws/showcase-projects',
    async (req) => {
      const rows = db
        .select()
        .from(hubProjects)
        .where(eq(hubProjects.workspaceId, req.params.ws))
        .orderBy(desc(hubProjects.updatedAt))
        .all();
      return { data: rows.map(toHubProjectDto) };
    },
  );

  // GET /workspaces/:ws/showcase-projects/:projectKey → 단건
  app.get<{ Params: { ws: string; projectKey: string } }>(
    '/workspaces/:ws/showcase-projects/:projectKey',
    async (req, reply) => {
      const row = db
        .select()
        .from(hubProjects)
        .where(
          and(
            eq(hubProjects.workspaceId, req.params.ws),
            eq(hubProjects.projectKey, req.params.projectKey),
          ),
        )
        .get();
      if (!row) {
        reply.status(404);
        return { error: `project ${req.params.projectKey} not found in ${req.params.ws}` };
      }
      // 목록 GET과 동일하게 {data:...} 래핑 (envelope 일관성)
      return { data: toHubProjectDto(row) };
    },
  );
}
