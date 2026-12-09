// Shared workspace-isolated message delivery for send_message and reply_message.
//
// Both tools do the identical mechanical dance: validate the sender (exists in the
// workspace, not soft-deleted) and every target, look up flow nodes, then write
// messages + per-target message_targets + flow_edges in ONE immediate transaction
// so a reader never sees a message whose targets/edges are not yet committed
// (partial visibility). reply_message additionally stamps ref_msg_id and marks the
// replier's target row + edge of the ORIGINAL message 'replied' (replied.ts). That duplication is why the Tier-1
// correctness fix (immediate tx + deleted-sender/target rejection) had to be made
// twice; this collapses it to one place.
//
// The helper returns pure data (a code+message on failure, the new msg id on
// success) — the CALLER owns its MCP response envelope and any pre-step (reply's
// ref-message lookup, which is what supplies `workspace`).
import { db } from '../db';
import { agents, messages, messageTargets, flowNodes, flowEdges } from '../db/schema';
import { eq, and, inArray, ne } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { systemTargetRefusal } from './system';
import { indexMessage } from '../search/store';
import { markReplied } from './replied';
import { tr } from '../i18n';

export interface DeliverArgs {
  fromAgentId: string;
  workspace: string;
  content: string;
  type: string;
  targets: string[];
  /** reply only: stamps messages.ref_msg_id + marks the replier's target row (and its edge) of the original 'replied' (replied.ts). */
  refMsgId?: number;
}

export type DeliverOutcome =
  | { ok: false; code: string; message: string }
  /** targetCount = 받는 쪽 수(겹친 ID 를 지운 뒤 — 응답의 target_count) */
  | { ok: true; msgId: number; targetCount: number };

export function deliverMessage(args: DeliverArgs): DeliverOutcome {
  const { fromAgentId, workspace, content, type, targets, refMsgId } = args;
  touchAgent(fromAgentId);

  // 허브 알림 발신 ID(hub:…)는 받는 창구가 아니다(수신 전용 · E2) — 대상에 있으면 그 문구로 거절한다.
  const sys = systemTargetRefusal(targets);
  if (sys) return { ok: false, code: sys.code, message: sys.message };

  // Sender must exist in the workspace and not be soft-deleted.
  const sender = db.select().from(agents)
    .where(and(eq(agents.id, fromAgentId), eq(agents.workspaceId, workspace)))
    .get();
  if (!sender) {
    return { ok: false, code: 'sender_not_found', message: tr`발신자 ${fromAgentId}가 워크스페이스 ${workspace}에 존재하지 않습니다.` };
  }
  if (sender.status === 'deleted') {
    return { ok: false, code: 'sender_deleted', message: tr`발신자 ${fromAgentId}는 삭제된 에이전트입니다.` };
  }

  // 받는 쪽 목록 정리 = DM 배달(direct.ts)과 같은 규칙(리포트 #2211 메시지-5 · 결정 ⑤ · 11-16 묶음 L): 겹친 ID 는 한 번으로(성공) —
  // 옛 판은 [b, b] 가 수 비교에 걸려 빈 목록의 targets_not_found 였다. 자기 자신은 지금대로 받는다(DM 만 self_target).
  const uniqueTargets = Array.from(new Set(targets));

  // Targets must all exist in the workspace and not be soft-deleted (a deleted target
  // would leave an unreadable pending row).
  const targetAgents = db.select().from(agents)
    .where(and(eq(agents.workspaceId, workspace), ne(agents.status, 'deleted'), inArray(agents.id, uniqueTargets)))
    .all();
  if (targetAgents.length !== uniqueTargets.length) {
    const found = new Set(targetAgents.map((a) => a.id));
    const missing = uniqueTargets.filter((t) => !found.has(t));
    return { ok: false, code: 'targets_not_found', message: tr`다음 수신자가 워크스페이스 ${workspace}에 존재하지 않습니다: ${missing.join(', ')}` };
  }

  // Read-only flow-node lookups (outside the write transaction).
  const fromNode = db.select().from(flowNodes)
    .where(and(eq(flowNodes.agentId, fromAgentId), eq(flowNodes.workspaceId, workspace)))
    .get();
  const targetNodes = db.select().from(flowNodes)
    .where(and(eq(flowNodes.workspaceId, workspace), inArray(flowNodes.agentId, uniqueTargets)))
    .all();
  const nodeByAgent = new Map(targetNodes.map((n) => [n.agentId!, n]));

  // messages + message_targets + flow_edges (+ reply edge-flip) = one immediate tx.
  const createdAt = new Date().toISOString();
  const msgId = db.transaction((tx) => {
    const res = tx.insert(messages).values({
      fromAgentId,
      workspaceId: workspace,
      content,
      type,
      ...(refMsgId !== undefined ? { refMsgId } : {}),
      createdAt, // ISO+Z 통일
    }).returning({ id: messages.id }).get();
    const newId = res.id;

    for (const targetId of uniqueTargets) {
      tx.insert(messageTargets).values({ messageId: newId, toAgentId: targetId, status: 'pending' }).run();
      const toNode = nodeByAgent.get(targetId);
      if (fromNode && toNode) {
        tx.insert(flowEdges).values({
          workspaceId: workspace,
          fromNodeId: fromNode.id,
          toNodeId: toNode.id,
          messageId: newId,
          label: type,
          status: 'pending',
        }).run();
      }
    }

    // 답장: 원본에서 답한 쪽의 받는 쪽 행 + 그 엣지만 → replied(한 표 기준 · src/messaging/replied.ts · 리포트 #2211 메시지-2)
    if (refMsgId !== undefined) {
      markReplied(tx, { refMsgId, replierId: fromAgentId, replierNodeId: fromNode?.id ?? null, at: createdAt });
    }
    // 검색 색인(④) — 같은 트랜잭션 · 받는 쪽이 모두 이 워크스페이스라 보이는 곳은 하나(src/search/store.ts)
    indexMessage({ id: newId, content }, [workspace]);
    return newId;
  }, { behavior: 'immediate' });

  return { ok: true, msgId, targetCount: uniqueTargets.length };
}
