// English — handoff / status entries (src/entries/* · entry tools)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const entries: Msgs = {
  // src/entries/fit.ts:111
  "이 엔트리는 본문째 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — {2}":
    "This entry is {0} characters including its body, over the hub's response limit (limit {1} characters) — {2}",
  // src/entries/fit.ts:112
  "(field_sizes = 칸마다 원래 크기). 저장된 본문은 그대로입니다 — 전문은 대시보드 Explorer › Handoffs.":
    "(field_sizes = original size of each field). The stored body is unchanged — full text in the dashboard Explorer › Handoffs.",
  // src/entries/fit.ts:114
  "칸마다 앞부분만 실었습니다(요약 {0}자 · 항목 {1}자)":
    "only the beginning of each field is included (summary {0} characters · items {1} characters)",
  // src/entries/fit.ts:118
  "항목이 많아 앞부분으로도 넘어 요약 앞 {0}자와 칸 크기만 실었습니다":
    "there are so many items that even the beginnings exceed it, so only the first {0} characters of the summary and the field sizes are included",
  // src/entries/fit.ts:125
  "이 엔트리는 {0}자라 인수자가 get_latest 로 받을 수 없습니다(허브 응답 한도 {1}자 — ":
    "This entry is {0} characters, so the receiver cannot get it with get_latest (hub response limit {1} characters — ",
  // src/entries/fit.ts:126
  "넘으면 통째로 보내지 않는다) — 저장하지 않았습니다(쓰기 0 · 다시 불러도 중복이 생기지 않는다). 가장 큰 칸 = {0} {1}자. ":
    "anything over it is not sent whole) — it was not stored (0 writes · calling again creates no duplicate). Largest field = {0} {1} characters. ",
  // src/entries/fit.ts:127
  "긴 자료는 리포트(register_report) · 공유 자료(set_context) · 파일(request_file_upload)에 두고 엔트리에는 그 번호 · 키만 적어 다시 부르세요.":
    "Keep long material in a report (register_report) · shared context (set_context) · a file (request_file_upload), write only its number · key in the entry, and call again.",
  // src/entries/items.ts
  "{0}: 항목 번호 \"{1}\" 의 꼴이 틀립니다 — <entry_id>.<칸><순서> (예 1569.p3 · p=pending · d=decided · n=next_actions).":
    "{0}: item number \"{1}\" is malformed — <entry_id>.<field><position> (e.g. 1569.p3 · p=pending · d=decided · n=next_actions).",
  "{0}: 항목 {1} 는 워크스페이스 {2} 의 엔트리가 아닙니다.":
    "{0}: item {1} does not belong to an entry of workspace {2}.",
  "{0}: 항목 {1} 가 없습니다.":
    "{0}: there is no item {1}.",
  "{0}: {1} 는 decided 항목입니다 — pending · next_actions 에는 p · n 번호만 잇습니다.":
    "{0}: {1} is a decided item — pending · next_actions carry on only p · n numbers.",
  "{0}: {1} 는 열린 항목입니다 — decided 에는 d 번호만 잇습니다(끝난 항목은 closes).":
    "{0}: {1} is an open item — decided carries on only d numbers (closes is for finished items).",
  "{0}: 항목 {1} 가 이 엔트리에 두 번 나옵니다.":
    "{0}: item {1} appears twice in this entry.",
  "{0}: closes 에는 pending · next_actions 항목(p · n)만 적습니다 — {1}.":
    "{0}: closes takes only pending · next_actions items (p · n) — {1}.",
  "{0}: 항목 {1} 를 잇기도 하고 닫기도 했습니다.":
    "{0}: item {1} is both carried on and closed.",
  "same 은 글 없이 적습니다 — 글을 바꾸려면 {id, text}.":
    "same is written without a text — {id, text} changes the text.",
  "id 에는 바꿀 글(text)이 있어야 합니다 — 그대로 이으려면 {same}.":
    "id needs the new text (text) — {same} carries the item on as it is.",
  "text 가 비었습니다.":
    "text is empty.",
  "turn · ask 는 pending · next_actions 에만 적습니다.":
    "turn · ask belong only in pending · next_actions.",
  "closes 는 decided 에만 적습니다.":
    "closes belongs only in decided.",
  "text · same · id 가운데 하나가 있어야 합니다.":
    "one of text · same · id is required.",
  "{0} 는 {1}자까지입니다(지금 {2}자).":
    "{0} can be up to {1} characters (now {2}).",
  // src/entries/list.ts:139
  "본문째 보내면 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — ":
    "Sent with bodies, it would be {0} characters, over the hub's response limit (limit {1} characters) — ",
  // src/entries/list.ts:140
  "본문 대신 목록 줄을 줍니다(요약은 앞 {0}자). ":
    "list rows are given instead of bodies (summary = first {0} characters). ",
  // src/entries/list.ts:141
  "본문은 get_entry(entry_id=<번호>, workspace=\"{0}\") 로 한 건씩 여세요. ":
    "Open bodies one at a time with get_entry(entry_id=<number>, workspace=\"{0}\"). ",
  // src/entries/list.ts:143
  "role·kind·status 로 좁히거나 limit 을 줄이면 본문째 받을 수 있습니다.":
    "Narrowing by role·kind·status or lowering limit lets you receive them with bodies.",
  // src/entries/read.ts:14
  "entry {0}가 존재하지 않습니다.":
    "Entry {0} does not exist.",
  // src/entries/read.ts:19
  "entry {0}는 워크스페이스 {1} 의 것이 아닙니다(다른 워크스페이스의 엔트리는 열 수 없습니다).":
    "Entry {0} is not in workspace {1} (entries of another workspace cannot be opened).",
  // src/entries/repeat.ts:159
  "decided · pending · next_actions 글의 {0}%({1}자 · 항목 {2}개)가 ":
    "{0}% of the decided · pending · next_actions text ({1} characters · {2} items) ",
  // src/entries/repeat.ts:160
  "같은 to_role 의 바로 앞 엔트리 #{0}와 같거나 거의 같습니다 — 저장은 그대로입니다. ":
    "is the same as or nearly the same as the immediately preceding entry #{0} for the same to_role — the entry was stored as is. ",
  // src/entries/repeat.ts:161
  "엔트리는 지울 수도 고칠 수도 없어 #{0}는 get_entry 로 언제든 열립니다.":
    "Entries can be neither deleted nor edited, so #{0} can always be opened with get_entry.",
  // src/entries/repeat.ts:173
  "이 엔트리는 가장 크게 실릴 때 {0}자로 허브 응답 한도({1}자)의 {2}%입니다 — ":
    "At its largest, this entry is {0} characters, {2}% of the hub's response limit ({1} characters) — ",
  // src/entries/repeat.ts:174
  "한도를 넘는 엔트리는 entry_too_large 로 저장되지 않습니다.":
    "entries over the limit are not stored (entry_too_large).",
  // src/tools/entries.ts:63
  "to_role 기반. 인수자는 get_latest(workspace, role, kind)로 수령.":
    "Addressed by to_role. The receiver picks it up with get_latest(workspace, role, kind).",
  // src/tools/entries.ts:68
  "정정 대상 #{0}는 이미 {1} 상태였습니다 — 상태 전이 없이 계보만 기록했습니다.":
    "Correction target #{0} was already {1} — only the lineage was recorded, with no status transition.",
  // src/tools/entries.ts:119
  "작성자 {0}가 존재하지 않습니다.":
    "Author {0} does not exist.",
  // src/tools/entries.ts:120
  "작성자 {0}는 삭제됨.":
    "Author {0} is deleted.",
  // src/tools/entries.ts:129
  "작성자 {0}는 워크스페이스 {1}의 에이전트가 아닙니다(소속 {2}) — 인계 · 보고는 자기 워크스페이스에만 씁니다. 다른 워크스페이스에 알릴 것은 send_direct_message 로.":
    "Author {0} is not an agent of workspace {1} (belongs to {2}) — handoffs · status reports are written only to your own workspace. For something another workspace should know, use send_direct_message.",
  // src/tools/entries.ts:138
  "정정 대상 entry {0}가 존재하지 않습니다.":
    "Correction target entry {0} does not exist.",
  // src/tools/entries.ts:139
  "정정 대상 entry {0}는 다른 워크스페이스({1}).":
    "Correction target entry {0} is in a different workspace ({1}).",
  // src/tools/entries.ts:141
  "정정 대상 entry {0}의 to_role({1})이 이 엔트리({2})와 달라 supersede 불가 (다른 role의 최신본 고아화 방지).":
    "Correction target entry {0} has a to_role ({1}) different from this entry's ({2}), so it cannot be superseded (prevents orphaning another role's latest entry).",
  // src/tools/entries.ts:142
  "정정 대상 entry {0}의 kind({1})가 이 엔트리({2})와 달라 supersede 불가.":
    "Correction target entry {0} has a kind ({1}) different from this entry's ({2}), so it cannot be superseded.",
  // src/tools/entries.ts:377
  "에이전트 {0}는 삭제됨.":
    "Agent {0} is deleted.",
  // src/tools/entries.ts:379
  "{0} 인수 확인(ack)은 인수자({1})의 워크스페이스 엔트리만 됩니다.":
    "{0} Acknowledging (ack) works only for entries in the workspace of the receiver ({1}).",
  // src/tools/entries.ts:388
  "이미 {0} 상태입니다 (active만 ack 가능).":
    "Already {0} (only active entries can be acked).",
};
