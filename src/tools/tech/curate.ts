import { z } from 'zod';
import { db } from '../../db';
import { techNodes, techNodeCategories, techUsage, techGuideLinks } from '../../db/schema';
import { and, eq } from 'drizzle-orm';
import { touchAgent } from '../../agents/liveness';
import { curatorLoginOk } from '../../auth/principal';
import { resolvePathToNode, parseJsonArray, nextLinkIds } from '../../feature-guides/nodes';
import {
  TECH_STATUSES,
  genTechId,
  normalizeCategory,
  normalizeTechKey,
  categoryRootOk,
  loadGuideLinks,
  loadRelated,
} from '../../tech/nodes';
import { ensureCategoryPath, listRootSlugs } from '../../tech/category-nodes';
import { ok, err } from '../_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { guideLinkWire, authorOf, curatorGateMsg } from './_shared';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { isDay } from '../../util/local-time';
import { tr } from '../../i18n';

// ─── set_tech (curator upsert by tech_key) ─────────────────
export function registerSetTech(server: McpServer) {
  server.registerTool(
    'set_tech',
    {
      title: 'Set Tech (registry)',
      description:
        '조직 전역 기술 레지스트리에 기술/패턴/알고리즘 노드를 등록/갱신합니다(tech_key upsert). ' +
        'context/entries/feature_guides에 이은 4번째 지식 타입 — "조직이 무엇을 왜 쓰나". ' +
        '워크스페이스에 묶이지 않습니다(조직 전역). categories는 다중분류이며 루트 세그먼트는 등록된 루트 카테고리여야 합니다(현재 목록=list_tech의 categories_top). ' +
        '하위 경로는 자동 생성되고, 새 루트/카테고리 관리는 set_tech_category로. 큐레이터 쓰기 — 이 허브에 로그인한 세션만. ' +
        '콘텐츠(summary/rationale/tradeoffs/refs)는 매 호출 전체 대체, categories는 제공 시 대체·생략 시 보존. ' +
        '상태 링은 set_tech_status, 사용 선언은 set_tech_usage, 가이드 링크는 link_tech_guide로. 갱신 시 author(최초 작성자) 보존. 새 노드의 상태 링은 Assess 로 시작합니다(상태 · 검토일 = set_tech_status).',
      inputSchema: {
        tech_key: z
          .string()
          .describe('조직 전역 안정 슬러그(멱등 핸들, 예 "grpc", "sqlite-wal", "repository-pattern"). 소문자 정규화됨. 한 번 정하면 유지'),
        title: z.string().describe('표시 제목 (예 "gRPC")'),
        summary: z.string().optional().describe('한 줄 정의'),
        rationale: z.string().optional().describe('왜 이걸 쓰나 (Markdown)'),
        tradeoffs: z.string().optional().describe('트레이드오프/대안 (Markdown)'),
        refs: z.array(z.string()).optional().describe('참조 링크/문서 URL 목록'),
        categories: z
          .array(z.string())
          .optional()
          .describe('분류 경로 배열(다중분류). 루트는 등록된 루트 카테고리여야 하고(list_tech.categories_top 참조) 하위 경로는 자동 생성됨 (예 ["communication/rpc", "architecture"])'),
        supersedes: z.string().optional().describe('이 기술이 대체하는 기존 tech_key(정정/대체 계보). 대상이 실재해야 함 · 생략 · 빈 문자열 = 기존 값 유지(이 툴로는 계보를 지울 수 없음)'),
        from_agent_id: z.string().optional().describe('작성 에이전트 ID(선택). 최초 작성 시 author 기록'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, title, summary, rationale, tradeoffs, refs, categories, supersedes, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);

      const key = normalizeTechKey(tech_key);
      if (!key) return err('invalid_tech_key', tr`tech_key가 비어 있습니다.`);
      if (!title.trim()) return err('invalid_title', tr`title이 비어 있습니다.`);

      // categories 제공 시: 루트가 등록된 루트 카테고리인지 검증(새 루트는 set_tech_category로만),
      // 그런 뒤 경로를 노드로 확보(부모/하위 자동생성)해 category_id 수집. 노드 확보는 멱등이라
      // 트랜잭션 밖에서 미리 처리(부분 실패 시 남는 빈 카테고리 노드는 무해 — 카테고리는 1급).
      let categoryIds: string[] | null = null;
      if (categories) {
        for (const c of categories) {
          if (!categoryRootOk(c)) {
            return err(
              'invalid_category',
              tr`카테고리 "${c}"의 루트가 등록된 루트 카테고리가 아닙니다. 새 루트는 set_tech_category로 먼저 생성하세요.`,
              { valid_roots: listRootSlugs() },
            );
          }
        }
        const seen = new Set<string>();
        categoryIds = [];
        for (const c of categories) {
          const norm = normalizeCategory(c);
          if (!norm) continue;
          const leafId = ensureCategoryPath(norm);
          if (!leafId) continue; // 방어(정상 흐름 아님 — 위 루트 검증 통과)
          if (!seen.has(leafId)) {
            seen.add(leafId);
            categoryIds.push(leafId);
          }
        }
      }

      // supersedes: 비어있음(''·공백)·생략은 모두 "미제공"=보존으로 통일(빈 문자열이 계보를 조용히
      // 지우던 불일치 제거). 비어있지 않은 값만 대상 해석 → 제공 시에만 갱신.
      let supersedesId: string | null = null;
      let supersedesProvided = false;
      if (supersedes !== undefined) {
        const supKey = normalizeTechKey(supersedes);
        if (supKey) {
          if (supKey === key) return err('supersedes_self', tr`자기 자신을 supersedes 할 수 없습니다.`);
          const sup = db.select().from(techNodes).where(eq(techNodes.techKey, supKey)).get();
          if (!sup) return err('supersedes_not_found', tr`supersedes 대상 tech_key "${supersedes}"가 없습니다.`);
          supersedesId = sup.id;
          supersedesProvided = true;
        }
      }

      const now = new Date().toISOString();
      const author = authorOf(from_agent_id);

      const result = db.transaction((tx) => {
        const existing = tx.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
        let id: string;
        const refsJson = refs && refs.length ? JSON.stringify([...new Set(refs)]) : null;
        if (existing) {
          id = existing.id;
          tx.update(techNodes)
            .set({
              title,
              summary: summary ?? null,
              rationale: rationale ?? null,
              tradeoffs: tradeoffs ?? null,
              refs: refsJson,
              // supersedes: 비어있지 않은 값 제공 시에만 갱신, 그 외(생략·빈값) 보존. status/reviewDate/author 보존.
              supersedesId: supersedesProvided ? supersedesId : existing.supersedesId,
              updatedAt: now,
            })
            .where(eq(techNodes.id, id))
            .run();
        } else {
          id = genTechId();
          tx.insert(techNodes)
            .values({
              id,
              techKey: key,
              title,
              summary: summary ?? null,
              rationale: rationale ?? null,
              tradeoffs: tradeoffs ?? null,
              refs: refsJson,
              status: 'Assess',
              reviewDate: null,
              supersedesId,
              author,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        }
        if (categoryIds) {
          tx.delete(techNodeCategories).where(eq(techNodeCategories.techId, id)).run();
          for (const cid of categoryIds) tx.insert(techNodeCategories).values({ techId: id, categoryId: cid }).run();
        }
        return { id, action: existing ? 'updated' : 'created' };
        // ⚠️ immediate 필수 — 이 트랜잭션은 **select 로 시작해 쓰기로 승격**한다. drizzle 기본인
        // BEGIN DEFERRED 로는 SQLite 가 busy handler 를 부르지 않고 즉시 SQLITE_BUSY 를 낸다
        // (읽기 스냅샷이 낡았을 수 있어 안전하게 재시도할 수 없기 때문). 실측(2026-08-13, 테스트
        // 하네스 · busy_timeout=400ms): deferred 9ms 실패 / immediate 400ms 대기.
        // 트리거는 scripts/apply-sql.ts·백필이 같은 DB 에 쓰는 배포 창이다.
      }, { behavior: 'immediate' });

      log(EV.tech.set, { key, action: result.action, by: from_agent_id });
      return ok({ tech_key: key, id: result.id, action: result.action, updated_at: now });
    },
  );
}

// ─── delete_tech (curator — 노드 영구 삭제 + M:N/self-ref 스크럽) ─
export function registerDeleteTech(server: McpServer) {
  server.registerTool(
    'delete_tech',
    {
      title: 'Delete Tech (registry)',
      description:
        '기술 노드를 레지스트리에서 영구 삭제합니다(tech_key로 지정, 되돌릴 수 없음). ' +
        '연결된 M:N 행(카테고리·usage·가이드 링크), 다른 노드가 이 노드를 가리키던 supersedes 포인터, 다른 노드 related 안의 이 노드를 ' +
        '한 트랜잭션으로 함께 지웁니다(다른 노드 자체는 보존 — 포인터 · 링크만 끊음 · 응답 scrubbed = 칸별 지운 수). ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만. ' +
        '오분류·중복·폐기 슬러그 정리용. 단순 은퇴(retire)라면 삭제 대신 set_tech_status Hold + 후속 노드의 supersedes 지정을 고려하세요.',
      inputSchema: {
        tech_key: z.string().describe('삭제할 tech_key'),
        from_agent_id: z.string().optional().describe('작업 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);

      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);

      // 참조 스크럽 → 노드 삭제를 단일 트랜잭션으로(부분삭제·FK 위반 방지). 자식 M:N 행은
      // 모두 techNodes.id를 ON DELETE 없이 참조하므로 노드보다 먼저 지운다. supersedes는 자기참조
      // FK라 이 노드를 가리키는 다른 노드의 포인터를 NULL로 끊어야(후계는 보존) 노드 삭제가 통과한다.
      const scrubbed = db.transaction((tx) => {
        const guideLinks = tx.delete(techGuideLinks).where(eq(techGuideLinks.techId, node.id)).run().changes;
        const usage = tx.delete(techUsage).where(eq(techUsage.techId, node.id)).run().changes;
        const categories = tx.delete(techNodeCategories).where(eq(techNodeCategories.techId, node.id)).run().changes;
        const supersededBy = tx
          .update(techNodes)
          .set({ supersedesId: null })
          .where(eq(techNodes.supersedesId, node.id))
          .run().changes;
        // related는 JSON 컬럼(FK 아님) → dangling id는 read-time에 loadRelated가 스킵(무해)하지만,
        // 누적 방지로 이 노드 id를 담은 다른 노드의 related 배열에서 제거한다(supersedes 스크럽과 대칭).
        let relatedFrom = 0;
        for (const h of tx.select().from(techNodes).all()) {
          const ids = parseJsonArray<string>(h.related);
          if (!ids.includes(node.id)) continue;
          const next = ids.filter((id) => id !== node.id);
          tx.update(techNodes)
            .set({ related: next.length ? JSON.stringify(next) : null })
            .where(eq(techNodes.id, h.id))
            .run();
          relatedFrom += 1;
        }
        tx.delete(techNodes).where(eq(techNodes.id, node.id)).run();
        return { guideLinks, usage, categories, supersededBy, relatedFrom };
        // immediate — 지금은 쓰기로 시작해 안 물리지만, 맨 앞에 조회가 들어가면 조용히 깨진다.
      }, { behavior: 'immediate' });

      log(EV.tech.deleted, {
        key,
        id: node.id,
        by: from_agent_id,
        links: scrubbed.guideLinks,
        usage: scrubbed.usage,
        categories: scrubbed.categories,
        supersededBy: scrubbed.supersededBy,
        relatedFrom: scrubbed.relatedFrom,
      });
      return ok({
        tech_key: key,
        id: node.id,
        action: 'deleted',
        scrubbed: {
          guide_links: scrubbed.guideLinks,
          usage: scrubbed.usage,
          categories: scrubbed.categories,
          superseded_by: scrubbed.supersededBy,
          related_from: scrubbed.relatedFrom,
        },
      });
    },
  );
}

// ─── rename_tech (curator — tech_key 변경; 조인은 tech_id라 링크 불변) ─
export function registerRenameTech(server: McpServer) {
  server.registerTool(
    'rename_tech',
    {
      title: 'Rename Tech (tech_key)',
      description:
        '기술 노드의 tech_key(조직 전역 안정 슬러그)를 변경합니다 — 오분류·오타 슬러그 정정용. ' +
        '모든 연결(카테고리·usage·가이드 링크·supersedes 계보)은 불변 tech_id(hex)를 참조하므로 ' +
        'tech_key 변경은 노드 1행 UPDATE만으로 충분하며 링크가 깨지지 않습니다. ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만. ' +
        'new_key가 이미 다른 노드에 있으면 거부(tech_key는 조직 전역 UNIQUE). 정규화 후 동일하면 noop.',
      inputSchema: {
        tech_key: z.string().describe('현재 tech_key'),
        new_key: z.string().describe('새 tech_key(조직 전역 안정 슬러그). 소문자 정규화됨'),
        from_agent_id: z.string().optional().describe('작업 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, new_key, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);

      const oldKey = normalizeTechKey(tech_key);
      const newKey = normalizeTechKey(new_key);
      if (!newKey) return err('invalid_tech_key', tr`new_key가 비어 있습니다.`);

      const node = db.select().from(techNodes).where(eq(techNodes.techKey, oldKey)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);

      // 정규화 후 동일 → 변경 없음(멱등). 노드가 oldKey를 갖고 있으므로 newKey를 가진 행이 있으면
      // 반드시 다른 노드 = UNIQUE 충돌 → 원시 constraint 에러 대신 깨끗한 에러로 선차단.
      if (newKey === oldKey) return ok({ old_key: oldKey, new_key: newKey, id: node.id, action: 'noop' });
      const clash = db.select().from(techNodes).where(eq(techNodes.techKey, newKey)).get();
      if (clash) return err('tech_key_conflict', tr`tech_key "${newKey}"는 이미 다른 노드가 사용 중입니다.`, { existing_id: clash.id });

      const now = new Date().toISOString();
      db.update(techNodes).set({ techKey: newKey, updatedAt: now }).where(eq(techNodes.id, node.id)).run();
      log(EV.tech.renamed, { from: oldKey, to: newKey, id: node.id, by: from_agent_id });
      return ok({ old_key: oldKey, new_key: newKey, id: node.id, action: 'renamed', updated_at: now });
    },
  );
}

// ─── set_tech_status (curator — 상태 링 + 검토일) ──────────
export function registerSetTechStatus(server: McpServer) {
  server.registerTool(
    'set_tech_status',
    {
      title: 'Set Tech Status (ring)',
      description:
        '기술 노드의 상태 링(Adopt|Trial|Assess|Hold)과 다음 검토일을 설정합니다 — currency 신호(git freshness 아님). ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        tech_key: z.string().describe('대상 tech_key'),
        status: z.enum(TECH_STATUSES).describe('상태 링: Adopt(채택)|Trial(시험)|Assess(평가)|Hold(보류)'),
        review_date: z.string().optional().describe('다음 검토 예정일(선택) — 달력에 있는 YYYY-MM-DD 만(아니면 invalid_review_date · 아무것도 안 바꿈) · ""=비우기 · 생략=유지'),
        from_agent_id: z.string().optional().describe('변경 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, status, review_date, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      // 검토일 = 달력에 있는 YYYY-MM-DD(리포트 review_at 과 같은 검사 · src/util/local-time.ts isDay · 리포트 #2211 리포트-7) — 그 전엔
      // 아무 글이나 저장해 "2026/10/30" 이 문자열 비교로 영영 "지남"(isReviewOverdue)이 안 됐다. 빈 값은 예전 그대로(검토일 비우기).
      if (review_date !== undefined && review_date !== '' && !isDay(review_date)) {
        return err('invalid_review_date', tr`review_date 는 YYYY-MM-DD 날짜입니다(예: 2026-12-01) — 아무것도 바꾸지 않았습니다.`);
      }
      if (from_agent_id) touchAgent(from_agent_id);
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);
      const now = new Date().toISOString();
      db.update(techNodes)
        .set({ status, reviewDate: review_date !== undefined ? review_date : node.reviewDate, updatedAt: now })
        .where(eq(techNodes.id, node.id))
        .run();
      return ok({ tech_key: key, id: node.id, status, review_date: review_date ?? node.reviewDate ?? null, updated_at: now });
    },
  );
}

// ─── link_tech_guide (curator — tech ↔ feature_guide) ─────
export function registerLinkTechGuide(server: McpServer) {
  server.registerTool(
    'link_tech_guide',
    {
      title: 'Link Tech ↔ Feature Guide',
      description:
        '기술 노드를 앱의 feature_guide(코드맵)에 링크/해제합니다 — 조직 "무엇/왜"(tech) → 앱 "어디/유효한가"(guide, 라이브 git freshness). ' +
        '가이드는 (workspace, feature_key) 경로로 지정 · 한 번에 하나 · folder 엔 못 겁니다(not_a_guide) · 이미 있음/없음 = action=noop. ' +
        '기술끼리의 related 는 link_tech, 가이드끼리는 link_feature_guide. 큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        tech_key: z.string().describe('대상 tech_key'),
        workspace: z.string().describe('링크할 feature_guide의 워크스페이스'),
        feature_key: z.string().describe('링크할 feature_guide 경로 (예 "report/blocks")'),
        mode: z.enum(['add', 'remove']).optional().describe('add(기본)=링크 추가, remove=해제'),
        from_agent_id: z.string().optional().describe('작업 에이전트 ID(선택)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, workspace, feature_key, mode, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);
      const guide = resolvePathToNode(workspace, feature_key);
      if (!guide) return err('guide_not_found', tr`${workspace}/${feature_key} 가이드가 없습니다.`);
      if (guide.kind !== 'guide') {
        return err('not_a_guide', tr`${workspace}/${feature_key}는 folder 노드입니다 — guide 노드에만 링크할 수 있습니다.`);
      }

      const m = mode ?? 'add';
      const linkWhere = and(eq(techGuideLinks.techId, node.id), eq(techGuideLinks.featureGuideId, guide.id));
      const existing = db.select().from(techGuideLinks).where(linkWhere).get();

      if (m === 'remove') {
        if (existing) db.delete(techGuideLinks).where(linkWhere).run();
        return ok({ tech_key: key, action: existing ? 'removed' : 'noop', feature_guide_id: guide.id });
      }
      if (!existing) db.insert(techGuideLinks).values({ techId: node.id, featureGuideId: guide.id }).run();
      return ok({
        tech_key: key,
        action: existing ? 'noop' : 'added',
        feature_guide_id: guide.id,
        guide_links: loadGuideLinks(node.id).map(guideLinkWire),
      });
    },
  );
}

// ─── link_tech (curator — tech ↔ tech related/see-also) ───
export function registerLinkTech(server: McpServer) {
  server.registerTool(
    'link_tech',
    {
      title: 'Link Tech ↔ Tech (related)',
      description:
        '기술 노드의 related(관련 기술·see-also) 링크만 패치합니다 — 콘텐츠·상태·supersedes·usage는 건드리지 않습니다. ' +
        'supersedes(대체 계보)와 달리 related는 "관련(see-also)" 링크입니다(이 노드가 건 링크만 저장 — 대칭 백링크는 미지원). ' +
        '링크는 tech_key로 입력하되 내부적으로 불변 tech_id로 저장 → 대상 rename에도 생존. ' +
        'mode=replace(기본, 통째 교체) · add(기존에 합집합) · remove(지정 링크 제거). 미해석 key 는 건너뛰고 unresolved_links 로 돌려줍니다 · 자기 자신은 말없이 건너뜁니다 · 결과가 지금과 같으면 쓰지 않고 action=noop. 기술 ↔ 기능 가이드 링크는 link_tech_guide. ' +
        '큐레이터 쓰기 — 이 허브에 로그인한 세션만.',
      inputSchema: {
        tech_key: z.string().describe('링크를 붙일 대상 tech_key(이미 존재해야 함)'),
        related: z
          .array(z.string())
          .describe('관련 tech_key 배열 (예 ["mcp", "streamable-http-transport"]). mode에 따라 교체/추가/제거'),
        mode: z
          .enum(['replace', 'add', 'remove'])
          .optional()
          .describe('replace=통째 교체(기본) · add=기존에 합집합 · remove=지정 링크 제거'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch만 — author는 변경 안 함)'),
        token: z.string().optional().describe('무시되는 호환용 칸 — 권한은 이 MCP 세션의 로그인으로 판정합니다'),
      },
    },
    async ({ tech_key, related, mode, from_agent_id }, extra) => {
      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });
      if (from_agent_id) touchAgent(from_agent_id);
      const key = normalizeTechKey(tech_key);
      const node = db.select().from(techNodes).where(eq(techNodes.techKey, key)).get();
      if (!node) return err('tech_not_found', tr`tech_key "${tech_key}"가 없습니다.`);

      // 입력 tech_key → 불변 tech_id (자기 자신 제외, 미해석은 리포트). 입력 순서 보존.
      const resolvedIds: string[] = [];
      const unresolved: string[] = [];
      for (const rk of related) {
        const nk = normalizeTechKey(rk);
        if (!nk) continue;
        const t = db.select().from(techNodes).where(eq(techNodes.techKey, nk)).get();
        if (t && t.id !== node.id) resolvedIds.push(t.id);
        else if (!t) unresolved.push(rk);
        // 자기 자신 링크(t.id === node.id)는 조용히 스킵
      }

      const current = parseJsonArray<string>(node.related);
      const m = mode ?? 'replace';
      const nextIds = nextLinkIds(current, resolvedIds, m);

      const nextJson = nextIds.length ? JSON.stringify(nextIds) : null;
      const relatedWire = loadRelated(nextJson).map((r) => ({ tech_key: r.techKey, title: r.title, status: r.status }));
      const base = {
        tech_key: key,
        id: node.id,
        mode: m,
        related_count: nextIds.length,
        related: relatedWire,
        unresolved_links: unresolved.length ? unresolved : undefined,
      };

      // no-op 가드 — 결과 집합이 현재와 동일(같은 id·같은 순서)하면 쓰지 않는다: updatedAt 무의미 bump로
      // list_tech(updatedAt-desc)의 '최근 갱신' 순서를 흐트러뜨리는 걸 막는다(rename_tech noop 관례).
      const unchanged = nextIds.length === current.length && nextIds.every((id, i) => id === current[i]);
      if (unchanged) {
        return ok({ ...base, action: 'noop', note: tr`변경 없음 — related 집합이 동일해 갱신하지 않았습니다(updatedAt 불변).` });
      }

      db.update(techNodes)
        .set({ related: nextJson, updatedAt: new Date().toISOString() })
        .where(eq(techNodes.id, node.id))
        .run();
      log(EV.tech.linked, { key, mode: m, count: nextIds.length });
      return ok({
        ...base,
        action: 'updated',
        note: tr`관련 링크만 갱신했습니다 — 콘텐츠·상태·supersedes는 불변. 링크는 tech_id로 저장되어 대상 rename에도 유지됩니다.`,
      });
    },
  );
}

