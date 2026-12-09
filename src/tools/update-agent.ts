import { z } from 'zod';
import { db } from '../db';
import { agents, flowNodes } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { parentProblem } from '../agents/lineage';
import { tr } from '../i18n';

const ROLE_DESC_MAX = 10 * 1024; // 10KB

export function registerUpdateAgent(server: McpServer) {
  server.registerTool(
    'update_agent',
    {
      title: 'Update Agent (PATCH)',
      description:
        '에이전트의 mutable 필드(role_desc, name, parent_agent_id)를 부분 갱신합니다. ' +
        'PATCH semantic — 생략된 필드는 변경되지 않습니다. ' +
        'identity 4-tuple(workspace/project/laptop/agent_id), session_id, registered_at, ' +
        'flow_node row, flow_edges, message_targets는 모두 보존됩니다. ' +
        'role은 immutable (agent_id 패턴 정합성 위해, 변경 필요 시 새 agent 등록). ' +
        'name은 flow_nodes.label 갱신으로 매핑됩니다 — 해당 flow_node가 없으면 쓸 곳이 ' +
        '없으므로 name은 updated_fields가 아니라 unchanged_fields로 돌아옵니다(적용되지 않은 것을 ' +
        '적용됐다고 보고하지 않습니다). agents와 flow_nodes 갱신은 단일 트랜잭션이라 부분 적용이 없습니다. ' +
        'parent_agent_id null 전달 시 parent 제거. ' +
        '거부(쓰기 0): agent_not_found(없는 ID) · agent_deleted(삭제된 에이전트) · nothing_to_update(바꿀 필드를 하나도 안 줌) · role_desc_too_long · ' +
        '부모 오류는 422(parent_not_found · parent_deleted · parent_workspace_mismatch · parent_cycle_detected).',
      inputSchema: {
        agent_id: z.string().describe('갱신 대상 에이전트 ID (필수, immutable)'),
        role_desc: z.string().optional().describe('새 역할 설명 (선택 · 10,240자까지 — 넘으면 role_desc_too_long)'),
        name: z.string().optional().describe('새 표시명 (flow_nodes.label에 저장)'),
        parent_agent_id: z.string().nullable().optional()
          .describe('새 parent_agent_id (선택). null 전달 시 parent 제거. cycle/cross-workspace 차단.'),
      },
    },
    async ({ agent_id, role_desc, name, parent_agent_id }) => {
      // 1) Existence check
      const agent = db.select().from(agents).where(eq(agents.id, agent_id)).get();
      if (!agent) {
        return errorResponse(404, 'agent_not_found', tr`에이전트 ${agent_id}가 존재하지 않습니다.`);
      }
      if (agent.status === 'deleted') {
        return errorResponse(410, 'agent_deleted', tr`에이전트 ${agent_id}는 삭제된 상태입니다.`);
      }

      // 2) Detect which fields were explicitly provided (PATCH semantic)
      const providedRoleDesc = role_desc !== undefined;
      const providedName = name !== undefined;
      const providedParent = parent_agent_id !== undefined;

      if (!providedRoleDesc && !providedName && !providedParent) {
        return errorResponse(400, 'nothing_to_update', tr`mutable 필드 중 최소 1개를 전달해야 합니다 (role_desc, name, parent_agent_id).`);
      }

      // 3) Validation
      if (providedRoleDesc && role_desc!.length > ROLE_DESC_MAX) {
        return errorResponse(422, 'role_desc_too_long', tr`role_desc는 ${ROLE_DESC_MAX} bytes를 초과할 수 없습니다 (요청: ${role_desc!.length} bytes).`);
      }
      // 부모 검사 = register_agent 와 같은 함수(2026-11-12 #2211 M3 · src/agents/lineage.ts parentProblem) — 없음 · 다른 워크스페이스 ·
      // 지움 · 자기 자신 · 사이클(사슬) · 코드 · 글 · 422 는 예전 그대로
      if (providedParent && parent_agent_id !== null) {
        const bad = parentProblem(agent_id, agent.workspaceId, parent_agent_id!);
        if (bad) return errorResponse(422, bad.code, bad.message);
      }

      // 4) Build UPDATE payload — only fields actually provided
      const now = new Date().toISOString();
      const updatedFields: string[] = [];
      const patch: Partial<typeof agents.$inferInsert> = { lastSeen: now };

      if (providedRoleDesc) {
        patch.roleDesc = role_desc!;
        updatedFields.push('role_desc');
      }
      if (providedParent) {
        patch.parentAgentId = parent_agent_id; // may be null
        updatedFields.push('parent_agent_id');
      }

      // 5) The two tables move together or not at all. These used to be two
      //    auto-commit statements, so a failure on the flow_nodes write left the
      //    agents write applied while the response still reported both.
      //    `immediate` is mandatory: this block starts with a SELECT and would
      //    otherwise upgrade a deferred transaction to a write, which SQLite
      //    refuses with SQLITE_BUSY *without* calling the busy handler
      //    (test/tx-immediate-gate.test.ts enforces this repo-wide).
      let nameApplied = false;
      db.transaction((tx) => {
        tx.update(agents).set(patch).where(eq(agents.id, agent_id)).run();

        // name → flow_nodes.label (Q1 = A-3 per spec resolution)
        if (providedName && agent.workspaceId) {
          const node = tx.select().from(flowNodes)
            .where(and(eq(flowNodes.agentId, agent_id), eq(flowNodes.workspaceId, agent.workspaceId)))
            .get();
          if (node) {
            tx.update(flowNodes).set({ label: name! }).where(eq(flowNodes.id, node.id)).run();
            nameApplied = true;
          }
        }
      }, { behavior: 'immediate' });

      // `name` counts as updated only when the label actually moved. There is
      // nowhere else for a name to go — `agents` has no such column — so with no
      // flow_node the rename simply did not happen, and reporting it anyway is a
      // false success. The caller knows it passed `name`, so seeing it come back
      // in `unchanged_fields` is an unambiguous "you asked, nothing changed".
      if (nameApplied) updatedFields.push('name');

      const allMutable = ['role_desc', 'name', 'parent_agent_id'];
      const unchangedFields = allMutable.filter((f) => !updatedFields.includes(f));

      if (providedName && !nameApplied) {
        log(EV.agents.nameNotApplied, { id: agent_id });
      }
      log(EV.agents.updated, { id: agent_id, fields: updatedFields.join(',') });

      return ok({
        agent_id,
        session_id: agent.sessionId,
        registered_at: agent.registeredAt,
        updated_at: now,
        updated_fields: updatedFields,
        unchanged_fields: unchangedFields,
      });
    },
  );
}

// update_agent errors carry an HTTP-ish `status` alongside the shared envelope
// { error: <code>, message, status }. Thin adapter over the shared err() so the
// 9 call sites keep their (status, code, message) ergonomics.
function errorResponse(status: number, code: string, message: string) {
  return err(code, message, { status });
}
