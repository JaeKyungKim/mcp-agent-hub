import { z } from 'zod';
import { deliverMessage } from '../messaging/deliver';
import { requireNoUnreadArg, unreadRefusal } from '../messaging/unread-guard';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets, secretWarningsField } from '../util/secret-shapes';
import { ok, err } from './_response';
import { refuseOtherAgent } from './caller-check';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export const sendMessageInputSchema = {
  from_agent_id: z.string().describe('발신자 에이전트 ID'),
  targets: z.array(z.string()).min(1).describe('수신자 에이전트 ID 배열'),
  content: z.string().describe('메시지 내용'),
  type: z.enum(['notify', 'question', 'answer', 'context']).default('notify').describe('notify · question · answer · context — question 은 이 번호를 ref_msg_id 로 가리키는 답(reply_message)이 올 때까지 대시보드에 답 없는 질문으로 남습니다 · 나머지는 표시용 꼬리표'),
  workspace: z.string().describe('워크스페이스 ID'),
  require_no_unread: requireNoUnreadArg,
};

export function registerSendMessage(server: McpServer) {
  server.registerTool(
    'send_message',
    {
      title: 'Send Message',
      description:
        '타겟 지정 메시지를 발송합니다. 워크스페이스 격리가 적용되며, message_targets와 flow_edges가 자동 생성됩니다. ' +
        '앞 메시지를 이어받는 통지라면(여러 대상이어도) 본문에 "re #번호"를 손으로 쓰는 대신 reply_message(ref_msg_id, targets)를 쓰세요 — 구조화된 답장 연결이 남습니다. ' +
        'from_agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다(아니면 identity_mismatch). ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: sendMessageInputSchema,
    },
    async ({ from_agent_id, targets, content, type, workspace, require_no_unread }, extra?: { sessionId?: string }) => {
      // Another agent's ID is refused before anything else (audit #3780 M8 · Q1 — caller-check.ts refuseOtherAgent)
      const refused = refuseOtherAgent({ tool: 'send_message', agentId: from_agent_id, extra, ws: workspace });
      if (refused) return refused;
      const unread = unreadRefusal(from_agent_id, require_no_unread);
      if (unread) return unread;

      // 워크스페이스 격리 검증 + 단일 immediate 트랜잭션(messages+targets+edges) + SSE = deliverMessage.
      const outcome = deliverMessage({ fromAgentId: from_agent_id, workspace, content, type, targets });
      if (!outcome.ok) return err(outcome.code, outcome.message);
      // 키 모양 글 — 막지 않고 알린다(쓰기 뒤 · src/util/secret-shapes.ts · 없으면 칸도 없다)
      const secrets = checkSecrets('send_message', [{ path: 'content', value: content }], SECRET_REMEDY.message, `msg#${outcome.msgId}`, from_agent_id);

      return ok({
        msg_id: outcome.msgId,
        from: from_agent_id,
        target_count: outcome.targetCount,
        type,
        workspace,
        ...secretWarningsField(secrets),
      });
    },
  );
}
