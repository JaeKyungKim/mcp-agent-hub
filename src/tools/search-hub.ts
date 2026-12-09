import { z } from 'zod';
import { touchAgent } from '../agents/liveness';
import { clampLimit } from '../util/limit';
import { searchHub, SearchQueryError, NOT_INDEXED } from '../search/store';
import { ok, err } from './_response';
import { tr } from '../i18n';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// 허브 문서 검색 — "어딘가에 있는 줄 아는데 갈 방법이 없다"를 푸는 툴.
//
// 이 툴이 지키는 경계 하나: **검색은 어디에 있나만 답하고, 얼마인가는 정본에서 읽는다.**
// 스니펫에 길이 상한을 두는 이유가 그것이다 — 검색이 값을 통째로 돌려주기 시작하면
// 그 값이 새 진실 후보가 되어 정본과 갈라진다(리포트 #273 §02에서 이어받은 규칙).

/** workspace 없이 불러 적중이 있을 때의 글(11-14 후속 ⑤ · 0건이면 0건 글이 같은 말을 한다) — 응답 글도 NFKC 로 안 바뀌는 글자만 · 부를 때마다(HUB_LANG) */
export const noWorkspaceNote = (): string =>
  tr`메시지는 찾지 않았습니다(workspace 없이 부름) — workspace 를 주면 그 워크스페이스 메시지(그곳이 주고받은 DM 포함)도 찾습니다.`;

export function registerSearchHub(server: McpServer) {
  server.registerTool(
    'search_hub',
    {
      title: 'Search Hub',
      description:
        '허브에 쌓인 문서를 **본문으로** 찾습니다 — "제목은 기억 안 나는데 그런 내용이 어딘가 있었다"를 위한 도구입니다. ' +
        '색인 범위는 **공유 컨텍스트(shared_context) + 리포트 + 메시지(DM 포함) + 엔트리(인계 · 보고)**이고, 응답의 not_indexed가 안 찾은 곳을 항상 알려줍니다(0건일 때 "없다"와 "안 찾았다"를 구분하기 위해). ' +
        '⚠️ **메시지는 workspace 를 준 그 워크스페이스 것만**(그 워크스페이스 메시지 + 그곳이 주고받은 DM · 허브 알림 제외) 찾습니다 — scope="all" 이어도 남의 워크스페이스 메시지는 안 나오고 수도 세지 않습니다 · workspace 없이 부르면 메시지는 찾지 않습니다(searched 에 없음). ' +
        '리포트는 같은 name의 **최신본만** 색인합니다(list_reports와 같은 주소 규칙). ' +
        '**낱말 하나만 넣으면 접두까지 자동으로 넓혀 찾습니다**(`freshness` → `freshness` 또는 `freshness가`) — ' +
        '한국어 조사가 붙은 형태(`snapshot을`·`코드-only로`)가 한 낱말로 취급되기 때문입니다. ' +
        '연산자·따옴표·별표를 쓰면 그 질의를 그대로 존중합니다: `"drizzle/0021"`(기호 든 식별자), `핸드오프 OR handoff`, `값 AND 계약`. ' +
        '구절(따옴표)은 접두 확장을 하지 않아 마지막 낱말이 본문의 어형(조사 · 어미까지)과 같아야 맞습니다. ' +
        '실제로 돌린 질의가 입력과 다르면 query_used로 알려줍니다. ' +
        '각 적중의 open 칸에 **그대로 복사해 쓸 다음 호출**이 있습니다(컨텍스트는 get_context(paths=[...]), 리포트는 get_report(id=...), 메시지는 get_message(msg_id, workspace), 엔트리는 get_entry(entry_id, workspace)). ' +
        '스니펫은 300자까지의 위치 표시일 뿐 값이 아닙니다 — 정본은 open 의 호출이 엽니다.',
      inputSchema: {
        query: z.string().describe('검색어 (FTS5 문법: 접두 `단어*`, 구절 `"a b"`, `AND`/`OR`/`NOT`)'),
        workspace: z
          .string()
          .optional()
          // 11-16 소유자 리뷰 → #2211 L — 옛 글은 "빼면 넓다"로 읽혔다(빼면 메시지를 안 찾는다 · 가장 넓은 것은 workspace + scope="all") · store.ts searchHub 와 대조
          .describe('워크스페이스 ID — 메시지(그곳이 주고받은 DM 포함)는 이 워크스페이스 것만 찾고, 없으면 메시지는 찾지 않습니다 · 주면(scope 기본) 컨텍스트 · 리포트 · 엔트리도 그 안에서만 찾고 다른 워크스페이스는 적중 "수"만 알려줍니다(격리 유지)'),
        scope: z
          .enum(['workspace', 'all'])
          .optional()
          .describe("'all'이면 컨텍스트 · 리포트 · 엔트리를 전 워크스페이스에서 찾습니다(메시지는 workspace 를 준 그곳 것만 — 둘을 함께 주면 가장 넓다) · 기본: workspace 를 주면 그 워크스페이스, 안 주면 all"),
        limit: z.number().optional().describe('돌려줄 적중 수 (기본 10, 최대 50)'),
        from_agent_id: z.string().optional().describe('호출 에이전트 ID(선택, liveness 갱신용)'),
      },
    },
    async ({ query, workspace, scope, limit, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);

      try {
        const res = searchHub(query, {
          workspace,
          scope,
          limit: clampLimit(limit, 10, 50),
        });

        // 0건일 때 무엇을 안 찾았는지 **말로** 붙인다. not_indexed 필드만으로는
        // 읽는 쪽이 "없다"로 결론내기 쉽다 — 부재를 조용히 결과로 바꾸지 않는 것이 이 저장소의 계약이다.
        const elsewhere = (res.other_workspaces ?? []).reduce((a, w) => a + w.hits, 0);
        // 11-14 작은 고침 후속 ⑤ — workspace 없이 부르면 메시지는 안 찾는다(격리 · store.ts) → 적중이 있어도 칸(not_searched · searched 바로 뒤)과
        //   글(note)로 밝힌다. 다국어 비교 실험(리포트 #2374)에서 haiku 가 두 언어 모두 workspace 없이 불러 메시지를 놓쳤다(첫 호출 절반) —
        //   searched 에서 빠진 것만으로는 못 알아챘다. 어느 갈래를 안 찾았나 = store 가 정한 searched 에서(한 곳). workspace 를 주면 칸 · 글 없음(예전과 같다).
        //   툴 설명 · 인자는 그대로 — 배포 때 도구 바뀜 알림(hub:tools) 0.
        const notSearched = res.searched.includes('messages') ? [] : ['messages'];
        const note =
          res.total === 0
            ? tr`이 색인(${res.searched.join(' + ')})에는 없습니다. 안 찾은 곳: ${NOT_INDEXED.join(', ')}` +
              (workspace ? '' : tr` · 메시지(workspace 를 주면 그 워크스페이스 메시지도 찾습니다)`) +
              (elsewhere ? tr` — 다만 다른 워크스페이스에 적중이 있습니다(other_workspaces).` : '') +
              tr` 없다고 단정하기 전에 scope="all"로 넓히거나 접두 검색(\`단어*\`)을 써 보세요.`
            : elsewhere
              ? tr`다른 워크스페이스에 ${elsewhere}건 더 있습니다 — 필요하면 scope="all"로 다시 부르세요.`
              : notSearched.length
                ? noWorkspaceNote()
                : undefined;

        const { hits, total, searched, ...rest } = res;
        return ok({ query, hits, total, searched, ...(notSearched.length ? { not_searched: notSearched } : {}), ...rest, ...(note ? { note } : {}) });
      } catch (e) {
        if (e instanceof SearchQueryError) {
          return err(
            'search_query_invalid',
            tr`${e.message}\n한국어 낱말은 그대로, 기호가 든 식별자는 큰따옴표로 감싸세요(예: "drizzle/0021").`,
          );
        }
        // 색인 테이블이 아직 없는 경우(마이그레이션 미적용)를 사실대로 알린다 — 0건으로 위장하지 않는다.
        const msg = (e as Error).message ?? String(e);
        if (/no such table|no such module/i.test(msg)) {
          return err(
            'search_index_missing',
            tr`검색 색인이 아직 없습니다(drizzle/0021 미적용). ` +
              tr`0건이 아니라 **검색이 불가능한 상태**입니다 — scripts/backfill-search-index.ts로 색인을 세우세요.`,
          );
        }
        throw e;
      }
    },
  );
}
