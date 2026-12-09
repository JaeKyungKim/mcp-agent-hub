import type { FastifyInstance } from 'fastify';
import { searchHub, SearchQueryError, type SearchKind } from '../../search/store';
import { clampLimit } from '../../util/limit';
import { tr } from '../../i18n';

/** GET /search 의 성공 응답 — hub-ui 가 이 모양을 손으로 베끼므로 **내보내서 대조**한다.
 *  (베낀 타입이 조용히 갈라지는 것을 hub-ui/test 의 타입 대조 게이트가 막는다.) */
export interface SearchResponseBody {
  query: string;
  scope: 'workspace' | 'all';
  total: number;
  searched: string[];
  notIndexed: string[];
  queryUsed?: string;
  otherWorkspaces?: { workspace: string; hits: number }[];
  hits: {
    kind: SearchKind;
    workspace: string;
    ref: string;
    item: string;
    docId: string | null;
    snippet: string;
    open: string;
    status?: { state: string; label: string; notice: string };
  }[];
}

export function registerSearchRoutes(app: FastifyInstance) {
  // ─── GET /search?q=&workspace=&scope=&limit= ────────────────────────────
  //
  // 대시보드에서 **문서를 본문으로 찾는** 유일한 수단. 이게 없던 동안 `search_hub` 는
  // MCP 에서만 열려 있어서, 사람이 대시보드를 보고 있어도 "그런 내용이 어딘가 있었는데"
  // 를 풀 방법이 없었다(2026-09-08 확인 · 2026-09-09 메움).
  //
  // ⛔ **로직을 복제하지 않는다** — MCP `search_hub` 와 같은 `src/search/store.ts` 서비스를
  //    부른다. 두 입구가 다른 답을 내면 어느 쪽이 맞는지 판정할 방법이 없다
  //    (`src/tech/category-nodes.ts` 가 MCP·REST 를 공유하는 것과 같은 이유).
  //
  // 다른 것은 둘뿐이다: (a) 응답이 camelCase (REST 관례) (b) 실패가 HTTP 상태로 나온다.
  app.get<{ Querystring: { q?: string; workspace?: string; scope?: string; limit?: string } }>(
    '/search',
    async (req, reply) => {
      // ⛔ 빈 질의를 여기서 따로 막지 않는다 — 거부의 정본은 `searchHub` 하나다.
      //    가드를 두 곳에 두면 한쪽만 고쳐졌을 때 조용히 갈라지고, 실제로 고장 주입에서
      //    "가드를 죽여도 결과가 같다"(둘 다 400)로 드러나 시험이 판별력을 잃었다.
      const q = String(req.query.q ?? '').trim();

      try {
        const res = searchHub(q, {
          workspace: req.query.workspace,
          scope: req.query.scope === 'all' ? 'all' : 'workspace',
          limit: clampLimit(req.query.limit, 10, 50),
        });

        const body: SearchResponseBody = {
          query: q,
          // ⚠️ 요청한 scope 가 아니라 **실제로 적용된** scope 다 — workspace 를 안 주면
          //    서비스가 'all' 로 넓힌다. 요청을 되돌려주면 화면이 거짓을 말하게 된다.
          scope: res.scope,
          total: res.total,
          searched: res.searched,
          // ⛔ **항상** 싣는다 — 0건일 때 "없다"와 "안 찾았다"를 구분하는 유일한 근거다.
          notIndexed: res.not_indexed,
          // 실제로 돌린 질의가 원문과 다르면(접두 확장·구절 감싸기) 밝힌다.
          ...(res.query_used ? { queryUsed: res.query_used } : {}),
          ...(res.other_workspaces ? { otherWorkspaces: res.other_workspaces } : {}),
          hits: res.hits.map((h) => ({
            kind: h.kind,
            workspace: h.workspace,
            ref: h.ref,
            item: h.item,
            docId: h.doc_id,
            snippet: h.snippet,
            // MCP 호출 형태 그대로(get_report(id) 등) — 에이전트가 이 REST 를 읽고
            // 정본을 열 때 쓴다. 브라우저는 kind/docId/ref 로 자기 링크를 만든다.
            open: h.open,
            // 리포트 상태(철회·폐기·이관 …) — 있을 때만(MCP search_hub 와 같은 값).
            ...(h.status ? { status: h.status } : {}),
          })),
        };
        return body;
      } catch (e) {
        if (e instanceof SearchQueryError) {
          reply.status(400);
          return {
            error: tr`${e.message} 한국어 낱말은 그대로, 기호가 든 식별자는 큰따옴표로 감싸세요(예: "drizzle/0021").`,
          };
        }
        // ⛔ 색인이 없는 것을 **0건으로 위장하지 않는다** — 그건 "없다"가 아니라
        //    "찾을 수 없다"이고, 화면이 그 둘을 섞으면 사용자가 없다고 단정한다.
        //    MCP 쪽 search_index_missing 과 같은 계약을 503 으로 옮긴 것이다.
        const msg = (e as Error).message ?? String(e);
        if (/no such table|no such module/i.test(msg)) {
          reply.status(503);
          return {
            error:
              tr`검색 색인이 아직 없습니다(drizzle/0021 미적용). 0건이 아니라 검색이 불가능한 상태입니다 — scripts/backfill-search-index.ts로 색인을 세우세요.`,
          };
        }
        throw e;
      }
    },
  );
}
