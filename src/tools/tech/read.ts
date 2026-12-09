import { z } from 'zod';
import { db } from '../../db';
import { techNodes } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { clampLimit } from '../../util/limit';
import {
  TECH_STATUSES,
  normalizeTechKey,
  queryTechNodes,
  assembleTechDetail,
  assembleTechSummaries,
} from '../../tech/nodes';
import { listRootSlugs } from '../../tech/category-nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { techDetailWire, techSummaryWire } from './_shared';
import { fitRecord, renderedSize, type LongField } from '../response-budget';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

// ─── get_tech (read) ───────────────────────────────────────
// 한도를 넘으면 줄여도 되는 긴 글 칸(2026-10-23 · response-budget.ts fitRecord) — 열쇠 · 상태 · 계보 · 카테고리는 그대로.
export const TECH_LONG_FIELDS: readonly LongField[] = [
  { key: 'title' },
  { key: 'summary' },
  { key: 'rationale' },
  { key: 'tradeoffs' },
  { key: 'refs' },
  { key: 'usage', itemKeys: ['note'] },
];

export function registerGetTech(server: McpServer) {
  server.registerTool(
    'get_tech',
    {
      title: 'Get Tech',
      description:
        '기술 노드 상세 조회 — 카테고리·usage(누가 쓰나)·링크된 feature_guide 포함. 조직 전역(워크스페이스 무관). ' +
        '응답 = 콘텐츠 · status · review_date · review_overdue · supersedes · related(이 노드가 건 링크만) · author · categories · usage(workspace · project · note) · guide_links. ' +
        '한도를 넘으면 긴 글 칸(summary · rationale · tradeoffs · refs · usage note)을 앞부분만 싣고 too_large · field_sizes(전문 = 대시보드 Tech 탭).',
      inputSchema: { tech_key: z.string().describe('조회할 tech_key') },
    },
    async ({ tech_key }) => {
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);
      const fit = fitRecord({
        legacy: techDetailWire(assembleTechDetail(node)),
        fields: TECH_LONG_FIELDS,
        what: tr`이 기술 노드`,
        rest: tr`대시보드 Tech 탭(REST GET /tech/${node.techKey})`,
      });
      if (fit.mode !== 'full') log(EV.reads.tooLarge, {
        tool: 'get_tech',
        id: node.id,
        mode: fit.mode,
        full: fit.fullSize,
        sent: renderedSize(fit.payload),
      });
      return ok(fit.payload);
    },
  );
}

// ─── list_tech (read, faceted) ─────────────────────────────
export function registerListTech(server: McpServer) {
  server.registerTool(
    'list_tech',
    {
      title: 'List Tech',
      description:
        '기술 레지스트리 목록 — category/status/workspace/project 필터. 조직 전역. ' +
        'workspace·project는 usage 기반 필터("그 앱이 쓰는 기술"). categories_top = 등록된 루트 카테고리 목록(tech_categories, 큐레이터가 관리). ' +
        '최근 갱신 순 · limit 까지만(커서 없음) · 없는 category = 0건 · workspace · project 를 함께 주면 같은 usage 줄에서 둘 다 맞아야 합니다.',
      inputSchema: {
        category: z.string().optional().describe('카테고리 경로 필터(정확 또는 하위, 예 "communication")'),
        status: z.enum(TECH_STATUSES).optional().describe('상태 링 필터'),
        workspace: z.string().optional().describe('이 워크스페이스가 쓰는 기술만(usage 기반)'),
        project: z.string().optional().describe('이 프로젝트가 쓰는 기술만(usage 기반)'),
        limit: z.number().optional().describe('최대 건수(기본 200, 최대 500)'),
      },
    },
    async ({ category, status, workspace, project, limit }) => {
      const n = clampLimit(limit, 200, 500);
      const rows = queryTechNodes({ category, status, workspace, project, limit: n });
      const summaries = assembleTechSummaries(rows);
      return ok({ count: summaries.length, categories_top: listRootSlugs(), tech: summaries.map(techSummaryWire) });
    },
  );
}

// ─── search_tech (read, full-text-ish) ─────────────────────
export function registerSearchTech(server: McpServer) {
  server.registerTool(
    'search_tech',
    {
      title: 'Search Tech',
      description: '기술 레지스트리 검색 — title/tech_key/summary/rationale/tradeoffs LIKE 매칭. 한 페이지 검색.',
      inputSchema: {
        q: z.string().describe('검색어'),
        limit: z.number().optional().describe('최대 건수(기본 100, 최대 500)'),
      },
    },
    async ({ q, limit }) => {
      if (!q || !q.trim()) return err('invalid_query', tr`q(검색어)가 비어 있습니다.`);
      const n = clampLimit(limit, 100, 500);
      const rows = queryTechNodes({ q: q.trim(), limit: n });
      return ok({ count: rows.length, query: q, tech: assembleTechSummaries(rows).map(techSummaryWire) });
    },
  );
}

