import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { workspaces, agents, projects } from '../../db/schema';
import { ne, eq } from 'drizzle-orm';
import { notModified } from '../change-token';
import { lastMessageAtByWorkspace } from '../../messaging/last-message';

export function registerWorkspaceRoutes(app: FastifyInstance) {
  // ─── GET /workspaces ────────────────────────────────────
  app.get('/workspaces', async (req, reply) => {
    if (notModified(req, reply, 'workspaces', ['workspaces'])) return '';
    return db.select().from(workspaces).all();
  });

  // ─── GET /workspaces/:ws/projects ───────────────────────
  // Projects registered in a workspace (created by register_agent). Lets the Guides tab
  // render the Workspace → Project layer even for projects that have no feature guides yet
  // (the guide list alone would hide them). project.id == the guide's `project` field.
  app.get<{ Params: { ws: string } }>('/workspaces/:ws/projects', async (req) => {
    const ws = req.params.ws;
    const rows = db
      .select({ id: projects.id, name: projects.name, role: projects.role, laptop: projects.laptop })
      .from(projects)
      .where(eq(projects.workspaceId, ws))
      .all();
    // A projects row is keyed by the project name alone, so a name another workspace registered first has no row here (audit #3780 C1-7). The agents
    // here still carry the name — list it from them, with the first agent's role and laptop: what register_agent would have put in the row.
    const listed = new Set(rows.map((r) => r.id));
    const seats = db
      .select({ id: agents.projectId, role: agents.role, laptop: agents.laptop })
      .from(agents)
      .where(eq(agents.workspaceId, ws))
      .orderBy(agents.registeredAt, agents.id)
      .all();
    for (const a of seats) {
      if (listed.has(a.id)) continue;
      listed.add(a.id);
      rows.push({ id: a.id, name: a.id, role: a.role === 'default' ? null : a.role, laptop: a.laptop });
    }
    rows.sort((a, b) => a.id.localeCompare(b.id));
    return { data: rows };
  });

  // ─── GET /workspaces/summary ────────────────────────────
  // Workspaces with agent count for the Explorer card list.
  // Sorted by lastMessageAt desc (workspaces without messages go to the bottom).
  app.get('/workspaces/summary', async (req, reply) => {
    // 싼 변경 토큰 — Explorer 첫 화면이 5초마다 부른다(실측 304 가 45ms).
    // ⚠️ `agents.last_seen`(MCP 호출마다 바뀜)이 `lastSeen` 으로 응답에 실리므로, 활동 중에는
    // 200 이 자주 나오는 것이 정상이다 — 내용이 실제로 바뀐 것이다.
    if (notModified(req, reply, 'workspaces/summary', ['workspaces', 'agents', 'messages'])) return '';

    const wsRows = db.select().from(workspaces).all();
    // Soft-deleted agents excluded from counts/summary
    const agentRows = db
      .select({
        id: agents.id,
        workspaceId: agents.workspaceId,
        status: agents.status,
        lastSeen: agents.lastSeen,
      })
      .from(agents)
      .where(ne(agents.status, 'deleted'))
      .all();

    // 워크스페이스마다 마지막 메시지(id 가 가장 큰 것)의 시각 — 색인 끝에서 찾는다(B9 · 옛 MAX(created_at) GROUP BY 는
    // messages 를 본문 넘침 페이지까지 다 훑었다 · src/messaging/last-message.ts).
    const lastMsgByWs = lastMessageAtByWorkspace(wsRows.map((ws) => ws.id));

    const summary = wsRows.map((ws) => {
      const wsAgents = agentRows.filter((a) => a.workspaceId === ws.id);
      const onlineCount = wsAgents.filter((a) => a.status === 'online').length;
      const lastSeen =
        wsAgents
          .map((a) => a.lastSeen)
          .filter((v): v is string => !!v)
          .sort()
          .pop() ?? null;
      return {
        id: ws.id,
        name: ws.name,
        description: ws.description,
        createdAt: ws.createdAt,
        agentCount: wsAgents.length,
        onlineCount,
        lastSeen,
        lastMessageAt: lastMsgByWs.get(ws.id) ?? null,
      };
    });

    summary.sort((a, b) => {
      const av = a.lastMessageAt ?? '';
      const bv = b.lastMessageAt ?? '';
      if (av === bv) return a.id.localeCompare(b.id);
      return bv.localeCompare(av);
    });

    return summary;
  });
}
