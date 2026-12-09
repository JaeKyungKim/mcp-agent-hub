import { z } from 'zod';
import { db } from '../db';
import { agents, hubProjects, workspaces } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

/**
 * 쇼케이스 프로젝트 등록 (hub_projects) — IF-MCP-HUB.
 *
 * 쓰기 경로 = 에이전트 MCP 도구 (register_project / delete_project).
 * 읽기 경로 = Showcase REST GET (src/api/index.ts).
 *
 * PK=(workspace_id, project_key) → register_project는 upsert (재등록=갱신).
 */

// ─── register_project (upsert) ─────────────────────────────
export function registerRegisterProject(server: McpServer) {
  server.registerTool(
    'register_project',
    {
      title: 'Register Project (showcase)',
      description:
        '쇼케이스용 프로젝트 메타를 허브에 등록하거나 갱신합니다(upsert — 같은 (workspace, project_key) 면 내용을 덮어쓰고 updated_at 을 고칩니다 · ' +
        '응답 action = created/updated). 외부 Showcase 앱이 REST GET 으로 읽습니다(운영 등록 register_agent 와 별개 — 전시용 title/description/features/tags). ' +
        'workspace = 전시될 쇼케이스 공간이지 자기 워크스페이스가 아닙니다 — Showcase 앱은 보통 "project_showcase" 만 읽습니다. ' +
        'project_key = 프로젝트마다 다른 안정 키: 다른 프로젝트에 같은 key 를 쓰면 앞의 것이 덮이고, key 를 바꾸면 Showcase 는 새 프로젝트로 봅니다. ' +
        '오류: agent_not_found · agent_deleted · workspace_not_found.',
      inputSchema: {
        workspace: z.string().describe('전시 대상 쇼케이스 워크스페이스 ID. 보통 "project_showcase" — Showcase 앱이 이 워크스페이스만 조회합니다. 본인 에이전트 워크스페이스(team-c 등)로 넣으면 거기 쇼케이스로 가서 project_showcase에는 안 보입니다. 확신 없으면 "project_showcase".'),
        project_key: z.string().describe('프로젝트별 고유 안정 식별자. 프로젝트마다 다른 값 — 워크스페이스 내 유니크(PK). 같은 key로 다른 프로젝트를 등록하면 공존이 아니라 덮어쓰기(upsert)됩니다. 워크스페이스 ID와 무관한 자유 문자열이며(예: "fluxview", "mirrorink"), Showcase 동기화의 기준 키이므로 한 번 정하면 변경 금지(변경 시 Showcase가 새 프로젝트로 인식). 같은 프로젝트의 내용 갱신은 동일 key로 재호출.'),
        title: z.string().describe('프로젝트 제목'),
        description: z.string().optional().describe('설명 (Markdown)'),
        features: z.array(z.string()).optional().describe('주요 기능 목록'),
        subtitle: z.string().optional().describe('부제'),
        system_requirements: z.string().optional().describe('시스템 요구사항'),
        tags: z.array(z.string()).optional().describe('태그 목록'),
        from_agent_id: z.string().describe('등록 에이전트 ID'),
      },
    },
    async ({ workspace, project_key, title, description, features, subtitle, system_requirements, tags, from_agent_id }) => {
      touchAgent(from_agent_id);

      const agent = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
      if (!agent) return err('agent_not_found', tr`등록자 ${from_agent_id}가 존재하지 않습니다.`);
      if (agent.status === 'deleted') return err('agent_deleted', tr`등록자 ${from_agent_id}는 삭제됨.`);
      // 없는 워크스페이스 = FK 원문 예외 대신 workspace_not_found(리포트 #2211 메시지-9 · 묶음 L · create_entry 와 같은 말) — 쓰기 0
      if (!db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspace)).get())
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      const now = new Date().toISOString();
      const existing = db.select().from(hubProjects)
        .where(and(eq(hubProjects.workspaceId, workspace), eq(hubProjects.projectKey, project_key)))
        .get();

      const values = {
        title,
        description: description ?? null,
        features: features ? JSON.stringify(features) : null,
        subtitle: subtitle ?? null,
        systemRequirements: system_requirements ?? null,
        tags: tags ? JSON.stringify(tags) : null,
        registeredBy: from_agent_id,
        updatedAt: now,
      };

      if (existing) {
        db.update(hubProjects).set(values)
          .where(and(eq(hubProjects.workspaceId, workspace), eq(hubProjects.projectKey, project_key)))
          .run();
      } else {
        db.insert(hubProjects).values({
          workspaceId: workspace,
          projectKey: project_key,
          createdAt: now,
          ...values,
        }).run();
      }

      log(EV.projects.registered, {
        workspace,
        key: project_key,
        action: existing ? 'updated' : 'created',
        by: from_agent_id,
      });

      return ok({
        workspace,
        project_key,
        action: existing ? 'updated' : 'created',
        updated_at: now,
        note: tr`Showcase는 GET /workspaces/{ws}/showcase-projects 로 조회합니다.`,
      });
    },
  );
}

// ─── delete_project (hard delete) ──────────────────────────
export function registerDeleteProject(server: McpServer) {
  server.registerTool(
    'delete_project',
    {
      title: 'Delete Project (showcase)',
      description:
        '쇼케이스 프로젝트 메타를 삭제합니다 (hard delete). ' +
        'Showcase는 다음 GET 목록에서 부재로 인지합니다. 미존재 시 project_not_found. ' +
        'register_project 때 준 쇼케이스 워크스페이스(보통 "project_showcase")와 project_key 로 지웁니다 — 되돌릴 수 없고 신원 확인이 없습니다(누가 등록했든 지워집니다).',
      inputSchema: {
        workspace: z.string().describe('register_project 때 준 쇼케이스 워크스페이스 ID(보통 "project_showcase")'),
        project_key: z.string().describe('삭제할 project_key'),
      },
    },
    async ({ workspace, project_key }) => {
      const existing = db.select().from(hubProjects)
        .where(and(eq(hubProjects.workspaceId, workspace), eq(hubProjects.projectKey, project_key)))
        .get();
      if (!existing) return err('project_not_found', tr`${workspace}/${project_key} 프로젝트가 없습니다.`);

      db.delete(hubProjects)
        .where(and(eq(hubProjects.workspaceId, workspace), eq(hubProjects.projectKey, project_key)))
        .run();

      log(EV.projects.deleted, { workspace, key: project_key });
      return ok({ workspace, project_key, deleted: true });
    },
  );
}
