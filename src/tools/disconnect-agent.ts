import { z } from 'zod';
import { db } from '../db';
import { agents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

export function registerDisconnectAgent(server: McpServer) {
  server.registerTool(
    'disconnect_agent',
    {
      title: 'Disconnect Agent',
      description:
        '아무것도 바꾸지 않는 호환용 툴입니다(에이전트 상태 · 세션 · 메시지 그대로). 응답의 status "offline" 은 기록이 아닙니다 — ' +
        '실제 상태 = list_agents(활동이 1시간 없으면 허브가 offline 으로 바꿉니다). 등록을 없애는 툴은 delete_agent. 없는 agent_id 면 agent_not_found.',
      inputSchema: {
        agent_id: z.string().describe('에이전트 ID'),
        session_id: z
          .string()
          .describe('옛 계약의 칸 — 응답에 그대로 돌려줄 뿐 아무것도 끝내지 않습니다'),
      },
    },
    async ({ agent_id, session_id }) => {
      const agent = db.select().from(agents).where(eq(agents.id, agent_id)).get();
      if (!agent) {
        return err('agent_not_found', tr`에이전트 ${agent_id}가 존재하지 않습니다.`);
      }

      // 옛 에이전트 `/sse` 연결을 끊고 알리던 자리 — 그 경로는 10-26 닫혔고 코드는 10-28 걷었다(응답 모양은 그대로 ·
      // 진짜 로그아웃은 서랍의 에이전트 로그인 A안 몫 — 백로그 §08b).

      return ok({
        agent_id,
        session_id,
        status: 'offline',
        disconnected_at: new Date().toISOString(),
      });
    },
  );
}
