// Kanban MCP tools (7) — agents raise, claim, work and submit cards (dev plan hub-kanban-plan v3, step 1).
// Logic lives in src/kanban/store.ts (the same service the dashboard REST calls); this file checks the caller,
// names arguments in snake_case and shapes the answer.
//
// ⛔ There is no approve · reject · drop tool — only a person decides, on the dashboard (plan Q1 · Q2, section 05).
//    src/kanban/rules.ts refuses those moves for an agent as well.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { boardOf, cardDetail, createCard, moveCard, type Refusal } from '../kanban/store';
import { LANES, LIMITS, STALL_AFTER_HOURS, WIP_DOING_PER_AGENT } from '../kanban/rules';
import { snakeKeys } from '../util/snake-keys';
import { ok, err } from './_response';
import { callerRefusal } from './caller-check';

type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;
type ToolResult = ReturnType<typeof ok>;

const WS = '워크스페이스 ID — 보드는 워크스페이스마다 하나';
const FROM_AGENT = '**자기** 에이전트 ID(register_agent 가 준 것). 다른 에이전트의 ID 를 적으면 거부되고 기록됩니다';
const CARD_ID = '카드 번호(list_kanban_cards · create_kanban_card 가 준 id)';
const RULES_NOTE =
  '에이전트는 카드를 올리고 · 집고 · 고치고 · 내려놓고 · 결정 대기로 내는 데까지 합니다. 승인 · 반려 · 폐기는 사람만 대시보드에서 합니다(그 툴은 없습니다). 결정 대기로 낸 카드의 승인은 그 카드를 끝낸다는 뜻이지 배포 · 삭제의 승인이 아닙니다.';

function checkCaller(ws: string, agentId: string | undefined, extra: Extra, tool: string): ToolResult | null {
  const bad = callerRefusal('kanban', { tool, agentId, extra, ws });
  if (bad || !agentId) return bad;
  touchAgent(agentId);
  return null;
}

const refused = (r: Refusal) => err(r.error, r.message, r.extra ? snakeKeys<Record<string, unknown>>(r.extra) : undefined);

function body(r: object): Record<string, unknown> {
  const out = snakeKeys<Record<string, unknown>>(r);
  delete out.ok;
  return out;
}

export function registerListKanbanCards(server: McpServer) {
  server.registerTool(
    'list_kanban_cards',
    {
      title: 'List Kanban Cards',
      description:
        `워크스페이스의 칸반 보드 — 칸마다 카드 수 · 진행률(승인 완료 ÷ (전체 − 폐기)) · WIP 경고 · 멈춘 카드 수와 카드 목록(칸 순서 · 칸마다 오래된 것 먼저). ` +
        `칸 = ${LANES.join(' · ')}. lane · holder 로 좁힐 수 있습니다(수 · 진행률은 늘 보드 전체). ` +
        `WIP 경고는 실행 중이 에이전트마다 ${WIP_DOING_PER_AGENT}장을 넘을 때의 표시일 뿐 막지 않습니다. ` +
        `stalled = 실행 중인데 맡은 에이전트가 허브가 켜져 있던 시간으로 ${STALL_AFTER_HOURS}시간 넘게 소식이 없는 카드(사람이 풉니다).\n` +
        RULES_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        lane: z.enum(LANES).optional().describe('이 칸의 카드만'),
        holder: z.string().optional().describe('이 에이전트가 맡은 카드만(에이전트 ID)'),
        limit: z.number().int().positive().optional().describe('카드를 몇 장까지 실을지(기본 200 · 최대 500)'),
      },
    },
    async ({ workspace, lane, holder, limit }) => {
      const r = boardOf(workspace, { lane, holder, limit });
      if ('ok' in r && r.ok === false) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerGetKanbanCard(server: McpServer) {
  server.registerTool(
    'get_kanban_card',
    {
      title: 'Get Kanban Card',
      description:
        '칸반 카드 한 장 — 등록 까닭 · 본문 · 체크리스트 · 낸 결과(summary · evidence · links) · 맡은 에이전트 · 멈춤 표시와 기록(누가 언제 어느 칸에서 어느 칸으로 · 반려 코멘트 · 폐기 까닭 · 최근 100건). 반려된 카드의 코멘트는 여기 기록에 있습니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        card_id: z.number().int().positive().describe(CARD_ID),
      },
    },
    async ({ workspace, card_id }) => {
      const r = cardDetail(workspace, card_id);
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerCreateKanbanCard(server: McpServer) {
  server.registerTool(
    'create_kanban_card',
    {
      title: 'Create Kanban Card',
      description:
        '칸반 보드에 새 카드를 올립니다(등록/대기 칸 · 아직 아무도 맡지 않음 — 집으려면 claim_kanban_card). ' +
        `why(등록 까닭)는 필수입니다 — 사람이 결정할 때 읽습니다. checklist 는 할 일 줄의 배열(${LIMITS.checklistItems}줄까지). ` +
        '카드에는 상태와 링크만 두고 긴 내용은 리포트 · 파일에 둡니다.\n' +
        RULES_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        title: z.string().describe(`제목(${LIMITS.title}자까지)`),
        why: z.string().describe(`등록 까닭 — 왜 이 일이 필요한가(필수 · ${LIMITS.why}자까지)`),
        body: z.string().optional().describe('자세한 내용(선택)'),
        checklist: z.array(z.string()).optional().describe('할 일 줄(선택 · 모두 안 한 상태로 시작)'),
      },
    },
    async ({ workspace, from_agent_id, title, why, body: text, checklist }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'create_kanban_card');
      if (bad) return bad;
      const r = createCard({ ws: workspace, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', title, why, body: text, checklist });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerClaimKanbanCard(server: McpServer) {
  server.registerTool(
    'claim_kanban_card',
    {
      title: 'Claim Kanban Card',
      description:
        '등록/대기 칸의 카드를 집어 실행 중으로 옮깁니다 — 집은 에이전트가 맡은 쪽이 됩니다. 이미 누가 집었으면 card_already_claimed 로 거절합니다(한 번에 한 에이전트). ' +
        `맡은 동안 허브에 ${STALL_AFTER_HOURS}시간 넘게 소식이 없으면 카드에 멈춤 표시가 붙고, 사람이 풀면 등록/대기로 돌아갑니다.`,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
      },
    },
    async ({ workspace, from_agent_id, card_id }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'claim_kanban_card');
      if (bad) return bad;
      const r = moveCard('claim', { ws: workspace, cardId: card_id, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp' });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerUpdateKanbanCard(server: McpServer) {
  server.registerTool(
    'update_kanban_card',
    {
      title: 'Update Kanban Card',
      description:
        '맡은(실행 중) 카드의 진행을 고칩니다 — checklist 를 통째로 바꾸거나(줄마다 {text, done}) body 를 고칩니다. 둘 중 하나는 있어야 합니다. 맡은 에이전트만 할 수 있고, 고칠 때마다 멈춤 판정의 시계가 다시 시작됩니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
        checklist: z
          .array(z.object({ text: z.string().describe('할 일 한 줄'), done: z.boolean().describe('끝났으면 true') }))
          .optional()
          .describe('체크리스트 전체(통째로 바뀝니다)'),
        body: z.string().optional().describe('본문(통째로 바뀝니다)'),
      },
    },
    async ({ workspace, from_agent_id, card_id, checklist, body: text }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'update_kanban_card');
      if (bad) return bad;
      const r = moveCard('update', {
        ws: workspace,
        cardId: card_id,
        actor: { kind: 'agent', id: from_agent_id },
        via: 'mcp',
        checklist,
        body: text,
      });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerReleaseKanbanCard(server: McpServer) {
  server.registerTool(
    'release_kanban_card',
    {
      title: 'Release Kanban Card',
      description:
        '맡은(실행 중) 카드를 내려놓아 등록/대기로 돌려보냅니다 — 다른 에이전트가 집을 수 있게 됩니다. 맡은 에이전트만 할 수 있습니다. note 에 까닭을 적으면 기록에 남습니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
        note: z.string().optional().describe('내려놓는 까닭(선택 · 기록에 남음)'),
      },
    },
    async ({ workspace, from_agent_id, card_id, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'release_kanban_card');
      if (bad) return bad;
      const r = moveCard('release', { ws: workspace, cardId: card_id, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', note });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerSubmitKanbanCard(server: McpServer) {
  server.registerTool(
    'submit_kanban_card',
    {
      title: 'Submit Kanban Card',
      description:
        '맡은(실행 중) 카드를 결정 대기로 냅니다 — 여기서부터는 사람이 대시보드에서 승인 · 반려 · 폐기를 정합니다. ' +
        'summary(낸 결과 요약)는 필수 · evidence 는 사실 근거(시험 결과 · 돌연변이 · 리포트 번호 같은 것 — 스스로 매긴 점수는 넣지 않습니다) · links 는 리포트 #번호 · 파일 · 커밋. ' +
        '반려되면 같은 에이전트에게 코멘트가 담긴 허브 알림이 오고 카드는 다시 실행 중이 됩니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
        summary: z.string().describe(`낸 결과 요약(필수 · ${LIMITS.summary}자까지)`),
        evidence: z.array(z.string()).optional().describe(`사실 근거 — 한 줄씩(${LIMITS.listItems}줄까지)`),
        links: z.array(z.string()).optional().describe('리포트 #번호 · 파일 · 커밋 — 한 줄씩'),
      },
    },
    async ({ workspace, from_agent_id, card_id, summary, evidence, links }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'submit_kanban_card');
      if (bad) return bad;
      const r = moveCard('submit', {
        ws: workspace,
        cardId: card_id,
        actor: { kind: 'agent', id: from_agent_id },
        via: 'mcp',
        summary,
        evidence,
        links,
      });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}
