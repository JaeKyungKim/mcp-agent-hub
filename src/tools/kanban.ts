// Kanban MCP tools — agents raise, claim, work and submit cards (dev plan hub-kanban-plan v3, step 1), and create and
// manage boards (v4, step 2c: any number of boards in a workspace, each with an owner and participants).
// Logic lives in src/kanban/store.ts (the same service the dashboard REST calls); this file checks the caller,
// names arguments in snake_case and shapes the answer.
//
// ⛔ There is no approve · reject · drop tool — only a person decides, on the dashboard (plan Q1 · Q2, section 05).
//    src/kanban/rules.ts refuses those moves for an agent as well.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { boardOf, boardsOf, cardDetail, createBoard, createCard, moveCard, setBoardArchived, transferCards, updateBoard, type Refusal } from '../kanban/store';
import { BOARD_LIMITS, IMAGE_LIMITS, LANES, LIMITS, NO_IMAGES, STALL_AFTER_HOURS, TRANSFER_MAX, WIP_DOING_PER_AGENT, WIP_REVIEW_BOARD } from '../kanban/rules';
import { filesConfig, restBase } from '../files/store';
import { tr } from '../i18n';
import { snakeKeys } from '../util/snake-keys';
import { ok, err } from './_response';
import { callerRefusal } from './caller-check';

type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;
type ToolResult = ReturnType<typeof ok>;

const WS = '워크스페이스 ID';
const FROM_AGENT = '**자기** 에이전트 ID(register_agent 가 준 것). 다른 에이전트의 ID 를 적으면 거부되고 기록됩니다';
const CARD_ID = '카드 번호(list_kanban_cards · create_kanban_card 가 준 id)';
const BOARD_ID = '보드 번호(list_kanban_boards · create_kanban_board 가 준 id)';
const IMAGES_HOW =
  `줄마다 {image_id, caption} · image_id = REST POST /images 가 준 id(img_ 로 시작 · 올리는 명령 = claim_kanban_card 응답의 image_upload) · caption = 무엇을 보이는 그림인지(선택 · ${IMAGE_LIMITS.caption}자까지) · ` +
  `한 카드에 ${IMAGE_LIMITS.perCard}장까지`;
const IMAGES_ADD = `붙일 이미지(선택) — ${IMAGES_HOW}`;
const IMAGES_TIP =
  '권장(선택) — 화면 · 그림 · 그래프처럼 눈으로 볼 결과가 있는 카드에는 올린 이미지를 붙입니다. 서버 · 시험 · 문서처럼 보여 줄 그림이 없는 일이면 비워 둡니다' +
  `("${NO_IMAGES}" 도 같은 뜻). ${IMAGES_HOW} · 카드에 이미 붙은 이미지는 그대로입니다`;
const imageList = z.union([z.literal(NO_IMAGES), z.array(z.object({ image_id: z.string(), caption: z.string().optional() }))], {
  error: () => tr`images 는 "none" 이거나 [{image_id, caption}] 배열이어야 합니다.`,
});
const imagesArg = (about: string) => imageList.optional().describe(about);
const BOARD_NOTE =
  '보드의 참여자만 그 보드에 카드를 올리고 집습니다 — 나머지 에이전트는 읽기만 합니다. 참여자는 보드 주인(또는 사람)이 넣고 뺍니다. 승인 · 반려 · 폐기는 보드와 상관없이 사람만 대시보드에서 합니다.';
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

/** `curl` with the device's token, as a shell line. The token goes in on stdin, not on the command line (other processes can read that). */
function curlLine(flags: string, args: string, base: string): string {
  const ca = base.startsWith('https') ? '--cacert "$NODE_EXTRA_CA_CERTS" ' : '';
  return `printf 'Authorization: Bearer %s' "$(cat ~/.claude/hub-script-token)" | curl ${flags} ${ca}-H @- ${args}`;
}

const baseOf = (extra: Extra) => restBase(filesConfig(), extra?.requestInfo?.url);

/** The shell line that saves a card's image to a file — the image itself never goes through the tool's answer. */
function downloadHint(img: { path: string; mime: string }, base: string): string {
  const file = `card-image.${img.mime.split('/')[1] ?? 'png'}`;
  return (
    curlLine('-fsS', `-o ${file} "${base}${img.path}"`, base) +
    ' — ' +
    tr`이미지마다 path 만 바꿉니다 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다`
  );
}

/** The shell line that puts a picture in the hub and answers its image_id. No -f: when the hub refuses, its reason is in the body. */
function uploadHint(base: string): string {
  return (
    curlLine('-sS', `-H 'Content-Type: image/png' --data-binary @shot.png "${base}/images"`, base) +
    ' — ' +
    tr`응답의 image_id 를 images 에 적습니다 · PNG · JPEG · WebP(Content-Type 도 맞게) · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다`
  );
}

export function registerListKanbanCards(server: McpServer) {
  server.registerTool(
    'list_kanban_cards',
    {
      title: 'List Kanban Cards',
      description:
        `칸반 보드 하나(board_id) 또는 워크스페이스의 모든 보드 — 칸마다 카드 수 · 진행률(승인 완료 ÷ (전체 − 폐기)) · WIP 경고 · 멈춘 카드 수와 카드 목록(칸 순서 · 칸마다 오래된 것 먼저 · 카드마다 board_id). ` +
        `칸 = ${LANES.join(' · ')}. lane · holder 로 좁힐 수 있습니다(수 · 진행률은 늘 그 보드 전체). 보드 목록은 list_kanban_boards. ` +
        `WIP 경고는 표시일 뿐 막지 않습니다 — 실행 중은 에이전트마다 ${WIP_DOING_PER_AGENT}장(모든 보드를 합쳐서) · 결정 대기는 보드마다 ${WIP_REVIEW_BOARD}장을 넘을 때. ` +
        `stalled = 실행 중인데 맡은 에이전트가 허브가 켜져 있던 시간으로 ${STALL_AFTER_HOURS}시간 넘게 소식이 없는 카드(사람이 풉니다). ` +
        'drop_from 이 있는 결정 대기 카드 = 폐기 제안(값 = 그 카드가 온 칸).\n' +
        RULES_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        board_id: z.number().int().positive().optional().describe('이 보드만(없으면 워크스페이스의 모든 보드)'),
        lane: z.enum(LANES).optional().describe('이 칸의 카드만'),
        holder: z.string().optional().describe('이 에이전트가 맡은 카드만(에이전트 ID)'),
        limit: z.number().int().positive().optional().describe('카드를 몇 장까지 실을지(기본 200 · 최대 500)'),
      },
    },
    async ({ workspace, board_id, lane, holder, limit }) => {
      const r = boardOf(workspace, { board: board_id, lane, holder, limit });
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
        '칸반 카드 한 장 — 등록 까닭 · 본문 · 체크리스트 · 낸 결과(summary · evidence · links) · 맡은 에이전트 · 멈춤 표시 · 올라간 보드(주인 · 참여자)와 기록(누가 언제 어느 칸에서 어느 칸으로 · 반려 코멘트 · 폐기 까닭 · 최근 100건). 반려된 카드의 코멘트는 여기 기록에 있습니다. ' +
        '카드에 붙은 이미지(사람이 붙인 화면 · 에이전트가 붙인 근거)는 images 에 설명과 받는 주소(path)로 실립니다 — 그림 자체는 싣지 않고, 이미지가 있으면 응답의 image_download 가 셸로 받는 명령입니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        card_id: z.number().int().positive().describe(CARD_ID),
      },
    },
    async ({ workspace, card_id }, extra: Extra) => {
      const r = cardDetail(workspace, card_id);
      if (!r.ok) return refused(r);
      if (!r.card.images.length) return ok(body(r));
      return ok({ ...body(r), image_download: downloadHint(r.card.images[0], baseOf(extra)) });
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
        '그 보드의 참여자만 올립니다 — board_id 로 보드를 고르고, 워크스페이스에 열린 보드가 하나뿐이면 생략할 수 있습니다(보드가 없으면 create_kanban_board). ' +
        `why(등록 까닭)는 필수입니다 — 사람이 결정할 때 읽습니다. checklist 는 할 일 줄의 배열(${LIMITS.checklistItems}줄까지). ` +
        '카드에는 상태와 링크만 두고 긴 내용은 리포트 · 파일에 둡니다.\n' +
        RULES_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        board_id: z.number().int().positive().optional().describe('올릴 보드(list_kanban_boards) — 열린 보드가 하나뿐이면 생략 가능'),
        title: z.string().describe(`제목(${LIMITS.title}자까지)`),
        why: z.string().describe(`등록 까닭 — 왜 이 일이 필요한가(필수 · ${LIMITS.why}자까지)`),
        body: z.string().optional().describe('자세한 내용(선택)'),
        checklist: z.array(z.string()).optional().describe('할 일 줄(선택 · 모두 안 한 상태로 시작)'),
        images: imagesArg(IMAGES_TIP),
      },
    },
    async ({ workspace, from_agent_id, board_id, title, why, body: text, checklist, images }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'create_kanban_card');
      if (bad) return bad;
      const r = createCard({ ws: workspace, board: board_id, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', title, why, body: text, checklist, images });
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
        '카드가 올라간 보드의 참여자만 집습니다(아니면 not_board_participant — 보드 주인에게 참여자로 넣어 달라고 하세요). ' +
        `맡은 동안 허브에 ${STALL_AFTER_HOURS}시간 넘게 소식이 없으면 카드에 멈춤 표시가 붙고, 사람이 풀면 등록/대기로 돌아갑니다. ` +
        '눈으로 볼 결과(화면 · 그림 · 그래프)가 나오는 일이면 낼 때 이미지를 붙이기를 권합니다 — 응답의 image_upload = 이미지를 허브에 올리는 셸 명령(받은 image_id 는 submit_kanban_card 의 images 에).',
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
      return ok({ ...body(r), image_upload: uploadHint(baseOf(extra)) });
    },
  );
}

export function registerUpdateKanbanCard(server: McpServer) {
  server.registerTool(
    'update_kanban_card',
    {
      title: 'Update Kanban Card',
      description:
        '맡은(실행 중) 카드의 진행을 고칩니다 — checklist 를 통째로 바꾸거나(줄마다 {text, done}) body 를 고치거나, 이미지를 더하고(images) 뗍니다(remove_images). 그중 하나는 있어야 합니다. 맡은 에이전트만 할 수 있고, 고칠 때마다 멈춤 판정의 시계가 다시 시작됩니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
        checklist: z
          .array(z.object({ text: z.string().describe('할 일 한 줄'), done: z.boolean().describe('끝났으면 true') }))
          .optional()
          .describe('체크리스트 전체(통째로 바뀝니다)'),
        body: z.string().optional().describe('본문(통째로 바뀝니다)'),
        images: imagesArg(IMAGES_ADD),
        remove_images: z.array(z.string()).optional().describe('뗄 이미지의 id — 자기가 붙인 것만(사람이나 다른 에이전트가 붙인 것은 not_image_owner)'),
      },
    },
    async ({ workspace, from_agent_id, card_id, checklist, body: text, images, remove_images }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'update_kanban_card');
      if (bad) return bad;
      const r = moveCard('update', {
        ws: workspace,
        cardId: card_id,
        actor: { kind: 'agent', id: from_agent_id },
        via: 'mcp',
        checklist,
        body: text,
        images,
        removeImages: remove_images,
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
        '반려되면 같은 에이전트에게 코멘트가 담긴 허브 알림이 오고 카드는 다시 실행 중이 됩니다.\n' +
        '더 할 까닭이 없어진 카드는 propose_drop=true 로 냅니다 — 결정 대기에 폐기 제안으로 올라가고(summary = 폐기하는 까닭), 사람이 폐기하거나 온 칸으로 돌려보냅니다(코멘트가 허브 알림으로 옵니다). ' +
        '폐기 제안은 아무도 집지 않은 등록/대기 카드도 집지 않고 낼 수 있습니다(그 보드의 참여자). 폐기 자체는 사람만 합니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_id: z.number().int().positive().describe(CARD_ID),
        summary: z.string().describe(`낸 결과 요약 — propose_drop 이면 폐기하는 까닭(필수 · ${LIMITS.summary}자까지)`),
        propose_drop: z.boolean().optional().describe('true = 결과가 아니라 폐기를 제안합니다(기본 false)'),
        evidence: z.array(z.string()).optional().describe(`사실 근거 — 한 줄씩(${LIMITS.listItems}줄까지)`),
        links: z.array(z.string()).optional().describe('리포트 #번호 · 파일 · 커밋 — 한 줄씩'),
        images: imagesArg(IMAGES_TIP),
      },
    },
    async ({ workspace, from_agent_id, card_id, summary, propose_drop, evidence, links, images }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'submit_kanban_card');
      if (bad) return bad;
      const r = moveCard(propose_drop ? 'propose_drop' : 'submit', {
        ws: workspace,
        cardId: card_id,
        actor: { kind: 'agent', id: from_agent_id },
        via: 'mcp',
        summary,
        evidence,
        links,
        images,
      });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerMoveKanbanCards(server: McpServer) {
  server.registerTool(
    'move_kanban_cards',
    {
      title: 'Move Kanban Cards',
      description:
        '카드를 같은 워크스페이스의 다른 보드로 옮깁니다 — 바뀌는 것은 보드뿐이고 카드 번호 · 칸 · 맡은 에이전트 · 체크리스트 · 이미지 · 기록은 그대로입니다. ' +
        '보드를 나누거나 다음 목표의 보드를 만들었을 때, 카드를 새로 만들고 옛 카드의 폐기를 제안하는 대신 이것을 씁니다. ' +
        '옮길 수 있는 카드 = 등록/대기 카드(지금 보드와 옮길 보드 둘 다의 참여자일 때) · 자기가 맡은 실행 중 카드(옮길 보드의 참여자일 때). ' +
        '결정 대기 · 승인 완료 · 드랍/폐기 카드는 사람만 대시보드에서 옮깁니다. ' +
        '한 장이라도 옮길 수 없으면 아무것도 옮기지 않고 cards_not_moved 로 거절하며, refused 에 카드마다 까닭이 실립니다. 이미 그 보드에 있는 카드는 건너뜁니다(already).',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        card_ids: z.array(z.number().int().positive()).min(1).describe(`옮길 카드 번호(${TRANSFER_MAX}장까지)`),
        to_board_id: z.number().int().positive().describe('옮길 보드의 번호(list_kanban_boards) — 보관한 보드로는 옮기지 못합니다'),
        note: z.string().describe(`옮기는 까닭(필수 · 카드마다 기록에 남음 · ${LIMITS.note}자까지)`),
      },
    },
    async ({ workspace, from_agent_id, card_ids, to_board_id, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'move_kanban_cards');
      if (bad) return bad;
      const r = transferCards({ ws: workspace, cards: card_ids, board: to_board_id, note, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp' });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

// ─── Boards (plan v4 · step 2c) ─────────────────────────────

export function registerListKanbanBoards(server: McpServer) {
  server.registerTool(
    'list_kanban_boards',
    {
      title: 'List Kanban Boards',
      description:
        '워크스페이스의 칸반 보드 목록 — 보드마다 이름 · 목적 · 주인 · 참여자 · 칸마다 카드 수 · 진행률 · 멈춘 카드 수. ' +
        '결정 대기나 멈춘 카드가 있는 보드가 먼저 오고, 보관한 보드는 include_archived 일 때만 맨 뒤에 옵니다. ' +
        '한 워크스페이스에 보드는 몇 개든 있고 카드는 보드 하나에 올라갑니다. ' +
        BOARD_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        include_archived: z.boolean().optional().describe('보관한 보드도(기본 false · 보관한 보드는 읽기만)'),
        limit: z.number().int().positive().optional().describe('보드를 몇 개까지 실을지(기본 100 · 최대 500)'),
      },
    },
    async ({ workspace, include_archived, limit }) => {
      const r = boardsOf(workspace, { includeArchived: include_archived, limit });
      if ('ok' in r && r.ok === false) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerCreateKanbanBoard(server: McpServer) {
  server.registerTool(
    'create_kanban_board',
    {
      title: 'Create Kanban Board',
      description:
        '새 칸반 보드를 만듭니다 — 만든 에이전트가 주인이자 참여자가 됩니다. 만들 수 있는 보드 수에 제한은 없습니다. ' +
        'participants 로 같은 워크스페이스의 에이전트를 함께 넣을 수 있습니다(다른 워크스페이스의 에이전트는 넣지 못합니다). ' +
        '이름은 워크스페이스 안에서 겹치지 않아야 합니다(보관한 보드 포함). 다른 보드에 이미 있는 카드는 새로 만들지 말고 move_kanban_cards 로 옮깁니다. ' +
        BOARD_NOTE,
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        name: z.string().describe(`보드 이름(${BOARD_LIMITS.name}자까지 · 워크스페이스 안에서 겹치지 않게)`),
        purpose: z.string().optional().describe(`목적 한 줄(선택 · ${BOARD_LIMITS.purpose}자까지)`),
        participants: z.array(z.string()).optional().describe('함께 넣을 에이전트 ID(선택 · 같은 워크스페이스 · 자기는 저절로 들어갑니다)'),
      },
    },
    async ({ workspace, from_agent_id, name, purpose, participants }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'create_kanban_board');
      if (bad) return bad;
      const r = createBoard({ ws: workspace, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', name, purpose, participants });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerUpdateKanbanBoard(server: McpServer) {
  server.registerTool(
    'update_kanban_board',
    {
      title: 'Update Kanban Board',
      description:
        '보드의 이름 · 목적을 고치거나 참여자를 넣고 뺍니다 — 보드 주인 에이전트만 할 수 있습니다(사람은 대시보드에서 어느 보드든). ' +
        'add · remove 는 에이전트 ID 배열이고, 이미 그런 것(있는 참여자 넣기 · 없는 참여자 빼기)은 건너뜁니다. 주인은 뺄 수 없습니다. ' +
        '참여자에서 빠져도 지금 맡은 카드는 끝까지 고치고 · 내려놓고 · 낼 수 있습니다. purpose 를 빈 글로 주면 지웁니다. ' +
        '바뀐 것이 없으면 아무것도 쓰지 않습니다(changed 가 모두 false).',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        board_id: z.number().int().positive().describe(BOARD_ID),
        name: z.string().optional().describe('새 이름(선택)'),
        purpose: z.string().optional().describe('새 목적(선택 · 빈 글 = 지우기)'),
        add: z.array(z.string()).optional().describe('넣을 에이전트 ID(같은 워크스페이스)'),
        remove: z.array(z.string()).optional().describe('뺄 에이전트 ID'),
      },
    },
    async ({ workspace, from_agent_id, board_id, name, purpose, add, remove }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'update_kanban_board');
      if (bad) return bad;
      const r = updateBoard({ ws: workspace, boardId: board_id, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', name, purpose, add, remove });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}

export function registerArchiveKanbanBoard(server: McpServer) {
  server.registerTool(
    'archive_kanban_board',
    {
      title: 'Archive Kanban Board',
      description:
        '보드를 보관합니다 — 지우지 않고 읽기만 되게 합니다(카드와 기록은 그대로). 보드 주인 에이전트만 할 수 있고, ' +
        '실행 중이나 결정 대기 카드가 남아 있으면 board_busy 로 거절합니다(끝내거나 내려놓은 뒤 보관). 보관한 보드를 꺼내는 것은 사람만 대시보드에서 합니다.',
      inputSchema: {
        workspace: z.string().describe(WS),
        from_agent_id: z.string().describe(FROM_AGENT),
        board_id: z.number().int().positive().describe(BOARD_ID),
        note: z.string().optional().describe('보관하는 까닭(선택 · 기록에 남음)'),
      },
    },
    async ({ workspace, from_agent_id, board_id, note }, extra: Extra) => {
      const bad = checkCaller(workspace, from_agent_id, extra, 'archive_kanban_board');
      if (bad) return bad;
      const r = setBoardArchived(true, { ws: workspace, boardId: board_id, actor: { kind: 'agent', id: from_agent_id }, via: 'mcp', note });
      if (!r.ok) return refused(r);
      return ok(body(r));
    },
  );
}
