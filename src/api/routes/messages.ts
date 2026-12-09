import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { messages, messageTargets } from '../../db/schema';
import { eq, and, or, desc, inArray, type SQL } from 'drizzle-orm';
import { nonNull } from '../../util/nonNull';
import { notModified } from '../change-token';
import { requireWorkspace } from '../helpers';
import { messageView, readMessage } from '../../messaging/read-one';
import { threadOf } from '../../flow/threads';
import { tr } from '../../i18n';

export function registerMessageRoutes(app: FastifyInstance) {
  // ─── GET /messages?agent_id=&workspace=&limit= ──────────
  app.get<{ Querystring: { agent_id?: string; workspace?: string; limit?: string } }>(
    '/messages',
    async (req, reply) => {
      const { agent_id, workspace, limit } = req.query;
      const n = Math.min(Number(limit) || 50, 200);

      // 싼 변경 토큰 — Flow 탭의 한 주기 262KB 중 **250.9KB(96%)가 이 응답**이었다.
      // 세 파라미터가 전부 응답을 가르므로 셋 다 identity 에 싣는다(`n` 은 클램프 후 값).
      if (notModified(req, reply, `messages:${agent_id ?? ''}:${workspace ?? ''}:${n}`, [
        'messages',
        'message_targets',
      ])) {
        return '';
      }

      // Filters go into the WHERE clause so `limit` applies to the *matching*
      // rows. (Previously the limit was applied first, then rows were filtered
      // in JS — so e.g. ?workspace=X&limit=50 could return far fewer than the
      // 50 most-recent messages that actually belong to X.)
      const conditions: SQL[] = [];
      if (workspace) conditions.push(eq(messages.workspaceId, workspace));
      if (agent_id) {
        const targetRows = db
          .select({ messageId: messageTargets.messageId })
          .from(messageTargets)
          .where(eq(messageTargets.toAgentId, agent_id))
          .all();
        const targetMsgIds = nonNull(targetRows.map((t) => t.messageId));
        // sender OR recipient. inArray([]) is always-false, so with no received
        // messages this correctly reduces to "messages sent by the agent".
        conditions.push(
          targetMsgIds.length > 0
            ? or(eq(messages.fromAgentId, agent_id), inArray(messages.id, targetMsgIds))!
            : eq(messages.fromAgentId, agent_id),
        );
      }

      let query = db
        .select({
          id: messages.id,
          fromAgentId: messages.fromAgentId,
          fromSystem: messages.fromSystem,
          workspaceId: messages.workspaceId,
          content: messages.content,
          type: messages.type,
          refMsgId: messages.refMsgId,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .$dynamic();
      if (conditions.length > 0) query = query.where(and(...conditions));

      // 허브 알림(hub:…)은 발신 ID 를 보낸 쪽 칸에 싣는다(conversations 와 같은 규약).
      return query
        .orderBy(desc(messages.id))
        .limit(n)
        .all()
        .map((m) => ({ ...m, fromAgentId: m.fromAgentId ?? m.fromSystem }));
    },
  );

  // ─── GET /messages/:id?workspace= — 한 건의 **본문**(2026-11-07 · 메인 화면에서 누른 항목 · 기획 #2196 §03) ──
  // MCP get_message 와 **같은 서비스**(src/messaging/read-one.ts — 조회 · 격리 · 읽음 처리 없음) · 대시보드 로그인(세션)으로만 ·
  // 접근 표 read 표시 → 열람 기록(src/auth/access-log.ts). threadId = 그 워크스페이스에서 본 그날의 줄기(GET /threads/:id · 허브 알림은 null).
  app.get<{ Params: { id: string }; Querystring: { workspace?: string } }>('/messages/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      reply.status(400);
      return { error: 'invalid_id', message: tr`메시지 번호(양의 정수)를 주세요.` };
    }
    const ws = requireWorkspace(req.query.workspace, reply);
    if (!ws) return { error: 'workspace query parameter is required' };
    const r = readMessage(id, ws);
    if (!r.ok) {
      reply.status(r.code === 'message_not_found' ? 404 : 403);
      return { error: r.code, message: r.message };
    }
    const view = messageView(r.msg, r.targets);
    return { ...view, threadId: view.system ? null : (threadOf(ws, id)?.thread.id ?? null) };
  });
}
