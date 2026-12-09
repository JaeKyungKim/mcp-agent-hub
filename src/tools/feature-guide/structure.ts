import { z } from 'zod';
import { db } from '../../db';
import { featureGuides, techGuideLinks } from '../../db/schema';
import { eq, inArray } from 'drizzle-orm';
import { touchAgent } from '../../agents/liveness';
import {
  slugSegments,
  getWorkspaceNodes,
  findChild,
  resolvePathToNode,
  ensureAncestors,
  buildPathMap,
  subtreeIds,
  wouldCycle,
  parseJsonArray,
} from '../../feature-guides/nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { provenance } from './_shared';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

/** move_feature_guide 의 거절 — 트랜잭션을 되돌리려고 던진다(그 안에서 만든 부모 폴더까지 함께 되돌아간다 · 리포트 #2211 리포트-2) */
class MoveRefusal extends Error {
  constructor(readonly reply: ReturnType<typeof err>) {
    super('move refused');
  }
}

// ─── move_feature_guide (reparent / rename — id·링크 불변) ──
export function registerMoveFeatureGuide(server: McpServer) {
  server.registerTool(
    'move_feature_guide',
    {
      title: 'Move Feature Guide',
      description:
        '가이드/폴더 노드를 이동(다른 부모 아래로) 또는 이름변경합니다. 위키모델의 핵심 — id와 related 링크는 불변이고 ' +
        '경로만 새로 파생됩니다(대상을 가리키던 다른 가이드의 링크가 안 깨짐). new_parent="report" → report 아래로 이동, ' +
        'new_slug="grid" → 이름변경. 둘 다 주면 이동+이름변경. new_parent를 빈 문자열("")로 주면 최상위로. ' +
        '사이클(자기 자손 아래로 이동)·형제 이름충돌은 거부됩니다. new_parent · new_slug 를 둘 다 생략하면 move_target_required 로 거부됩니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('이동/이름변경할 현재 경로 (예: "report/blocks")'),
        new_parent: z.string().optional().describe('새 부모 경로(없으면 위치 유지). ""(빈 문자열)=최상위. 없는 경로면 folder로 자동생성'),
        new_slug: z.string().optional().describe('새 이름 세그먼트(없으면 이름 유지). "/" 포함 불가'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch/provenance)'),
      },
    },
    async ({ workspace, feature_key, new_parent, new_slug, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);
      if (new_parent === undefined && new_slug === undefined) {
        return err('move_target_required', tr`new_parent 또는 new_slug 중 하나는 지정해야 합니다.`);
      }
      if (new_slug !== undefined && (new_slug.includes('/') || slugSegments(new_slug).length !== 1)) {
        return err('invalid_slug', tr`new_slug는 "/" 없는 단일 세그먼트여야 합니다. 경로 이동은 new_parent를 쓰세요.`);
      }

      // 찾기 · 부모 폴더 만들기 · 사이클 · 형제 충돌 검사 · 옮기기를 **한 immediate 트랜잭션**에서(리포트 #2211 리포트-2 · 11-14) — 그 전엔
      // 폴더를 먼저 만들고(ensureAncestors) 검사가 뒤에 와서, 사이클로 거절돼도 만든 폴더가 남았다(재현 노드 1 → 3). 거절은 던져서
      // 되돌린다(MoveRefusal — 만든 폴더까지 함께 사라진다).
      let moved: { id: string; oldPath: string; newPath: string };
      try {
        moved = db.transaction(
          () => {
            const node = resolvePathToNode(workspace, feature_key);
            if (!node) throw new MoveRefusal(err('guide_not_found', tr`feature guide를 찾을 수 없습니다 (workspace=${workspace}, feature_key=${feature_key}).`));

            const { project, authorId } = provenance(from_agent_id);

            // 새 부모 결정: new_parent 미지정=현 부모 유지. ""=루트. 그 외=경로 해석(없으면 folder 생성).
            let newParentId: string | null = node.parentId;
            if (new_parent !== undefined) {
              const parentSegs = slugSegments(new_parent);
              newParentId = parentSegs.length ? ensureAncestors(workspace, parentSegs, project, authorId) : null;
            }
            const newSlug = new_slug ?? node.slug;

            // 사이클 방어 — 자기 자신/자손 아래로 이동 금지.
            const rows = getWorkspaceNodes(workspace);
            if (wouldCycle(rows, node.id, newParentId)) {
              throw new MoveRefusal(err('move_cycle', tr`이동할 수 없습니다 — 노드를 자기 자신 또는 그 자손 아래로 옮길 수 없습니다(사이클).`));
            }
            // 형제 이름충돌 방어(자기 자신 제외).
            const collision = findChild(workspace, newParentId, newSlug);
            if (collision && collision.id !== node.id) {
              throw new MoveRefusal(
                err('sibling_conflict', tr`이동 위치에 이미 "${newSlug}" 형제가 있습니다(충돌). 다른 이름(new_slug)을 쓰거나 대상을 먼저 정리하세요.`),
              );
            }

            const oldPath = buildPathMap(rows).get(node.id) ?? feature_key;
            db.update(featureGuides)
              .set({ parentId: newParentId, slug: newSlug, updatedAt: new Date().toISOString() })
              .where(eq(featureGuides.id, node.id))
              .run();

            const after = getWorkspaceNodes(workspace);
            return { id: node.id, oldPath, newPath: buildPathMap(after).get(node.id) ?? newSlug };
          },
          { behavior: 'immediate' },
        );
      } catch (e) {
        if (e instanceof MoveRefusal) return e.reply;
        throw e;
      }

      log(EV.guides.moved, { workspace, from: moved.oldPath, to: moved.newPath });
      return ok({
        workspace,
        id: moved.id,
        moved: true,
        from: moved.oldPath,
        to: moved.newPath,
        note: tr`id와 related 링크는 불변입니다. 이 노드를 가리키던 다른 가이드의 링크는 자동으로 새 경로로 렌더됩니다.`,
      });
    },
  );
}


// ─── delete_feature_guide (Block by default; cascade 명시 시 서브트리) ──
export function registerDeleteFeatureGuide(server: McpServer) {
  server.registerTool(
    'delete_feature_guide',
    {
      title: 'Delete Feature Guide',
      description:
        '가이드/폴더 노드를 영구 삭제합니다(되돌릴 수 없음). 안전 기본값 = Block: 자식이 있으면 delete_blocked 로 거부합니다(실수로 서브트리 통삭제 방지). ' +
        '서브트리째 지우려면 cascade:true. 지운 노드를 가리키던 다른 가이드의 related 링크와 기술 레지스트리의 가이드 링크(link_tech_guide)도 함께 지웁니다. ' +
        '응답 deleted_paths.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        feature_key: z.string().describe('삭제할 경로 (예: "report/blocks")'),
        cascade: z.boolean().optional().describe('true면 자식까지 서브트리 전체 삭제. 기본(false/생략)은 자식 있으면 거부'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch)'),
      },
    },
    async ({ workspace, feature_key, cascade, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);
      const node = resolvePathToNode(workspace, feature_key);
      if (!node) return err('guide_not_found', tr`feature guide를 찾을 수 없습니다 (workspace=${workspace}, feature_key=${feature_key}).`);

      const rows = getWorkspaceNodes(workspace);
      const directChildren = rows.filter((r) => r.parentId === node.id);
      if (directChildren.length > 0 && !cascade) {
        const pm = buildPathMap(rows);
        return err(
          'delete_blocked',
          tr`자식 ${directChildren.length}개가 있어 삭제를 거부합니다(Block). 서브트리째 지우려면 cascade:true를 지정하세요.`,
          {
            blocked: true,
            child_count: directChildren.length,
            children: directChildren.map((c) => pm.get(c.id) ?? c.slug).sort(),
          },
        );
      }

      const idsToDelete = cascade ? subtreeIds(rows, node.id) : [node.id];
      const delSet = new Set(idsToDelete);
      const pm = buildPathMap(rows);
      // 자손부터(자식→부모 순) 삭제해 self-FK 위반 회피.
      const ordered = [...idsToDelete].sort((a, b) => (pm.get(b) ?? '').length - (pm.get(a) ?? '').length);

      // 스크럽 + 삭제를 단일 트랜잭션으로 — 중간 실패 시 부분삭제(고아 상태) 방지.
      db.transaction((tx) => {
        // related 스크럽 — 삭제 대상 id를 가리키는 남은 노드의 링크에서 제거.
        for (const r of rows) {
          if (delSet.has(r.id)) continue;
          const links = parseJsonArray<string>(r.related);
          if (!links.length) continue;
          const kept = links.filter((id) => !delSet.has(id));
          if (kept.length !== links.length) {
            tx.update(featureGuides)
              .set({ related: kept.length ? JSON.stringify(kept) : null })
              .where(eq(featureGuides.id, r.id))
              .run();
          }
        }
        // tech_guide_links 스크럽 — 삭제 대상 가이드를 참조하는 tech 링크를 먼저 끊는다. 이걸 안 하면
        // FK(ON DELETE no action, foreign_keys=ON)가 가이드 삭제를 막아 삭제 자체가 실패한다.
        if (idsToDelete.length) {
          tx.delete(techGuideLinks).where(inArray(techGuideLinks.featureGuideId, idsToDelete)).run();
        }
        for (const id of ordered) {
          tx.delete(featureGuides).where(eq(featureGuides.id, id)).run();
        }
        // immediate — 지금은 쓰기로 시작해 안 물리지만, 맨 앞에 조회가 들어가면 조용히 깨진다.
      }, { behavior: 'immediate' });
      log(EV.guides.deleted, {
        workspace,
        key: feature_key,
        count: idsToDelete.length,
        cascade: !!cascade,
      });
      return ok({
        workspace,
        deleted: true,
        feature_key,
        cascade: !!cascade,
        deleted_count: idsToDelete.length,
        deleted_paths: idsToDelete.map((id) => pm.get(id) ?? id).sort(),
      });
    },
  );
}

