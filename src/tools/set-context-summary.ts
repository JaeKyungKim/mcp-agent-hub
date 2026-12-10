import { z } from 'zod';
import { db } from '../db';
import { workspaces, sharedContext } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { nextRowTime } from '../context/summary-axis';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

// ─── set_context_summary ──────────────────────────────────
// **한 축만 패치한다** — `summary` 만 바꾸고 `value` 는 손대지 않는다.
//
// ■ 왜 필요한가
// `summary` 는 값 안이 아니라 **별도 컬럼**인데(schema.ts), 저장만 분리돼 있고 쓰기 경로가
// 안 분리돼 있었다: `set_context` 는 `value` 가 필수 인자라 요약 한 줄을 고치려고 값 전체를
// 다시 보내야 했다. 라이브 전량 실측(2026-09-07) — value 722,239자 / summary 19,674자 =
// **37배**. 단일 최악은 86,947자 값에 달린 요약 한 줄이다.
//
// ■ 왜 set_context 에 value 를 선택 인자로 두지 않았나
// 이 저장소는 **같은 문제 모양에 다섯 번 같은 답**을 했다 — set_feature_guide_anchor ·
// verify_feature_guide · link_feature_guide · link_tech · set_feature_guide_repo_branch.
// 전부 "전체대체 툴이 안 바꿀 내용까지 재공급하게 만든다"에 대한 **단일 축 패치 툴**이다.
// 게다가 value 를 optional 로 두면 value 가 실수로 비어 온 호출이 에러 대신 "요약만 갱신"으로
// **조용히 성공**한다 — 그게 2026-08-04 롤백의 시작이었던 조용한 부분 수정과 같은 모양이다.
//
// ■ 설계 결정 4건 (전부 실측으로 좁혔다 — 리포트 #483 §07)
//  ① **스냅샷을 남기지 않는다.** 값을 안 건드리므로 파괴적 쓰기가 아니다. 남기면 키당 상한 5를
//     잠식해 *정작 값 사고 직전 스냅샷*을 밀어낸다 — 실측으로 스냅샷 보유 42키 중 **23키가 이미
//     상한**이라 즉시 현실이 된다(리포트 #268 §06 결정 ③ 에 기록돼 있던 논점).
//  ② **`updated_at` 은 올린다.** 이 값을 재recency 토큰으로 **계산에 쓰는 곳이 없다**
//     (`patch_context` 는 `expected_count` 만 쓰고 `expected_updated_at` 은 안 쓴다 — 확인함).
//     안 올리면 목록·UI 가 변경을 전혀 못 본다. 어느 축이 바뀌었는지는 `summary_updated_at` 이 답한다.
//  ③ **SSE `context_updated` 를 쏘지 않는다.** 페이로드가 `{key, owner_id, workspace_id}` 뿐이라
//     무엇이 바뀌었는지 구분이 없다 — 그대로 쏘면 구독자가 **값이 바뀐 줄 안다**. UI 는 5초 폴링이라
//     어차피 반영된다. 축 구분을 페이로드에 넣게 되면 그때 쏜다.
//  ④ **게이트 없음.** `set_context`·`delete_context` 와 대칭이다(upsert 가 이미 값을 통째로
//     덮어쓸 수 있으므로 요약 한 줄이 더 큰 권한이 아니다).
//
// ■ 검색 색인
// 건드리지 않는다 — `indexContextKey(workspace, key, value)` 는 **value 만** 색인한다(확인함).
//
// ⚠️ 트랜잭션을 쓰지 않는다. 존재 확인(읽기) → UPDATE(쓰기)를 한 트랜잭션에 묶으면 그건
//    **읽기로 시작해 쓰기로 승격하는** 모양이라 deferred 에서 즉시 BUSY 가 되는 바로 그 자리다.
//    여기는 쓰기가 단일 UPDATE 한 문장이고 그 자체가 원자적이라 묶을 이유가 없다. 두 문장 사이에
//    남이 키를 지우면 `changes === 0` 으로 정직하게 not_found 가 된다.
export function registerSetContextSummary(server: McpServer) {
  server.registerTool(
    'set_context_summary',
    {
      title: 'Set Context Summary',
      description:
        '컨텍스트의 **요약(summary)만** 갱신합니다 — value 는 건드리지 않습니다. ' +
        'value 를 다시 보내지 않고 summary 만 바꿉니다(스냅샷을 남기지 않습니다 · 같으면 action:"unchanged"). ' +
        '요약은 list_context·get_context·대시보드 Explorer 의 Context 목록에 그대로 표시되므로, 값을 여러 번 patch_context 로 고친 뒤 요약이 낡았을 때 여기서 바로잡으세요. ' +
        '빈 문자열을 주면 요약을 제거합니다. 키가 없으면 거부합니다(요약만 따로 만들 수는 없습니다 — 먼저 set_context).',
      inputSchema: {
        key: z.string().describe('컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
        summary: z.string().describe('새 요약 (1-2줄 권장). 빈 문자열이면 요약을 제거합니다'),
        owner_id: z.string().optional().describe('수행 에이전트 ID (liveness 갱신용, 소유자는 바뀌지 않습니다)'),
      },
    },
    async ({ key, workspace, summary, owner_id }) => {
      if (owner_id) touchAgent(owner_id);

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      const existing = db
        .select()
        .from(sharedContext)
        .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
        .get();
      if (!existing) {
        return err(
          'context_not_found',
          tr`${workspace}에 키 "${key}"가 없습니다. 요약만 따로 만들 수는 없습니다 — set_context로 값을 먼저 만드세요.`,
        );
      }

      const next = summary.trim() === '' ? null : summary;
      if (next === (existing.summary ?? null)) {
        // 무변경 쓰기는 하지 않는다 — updated_at 만 올려 "뭔가 바뀐 것처럼" 보이게 만드는 것이
        // 이 툴이 고치려는 문제(낡음 신호의 오염)와 같은 종류다.
        return ok({
          key,
          workspace,
          action: 'unchanged',
          summary: next,
          note: tr`요약이 이미 같아 아무것도 쓰지 않았습니다.`,
        });
      }

      const now = new Date().toISOString();
      // The time rises even within one ms (summary-axis.ts); the summary changes, so both axes get it (the summary is current)
      const at = nextRowTime(existing.updatedAt, existing.summaryUpdatedAt, now);
      // ownerId 는 **넘기지 않는다** — 소유자는 값의 저자이고 요약 정정은 재저작이 아니다
      // (patch_context 가 summary·owner_id 를 보존하는 것과 같은 취지).
      const changed = db
        .update(sharedContext)
        .set({ summary: next, summaryUpdatedAt: at, updatedAt: at })
        .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
        .run().changes;

      if (changed === 0) {
        return err('context_not_found', tr`${workspace}의 키 "${key}"가 쓰는 사이에 사라졌습니다.`);
      }

      return ok({
        key,
        workspace,
        action: 'updated',
        summary: next,
        previous_summary: existing.summary ?? null,
        updated_at: at,
        note: tr`값(value)은 바뀌지 않았습니다. 값을 고치려면 set_context(전체 대체) 또는 patch_context(전체 치환)를 쓰세요.`,
      });
    },
  );
}
