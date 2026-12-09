import { z } from 'zod';
import { db } from '../../db';
import { workspaces, featureGuides } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { resolveWorkspaceRepoRef, resolveWorkspaceMirror } from '../../feature-guides/repo-registry';
import {
  getWorkspaceNodes,
  resolvePathToNode,
  buildPathMap,
  resolveRelated,
  parseJsonArray,
  isGuideNode,
  type KeyFile,
} from '../../feature-guides/nodes';
import { detailFreshness, detailVerification, listFreshness, listFreshnessById } from '../../feature-guides/guide-view';
import { ok, err } from '../_response';
import { fitRecord, renderedSize, type LongField } from '../response-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

export async function guideDetail(workspace: string, node: typeof featureGuides.$inferSelect, rows: typeof featureGuides.$inferSelect[]) {
  const pm = buildPathMap(rows);
  const keyFiles = parseJsonArray<KeyFile>(node.keyFiles);
  const { repoPath, ref, branch } = await resolveWorkspaceRepoRef(workspace, node.project ?? ''); // node's project → repo bucket + freshness ref
  const mirror = resolveWorkspaceMirror(workspace, node.project ?? ''); // non-null for remote (mirror) ws → freshness-basis caveat
  const [fv, vv] = await Promise.all([
    detailFreshness(node, repoPath, ref, branch, mirror),
    detailVerification(node, repoPath, ref), // verified_at 기준 "검증 신선도"(E 강화안)
  ]);
  const related = resolveRelated(rows, parseJsonArray<string>(node.related));
  const children = rows
    .filter((r) => r.parentId === node.id)
    .map((c) => ({ feature_key: pm.get(c.id) ?? c.slug, slug: c.slug, kind: c.kind, summary: c.summary }))
    .sort((a, b) => a.feature_key.localeCompare(b.feature_key));
  return {
    workspace,
    feature_key: pm.get(node.id) ?? node.slug,
    id: node.id,
    parent_id: node.parentId,
    kind: node.kind,
    slug: node.slug,
    title: node.title,
    project: node.project,
    summary: node.summary,
    entry_points: parseJsonArray<string>(node.entryPoints),
    key_files: keyFiles,
    extend_here: node.extendHere,
    gotchas: parseJsonArray<string>(node.gotchas),
    gates: node.gates,
    anchor_commit: node.anchorCommit,
    author_agent_id: node.authorAgentId,
    verified: node.verified === 1,
    verified_by: vv.verifiedBy,
    verified_at: vv.verifiedAt,
    verification: vv.verification, // verified_at 대비 freshness (null=미검증) — "검증 이후 얼마나 움직였나"
    verification_note: vv.verificationNote,
    updated_at: node.updatedAt,
    related,
    children,
    freshness: fv.freshness,
    freshness_note: fv.freshnessNote,
    commits_since_anchor: fv.commitsSinceAnchor,
  };
}

// ─── get_feature_guide (by path) ──────────────────────────
// 한도를 넘으면 줄여도 되는 긴 글 칸(2026-10-23 · response-budget.ts fitRecord) — 경로 · id · freshness 는 그대로.
// 자식 · 관련 가이드는 요약을 통째로 싣기 때문에 그 칸도 넘김의 원인이 된다.
export const GUIDE_LONG_FIELDS: readonly LongField[] = [
  { key: 'title' },
  { key: 'summary' },
  { key: 'entry_points' },
  { key: 'key_files', itemKeys: ['role'] },
  { key: 'extend_here' },
  { key: 'gotchas' },
  { key: 'gates' },
  { key: 'related', itemKeys: ['title', 'summary'] },
  { key: 'children', itemKeys: ['summary'] },
];

export function registerGetFeatureGuide(server: McpServer) {
  server.registerTool(
    'get_feature_guide',
    {
      title: 'Get Feature Guide',
      description:
        '기능 코드맵(어디를 보고 어디를 고치나 + 함정)을 경로로 조회합니다 + read-time freshness를 함께 계산해 붙입니다. ' +
        '기능을 수정하기 전에 이걸 먼저 조회하면 소스 재분석을 크게 줄일 수 있습니다. ' +
        'freshness: 🟢 fresh · 🟡 drift(감시 파일 N개 내용 변경) · 🟠 moved(감시 경로가 tip 에 없음 — 이동 · 이름 변경 · 삭제 · 오타) · ' +
        '🔴 diverged(앵커가 기준 브랜치 히스토리 밖) · 🔴 bad_anchor(앵커 커밋 없음) · 🔴 no_repo(repo 또는 기준 브랜치 접근 불가) · ' +
        '⚪ unknown(판정 불가 · 초록 아님 — reason=timeout 이면 잠시 뒤 다시, git_failed 면 다시 불러도 같습니다) · folder(폴더 노드 — freshness 없음). ' +
        'freshness는 "내용이 맞다"가 아니라 "지도가 그려진 뒤 지형이 얼마나 움직였나"만 알려줍니다 — 항상 실제 코드로 교차확인(맹신 금지). ' +
        '응답의 related=관련 가이드(대상 이동에도 링크 생존), children=하위 노드. 같은 workspace면 cross-project 조회 가능. ' +
        '검증 칸 = verified · verified_by · verified_at · verification(같은 상태 이름 · 미검증 null) · verification_note. ' +
        '한도를 넘으면 긴 글 칸을 앞부분만 싣고 too_large · field_sizes(전문 = 대시보드).',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('조회할 기능 경로 (목록은 list_feature_guides)'),
      },
    },
    async ({ workspace, feature_key }) => {
      const node = resolvePathToNode(workspace, feature_key);
      if (!node) {
        return err('guide_not_found', tr`feature guide를 찾을 수 없습니다 (workspace=${workspace}, feature_key=${feature_key}). 목록=list_feature_guides(workspace="${workspace}").`);
      }
      const rows = getWorkspaceNodes(workspace);
      const detail = await guideDetail(workspace, node, rows);
      const fit = fitRecord({
        legacy: detail,
        fields: GUIDE_LONG_FIELDS,
        what: tr`이 기능 가이드`,
        rest: tr`대시보드 Guides 탭(REST GET /workspaces/${workspace}/feature-guides/${detail.feature_key}) · 하위 · 관련 가이드는 그 feature_key 로 get_feature_guide`,
      });
      if (fit.mode !== 'full') log(EV.reads.tooLarge, {
        tool: 'get_feature_guide',
        id: node.id,
        mode: fit.mode,
        full: fit.fullSize,
        sent: renderedSize(fit.payload),
      });
      return ok(fit.payload);
    },
  );
}

// ─── list_feature_guides ──────────────────────────────────
export function registerListFeatureGuides(server: McpServer) {
  server.registerTool(
    'list_feature_guides',
    {
      title: 'List Feature Guides',
      description:
        '워크스페이스의 기능 코드맵 노드 목록(가이드 + 구조 folder, 각 항목의 파생 경로·kind·freshness 요약)을 반환합니다 — ' +
        '"이 기능 관련 가이드가 있나?"와 아키텍처 구조를 먼저 훑는 용도. 같은 workspace면 cross-project로 전부 보입니다(project 필터로 좁힘). ' +
        'prefix 로 경로 서브트리만 git 으로 재고 돌려줍니다(예 "report" · path-aware: report ≠ report-blocks). 응답이 한도를 넘으면 response_too_large(스스로 자르지 않음) — prefix · project 로 좁힙니다. ' +
        '상세·본문·related·children은 get_feature_guide로 조회합니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        project: z.string().optional().describe('이 project의 노드만 (예: "hub_core"). 생략 시 전체(cross-project)'),
        prefix: z.string().optional().describe('경로 접두(예 "report") — 해당 서브트리만 재고 돌려줍니다'),
      },
    },
    async ({ workspace, project, prefix }) => {
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      const all = getWorkspaceNodes(workspace);
      const pm = buildPathMap(all); // 경로 파생은 항상 전체 체인 기준
      const scoped = project ? all.filter((r) => r.project === project) : all;

      // prefix scopes to a subtree BEFORE any git work. Path-aware: `report` matches
      // `report` + `report/*`, NOT sibling `report-blocks`.
      const p = prefix ? prefix.replace(/\/+$/, '') : '';
      const rows = p
        ? scoped.filter((r) => {
            const path = pm.get(r.id) ?? '';
            return path === p || path.startsWith(p + '/');
          })
        : scoped;

      // 저장소별로 묶어 묶음마다 git 한 번 — REST 목록과 같은 함수(src/feature-guides/guide-view.ts listFreshnessById · 폴더는 git 없음)
      const freshById = await listFreshnessById(rows.filter(isGuideNode), (project) => resolveWorkspaceRepoRef(workspace, project));
      const guides = rows
        .map((r) => {
          const lf = listFreshness(r, freshById.get(r.id));
          return {
            feature_key: pm.get(r.id) ?? r.slug,
            id: r.id,
            parent_id: r.parentId,
            kind: r.kind,
            slug: r.slug,
            title: r.title,
            project: r.project,
            summary: r.summary,
            verified: r.verified === 1,
            key_files_count: parseJsonArray<KeyFile>(r.keyFiles).length,
            related_count: parseJsonArray<string>(r.related).length,
            anchor_commit: r.anchorCommit,
            author_agent_id: r.authorAgentId,
            updated_at: r.updatedAt,
            freshness: lf.state,
            changed_count: lf.changedCount,
            missing_count: lf.missingCount,
            commits_since_anchor: lf.commitsSinceAnchor,
          };
        })
        .sort((a, b) => a.feature_key.localeCompare(b.feature_key));

      return ok({ workspace, project: project ?? null, prefix: prefix ?? null, count: guides.length, guides });
    },
  );
}

