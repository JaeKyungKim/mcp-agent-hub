import { z } from 'zod';
import { refuseCaller } from '../caller-check';
import { db } from '../../db';
import { workspaces, agents, featureGuides } from '../../db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { touchAgent } from '../../agents/liveness';
import { isGitRepo, revParse } from '../../git/freshness';
import { computeFreshnessCached as computeFreshness } from '../../git/freshness-cache';
import {
  resolveWorkspaceRepo,
  resolveWorkspaceRepoRef,
  resolveRegisteredRepo,
  ensureCloneAndFetch,
} from '../../feature-guides/repo-registry';
import {
  getWorkspaceNodes,
  resolvePathToNode,
  buildPathMap,
  resolveRelated,
  parseJsonArray,
  isGuideNode,
  nextLinkIds,
  type KeyFile,
} from '../../feature-guides/nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { assertRepoAndAnchor } from './_shared';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

/**
 * WHERE for a write that follows a git wait — the row must still be the one we read (updated_at unchanged). Every guide edit · move ·
 * link · re-anchor · verification moves updated_at, so a change in between → 0 rows → the caller answers guide_changed instead of
 * overwriting what it never saw. Used by set_feature_guide_anchor (audit #3780 C1-3) and verify_feature_guide (report #2211 리포트-8).
 */
const unchangedSince = (node: { id: string; updatedAt: string | null }) =>
  and(
    eq(featureGuides.id, node.id),
    node.updatedAt === null ? isNull(featureGuides.updatedAt) : eq(featureGuides.updatedAt, node.updatedAt),
  );

// ─── set_feature_guide_anchor (anchor_commit만 패치 — 콘텐츠·author·related·verified 불변) ──
// 배포/편집으로 코드가 이동했지만 "지도"(어디를 고치나)는 그대로일 때, 앵커만 새 커밋으로 옮겨
// freshness를 fresh로 되돌린다. set은 콘텐츠 전체대체라 재앵커에 전 내용 재공급이 필요했는데
// (footgun), 이 툴은 link_feature_guide(related만 패치) 선례처럼 한 축만 건드린다. set과 동일한
// 하드 게이트(repo 접근 + anchor 실재, auto-clone/fetch 포함)를 그대로 통과해야 한다.
export function registerSetFeatureGuideAnchor(server: McpServer) {
  server.registerTool(
    'set_feature_guide_anchor',
    {
      title: 'Set Feature Guide Anchor (re-anchor)',
      description:
        '가이드의 anchor_commit만 새 커밋으로 갱신합니다 — 콘텐츠(summary/key_files/entry_points/extend_here/gotchas/gates)·title·related·author·verified는 전부 보존. ' +
        '용도: 감시 파일(key_files)의 내용이 바뀌었지만(drift) 코드맵 내용은 여전히 맞을 때, 또는 기준 브랜치 밖 커밋에 앵커돼 diverged 일 때 앵커만 옮기는 경량 재앵커. ' +
        '감시 경로가 tip 에 없으면(moved — 이동 · 이름 변경 · 삭제) 앵커를 옮겨도 moved 그대로입니다(key_files 를 고치는 것은 set_feature_guide). ' +
        'set_feature_guide는 콘텐츠 전체대체라 재앵커에 전 내용을 재공급해야 하는데, 이 툴은 앵커 한 축만 패치합니다. ' +
        'set과 동일한 하드 게이트: 허브가 이 워크스페이스(가이드 project의 repo bucket)의 git repo에 접근할 수 있어야 하고, anchor_commit이 그 repo에 실재해야 합니다(미push/오타 거부, 등록 원격이면 자동 fetch 1회). ' +
        '내용이 실제로 바뀌었으면 이 툴이 아니라 set_feature_guide로 콘텐츠를 갱신하세요. ' +
        '앵커를 확인하는 사이 가이드가 바뀌면(편집 · 이동 · 링크 · 다른 재앵커 · 검증 · 삭제) guide_changed.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('가이드 경로 (예: "report/blocks"). guide 노드여야 함(folder 거부)'),
        anchor_commit: z.string().describe('새 앵커 SHA (git rev-parse HEAD). repo에 실재해야 함(push된 값)'),
        from_agent_id: z.string().optional().describe('작업 에이전트 ID(선택)'),
      },
    },
    async ({ workspace, feature_key, anchor_commit, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      // resolvePathToNode는 이미 전체 노드 행을 반환 → 재조회 불요.
      const node = resolvePathToNode(workspace, feature_key);
      if (!node) return err('guide_not_found', tr`${workspace}/${feature_key} 가이드가 없습니다.`);
      if (!isGuideNode(node)) {
        // isGuideNode = kind==='guide' && anchorCommit 존재 → folder 또는 (비정상)앵커 없는 노드 모두 거부.
        return err('not_a_guide', tr`${workspace}/${feature_key}는 재앵커 대상 guide 노드가 아닙니다(folder이거나 anchor 없음).`);
      }

      // 게이트는 이 가이드 project의 repo bucket 기준(freshness가 읽는 repo와 동일). set과 공유.
      const proj = node.project ?? '';
      const gate = await assertRepoAndAnchor(workspace, proj, anchor_commit);
      if (!gate.ok) return gate.error;
      const { repoPath, reg } = gate;

      const now = new Date().toISOString();
      const previous = node.anchorCommit;
      // anchor_commit + updatedAt만 UPDATE — 다른 컬럼은 손대지 않아 콘텐츠·author·related·verified 불변.
      // The gate above can wait on git (clone · fetch) — write only if nobody changed the guide meanwhile (audit #3780 C1-3).
      const moved = db
        .update(featureGuides)
        .set({ anchorCommit: anchor_commit, updatedAt: now })
        .where(unchangedSince(node))
        .run();
      if (moved.changes === 0) {
        return err(
          'guide_changed',
          tr`앵커를 확인하는 사이 ${workspace}/${feature_key} 가 바뀌었습니다(편집 · 이동 · 링크 · 다른 재앵커 · 검증 · 삭제) — 앵커를 바꾸지 않았습니다. get_feature_guide 로 지금 내용을 확인한 뒤 다시 부르세요.`,
        );
      }

      // 새 앵커 기준 freshness 재계산(응답용) — bucket branch pin 반영(set과 동일).
      const branch = reg?.row.branch ?? '';
      const ref = branch ? `refs/heads/${branch}` : 'HEAD';
      const keyFiles = parseJsonArray<KeyFile>(node.keyFiles).map((k) => k.path);
      const fresh = await computeFreshness(repoPath, anchor_commit, keyFiles, ref);
      const path = buildPathMap(getWorkspaceNodes(workspace)).get(node.id) ?? feature_key;
      log(EV.guides.anchorSet, {
        workspace,
        path,
        previous: previous?.slice(0, 10),
        anchor: anchor_commit.slice(0, 10),
        by: from_agent_id,
      });

      return ok({
        workspace,
        feature_key: path,
        id: node.id,
        action: 'reanchored',
        previous_anchor: previous,
        anchor: anchor_commit,
        freshness: fresh.state,
        note: tr`앵커만 갱신했습니다 — 콘텐츠·title·related·author·verified는 불변. 내용이 실제로 바뀌었으면 set_feature_guide로 갱신하세요. freshness는 읽을 때 재계산됩니다.`,
      });
    },
  );
}

// ─── verify_feature_guide (검증 provenance — verified_by + verified_at 커밋; E 강화안) ──
// 검증을 편집과 분리된 행위로 만든다: maintainer가 "이 지도를 확인했다"를 특정 커밋에 고정한다
// (verified_at). read-time에 anchor freshness와 똑같이 computeFreshness(verified_at)로 "검증 이후
// 얼마나 움직였나"를 계산 → "검증 @ 커밋 + 이후 fresh = 신뢰 / drift = 재검증". set_feature_guide_anchor
// 처럼 한 축(검증)만 패치하고 콘텐츠·anchor·author·related는 불변. set의 콘텐츠 편집은 검증을 리셋.
export function registerVerifyFeatureGuide(server: McpServer) {
  server.registerTool(
    'verify_feature_guide',
    {
      title: 'Verify Feature Guide (검증 provenance)',
      description:
        '가이드를 "검증됨"으로 표시합니다 — 누가(verified_by=from_agent_id)·어느 커밋에서(verified_at) 확인했는지 고정. ' +
        '콘텐츠·anchor·author·related는 불변(검증은 편집과 별개 행위). read-time에 이 검증 커밋 대비 key_files 변화를 계산해 ' +
        '"검증 이후 fresh면 신뢰 / drift면 재검증"을 신호합니다. ' +
        'commit 생략 시 현재 tip(가이드 project repo bucket의 HEAD/기준 브랜치)을 사용합니다. ' +
        'set과 동일 하드 게이트: 허브가 이 워크스페이스 repo에 접근 가능 + commit이 그 repo에 실재해야 합니다(미push/오타 거부, 등록 원격이면 자동 fetch). ' +
        '콘텐츠를 편집하면(set_feature_guide) 검증은 리셋되므로 편집 후 다시 호출하세요. ' +
        'from_agent_id 는 이 워크스페이스에 등록된, 이 세션이 쓰는 에이전트여야 합니다(agent_not_found · agent_not_in_workspace · identity_mismatch). ' +
        '검증하는 사이 가이드가 바뀌면(편집 · 이동 · 링크 · 재앵커 · 다른 검증 · 삭제) guide_changed.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('가이드 경로 (예: "report/blocks"). guide 노드여야 함(folder 거부)'),
        from_agent_id: z.string().describe('검증하는 에이전트 ID (verified_by로 기록 — 필수, 검증은 귀속되어야 함)'),
        commit: z.string().optional().describe('검증 기준 커밋 SHA (생략 시 현재 tip). repo에 실재해야 함(push된 값)'),
      },
    },
    async ({ workspace, feature_key, from_agent_id, commit }, extra: { sessionId?: string } | undefined) => {
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      const verifier = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
      if (!verifier) return err('agent_not_found', tr`검증 에이전트 ${from_agent_id}가 존재하지 않습니다(register_agent 필요).`);

      const node = resolvePathToNode(workspace, feature_key);
      if (!node) return err('guide_not_found', tr`${workspace}/${feature_key} 가이드가 없습니다.`);
      if (!isGuideNode(node)) return err('not_a_guide', tr`${workspace}/${feature_key}는 검증 대상 guide 노드가 아닙니다(folder이거나 anchor 없음).`);

      // Identity before any git work (clone · fetch) and liveness after it — audit #3780 C1-4
      const refused = refuseCaller({ tool: 'verify_feature_guide', agentId: from_agent_id, extra, ws: workspace });
      if (refused) return refused;
      touchAgent(from_agent_id);

      const proj = node.project ?? '';
      const { ref } = await resolveWorkspaceRepoRef(workspace, proj);

      // verified_at 결정: 명시 commit, 없으면 현재 tip. tip 경로는 repo가 읽혀야 하므로 등록 원격을
      // 먼저 auto-clone(게이트도 clone하지만 존재검사에 commit이 먼저 필요해 여기서 tip을 뽑는다).
      let verifiedAt = commit;
      if (!verifiedAt) {
        const regPre = resolveRegisteredRepo(workspace, proj);
        let repoPathPre = await resolveWorkspaceRepo(workspace, proj);
        if ((!repoPathPre || !(await isGitRepo(repoPathPre))) && regPre) {
          await ensureCloneAndFetch(workspace, regPre.project);
          repoPathPre = await resolveWorkspaceRepo(workspace, proj);
        }
        verifiedAt = (await revParse(repoPathPre, ref)) ?? undefined;
        if (!verifiedAt) {
          return err('repo_unreachable', tr`commit 미지정 + 현재 tip을 확인할 수 없습니다(repo 접근 불가). commit을 명시하거나 register_feature_guide_repo로 repo를 등록하세요.`, { gate: 'no_repo', workspace });
        }
      }

      // set/anchor와 동일 하드 게이트: repo 접근 + commit 실재(등록 원격 stale면 auto-fetch).
      const gate = await assertRepoAndAnchor(workspace, proj, verifiedAt);
      if (!gate.ok) return gate.error;
      const { repoPath, reg } = gate;

      const now = new Date().toISOString();
      // 읽은 뒤 git 을 기다리는 사이(저장소 해석 · tip · 게이트 — 등록 원격이면 fetch 까지) 들어온 편집에 "검증됨"을 붙이지 않는다 —
      // 읽은 때의 updated_at 이 그대로일 때만 쓴다(리포트 #2211 리포트-8 · 개연). 편집(set_feature_guide)은 검증을 지우고 updated_at 을
      // 고치므로, 그 사이 편집이면 0줄 → guide_changed(다시 읽고 확인한 뒤 다시). 이동 · 링크 · 앵커 고침도 updated_at 을 고쳐 같은 거절이다.
      const stamped = db
        .update(featureGuides)
        .set({ verified: 1, verifiedBy: from_agent_id, verifiedAt, updatedAt: now })
        .where(unchangedSince(node))
        .run();
      if (stamped.changes === 0) {
        return err(
          'guide_changed',
          tr`검증하는 사이 ${workspace}/${feature_key} 가 바뀌었습니다(편집 · 이동 · 링크 · 앵커 · 다른 검증 · 삭제) — 검증하지 않았습니다. get_feature_guide 로 지금 내용을 확인한 뒤 다시 부르세요.`,
        );
      }

      // 응답용 검증 신선도(set/anchor와 동일하게 bucket branch pin 반영).
      const branch = reg?.row.branch ?? '';
      const vref = branch ? `refs/heads/${branch}` : 'HEAD';
      const keyFiles = parseJsonArray<KeyFile>(node.keyFiles).map((k) => k.path);
      const v = await computeFreshness(repoPath, verifiedAt, keyFiles, vref);
      const path = buildPathMap(getWorkspaceNodes(workspace)).get(node.id) ?? feature_key;
      log(EV.guides.verified, { workspace, path, at: verifiedAt.slice(0, 10), by: from_agent_id });

      return ok({
        workspace,
        feature_key: path,
        id: node.id,
        action: 'verified',
        verified_by: from_agent_id,
        verified_at: verifiedAt,
        verification: v.state,
        note: tr`검증 완료 — 콘텐츠·anchor·author·related는 불변. read-time에 이 커밋 대비 key_files 변화로 "검증 신선도"를 계산합니다. 콘텐츠를 편집(set_feature_guide)하면 검증은 리셋됩니다.`,
      });
    },
  );
}

// 노드 → 상세 응답 객체(get/detail 공용 형태). rows = 워크스페이스 전체 노드.
// ─── link_feature_guide (related 링크만 패치 — 콘텐츠·anchor·author 불변) ──
// set_feature_guide는 콘텐츠 필드를 매 호출 전체 대체하므로, 기존 가이드에 링크만 추가하려면
// 본문을 통째로 재공급해야 한다(누락 시 wipe). 이 경량 경로는 related 컬럼만 갱신해 그 함정을
// 피한다 — 대량 배선/링크 정리용. 코드맵을 바꾸지 않으므로 repo·anchor 게이트도 없다(freshness 무관).
export function registerLinkFeatureGuide(server: McpServer) {
  server.registerTool(
    'link_feature_guide',
    {
      title: 'Link Feature Guide',
      description:
        '가이드의 related(관련 가이드) 링크만 패치합니다 — 콘텐츠·anchor·author·freshness를 건드리지 않습니다. ' +
        'set_feature_guide는 콘텐츠 전체 대체라 링크만 추가하려면 본문 재공급이 필요(누락 시 wipe)한데, 이 툴은 그 함정을 피하는 경량 경로입니다(대량 배선·링크 정리용). ' +
        '링크는 경로로 입력하되 내부적으로 node id로 저장 → 대상 이동에도 생존. ' +
        'mode=replace(기본, 통째 교체) · add(기존에 합집합) · remove(지정 링크 제거). 미해석 경로는 건너뛰고 unresolved_links 로 돌려줍니다 · 자기 자신은 말없이 건너뜁니다. repo 접근 불필요.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('링크를 붙일 대상 가이드 경로 (이미 존재해야 함)'),
        related: z.array(z.string()).describe('관련 가이드 경로 배열 (예 ["messaging/read"]). mode에 따라 교체/추가/제거'),
        mode: z.enum(['replace', 'add', 'remove']).optional().describe('replace=통째 교체(기본) · add=기존에 합집합 · remove=지정 링크 제거'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch만 — author는 변경 안 함)'),
      },
    },
    async ({ workspace, feature_key, related, mode, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);
      const node = resolvePathToNode(workspace, feature_key);
      if (!node) {
        return err('guide_not_found', tr`feature guide를 찾을 수 없습니다 (workspace=${workspace}, feature_key=${feature_key}). 목록=list_feature_guides(workspace="${workspace}").`);
      }

      const rows = getWorkspaceNodes(workspace);
      const pm = buildPathMap(rows);

      // 입력 경로 → 기존 노드 id (자기 자신 제외, 미해석은 리포트).
      const resolvedIds: string[] = [];
      const unresolved: string[] = [];
      for (const rp of related) {
        const t = resolvePathToNode(workspace, rp);
        if (t && t.id !== node.id) resolvedIds.push(t.id);
        else if (!t) unresolved.push(rp);
        // 자기 자신 링크(t.id === node.id)는 조용히 스킵
      }

      const current = parseJsonArray<string>(node.related);
      const m = mode ?? 'replace';
      const nextIds = nextLinkIds(current, resolvedIds, m);

      db.update(featureGuides)
        .set({ related: nextIds.length ? JSON.stringify(nextIds) : null, updatedAt: new Date().toISOString() })
        .where(eq(featureGuides.id, node.id))
        .run();

      const after = getWorkspaceNodes(workspace);
      const path = pm.get(node.id) ?? feature_key;
      log(EV.guides.linked, { workspace, path, mode: m, count: nextIds.length });
      return ok({
        workspace,
        feature_key: path,
        id: node.id,
        mode: m,
        related_count: nextIds.length,
        related: resolveRelated(after, nextIds),
        unresolved_links: unresolved.length ? unresolved : undefined,
        note: tr`링크만 갱신했습니다 — 콘텐츠·anchor·author·freshness는 불변. 링크는 node id로 저장되어 대상 이동에도 유지됩니다.`,
      });
    },
  );
}
