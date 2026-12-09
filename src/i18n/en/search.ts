// English — search_hub tool notes (src/tools/search-hub.ts) · query errors (src/search/store.ts) and REST /search texts are in rest.ts.
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const search: Msgs = {
  // src/tools/search-hub.ts:17 (called without workspace, with hits)
  "메시지는 찾지 않았습니다(workspace 없이 부름) — workspace 를 주면 그 워크스페이스 메시지(그곳이 주고받은 DM 포함)도 찾습니다.":
    "Messages were not searched (called without workspace) — with workspace, that workspace's messages (including DMs it sent and received) are searched too.",
  // src/tools/search-hub.ts:72 · 자리 2 (0 hits — searched indexes · not indexed)
  "이 색인({0})에는 없습니다. 안 찾은 곳: {1}":
    "Not found in this index ({0}). Not searched: {1}",
  // src/tools/search-hub.ts:73
  " · 메시지(workspace 를 주면 그 워크스페이스 메시지도 찾습니다)":
    " · messages (with workspace, that workspace's messages are searched too)",
  // src/tools/search-hub.ts:74
  " — 다만 다른 워크스페이스에 적중이 있습니다(other_workspaces).":
    " — but other workspaces have hits (other_workspaces).",
  // src/tools/search-hub.ts:75
  " 없다고 단정하기 전에 scope=\"all\"로 넓히거나 접두 검색(`단어*`)을 써 보세요.":
    " Before concluding it does not exist, widen with scope=\"all\" or try a prefix search (`word*`).",
  // src/tools/search-hub.ts:77 · 자리 1
  "다른 워크스페이스에 {0}건 더 있습니다 — 필요하면 scope=\"all\"로 다시 부르세요.":
    "{0} more in other workspaces — call again with scope=\"all\" if needed.",
  // src/tools/search-hub.ts:88 · 자리 1 (the query error message, then how to write the query)
  "{0}\n한국어 낱말은 그대로, 기호가 든 식별자는 큰따옴표로 감싸세요(예: \"drizzle/0021\").":
    "{0}\nKorean words stay as they are; wrap identifiers containing symbols in double quotes (e.g. \"drizzle/0021\").",
  // src/tools/search-hub.ts:96
  "검색 색인이 아직 없습니다(drizzle/0021 미적용). ":
    "The search index does not exist yet (drizzle/0021 not applied). ",
  // src/tools/search-hub.ts:97
  "0건이 아니라 **검색이 불가능한 상태**입니다 — scripts/backfill-search-index.ts로 색인을 세우세요.":
    "This is not 0 results — **search is unavailable** — build the index with scripts/backfill-search-index.ts.",
};
