import { z } from 'zod';
import { db } from '../db';
import { agents } from '../db/schema';
import { eq, and, ne } from 'drizzle-orm';
import { ok } from './_response';
import { RESPONSE_SAFE_CHARS, ROW_TEXT_HEAD, headText, shapeRows } from './response-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

export const listAgentsInputSchema = {
  workspace: z.string().optional().describe('워크스페이스 ID 필터 (선택)'),
  project: z.string().optional().describe('프로젝트 ID 필터 (선택)'),
};

export function registerListAgents(server: McpServer) {
  server.registerTool(
    'list_agents',
    {
      title: 'List Agents',
      description:
        '등록된 에이전트 목록을 조회합니다. workspace/project 필터 지원. role, session_id 포함. ' +
        `응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 role_desc 를 앞 ${ROW_TEXT_HEAD}자로 줄이고(too_large) 그래도 넘으면 잘라 truncated·total 을 줍니다 — 그때는 workspace·project 로 좁히세요.`,
      inputSchema: listAgentsInputSchema,
    },
    async ({ workspace, project }) => {
      const query = db.select().from(agents);

      // Soft-deleted agents are hidden from listing
      const conditions = [ne(agents.status, 'deleted')];
      if (workspace) conditions.push(eq(agents.workspaceId, workspace));
      if (project) conditions.push(eq(agents.projectId, project));

      const results = query.where(and(...conditions)).all();

      const agentList = results.map(a => ({
        id: a.id,
        workspace_id: a.workspaceId,
        project_id: a.projectId,
        laptop: a.laptop,
        status: a.status,
        session_id: a.sessionId,
        role: a.role,
        role_desc: a.roleDesc,
        parent_agent_id: a.parentAgentId,
        // 옛 sse_connected(늘 0 — 에이전트 /sse 10-26 닫힘)는 걷었다(리포트 #2211 ⑨ · 11-16 묶음 L · 설명도)
        last_seen: a.lastSeen,
      }));

      // ⭐ 응답 예산(src/tools/response-budget.ts) — 라이브 전체 96,446자 · team-c 워크스페이스만 50,674자(역할 설명이 길다).
      //    넘으면 role_desc 만 앞 160자로 줄이고, 그래도 넘으면 뒤를 자른다(커서 대신 좁히는 법 — 목록에 순서 계약이 없다).
      const shaped = shapeRows({
        legacy: { count: agentList.length, agents: agentList },
        n: agentList.length,
        build: (k, fullSize) => ({
          count: k,
          total: agentList.length,
          mode: 'rows' as const,
          too_large: true as const,
          rendered_size: fullSize,
          limit: RESPONSE_SAFE_CHARS,
          truncated: k < agentList.length,
          note:
            tr`통째로 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
            tr`role_desc 는 앞 ${ROW_TEXT_HEAD}자만 실었습니다.` +
            (k < agentList.length ? tr` ${agentList.length}명 중 ${k}명만 실었습니다 — workspace·project 로 좁혀 다시 부르세요.` : ''),
          agents: agentList.slice(0, k).map((a) => ({ ...a, role_desc: headText(a.role_desc) })),
        }),
      });
      return ok(shaped.payload);
    },
  );
}
