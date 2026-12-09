// set_feature_guide — 코드맵 **콘텐츠 쓰기**(경로 upsert).
//
// 여기만 콘텐츠를 통째로 대체하고 **검증을 리셋**한다("편집 = 재검증 필요"). 한 축만 고치는
// 일(anchor·verified·related)은 patch.ts 가 맡는다 — 이 파일을 재사용하면 "한 줄 고치려다
// 콘텐츠 전체를 다시 공급"하는 footgun 이 생기기 때문이다. 게이트는 _shared.ts 와 공유한다.
import { z } from 'zod';
import { db } from '../../db';
import { workspaces, featureGuides } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { touchAgent } from '../../agents/liveness';
import { computeFreshnessCached as computeFreshness } from '../../git/freshness-cache';
import {
  newNodeId,
  slugSegments,
  getWorkspaceNodes,
  findChild,
  resolvePathToNode,
  ensureAncestors,
  buildPathMap,
  type KeyFile,
} from '../../feature-guides/nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { provenance, assertRepoAndAnchor, type GuidePatch } from './_shared';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

// ─── set_feature_guide (upsert by path) ───────────────────
export function registerSetFeatureGuide(server: McpServer) {
  server.registerTool(
    'set_feature_guide',
    {
      title: 'Set Feature Guide',
      description:
        '메인 기능별 "코드맵"을 등록/갱신합니다(경로 기반 upsert). feature_key를 경로로 쓰면(예 "report/blocks") ' +
        '서버가 중간 세그먼트를 자동으로 만들고 안정 ID를 발급합니다 — 신규 세션이 그 기능을 고칠 때 소스를 재분석하지 않게 하는 온보딩 기록입니다. ' +
        '쓰기 하드 게이트: 허브가 이 워크스페이스의 git repo에 접근할 수 있어야 하고, anchor_commit이 그 repo에 실재해야 등록됩니다(등록된 원격이면 미러가 없을 때 clone, 앵커가 없을 때 fetch 를 한 번 하고 다시 봅니다 · 실패 = repo_unreachable · anchor_unreachable). ' +
        'anchor_commit에는 작성 시점 HEAD SHA(git rev-parse HEAD)를 넣으세요 — read-time에 이 앵커 대비 현재 HEAD로 신선도를 재계산합니다. ' +
        '이동/이름변경은 move_feature_guide, 삭제는 delete_feature_guide. 조회는 get/list_feature_guides(cross-project). ' +
        'related·title은 생략 시 기존 값을 보존(콘텐츠 필드는 매 호출 전체 대체). ' +
        '콘텐츠 편집은 검증을 리셋합니다(verified/verified_by/verified_at 클리어) — "편집=재검증 필요". 검증은 verify_feature_guide로 별도 수행(편집과 분리).',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID (이미 존재해야 함)'),
        feature_key: z.string().describe('기능 경로 (예: "report/blocks", "sse-push"). 중간 경로는 자동 생성. 동일 경로 재등록=갱신'),
        summary: z.string().describe('한 줄 목적 — 이 기능이 무엇을 하는가'),
        key_files: z
          .array(z.object({ path: z.string().describe('repo 기준 상대 경로'), role: z.string().optional().describe('이 파일의 역할 한 줄') }))
          .min(1)
          .describe('핵심 파일들 [{path, role?}]. freshness 드리프트 감시 대상 — "어디를 고치나"의 핵심'),
        anchor_commit: z.string().describe('작성 시점 HEAD SHA (git rev-parse HEAD). freshness 기준선. repo에 실재해야 함(미push/오타 거부)'),
        entry_points: z.array(z.string()).optional().describe('읽기 시작점 목록 (예: "src/index.ts:createServer")'),
        extend_here: z.string().optional().describe('수정 레시피 — "X를 추가하려면 이 파일들을 이렇게"'),
        gotchas: z.array(z.string()).optional().describe('함정 목록 — 모르면 당하는 것들'),
        gates: z.string().optional().describe('검증법 (예: "npm run check + hub-ui build")'),
        title: z.string().optional().describe('표시 제목(선택; 생략 시 경로로 표시). 생략하면 기존 title 보존'),
        related: z
          .array(z.string())
          .optional()
          .describe('관련 가이드 경로 배열(예 ["report/blocks"]). 내부적으로 node id로 저장 → 대상 이동에도 링크 생존. 생략 시 기존 링크 보존'),
        from_agent_id: z.string().optional().describe('작성 에이전트 ID(선택). 새 가이드는 이 에이전트의 project 를 저장하고 그 project 의 repo bucket(없으면 워크스페이스 기본)으로 게이트 · freshness 를 잽니다 — 생략하면 워크스페이스 기본 bucket. 기존 가이드는 처음의 project · author 를 유지합니다'),
      },
    },
    async ({ workspace, feature_key, summary, key_files, anchor_commit, entry_points, extend_here, gotchas, gates, title, related, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) {
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다. (먼저 register_agent로 워크스페이스가 생성되어야 합니다)`);
      }

      // provenance (project·author) is computed BEFORE the repo gate because the guide's project
      // selects the repo BUCKET — a workspace can hold projects backed by different repos, so
      // (ws,project)→(ws,'')→static resolution needs the project up front.
      const { project, authorId } = provenance(from_agent_id);
      // The gate must validate the anchor against the SAME repo that reads will resolve, or a
      // cross-project edit checks the anchor in one repo but freshness reads another (post-0013
      // those can differ). For an existing GUIDE the stored project is preserved on update
      // (existing.project), so resolve against THAT — not the editor's project. New guides /
      // folder→guide promotions store the editor's project, so use that.
      const existingForRepo = resolvePathToNode(workspace, feature_key);
      const repoProject =
        existingForRepo && existingForRepo.kind === 'guide' ? (existingForRepo.project ?? project) : project;
      const proj = repoProject ?? '';

      // Hard gate (repo reachable + anchor exists, auto-clone/fetch) — shared with
      // set_feature_guide_anchor so the two write paths can never diverge. `reg` governs (ws,proj)
      // via the 2-tier fallback; `reg.row.branch` below pins the freshness ref.
      const gate = await assertRepoAndAnchor(workspace, proj, anchor_commit);
      if (!gate.ok) return gate.error;
      const { repoPath, reg } = gate;

      const segs = slugSegments(feature_key);
      if (!segs.length) return err('empty_feature_key', tr`feature_key(경로)가 비어 있습니다. 예: "report/blocks"`);
      const leafSlug = segs[segs.length - 1];
      const ancestors = segs.slice(0, -1);

      // ancestors → folder 노드 보장, 리프가 붙을 parent 결정
      const parentId = ensureAncestors(workspace, ancestors, project, authorId);
      const existing = findChild(workspace, parentId, leafSlug);

      // related: 입력 경로 → 기존 노드 id (제공됐을 때만). 미해석 경로는 응답에 리포트.
      let relatedIds: string[] | undefined;
      const unresolved: string[] = [];
      if (related !== undefined) {
        const ids = new Set<string>();
        for (const rp of related) {
          const target = resolvePathToNode(workspace, rp);
          if (target && target.id !== existing?.id) ids.add(target.id);
          else if (!target) unresolved.push(rp);
        }
        relatedIds = [...ids];
      }

      const now = new Date().toISOString();
      // 콘텐츠 필드 = 매 호출 전체 대체(guide 승격 포함). title/related = 제공 시에만 대체.
      // provenance(project·author)는 patch에 넣지 않고 아래 브랜치에서 처리 — 실제 update 시
      // 기존 author·project를 보존(콘텐츠 편집이 원저자를 훔치지 않게 한다).
      const patch: GuidePatch = {
        kind: 'guide',
        summary,
        entryPoints: entry_points && entry_points.length ? JSON.stringify(entry_points) : null,
        keyFiles: JSON.stringify(key_files),
        extendHere: extend_here ?? null,
        gotchas: gotchas && gotchas.length ? JSON.stringify(gotchas) : null,
        gates: gates ?? null,
        anchorCommit: anchor_commit,
        // 콘텐츠 편집 = 검증 무효 → 검증 리셋(명시적·문서화). 재검증은 verify_feature_guide로.
        verified: 0,
        verifiedBy: null,
        verifiedAt: null,
        updatedAt: now,
      };
      if (title !== undefined) patch.title = title;
      if (relatedIds !== undefined) patch.related = relatedIds.length ? JSON.stringify(relatedIds) : null;

      // 신규/승격(folder→guide)은 현재 작성자를 채택, 실제 update는 기존값 보존(없을 때만 채택).
      let nodeId: string;
      let action: 'created' | 'updated';
      let storedProject = project;
      let storedAuthor = authorId;
      if (existing) {
        nodeId = existing.id;
        const promoting = existing.kind !== 'guide'; // folder→guide 승격 = 최초 작성 → 채택
        action = promoting ? 'created' : 'updated';
        if (!promoting) {
          storedProject = existing.project ?? project;
          storedAuthor = existing.authorAgentId ?? authorId;
        }
        db.update(featureGuides)
          .set({ ...patch, project: storedProject, authorAgentId: storedAuthor })
          .where(eq(featureGuides.id, existing.id))
          .run();
      } else {
        nodeId = newNodeId();
        action = 'created';
        db.insert(featureGuides)
          .values({
            id: nodeId,
            workspaceId: workspace,
            parentId,
            slug: leafSlug,
            title: title ?? null,
            related: relatedIds && relatedIds.length ? JSON.stringify(relatedIds) : null,
            project: storedProject,
            authorAgentId: storedAuthor,
            createdAt: now,
            ...patch,
          })
          .run();
      }

      // freshness basis: the governing bucket may pin a branch (reg.row.branch) — measure the
      // returned state against refs/heads/<branch> so a dev-branch anchor reads fresh (not diverged
      // vs the mirror's default HEAD). '' / unregistered (mcp_hub co-located) ⇒ HEAD.
      const branch = reg?.row.branch ?? '';
      const ref = branch ? `refs/heads/${branch}` : 'HEAD';
      const fresh = await computeFreshness(repoPath, anchor_commit, (key_files as KeyFile[]).map((k) => k.path), ref);
      const path = buildPathMap(getWorkspaceNodes(workspace)).get(nodeId) ?? feature_key;
      log(EV.guides.set, { workspace, path, action, by: storedAuthor });

      return ok({
        workspace,
        feature_key: path,
        id: nodeId,
        parent_id: parentId,
        action,
        project: storedProject,
        verified: false,
        anchor: anchor_commit,
        freshness: fresh.state,
        unresolved_links: unresolved.length ? unresolved : undefined,
        note: tr`등록 완료(미검증 — 콘텐츠 편집은 검증을 리셋합니다). 검증은 verify_feature_guide로. 조회=get_feature_guide(workspace="${workspace}", feature_key="${path}"). 이동/이름변경=move_feature_guide, 삭제=delete_feature_guide. freshness는 읽을 때 git으로 재계산됩니다(저장 안 함).`,
      });
    },
  );
}

