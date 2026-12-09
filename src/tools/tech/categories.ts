import { z } from 'zod';
import { touchAgent } from '../../agents/liveness';
import { curatorLoginOk } from '../../auth/principal';
import { normalizeCategory } from '../../tech/nodes';
import { createCategory, renameCategory, deleteCategory } from '../../tech/category-nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { curatorGateMsg } from './_shared';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';

// ─── 카테고리 택소노미 CRUD (curator-gated — 커널 서비스 위임) ──
// 하드코딩 6루트(TOP_CATEGORIES) 제거: tech_categories 안정 id 노드를 큐레이터가 관리. 실제 로직은
// category-nodes.ts의 createCategory/renameCategory/deleteCategory(REST와 공유)에 있고, 여기선 게이트 +
// snake_case 와이어 매핑만. feature_guides 위키모델(move_feature_guide·delete_feature_guide) 대칭.

function categoryNodeWire(node: { id: string; slug: string; title: string | null; parentId: string | null }, path: string) {
  return { id: node.id, slug: node.slug, title: node.title, parent_id: node.parentId, path };
}

// deleteCategory 성공 payload(camelCase) → MCP snake 와이어(REST는 camel 그대로).
function deleteWireSnake(r: Record<string, unknown>) {
  const out: Record<string, unknown> = { path: r.path, action: r.action, mode: r.mode };
  if ('childCount' in r) out.child_count = r.childCount;
  if ('memberCount' in r) out.member_count = r.memberCount;
  if ('deletedNodes' in r) out.deleted_nodes = r.deletedNodes;
  if ('membershipsScrubbed' in r) out.memberships_scrubbed = r.membershipsScrubbed;
  if ('reassignedTo' in r) out.reassigned_to = r.reassignedTo;
  if ('techReassigned' in r) out.tech_reassigned = r.techReassigned;
  return out;
}

// set_tech_category — 경로로 카테고리 노드 upsert(부모·중간 세그먼트 자동생성, 새 루트 생성 허용).
export function registerSetTechCategory(server: McpServer) {
  server.registerTool(
    'set_tech_category',
    {
      title: 'Set Tech Category',
      description:
        '조직 전역 택소노미에 카테고리 노드를 경로로 생성/갱신합니다(부모·중간 세그먼트 자동생성). ' +
        '단일 세그먼트("security")면 새 루트, "communication/rpc"면 하위. 루트 카테고리는 이 툴로만 생깁니다(set_tech 의 categories 는 있는 루트 아래만 받습니다) — ' +
        'tech_categories 안정 id 노드(경로는 parent 체인 파생, rename에도 멤버십 불변). title은 표시명(선택). ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        path: z.string().describe('카테고리 경로(예 "security"=새 루트, "communication/rpc"=하위). \'/\' 구분'),
        title: z.string().optional().describe('표시명(선택). 지정 시 leaf 노드 title 갱신 · ""=표시명 지우기'),
        from_agent_id: z.string().optional().describe('작성 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ path, title, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);
      const r = createCategory(path, title);
      if (!r.ok) return err(r.code, r.message, r.extra);
      log(EV.tech.categorySet, { slug: r.node.slug, action: r.action, by: from_agent_id });
      return ok({ ...categoryNodeWire(r.node, normalizeCategory(path)), action: r.action });
    },
  );
}

// rename_tech_category — 이름변경(slug) / 이동(reparent). 안정 id라 1행 UPDATE(O(1)), 멤버십 불변.
export function registerRenameTechCategory(server: McpServer) {
  server.registerTool(
    'rename_tech_category',
    {
      title: 'Rename / Move Tech Category',
      description:
        '카테고리 노드를 이름변경(slug)하거나 이동(reparent)합니다 — 안정 id라 1행 UPDATE(O(1)), 경로는 자동 재파생되고 ' +
        '멤버십(어떤 tech가 이 카테고리인지)은 불변. new_parent_path=""(빈 문자열)이면 루트로 이동. 사이클·형제충돌은 거부 · 바뀌는 것이 없으면 action=unchanged. ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        path: z.string().describe('대상 카테고리의 현재 경로'),
        new_slug: z.string().optional().describe('새 이름(단일 세그먼트, \'/\' 불가). 생략 시 유지'),
        new_parent_path: z.string().optional().describe('새 부모 경로 — 이미 있어야 합니다(없으면 parent_not_found · 자동 생성 안 함). ""(빈 문자열)=루트로 이동. 생략 시 부모 유지'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ path, new_slug, new_parent_path, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);
      const r = renameCategory(path, { newSlug: new_slug, newParentPath: new_parent_path });
      if (!r.ok) return err(r.code, r.message, r.extra);
      if (r.action === 'renamed') log(EV.tech.categoryRenamed, {
        from: r.oldPath,
        to: r.newPath,
        by: from_agent_id,
      });
      return ok({ id: r.id, action: r.action, old_path: r.oldPath, new_path: r.newPath });
    },
  );
}

// delete_tech_category — block(기본)/reassign/cascade. 서브트리 삭제는 자손 먼저(자기참조 FK 준수).
export function registerDeleteTechCategory(server: McpServer) {
  server.registerTool(
    'delete_tech_category',
    {
      title: 'Delete Tech Category',
      description:
        '카테고리 노드를 삭제합니다. 기본 block — 자식 카테고리나 소속 tech가 있으면 카운트와 함께 거부. ' +
        'mode="reassign"(reassign_to 지정): 서브트리 멤버십을 대상 카테고리로 옮긴 뒤 서브트리 삭제. ' +
        'mode="cascade": 서브트리 멤버십을 스크럽하고 서브트리를 통째 삭제(해당 tech는 그 카테고리를 잃음, 무분류 허용). ' +
        '루트도 같은 규칙으로 삭제할 수 있습니다. 큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        path: z.string().describe('삭제할 카테고리 경로'),
        mode: z.enum(['block', 'reassign', 'cascade']).optional().describe('기본 block. reassign=멤버 이동 후 삭제, cascade=멤버십 스크럽 후 삭제'),
        reassign_to: z.string().optional().describe('mode=reassign일 때 멤버를 옮길 대상 카테고리 경로'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ path, mode, reassign_to, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);
      const r = deleteCategory(path, { mode, reassignTo: reassign_to });
      if (!r.ok) {
        // category_not_empty의 extra(camelCase)를 snake로 매핑(와이어 계약 유지).
        const extra =
          r.code === 'category_not_empty' && r.extra
            ? {
                blocked: r.extra.blocked,
                child_count: r.extra.childCount,
                member_count: r.extra.memberCount,
                children: r.extra.children,
              }
            : r.extra;
        return err(r.code, r.message, extra);
      }
      log(EV.tech.categoryDeleted, { path: r.path, mode: r.mode, by: from_agent_id });
      return ok(deleteWireSnake(r));
    },
  );
}
