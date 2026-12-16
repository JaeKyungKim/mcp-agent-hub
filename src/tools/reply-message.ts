import { z } from 'zod';
import { db } from '../db';
import { agents, messages, messageTargets } from '../db/schema';
import { and, eq } from 'drizzle-orm';
import { deliverMessage } from '../messaging/deliver';
import { deliverDirect } from '../messaging/direct';
import { requireNoUnreadArg, unreadRefusal } from '../messaging/unread-guard';
import { systemNoReply } from '../messaging/system';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets, secretWarningsField } from '../util/secret-shapes';
import { ok, err } from './_response';
import { refuseOtherAgent } from './caller-check';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

export function registerReplyMessage(server: McpServer) {
  server.registerTool(
    'reply_message',
    {
      title: 'Reply Message',
      description:
        '특정 메시지에 답변합니다. ref_msg_id로 스레드 연결 — 답한 쪽이 원본을 받은 쪽이면 원본에서 그 받는 쪽 상태만 replied 로 바뀝니다(DM 도 · 그래프는 그쪽으로 간 엣지만 · 다른 받는 쪽은 그대로). ' +
        'targets 는 여럿이어도 됩니다 — 앞 메시지를 이어받는 통지를 여러 대상에게 보낼 때도 이것을 쓰면 답장 연결이 구조로 남습니다. ' +
        '**DM(다른 워크스페이스에서 받은 것이든 내가 보낸 것이든)이나 다른 워크스페이스의 메시지**에 답하면 DM 으로 보내집니다(is_direct=true · 그래프 비표시) — 그 메시지를 받았거나 보낸 에이전트만 됩니다. ' +
        'from_agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다(아니면 identity_mismatch). ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: {
        ref_msg_id: z.number().describe('답변 대상 원본 메시지 ID'),
        from_agent_id: z.string().describe('답변자 에이전트 ID'),
        targets: z.array(z.string()).min(1).describe('수신자 에이전트 ID 배열'),
        content: z.string().describe('답변 내용'),
        type: z.enum(['notify', 'question', 'answer', 'context']).default('answer').describe('notify · question · answer · context — question 은 이 번호를 ref_msg_id 로 가리키는 답(reply_message)이 올 때까지 대시보드에 답 없는 질문으로 남습니다 · 나머지는 표시용 꼬리표'),
        require_no_unread: requireNoUnreadArg,
      },
    },
    async ({ ref_msg_id, from_agent_id, targets, content, type, require_no_unread }, extra?: { sessionId?: string }) => {
      // Another agent's ID is refused before anything else (audit #3780 M8 · Q1 — caller-check.ts refuseOtherAgent)
      const refused = refuseOtherAgent({ tool: 'reply_message', agentId: from_agent_id, extra });
      if (refused) return refused;
      const unread = unreadRefusal(from_agent_id, require_no_unread);
      if (unread) return unread;

      // ref_msg_id 유효성 검증 → 원본 메시지의 워크스페이스로 답변(workspace 유도).
      const refMsg = db.select().from(messages).where(eq(messages.id, ref_msg_id)).get();
      if (!refMsg) {
        return err('ref_message_not_found', tr`원본 메시지 ${ref_msg_id}가 존재하지 않습니다.`);
      }
      // 허브 알림(hub:…)에는 답하지 않는다 — 수신 전용 창구(소유자 결정 E2 · 할 일은 알림 본문의 '할 일' 줄).
      if (refMsg.fromSystem) {
        // 안내의 get_message 에 답하려던 쪽의 워크스페이스(허브 알림은 workspace_id 가 없다 — 받는 쪽 자기 것으로 연다 · #2211 중-10)
        const mine = db.select({ workspace: agents.workspaceId }).from(agents).where(eq(agents.id, from_agent_id)).get();
        const r = systemNoReply(refMsg.fromSystem, refMsg.id, mine?.workspace);
        return err(r.code, r.message);
      }
      const workspace = refMsg.workspaceId!;

      // ── 다른 워크스페이스의 메시지에 답하기 = DM 답장 (2026-10-10)
      //    격리 배달(deliverMessage)은 발신자가 원본의 워크스페이스에 있어야 해서, 다른 워크스페이스에서 받은 DM 에는
      //    **반드시** sender_not_found 로 거절했다(team_a 에이전트가 mcp_hub 의 DM #6278 에 답하다 겪음 → DM 으로 다시 보냄).
      //    그 경우만 DM 으로 보낸다 — 같은 워크스페이스 답장은 아래 옛 길 그대로(바뀌는 것은 "늘 실패하던 호출"뿐).
      //    ⚠️ 원본을 보냈거나 받은 에이전트만 — 아니면 남의 워크스페이스 메시지에 번호만 알고 답장 연결을 걸 수 있다.
      // ── 원본이 DM 이면 늘 DM 으로 답한다 (2026-10-13 결함)
      //    DM 은 **보낸 쪽**의 워크스페이스로 저장된다(direct.ts). 그래서 내가 다른 워크스페이스로 보낸 DM 에 이어 답하면 원본의
      //    워크스페이스 = 내 워크스페이스라 위 판정이 "같은 워크스페이스 답장"으로 보고 격리 배달로 보냈고, 받는 쪽(다른 워크스페이스)을
      //    못 찾아 **반드시** targets_not_found 였다(mcp_hub 가 #6870 에 이어 답하다 겪음 → 상대의 #6849 에 답해 우회).
      //    DM 에는 flow_edge 가 없어 격리 배달로 보낼 이유도 없다. 같은 워크스페이스 동료라도 그 DM 을 보내거나 받지 않았으면 거절된다.
      const sender = db.select({ workspace: agents.workspaceId }).from(agents).where(eq(agents.id, from_agent_id)).get();
      if (sender && (sender.workspace !== workspace || refMsg.isDirect === 1)) {
        const participant =
          refMsg.fromAgentId === from_agent_id ||
          !!db
            .select({ id: messageTargets.id })
            .from(messageTargets)
            .where(and(eq(messageTargets.messageId, ref_msg_id), eq(messageTargets.toAgentId, from_agent_id)))
            .get();
        if (!participant) {
          return err(
            'ref_message_not_yours',
            tr`#${ref_msg_id} 는 워크스페이스 ${workspace} 의 ${refMsg.isDirect === 1 ? 'DM' : tr`메시지`}이고 ${from_agent_id} 는 그 메시지를 보내거나 받지 않았습니다 — ` +
              tr`DM 이나 다른 워크스페이스의 메시지에는 그 메시지를 받았거나 보낸 에이전트만 답할 수 있습니다.`,
          );
        }
        const out = deliverDirect({ fromAgentId: from_agent_id, targets, content, type, refMsgId: ref_msg_id });
        if (!out.ok) return err(out.code, out.message);
        log(EV.messages.replied, {
          id: out.msgId,
          from: from_agent_id,
          targets: out.targets.map((t) => t.id).join(','),
          ref: ref_msg_id,
          cross: out.crossWorkspace,
        });
        // 키 모양 글 — 막지 않고 알린다(쓰기 뒤 · src/util/secret-shapes.ts · 없으면 칸도 없다)
        const secrets = checkSecrets('reply_message', [{ path: 'content', value: content }], SECRET_REMEDY.message, `msg#${out.msgId}`, from_agent_id);
        return ok({
          msg_id: out.msgId,
          ref_msg_id,
          from: from_agent_id,
          target_count: out.targets.length,
          type,
          workspace: out.senderWorkspace,
          is_direct: true,
          cross_workspace: out.crossWorkspace,
          note: tr`DM(또는 다른 워크스페이스의 메시지)에 답해 DM 으로 보냈습니다(flow 그래프 비표시 · 받는 쪽은 read_messages 로 받습니다).`,
          ...secretWarningsField(secrets),
        });
      }

      // 배달 = deliverMessage. refMsgId 지정 시 messages.ref_msg_id 스탬프 + 원본 flow_edge → replied.
      const outcome = deliverMessage({ fromAgentId: from_agent_id, workspace, content, type, targets, refMsgId: ref_msg_id });
      if (!outcome.ok) return err(outcome.code, outcome.message);
      // 키 모양 글 — 막지 않고 알린다(쓰기 뒤 · src/util/secret-shapes.ts · 없으면 칸도 없다)
      const secrets = checkSecrets('reply_message', [{ path: 'content', value: content }], SECRET_REMEDY.message, `msg#${outcome.msgId}`, from_agent_id);

      return ok({
        msg_id: outcome.msgId,
        ref_msg_id,
        from: from_agent_id,
        target_count: outcome.targetCount,
        type,
        workspace,
        ...secretWarningsField(secrets),
      });
    },
  );
}
