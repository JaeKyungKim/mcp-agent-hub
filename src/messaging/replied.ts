// 답장 = "replied" 한 표 기준(리포트 #2211 메시지-2 · 결정 ④ · 11-16 묶음 L) — 격리 배달(deliver.ts)과 DM 배달(direct.ts)이 같이 쓴다.
//
// 왜: "답했다"가 두 표에서 갈렸다 — 옛 판은 원본 메시지의 flow_edges 를 **전부** replied 로 바꾸고(A 가 B · C 에게 묻고 B 만 답해도
//   A→C 엣지까지 replied) message_targets 는 그대로였다(pending · read — 그래서 GET /agents 의 "모두 replied" 줄은 영영 안 나왔다).
// 규칙: 답한 쪽이 원본의 받는 쪽이면 그 받는 쪽 행 한 줄만 replied(읽은 때가 없으면 지금 — 답했으면 본 것이다) + 그 받는 쪽으로 간
//   엣지만 replied(받는 쪽 행이 정본 · 엣지는 그림). 받는 쪽이 아니면(보낸 쪽의 덧붙임 · 남의 메시지) 아무것도 안 바꾼다. 옛 행은 채우지 않는다.
// 부르는 쪽의 immediate 트랜잭션 안에서만(메시지 · 받는 쪽 행과 함께 커밋 · 롤백).
import { and, eq, sql } from 'drizzle-orm';
import type { db } from '../db';
import { flowEdges, messageTargets } from '../db/schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 원본(refMsgId)에 대한 답 — 답한 쪽(replierId)의 받는 쪽 행 + (있으면) 그 노드로 간 엣지만 replied. 바꾼 받는 쪽 행 수. */
export function markReplied(tx: Tx, a: { refMsgId: number; replierId: string; replierNodeId?: number | null; at: string }): number {
  const changed = tx
    .update(messageTargets)
    .set({ status: 'replied', readAt: sql`COALESCE(${messageTargets.readAt}, ${a.at})` })
    .where(and(eq(messageTargets.messageId, a.refMsgId), eq(messageTargets.toAgentId, a.replierId)))
    .run().changes;
  if (changed > 0 && a.replierNodeId != null) {
    tx.update(flowEdges)
      .set({ status: 'replied' })
      .where(and(eq(flowEdges.messageId, a.refMsgId), eq(flowEdges.toNodeId, a.replierNodeId)))
      .run();
  }
  return changed;
}
