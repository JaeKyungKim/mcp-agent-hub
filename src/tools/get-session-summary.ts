import { z } from 'zod';
import { db } from '../db';
import { messages, messageTargets, agents } from '../db/schema';
import { eq, desc } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { clampLimit } from '../util/limit';
import { nonNull } from '../util/nonNull';
import { parseSince, sessionTotals } from '../messaging/session-counts';
import { ok, err } from './_response';
import { tr } from '../i18n';

// ⑧(10-19 · anchor #7610 · 설계 docs/DESIGN-anchor-requests-1019.md ⑧):
//   · 옛 칸(sent_count · received_count · pending_count · summary …)은 값 · 순서 그대로 — **최근 last_n 건 안의 수**다.
//     전체 수는 새 칸 totals(색인만으로 셈 · src/messaging/session-counts.ts) · since 를 주면 그 시각 뒤 수도.
//   · 보낸 목록은 id 순 — created_at 순은 그 에이전트의 메시지를 전부 읽어 정렬했다(본문 뒤 칸 · 1,418 건 18ms → 0ms · 결과 같음).
//   · touchAgent 를 부르지 않는다 — agent_id 는 남일 수 있다(남을 조회하면 그 에이전트가 online 이 됐다 · 소유자 결정 E2).
export function registerGetSessionSummary(server: McpServer) {
  server.registerTool(
    'get_session_summary',
    {
      title: 'Get Session Summary',
      description:
        '에이전트의 최근 활동 개요 — summary 글(최근 발신 10건까지 · 각 80자) + 발신/수신/미읽음 수를 돌려줍니다. ' +
        '상태 · 인계 복원은 get_latest · list_entries, 메시지 다시 보기는 read_messages(last_n · 읽음 처리 없음). ' +
        '⚠️ sent_count · received_count · pending_count 는 **최근 last_n 건 안의 수**입니다 — 전체 수는 totals{sent, received, pending}, ' +
        '"오늘" 같은 기간은 since(ISO 시각 · 예 2026-10-19T00:00:00+09:00)를 주면 totals 에 sent_since · received_since(그 시각 이후 · from_msg_id = 그 뒤 첫 메시지 번호)가 실립니다. 읽기 전용입니다.',
      inputSchema: {
        agent_id: z.string().describe('에이전트 ID'),
        last_n: z.number().int().positive().default(20).describe('조회할 최근 메시지 수 (기본 20, 최대 200)'),
        since: z.string().optional().describe('이 시각 이후의 수를 totals 에 더 싣는다(ISO 시각 · 오프셋 포함 가능)'),
      },
    },
    async ({ agent_id, last_n, since }) => {
      const sinceAt = since === undefined ? null : parseSince(since);
      if (since !== undefined && !sinceAt) return err('since_invalid', tr`since="${since}" 를 시각으로 읽지 못했습니다 — ISO 꼴(예 2026-10-19T00:00:00+09:00)로 주세요.`);
      const n = clampLimit(last_n, 20, 200); // 상한 clamp (SQLite LIMIT 무제한 방지)
      // 에이전트 정보 조회
      const agent = db.select().from(agents).where(eq(agents.id, agent_id)).get();
      if (!agent) {
        return err('agent_not_found', tr`에이전트 ${agent_id}가 존재하지 않습니다.`);
      }

      // 발신한 메시지 — id 순(시각 순과 같다 · 색인으로 n 건만 읽는다)
      const sentMessages = db.select({
        id: messages.id,
        type: messages.type,
        content: messages.content,
        refMsgId: messages.refMsgId,
        createdAt: messages.createdAt,
      })
        .from(messages)
        .where(eq(messages.fromAgentId, agent_id))
        .orderBy(desc(messages.id))
        .limit(n)
        .all();

      // 수신한 메시지
      const receivedTargets = db.select({
        messageId: messageTargets.messageId,
        status: messageTargets.status,
        readAt: messageTargets.readAt,
      })
        .from(messageTargets)
        .where(eq(messageTargets.toAgentId, agent_id))
        .orderBy(desc(messageTargets.id))
        .limit(n)
        .all();

      const receivedMsgIds = nonNull(receivedTargets.map(t => t.messageId));

      // pending 수신 메시지 수(최근 n 건 안 — 전체는 totals.pending)
      const pendingCount = receivedTargets.filter(t => t.status === 'pending').length;

      // 최근 last_msg_id
      const allMsgIds = nonNull([
        ...sentMessages.map(m => m.id),
        ...receivedMsgIds,
      ]);
      const lastMsgId = allMsgIds.length > 0 ? Math.max(...allMsgIds) : null;

      // 요약 텍스트 구성
      const summaryLines: string[] = [
        tr`에이전트: ${agent_id}`,
        tr`워크스페이스: ${agent.workspaceId}`,
        tr`역할: ${agent.role}`,
        tr`세션 ID: ${agent.sessionId}`,
        ``,
        tr`=== 발신 메시지 (최근 ${sentMessages.length}건) ===`,
        ...sentMessages.slice(0, 10).map(m =>
          `[${m.createdAt}] (${m.type}) ${m.content?.substring(0, 80)}${(m.content?.length ?? 0) > 80 ? '...' : ''}`
        ),
        ``,
        tr`=== 수신 대기 (pending): ${pendingCount}건 ===`,
      ];

      const result = {
        agent_id,
        workspace: agent.workspaceId,
        role: agent.role,
        session_id: agent.sessionId,
        last_msg_id: lastMsgId,
        pending_count: pendingCount,
        sent_count: sentMessages.length,
        received_count: receivedTargets.length,
        summary: summaryLines.join('\n'),
        totals: sinceAt ? sessionTotals(agent_id, sinceAt) : sessionTotals(agent_id),
      };

      return ok(result);
    },
  );
}
