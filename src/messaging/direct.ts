// 워크스페이스를 넘는 배달(DM) — send_direct_message 와, 다른 워크스페이스에서 받은 DM 에 답하는 reply_message 가 함께 쓴다.
//
// deliver.ts(워크스페이스 격리 배달)와 짝이다: 차이는 ① 수신자를 워크스페이스와 무관하게 존재만 본다 ② is_direct=1
// ③ flow_edges 를 만들지 않는다(워크스페이스별 그래프를 오염시키지 않게) ④ messages.workspace_id = 발신자의 워크스페이스.
// 같은 점: messages + message_targets 를 한 immediate 트랜잭션에 쓴다 · 받는 쪽은 read_messages 로 받는다 · SSE 푸시.
//
// 2026-10-10 에 send_direct_message 안에서 꺼냈다 — reply_message 가 워크스페이스를 넘는 DM 에 답할 길이 없었다
// (team_a 에이전트가 mcp_hub 의 DM #6278 에 reply_message 로 답하려다 "발신자가 워크스페이스 mcp_hub 에 없음"으로 거절됐다).
import { db } from '../db';
import { agents, messages, messageTargets } from '../db/schema';
import { eq, inArray, ne, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { systemTargetRefusal } from './system';
import { indexMessage } from '../search/store';
import { markReplied } from './replied';
import { tr } from '../i18n';

export interface DirectArgs {
  fromAgentId: string;
  targets: string[];
  content: string;
  type: string;
  /** 답장일 때만 — messages.ref_msg_id 를 남기고 원본에서 답한 쪽의 받는 쪽 행을 replied 로(DM 엔 flow_edge 가 없다 · replied.ts). */
  refMsgId?: number;
}

export type DirectOutcome =
  | { ok: false; code: string; message: string }
  | {
      ok: true;
      msgId: number;
      senderWorkspace: string | null;
      targets: { id: string; workspace: string | null }[];
      crossWorkspace: boolean;
    };

export function deliverDirect(args: DirectArgs): DirectOutcome {
  const { fromAgentId, targets, content, type, refMsgId } = args;
  touchAgent(fromAgentId);

  // 허브 알림 발신 ID(hub:…)는 받는 창구가 아니다(수신 전용 · E2) — 대상에 있으면 그 문구로 거절한다.
  const sys = systemTargetRefusal(targets);
  if (sys) return { ok: false, code: sys.code, message: sys.message };

  // 1. 발신자 존재 확인 (workspace 무관)
  const sender = db.select().from(agents).where(eq(agents.id, fromAgentId)).get();
  if (!sender)
    return {
      ok: false,
      code: 'sender_not_found',
      message: tr`발신자 ${fromAgentId}가 존재하지 않습니다.`,
    };
  if (sender.status === 'deleted') {
    return {
      ok: false,
      code: 'sender_deleted',
      message: tr`발신자 ${fromAgentId}는 삭제된 에이전트입니다.`,
    };
  }

  // 2. 자기 자신 타겟 방지 + 중복 제거
  const uniqueTargets = Array.from(new Set(targets));
  if (uniqueTargets.includes(fromAgentId)) {
    return { ok: false, code: 'self_target', message: tr`자기 자신에게는 DM을 보낼 수 없습니다.` };
  }

  // 3. 수신자 존재 확인 (workspace 무관, deleted 제외)
  const targetAgents = db
    .select()
    .from(agents)
    .where(and(inArray(agents.id, uniqueTargets), ne(agents.status, 'deleted')))
    .all();
  if (targetAgents.length !== uniqueTargets.length) {
    const found = new Set(targetAgents.map((a) => a.id));
    const missing = uniqueTargets.filter((t) => !found.has(t));
    return {
      ok: false,
      code: 'targets_not_found',
      message: tr`다음 수신자가 존재하지 않거나 삭제됨: ${missing.join(', ')}`,
    };
  }

  // 4. 단일 트랜잭션: messages + message_targets (flow_edges 미생성)
  const createdAt = new Date().toISOString();
  const msgId = db.transaction(
    (tx) => {
      const msgResult = tx
        .insert(messages)
        .values({
          fromAgentId,
          workspaceId: sender.workspaceId, // 발신자 워크스페이스 기록
          content,
          type,
          isDirect: 1,
          ...(refMsgId !== undefined ? { refMsgId } : {}),
          createdAt, // ISO+Z 통일
        })
        .returning({ id: messages.id })
        .get();
      const newId = msgResult.id;
      // 답장: 원본에서 답한 쪽의 받는 쪽 행 → replied(격리 배달과 같은 규칙 · DM 엔 엣지가 없다 · src/messaging/replied.ts)
      if (refMsgId !== undefined) markReplied(tx, { refMsgId, replierId: fromAgentId, at: createdAt });
      for (const targetId of uniqueTargets) {
        tx.insert(messageTargets)
          .values({ messageId: newId, toAgentId: targetId, status: 'pending' })
          .run();
      }
      // 검색 색인(④) — 같은 트랜잭션 · DM 은 보낸 쪽 + 받는 쪽 워크스페이스마다(검색은 부른 쪽 워크스페이스 것만 보여 준다)
      indexMessage({ id: newId, content }, [sender.workspaceId, ...targetAgents.map((a) => a.workspaceId)]);
      return newId;
    },
    { behavior: 'immediate' },
  );

  return {
    ok: true,
    msgId,
    senderWorkspace: sender.workspaceId,
    targets: targetAgents.map((a) => ({ id: a.id, workspace: a.workspaceId })),
    crossWorkspace: targetAgents.some((a) => a.workspaceId !== sender.workspaceId),
  };
}
