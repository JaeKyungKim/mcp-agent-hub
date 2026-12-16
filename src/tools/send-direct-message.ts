import { z } from 'zod';
import { deliverDirect } from '../messaging/direct';
import { requireNoUnreadArg, unreadRefusal } from '../messaging/unread-guard';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets, secretWarningsField } from '../util/secret-shapes';
import { ok, err } from './_response';
import { refuseOtherAgent } from './caller-check';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

export const sendDirectMessageInputSchema = {
  from_agent_id: z.string().describe('발신자 에이전트 ID'),
  targets: z.array(z.string()).min(1).describe('수신자 에이전트 ID 배열 (다른 워크스페이스 가능)'),
  content: z.string().describe('메시지 내용'),
  type: z.enum(['notify', 'question', 'answer', 'context']).default('notify').describe('notify · question · answer · context — question 은 이 번호를 ref_msg_id 로 가리키는 답(reply_message)이 올 때까지 대시보드에 답 없는 질문으로 남습니다 · 나머지는 표시용 꼬리표'),
  require_no_unread: requireNoUnreadArg,
};

/**
 * Cross-workspace direct message (DM).
 *
 * Unlike send_message (workspace-isolated), this tool explicitly allows the
 * sender and targets to belong to DIFFERENT workspaces. Use it for one-off
 * cross-project coordination without having to re-register agents into a
 * shared workspace.
 *
 * Differences from send_message:
 *  - Targets are validated by existence only (any workspace), not workspace match.
 *  - messages.is_direct = 1 (marker).
 *  - NO flow_edges are created (cross-workspace edges would corrupt the
 *    per-workspace flow graph). DMs are a side-channel, not part of the graph.
 *  - message.workspace_id stores the SENDER's workspace for record-keeping.
 *
 * Same as send_message:
 *  - message_targets rows are created → read_messages works normally on the
 *    receiving side regardless of workspace.
 *  - SSE new_message push to online targets.
 *
 * 배달 자체는 src/messaging/direct.ts(deliverDirect) — DM 에 답하는 reply_message 와 같은 길을 쓴다.
 */
export function registerSendDirectMessage(server: McpServer) {
  server.registerTool(
    'send_direct_message',
    {
      title: 'Send Direct Message (cross-workspace)',
      description:
        '워크스페이스 격리를 넘어 다른 워크스페이스의 에이전트에게 직접 메시지를 보냅니다 (DM). ' +
        'send_message와 달리 발신자·수신자가 서로 다른 워크스페이스여도 됩니다. ' +
        'flow_edge는 생성하지 않으며(그래프 비표시), message_targets는 생성되어 수신측 read_messages로 정상 수신됩니다. ' +
        '삭제된 에이전트·자기 자신은 거부됩니다. 단건 크로스 프로젝트 확인용. ' +
        '받은 DM 에 답할 때는 reply_message(ref_msg_id=그 번호) — 워크스페이스가 달라도 DM 으로 답장 연결이 남습니다. ' +
        'from_agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다(아니면 identity_mismatch). ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: sendDirectMessageInputSchema,
    },
    async ({ from_agent_id, targets, content, type, require_no_unread }, extra?: { sessionId?: string }) => {
      // Another agent's ID is refused before anything else (audit #3780 M8 · Q1 — caller-check.ts refuseOtherAgent)
      const refused = refuseOtherAgent({ tool: 'send_direct_message', agentId: from_agent_id, extra });
      if (refused) return refused;
      const unread = unreadRefusal(from_agent_id, require_no_unread);
      if (unread) return unread;

      const outcome = deliverDirect({ fromAgentId: from_agent_id, targets, content, type });
      if (!outcome.ok) return err(outcome.code, outcome.message);

      log(EV.messages.dmSent, {
        id: outcome.msgId,
        from: from_agent_id,
        targets: Array.from(new Set(targets)).join(','),
        cross: outcome.crossWorkspace,
      });
      // 키 모양 글 — 막지 않고 알린다(쓰기 뒤 · src/util/secret-shapes.ts · 없으면 칸도 없다)
      const secrets = checkSecrets('send_direct_message', [{ path: 'content', value: content }], SECRET_REMEDY.message, `msg#${outcome.msgId}`, from_agent_id);

      return ok({
        msg_id: outcome.msgId,
        from: from_agent_id,
        from_workspace: outcome.senderWorkspace,
        target_count: outcome.targets.length,
        targets: outcome.targets,
        type,
        is_direct: true,
        cross_workspace: outcome.crossWorkspace,
        note: tr`DM은 flow 그래프에 표시되지 않습니다. 수신측은 read_messages로 확인합니다.`,
        ...secretWarningsField(secrets),
      });
    },
  );
}
