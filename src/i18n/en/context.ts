// English — shared context (src/context/* · context tools)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const context: Msgs = {
  // src/context/near-miss.ts:94
  "이스케이프만 다르다":
    "Only the escaping differs",
  // src/context/near-miss.ts:97
  "따옴표 종류만 다르다(곧은 · 굽은 · 작은 · 큰따옴표)":
    "Only the kind of quotes differs (straight · curly · single · double quotes)",
  // src/context/near-miss.ts:100
  "대소문자만 다르다":
    "Only the letter case differs",
  // src/context/near-miss.ts:103
  "공백 · 줄바꿈 · 탭을 빼고 보면 같다":
    "Identical if spaces · line breaks · tabs are ignored",
  // src/context/near-miss.ts:106
  "공백 · 따옴표 · 대소문자를 함께 빼고 보면 같다":
    "Identical if whitespace · quotes · letter case are ignored together",
  // src/context/near-miss.ts:110
  "이스케이프만 다르다 — 값에는 \\n · \\\" 같은 두 글자 꼴로 들어 있다":
    "Only the escaping differs — in the value they appear in two-character form such as \\n · \\\"",
  // src/context/near-miss.ts:112
  "이스케이프만 다르다 — 값에는 실제 줄바꿈 · 따옴표로 들어 있다(old_text 의 \\n 은 두 글자다)":
    "Only the escaping differs — the value contains actual line breaks · quotes (the \\n in old_text is two characters)",
  // src/context/near-miss.ts:298
  "뒤 {0}자가 같고 그 앞이 다르다":
    "The last {0} characters match; what comes before them differs",
  // src/context/near-miss.ts:349
  "앞 {0}자까지 같고 그 뒤가 다르다":
    "The first {0} characters match; what follows differs",
  // src/context/near-miss.ts:471
  "비슷한 자리입니다 — 허브는 이 후보로 바꾸지 않았습니다(아무것도 쓰지 않음). ":
    "The candidates are similar spots — the hub did not replace anything with them (nothing was written). ",
  // src/context/near-miss.ts:472
  "get_context 의 offset(또는 paths=[path])으로 그 자리를 읽고 old_text 를 값과 똑같이 맞춰 다시 부르세요 — expected_count 도 다시 세세요.":
    "Read the spot with get_context using its offset (or paths=[path]), make old_text match the value exactly, and call again — recount expected_count as well.",
  // src/context/near-miss.ts:474
  "비슷한 자리도 찾지 못했습니다(이스케이프 · 따옴표 · 대소문자 · 공백 차이와 앞뒤 일부 일치까지 봤습니다). ":
    "No similar spot was found either (escaping · quote · case · whitespace differences and partial matches at the start and end were all checked). ",
  // src/context/near-miss.ts:475
  "키 · 워크스페이스가 맞는지, 값이 바뀌었는지 get_context 로 확인하세요.":
    "Check with get_context that the key · workspace are right and whether the value has changed.",
  // src/context/read-budget.ts:27
  "대시보드 Explorer 의 Context":
    "the dashboard Explorer's Context",
  // src/context/read-budget.ts:48
  "고른 항목이 응답으로 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — ":
    "The selected items make the response {0} characters, over the hub's response limit ({1} characters) — ",
  // src/context/read-budget.ts:49
  "고른 순서대로 들어가는 것만 matched 에 싣고 나머지는 too_large 에 크기와 함께 두었습니다. ":
    "only those that fit, in the order you chose, are in matched; the rest are in too_large with their sizes. ",
  // src/context/read-budget.ts:50
  "too_large 의 경로는 하나씩 · 더 작은 하위 경로로 다시 받거나(keys_only 로 크기를 보고) 기본 모드의 문자 창(offset)으로 읽으세요.":
    "Fetch the paths in too_large again one at a time · as smaller sub-paths (check sizes with keys_only), or read them through the default mode's character window (offset).",
  // src/context/read-budget.ts:86
  "색인이 응답으로 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — ":
    "The index makes the response {0} characters, over the hub's response limit ({1} characters) — ",
  // src/context/read-budget.ts:95
  "항목 {0}개 중 앞 {1}개만 실었습니다(items_truncated). ":
    "only the first {1} of {0} items were included (items_truncated). ",
  // src/context/read-budget.ts:96
  "fields 를 줄이거나 빼고 다시 부르면 더 실립니다 · 이름을 아는 항목은 paths 로 받으세요.":
    "More items fit if you call again with fewer fields or none · fetch items whose names you know with paths.",
  // src/context/read-budget.ts:97
  "항목은 다 실었습니다(returned_items).":
    "all items were included (returned_items).",
  // src/context/read-budget.ts:118
  "이 응답은 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) —":
    "This response is {0} characters, over the hub's response limit ({1} characters) —",
  // src/context/value-limit.ts:23
  "나눠 쓰기(이름 규칙 — 허브는 묶음을 따로 알지 않고, 읽는 쪽은 지금 툴 그대로 읽습니다): ":
    "Write it in parts (a naming convention — the hub has no separate notion of a bundle, and readers read with the existing tools as they are): ",
  // src/context/value-limit.ts:24
  "(1) 조각 키 = `<이름>/v<판>/part-<두 자리>`(예 `spec/v1/part-01`) — 조각마다 1,000,000자 이하이고 조각 하나만으로 온전해야 합니다":
    "(1) part key = `<name>/v<version>/part-<two digits>` (e.g. `spec/v1/part-01`) — each part must be at most 1,000,000 characters and complete on its own",
  // src/context/value-limit.ts:25
  "(JSON 이면 최상위 항목 단위로 나눠 조각마다 유효한 JSON). ":
    "; for JSON, split by top-level items so that each part is valid JSON. ",
  // src/context/value-limit.ts:26
  "(2) 목차 키 = `<이름>` — {\"parts\":[\"spec/v1/part-01\",\"spec/v1/part-02\"],\"total_chars\":N} 를 **조각을 다 쓴 뒤 마지막에** 씁니다. ":
    "(2) index key = `<name>` — write {\"parts\":[\"spec/v1/part-01\",\"spec/v1/part-02\"],\"total_chars\":N} **last, after all parts are written**. ",
  // src/context/value-limit.ts:27
  "읽는 쪽은 목차를 읽고 parts 순서대로 조각을 get_context(keys_only · paths)로 읽습니다. ":
    "Readers read the index, then read the parts in parts order with get_context (keys_only · paths). ",
  // src/context/value-limit.ts:28
  "(3) 고칠 때 = 새 판(v2) 이름으로 조각을 먼저 다 쓰고, 목차를 바꾸고, 옛 판 조각은 그 뒤 delete_context — 목차를 따라 읽는 쪽은 늘 한 판만 봅니다. ":
    "(3) to revise = first write all parts under the new version (v2) name, then switch the index, and only then delete_context the old version's parts — readers who follow the index always see a single version. ",
  // src/context/value-limit.ts:29
  "보관만 하고 항목 단위로 읽을 일이 없는 큰 내용은 파일 보관소(request_file_upload)가 맞습니다.":
    "Large content that is only stored and never read item by item belongs in the file store (request_file_upload).",
  // src/context/value-limit.ts:38
  "{0} {1}자로 컨텍스트 값 한도 {2}자를 넘어 아무것도 쓰지 않았습니다. ":
    "{0} is {1} characters, over the context value limit of {2} characters, so nothing was written. ",
  // src/context/value-limit.ts:38
  "값이":
    "The value",
  // src/context/value-limit.ts:38
  "치환 결과가":
    "The replacement result",
  // src/tools/context-snapshots.ts:44
  "보관된 스냅샷이 없습니다(이 키를 덮어쓰거나 지운 적이 없거나, 최초 생성만 있었습니다).":
    "No snapshots are stored (this key has never been overwritten or deleted, or it was only ever created).",
  // src/tools/context-snapshots.ts:70
  "스냅샷 {0}({1}/{2})를 찾을 수 없습니다.":
    "Snapshot {0} ({1}/{2}) not found.",
  // src/tools/context-snapshots.ts:93
  "{0}자 중 {1}자만 반환했습니다. offset={2}로 이어 읽으세요.":
    "Only {1} of {0} characters were returned. Continue reading with offset={2}.",
  // src/tools/delete-context.ts:73 (+1)
  "컨텍스트 키 \"{0}\"가 워크스페이스 {1}에 없습니다.":
    "Context key \"{0}\" does not exist in workspace {1}.",
  // src/tools/get-context.ts:92
  "JSON 값이 아니라 항목 색인을 만들 수 없습니다. 기본 모드(문자 창)로 읽거나 paths 대신 offset을 쓰세요.":
    "The value is not JSON, so an item index cannot be built. Read it in default mode (character window), or use offset instead of paths.",
  // src/tools/get-context.ts:98
  "항목이 {0}개라 앞 {1}개만 색인했습니다. 값 전체는 {2}자입니다.":
    "There are {0} items, so only the first {1} were indexed. The whole value is {2} characters.",
  // src/tools/get-context.ts:99
  "항목 {0}개의 색인입니다(값 전체는 {1}자). 필요한 것만 paths로 받으세요.":
    "Index of {0} item(s) (the whole value is {1} characters). Fetch only what you need with paths.",
  // src/tools/get-context.ts:104
  "어느 항목에서도 못 찾은 필드 {0}개: {1}":
    "Fields not found in any item ({0}): {1}",
  // src/tools/get-context.ts:105
  " (색인된 항목 기준 — 잘린 항목은 확인하지 못했습니다).":
    " (based on the indexed items — the truncated items were not checked).",
  // src/tools/get-context.ts:105
  " — 필드명을 확인하세요.":
    " — check the field names.",
  // src/tools/get-context.ts:133
  "JSON 값이 아니라 경로 조회를 할 수 없습니다. 기본 모드(문자 창)로 읽으세요.":
    "The value is not JSON, so a path lookup is not possible. Read it in default mode (character window).",
  // src/tools/get-context.ts:141
  "찾지 못한 경로 {0}개: {1} — keys_only로 실제 항목명을 확인하세요.":
    "Paths not found ({0}): {1} — check the actual item names with keys_only.",
  // src/tools/get-context.ts:146
  "예산({0}자)을 넘어 제외된 경로: ":
    "Paths left out for exceeding the budget ({0} characters): ",
  // src/tools/get-context.ts:147
  "{0}({1}자)":
    "{0} ({1} characters)",
  // src/tools/get-context.ts:148
  " — 나눠서 요청하거나 max_chars를 키우세요.":
    " — request them separately or raise max_chars.",
  // src/tools/get-context.ts:168
  "⚠️ JSON 값이라 이 조각만으로는 파싱되지 않습니다 — keys_only=true로 항목을 보고 paths로 골라 받는 편이 낫습니다.":
    "⚠️ The value is JSON, so this piece alone does not parse — it is better to view the items with keys_only=true and pick them with paths.",
  // src/tools/get-context.ts:180
  "값이 {0}자로 커서 {1}자만 반환했습니다. ":
    "The value is {0} characters, so only {1} characters were returned. ",
  // src/tools/get-context.ts:181
  "offset={0}로 이어 읽으세요. ":
    "Continue reading with offset={0}. ",
  // src/tools/get-context.ts:184
  "일부만 고치더라도 set_context는 전체 대체이니, 이어 읽어 전체를 확보한 뒤 쓰세요.":
    "Even if you change only part of it, set_context replaces the whole value, so read on until you have the whole value before writing.",
  // src/tools/patch-context.ts:142
  "old_text는 빈 문자열일 수 없습니다(모든 위치에 매칭되어 안전하지 않습니다). ":
    "old_text cannot be an empty string (it would match at every position, which is unsafe). ",
  // src/tools/patch-context.ts:143
  "바꾸려는 문구를 그대로 넣으세요 — 값 전체를 갈아엎을 생각이면 set_context를 쓰세요.":
    "Pass the exact text you want to replace — if you mean to rewrite the whole value, use set_context.",
  // src/tools/patch-context.ts:156
  "old_text와 new_text가 같아 바뀔 것이 없습니다. 아무것도 쓰지 않았습니다":
    "old_text and new_text are identical, so there is nothing to change. Nothing was written",
  // src/tools/patch-context.ts:157
  "(무변경 쓰기도 스냅샷을 소모해 복구 이력을 밀어내므로 막습니다). ":
    "; this is blocked because even a no-change write uses up a snapshot and pushes recovery history out. ",
  // src/tools/patch-context.ts:158
  "new_text에 바꾸려던 내용이 제대로 들어갔는지 확인하세요 — ":
    "Check that new_text really contains the change you meant — ",
  // src/tools/patch-context.ts:159
  "값이 이미 원하는 상태라면 아무것도 하지 않아도 됩니다.":
    "if the value is already as you want it, nothing needs to be done.",
  // src/tools/patch-context.ts:203
  "old_text를 \"{0}\" 값에서 찾지 못했습니다(공백·줄바꿈까지 정확히 일치해야 합니다). ":
    "old_text was not found in the value of \"{0}\" (it must match exactly, including spaces and line breaks). ",
  // src/tools/patch-context.ts:204
  "get_context로 현재 값을 다시 읽어 정확한 문구를 확인하세요.":
    "Re-read the current value with get_context and check the exact text.",
  // src/tools/patch-context.ts:214
  "old_text는 {0}곳에 있습니다(요청한 개수 {1}곳). 아무것도 바꾸지 않았습니다. ":
    "Occurrences of old_text: {0} (requested count: {1}). Nothing was changed. ",
  // src/tools/patch-context.ts:215
  "정말 {0}곳을 모두 바꿀 생각이면 expected_count={1}로 다시 호출하고, ":
    "If you really mean to replace every occurrence ({0}), call again with expected_count={1}; ",
  // src/tools/patch-context.ts:216
  "아니라면 get_context로 값을 확인하세요.":
    "otherwise, check the value with get_context.",
  // src/tools/patch-context.ts:235
  "치환 결과가 '{'로 시작하는데 유효한 JSON이 아닙니다: {0}\n":
    "The replacement result starts with '{' but is not valid JSON: {0}\n",
  // src/tools/patch-context.ts:236
  "아무것도 바꾸지 않았습니다. old_text/new_text가 JSON 구조를 깨뜨리는지 확인하세요.":
    "Nothing was changed. Check whether old_text/new_text breaks the JSON structure.",
  // src/tools/patch-context.ts:250
  "치환 전 값은 유효한 JSON이었는데 치환 결과가 파싱되지 않습니다. 아무것도 바꾸지 않았습니다. ":
    "The value was valid JSON before the replacement, but the replacement result does not parse. Nothing was changed. ",
  // src/tools/patch-context.ts:251
  "old_text/new_text가 따옴표·괄호·쉼표를 걸치는지 확인하세요.":
    "Check whether old_text/new_text cuts across quotes · brackets · commas.",
  // src/tools/patch-context.ts:290
  "쓰기 직후 검사가 통과하지 못해 되돌렸습니다({0}). 값은 바뀌지 않았습니다. ":
    "The check right after the write did not pass, so the write was rolled back ({0}). The value is unchanged. ",
  // src/tools/patch-context.ts:291
  "get_context로 현재 값을 확인하세요.":
    "Check the current value with get_context.",
  // src/tools/set-context-summary.ts:77
  "{0}에 키 \"{1}\"가 없습니다. 요약만 따로 만들 수는 없습니다 — set_context로 값을 먼저 만드세요.":
    "Key \"{1}\" does not exist in {0}. A summary cannot be created on its own — create the value with set_context first.",
  // src/tools/set-context-summary.ts:90
  "요약이 이미 같아 아무것도 쓰지 않았습니다.":
    "The summary is already the same, so nothing was written.",
  // src/tools/set-context-summary.ts:104
  "{0}의 키 \"{1}\"가 쓰는 사이에 사라졌습니다.":
    "Key \"{1}\" in {0} disappeared during the write.",
  // src/tools/set-context-summary.ts:114
  "값(value)은 바뀌지 않았습니다. 값을 고치려면 set_context(전체 대체) 또는 patch_context(전체 치환)를 쓰세요.":
    "The value was not changed. To change it, use set_context (full replacement) or patch_context (replaces every occurrence).",
  // src/tools/set-context.ts:58
  "값이 '{'로 시작하는데 유효한 JSON이 아닙니다: {0}\n":
    "The value starts with '{' but is not valid JSON: {0}\n",
  // src/tools/set-context.ts:59
  "JSON으로 저장할 생각이었다면 고쳐서 다시 쓰고, 산문이라면 '{'로 시작하지 않게 하세요.":
    "If you meant to store JSON, fix it and write again; if it is prose, do not start it with '{'.",
  // src/tools/set-context.ts:143
  "값이 {0}자로 커서 get_context 한 번에 다 읽을 수 없습니다":
    "The value is {0} characters, too large to read in full with one get_context call",
  // src/tools/set-context.ts:144
  "(한 번에 {0}자). keys_only=true로 항목을 보고 paths로 골라 받거나, ":
    ", which reads {0} characters at a time. Use keys_only=true to see the items and pick them with paths, or ",
  // src/tools/set-context.ts:145
  "offset으로 나눠 읽으세요. 키를 쪼개 두는 것도 방법입니다.":
    "read it in parts with offset. Splitting it across several keys is another option.",
  // src/tools/list-context.ts — 응답 예산(11-16 #2211 메시지-8 · 묶음 L)
  "summary 는 앞 {0}자만 실었습니다.":
    "summary includes only its first {0} characters.",
  " key 순으로 앞 {0}개만 실었습니다 — 이어 받기: list_context(workspace={1}{2}, after_key={3}, limit={4}).":
    " Only the first {0} in key order are included — to continue: list_context(workspace={1}{2}, after_key={3}, limit={4}).",
};
