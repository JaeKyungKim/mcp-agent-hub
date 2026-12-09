import { z } from 'zod';
import { refuseCaller } from '../caller-check';
import { db } from '../../db';
import { agents, techNodes, techUsage } from '../../db/schema';
import { and, eq } from 'drizzle-orm';
import { touchAgent } from '../../agents/liveness';
import { normalizeTechKey } from '../../tech/nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../../i18n';

// ─── set_tech_usage (open, self-scoped) ────────────────────
export function registerSetTechUsage(server: McpServer) {
  server.registerTool(
    'set_tech_usage',
    {
      title: 'Set Tech Usage (self-scoped)',
      description:
        '내 워크스페이스/프로젝트가 이 기술을 쓴다고 선언합니다 — workspace/project 는 from_agent_id 에이전트의 등록에서 정해집니다. ' +
        '큐레이터 권한은 필요 없지만 from_agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다' +
        '(아니면 identity_mismatch · 없는 ID = agent_not_found · 지운 ID = agent_deleted). 같은 (tech, ws, project) 재선언 = note 교체(생략하면 note 를 비웁니다).',
      inputSchema: {
        tech_key: z.string().describe('대상 tech_key'),
        from_agent_id: z.string().describe('선언 에이전트 ID — 이 에이전트의 workspace/project로 usage가 기록됩니다(자기스코프)'),
        note: z.string().optional().describe('이 프로젝트에서의 사용 맥락(선택)'),
      },
    },
    async ({ tech_key, from_agent_id, note }, extra: { sessionId?: string } | undefined) => {
      const agent = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
      if (!agent) return err('agent_not_found', tr`${from_agent_id}가 존재하지 않습니다.`);
      if (agent.status === 'deleted') return err('agent_deleted', tr`${from_agent_id}는 삭제됨.`);
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);
      // 세션 신원 대조 — 거절(리포트 #2211 리포트-6 · 11-16 기록만 → 11-21 거절 · src/tools/caller-check.ts refuseCaller)
      const refused = refuseCaller({ tool: 'set_tech_usage', agentId: from_agent_id, extra });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      touchAgent(from_agent_id);

      const ws = agent.workspaceId;
      const project = agent.projectId;
      const now = new Date().toISOString();
      const usageWhere = and(
        eq(techUsage.techId, node.id),
        eq(techUsage.workspaceId, ws),
        eq(techUsage.project, project),
      );
      const existing = db.select().from(techUsage).where(usageWhere).get();
      if (existing) {
        db.update(techUsage).set({ note: note ?? null }).where(usageWhere).run();
      } else {
        db.insert(techUsage).values({ techId: node.id, workspaceId: ws, project, note: note ?? null, createdAt: now }).run();
      }
      return ok({ tech_key: key, workspace: ws, project, action: existing ? 'updated' : 'created' });
    },
  );
}

// ─── remove_tech_usage (open, self-scoped) ─────────────────
export function registerRemoveTechUsage(server: McpServer) {
  server.registerTool(
    'remove_tech_usage',
    {
      title: 'Remove Tech Usage (self-scoped)',
      description:
        '내 워크스페이스/프로젝트의 이 기술 사용 선언을 해제합니다 — workspace/project 는 from_agent_id 에이전트의 등록에서 정해집니다. ' +
        'from_agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다(아니면 identity_mismatch · 없는 ID = agent_not_found · 지운 ID = agent_deleted). ' +
        '선언이 없으면 action=noop.',
      inputSchema: {
        tech_key: z.string().describe('대상 tech_key'),
        from_agent_id: z.string().describe('해제 에이전트 ID — 이 에이전트의 workspace/project usage만 삭제(자기스코프)'),
      },
    },
    async ({ tech_key, from_agent_id }, extra: { sessionId?: string } | undefined) => {
      const agent = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
      if (!agent) return err('agent_not_found', tr`${from_agent_id}가 존재하지 않습니다.`);
      if (agent.status === 'deleted') return err('agent_deleted', tr`${from_agent_id}는 삭제됨.`);
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);
      // 세션 신원 대조 — set_tech_usage 와 같은 거절(12-03 툴 설명 감사 C3 — 없으면 남의 ID 로 남의 usage 를 지웠다)
      const refused = refuseCaller({ tool: 'remove_tech_usage', agentId: from_agent_id, extra });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      touchAgent(from_agent_id);

      const usageWhere = and(
        eq(techUsage.techId, node.id),
        eq(techUsage.workspaceId, agent.workspaceId),
        eq(techUsage.project, agent.projectId),
      );
      const existing = db.select().from(techUsage).where(usageWhere).get();
      if (existing) db.delete(techUsage).where(usageWhere).run();
      return ok({
        tech_key: key,
        workspace: agent.workspaceId,
        project: agent.projectId,
        action: existing ? 'removed' : 'noop',
      });
    },
  );
}

