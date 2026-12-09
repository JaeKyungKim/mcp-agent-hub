import { z } from 'zod';
import { db } from '../db';
import { agents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';
import { activeClaimsOf, endClaimsOfDeletedAgent } from '../machines/store';
import { resolvePrincipal } from '../auth/principal';

/**
 * Soft delete an agent: marks status='deleted' so it disappears from
 * list_agents / Explorer / Flow chart, but DB row + message history
 * (which references agent_id via FK) is preserved. (The old "active SSE
 * session is force-closed" went with the agent /sse path — closed 10-26.)
 *
 * The agent ID cannot be re-registered after soft delete (PK still
 * occupied). If you need to re-use the ID, use a hard-delete migration
 * script outside this tool.
 */
export function registerDeleteAgent(server: McpServer) {
  server.registerTool(
    'delete_agent',
    {
      title: 'Delete Agent (soft)',
      description: '잘못 등록된 에이전트를 soft delete 처리합니다. status=\'deleted\'로 마킹되어 목록/UI에서 숨겨지지만, 과거 메시지 기록과 FK 무결성은 보존됩니다. 쥐었거나 줄에 선 머신 잠금은 함께 끝납니다(응답 ended_claims — 다음 차례가 이어 잡습니다). 이미 삭제된 에이전트는 멱등 처리. 되돌리는 툴이 없습니다 — 같은 ID 로 다시 등록할 수 없고(register_agent = agent_deleted), 그 ID 로는 메시지를 받거나 read_messages 로 읽을 수 없습니다.',
      inputSchema: {
        agent_id: z.string().describe('삭제할 에이전트 ID'),
        reason: z.string().optional().describe('삭제 사유 (선택, 로그/role_desc 보강용)'),
      },
    },
    async ({ agent_id, reason }, extra?: { sessionId?: string }) => {
      const agent = db.select().from(agents).where(eq(agents.id, agent_id)).get();
      if (!agent) {
        return err('agent_not_found', tr`에이전트 ${agent_id}가 존재하지 않습니다.`);
      }

      if (agent.status === 'deleted') {
        return ok({
          agent_id,
          status: 'deleted',
          already_deleted: true,
          note: tr`이미 삭제된 에이전트입니다.`,
        });
      }

      // Deleting an agent ends the machine locks it holds or waits for. Doing that to another agent would be a force release through
      // MCP, and force release is for a person in the dashboard only (audit #3780 M9). So: this session's own agent or a role derived
      // from it may go with its locks; any other agent (or a session whose identity is not known yet) is refused while it has locks.
      const claims = activeClaimsOf(agent_id);
      if (claims.length) {
        const who = resolvePrincipal({ claimedAgent: agent_id, sessionId: extra?.sessionId }).agent;
        const own = who.kind === 'declared' && who.session !== undefined;
        if (!own) {
          const list = claims.map((c) => `${c.machine}:${c.claimId}(${c.status})`).join(', ');
          log(EV.machines.deleteAgentRefused, { agent: agent_id, session: who.kind === 'mismatch' ? who.session : '-', claims: list });
          return err(
            'agent_holds_machine_claims',
            tr`에이전트 ${agent_id} 는 머신 잠금을 쥐고 있거나 줄에 서 있습니다(${list}) — 다른 에이전트의 잠금은 delete_agent 로 끝내지 않습니다. 그 에이전트가 스스로 풀거나 사람이 대시보드 머신 탭에서 강제 해제한 뒤 지우세요.`,
          );
        }
      }

      // status='deleted'로 마킹(옛 sse_connected=0 쓰기는 걷었다 — 그 칸을 1 로 쓰는 코드가 10-28 부터 없다 · 리포트 #2211 하 7.7)
      const deletedAt = new Date().toISOString();
      const updatedRoleDesc = reason
        ? `[deleted ${deletedAt}: ${reason}]${agent.roleDesc ? ' ' + agent.roleDesc : ''}`
        : agent.roleDesc;

      // 지움 표시 + 그 에이전트가 쥐었거나 줄 선 머신 잠금 끝내기 = 한 immediate 트랜잭션(리포트 #2211 머신-4 · src/machines/store.ts)
      const ended = endClaimsOfDeletedAgent(agent_id, (tx) => {
        tx.update(agents).set({
          status: 'deleted',
          roleDesc: updatedRoleDesc,
        }).where(eq(agents.id, agent_id)).run();
      });

      log(EV.agents.softDeleted, { id: agent_id, reason });
      if (ended.length) log(EV.machines.deletedAgentClaims, { agent: agent_id, claims: ended.map((c) => `${c.machine}:${c.claimId}->${c.status}`).join(', ') });

      return ok({
        agent_id,
        status: 'deleted',
        deleted_at: deletedAt,
        reason: reason ?? null,
        note: tr`에이전트가 숨김 처리되었습니다. 과거 메시지는 보존됩니다. 동일 ID로 재등록은 불가합니다.`,
        // 끝낸 머신 잠금 — 있을 때만(없으면 칸도 없다 · 예전 응답과 바이트까지 같다)
        ...(ended.length ? { ended_claims: ended.map((c) => ({ claim_id: c.claimId, machine: c.machine, status: c.status })) } : {}),
      });
    },
  );
}
