// English — tool layer (response budget · unknown arguments · caller check · tool changes · script token · secret warnings · MCP gate · JSON-RPC errors)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const tools: Msgs = {
  // src/auth/mcp-gate.ts:73
  "이 MCP 로그인은 끝났습니다 — 이 스트림은 다시 열지 않습니다. 다음 툴 호출이 로그인을 다시 엽니다(Claude Code = /mcp · 데스크톱 앱 = 허브 툴을 한 번 부르면 승인 화면).":
    "This MCP sign-in has ended — this stream will not be reopened. The next tool call opens sign-in again (Claude Code = /mcp · desktop app = calling a hub tool once brings up the approval screen).",
  // src/auth/mcp-gate.ts:152
  "허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요":
    "The hub briefly could not verify authentication — try again shortly",
  // src/auth/mcp-gate.ts:172
  "이 허브에 맞는 토큰이 아닙니다(끝났거나 회수됐거나 다른 주소) — Claude Code 에서 /mcp 로 다시 로그인하세요":
    "This token is not valid for this hub (ended, revoked, or from a different address) — sign in again with /mcp in Claude Code",
  // src/auth/mcp-gate.ts:173
  "이 머신은 MCP 로그인을 하기로 했습니다 — Claude Code 에서 /mcp → 로그인":
    "This machine has opted in to MCP sign-in — in Claude Code: /mcp → sign in",
  // src/index.ts:599
  "요청 본문이 한도({0})를 초과했습니다. 서버 env MCP_BODY_LIMIT로 상향하거나, 큰 이미지는 리포트 image 블록(REST 업로드 → image_id 참조)을 사용하세요.":
    "The request body exceeded the limit ({0}). Raise it with the server env MCP_BODY_LIMIT, or for large images use the report image block (REST upload → reference by image_id).",
  // src/mcp/transport-errors.ts:35
  "Parse error: 요청 본문을 JSON 으로 읽지 못했습니다.":
    "Parse error: the request body could not be read as JSON.",
  // src/mcp/transport-errors.ts:36
  "Invalid Request: 요청 본문을 읽지 못했습니다({0}).":
    "Invalid Request: the request body could not be read ({0}).",
  // src/tools/caller-check.ts:36
  "(보관소는 자기 워크스페이스 것만 씁니다)":
    ", since each agent uses only its own workspace's file store",
  // src/tools/caller-check.ts:37
  " 다른 에이전트의 ID 로 파일에 접근하지 마세요.":
    " Do not access files with another agent's ID.",
  // src/tools/caller-check.ts:81
  "from_agent_id 에 자기 에이전트 ID 를 넣으세요.":
    "Put your own agent ID in from_agent_id.",
  // src/tools/caller-check.ts:86
  "{0} 는 {1} 에 등록된 에이전트가 아닙니다 — from_agent_id 에는 register_agent 가 준 자기 ID 를 넣으세요{2}.":
    "{0} is not an agent registered in {1} — put your own ID that register_agent gave you in from_agent_id{2}.",
  // src/tools/caller-check.ts:92
  "{0} 는 등록된 에이전트가 아닙니다 — register_agent 가 준 자기 ID 를 넣으세요.":
    "{0} is not a registered agent — use your own ID that register_agent gave you.",
  // src/tools/caller-check.ts:105
  "이 세션은 {0} 로 일하고 있습니다(이 연결에서 처음 쓴 ID) — {1} 는 그 에이전트(또는 그 파생 역할)여야 합니다.{2} 다른 에이전트로 일하려면 허브 연결을 새로 여세요(Claude Code = /mcp 에서 다시 연결).":
    "This session is working as {0} (the first ID used on this connection) — {1} must be that agent (or a role derived from it).{2} To work as another agent, open a new hub connection (Claude Code = reconnect in /mcp).",
  // src/tools/response-budget.ts:157
  "{0}는 통째로 {1}자라 허브의 응답 한도를 넘습니다(한도 {2}자) — {3}":
    "In full, {0} is {1} characters, which exceeds the hub's response limit ({2} characters) — {3}",
  // src/tools/response-budget.ts:158
  "(field_sizes = 칸마다 원래 크기). 저장된 내용은 그대로입니다 — 전문은 {0}.":
    "(field_sizes = original size per field). The stored content is unchanged — the full content is in {0}.",
  // src/tools/response-budget.ts:162
  "긴 글 칸만 앞부분을 실었습니다(글 {0}자 · 목록 항목 {1}자)":
    "only the long text fields are cut to their first part (text {0} characters · list items {1} characters)",
  // src/tools/response-budget.ts:178
  "앞부분으로도 넘어 글 칸은 앞 {0}자 · 목록 칸 {1} 은 비우고 크기만 실었습니다(큰 것부터 · 나머지 목록은 앞부분)":
    "even the first parts were over the limit, so text fields carry their first {0} characters and the list fields {1} were emptied with only their sizes included (largest first · the other lists keep their first part)",
  // src/tools/response-budget.ts:242
  " 요약(summary)이 {0}자라 앞 {1}자만 실었습니다 — 전문은 {2}.":
    " The summary is {0} characters, so only its first {1} characters are included — the full text is in {2}.",
  // src/tools/response-budget.ts:272
  "대시보드":
    "the dashboard",
  // src/tools/response-budget.ts:275
  "실을 수 있는 만큼({0}자 · 요청 {1}자)만 실었습니다.":
    "only as much as fits is included ({0} characters · requested {1} characters).",
  // src/tools/response-budget.ts:276
  "창은 요청한 그대로입니다.":
    "the window is as requested.",
  // src/tools/response-budget.ts:277
  " offset={0}로 이어 읽으세요(max_chars 는 이 크기 안쪽으로).{1}":
    " Continue reading with offset={0} (keep max_chars within this size).{1}",
  // src/tools/response-budget.ts:282
  "이 창은 응답으로 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — {2}{3}{4}":
    "As a response, this window is {0} characters, which exceeds the hub's response limit ({1} characters) — {2}{3}{4}",
  // src/tools/response-budget.ts:288
  "mode=\"pairs\"(짝마다 수 · 마지막 엣지) · agent(그 에이전트가 낀 엣지) · since(ISO 시각 뒤) · limit(최신부터 · 이어 받기 before_id)로 좁혀 다시 부르세요 — 그림 전체는 대시보드(REST GET /flow-graph?workspace=<ID>).":
    "Narrow with mode=\"pairs\" (count per pair · last edge) · agent (edges involving that agent) · since (after an ISO time) · limit (newest first · continue with before_id) and call again — the whole graph is on the dashboard (REST GET /flow-graph?workspace=<ID>).",
  // src/tools/response-budget.ts:289
  "workspace·project 로 좁혀 다시 부르세요.":
    "Narrow with workspace·project and call again.",
  // src/tools/response-budget.ts — list_context(11-16 #2211 메시지-8 · 묶음 L)
  "prefix(key 접두)로 좁히거나 limit · after_key(key 순 이어 받기)로 나눠 받으세요.":
    "Narrow with prefix (key prefix) or fetch it in parts with limit · after_key (continuation in key order).",
  // src/tools/response-budget.ts:290
  "last_n 을 줄이세요(이어 받기는 before_id).":
    "Reduce last_n (continue with before_id).",
  // src/tools/response-budget.ts:291
  "limit 을 줄이거나 from_agent_id·status 로 좁히세요(이어 받기는 before_id).":
    "Reduce limit or narrow with from_agent_id·status (continue with before_id).",
  // src/tools/response-budget.ts:292
  "이어 받기는 before_id 로 하세요.":
    "Continue with before_id.",
  // src/tools/response-budget.ts:293
  "큰 블록은 창으로 나눠 받으세요 — get_report(…, block=i, field=<blocks_only 색인의 fields 의 path>) · 이어 받기는 next_offset · 머리만은 head=true.":
    "Fetch a large block in windows — get_report(..., block=i, field=<a path from fields in the blocks_only index>) · continue with next_offset · head only with head=true.",
  // src/tools/response-budget.ts:295 (11-14 #2211 리포트-5 · 묶음 K — this tool takes prefix · project, not limit)
  "prefix(경로 서브트리 — 예 \"report\" 는 report 와 report/* 만)·project 로 좁혀 다시 부르세요 — 전체 나무는 대시보드 Guides 탭.":
    "Narrow with prefix (a path subtree — e.g. \"report\" covers only report and report/*)·project and call again — the full tree is in the dashboard Guides tab.",
  // src/tools/response-budget.ts:296
  "인자로 범위를 좁혀(workspace·project·limit 등) 다시 부르세요. 사람이 볼 때는 대시보드를 쓰세요 — REST 에는 이 한도가 없습니다.":
    "Narrow the scope with arguments (workspace·project·limit, etc.) and call again. For a person to view it, use the dashboard — REST has no such limit.",
  // src/tools/response-budget.ts:316
  "{0} 의 응답이 {1}자라 허브의 응답 한도를 넘습니다(한도 {2}자) — ":
    "The response of {0} is {1} characters, which exceeds the hub's response limit ({2} characters) — ",
  // src/tools/response-budget.ts:317
  "보내지 않고 이 안내로 바꿨습니다. ":
    "the hub did not send it and returned this guidance instead. ",
  // src/tools/response-budget.ts:322
  "{0} 은 쓰기 툴이라 **쓰기는 이미 반영됐을 수 있습니다** — 같은 호출을 다시 하지 말고 먼저 확인하세요: {1}.":
    "{0} is a write tool, so **the write may already have been applied** — do not repeat the same call; check first: {1}.",
  // src/tools/script-token.ts:27
  "스크립트는 부를 때마다 {0} 를 읽어 머리 Authorization: Bearer <그 값> 으로 싣는다 — /mcp(4000) · 셸 쓰기(머신 감싸기 · POST /images · 4001). ":
    "A script reads {0} on every call and sends it as the header Authorization: Bearer <that value> — /mcp (4000) · shell writes (machine lock wrapper · POST /images · 4001). ",
  // src/tools/script-token.ts:28
  "머리는 curl -H @<0600 임시 파일> 꼴로(명령 인자 · 로그 · 화면에 토큰을 찍지 않는다) · 파일이 없으면 로그인 모드 허브(HTTPS · 계정)는 401(2a-3).":
    "The header goes as curl -H @<0600 temp file> (the token never shows up in command arguments · logs · the screen) · if the file is missing, a hub with sign-in on (HTTPS · with an account) answers 401 (2a-3).",
  // src/tools/script-token.ts:34
  "/mcp 가 401 이면 토큰이 끝났다(로그인 끝 · 회수 · 새로 받아 옛것이 됨) — \"허브 스크립트 토큰이 끝났습니다 · 에이전트가 issue_script_token 을 다시 부르면 이어집니다\"를 찍고 멈춘다(401 되풀이 금지).":
    "If /mcp returns 401, the token has ended (sign-in ended · revoked · superseded by a newer pickup) — the script prints \"The hub script token has ended · it resumes when an agent calls issue_script_token again\" and stops (never loop on 401).",
  // src/tools/script-token.ts — token_file_note(한 기기 · 허브 여럿 · 11-28)
  "이 기기가 이 허브를 허브별로 두었으면(허브 여럿에 붙은 기기에 나중에 더한 허브 — ~/.claude/mcphub-ca.d/{0}.own-tokens) 받는 명령이 token_file_per_hub 에 둡니다 · 아니면 token_file · 실제 자리 = 받는 명령이 찍는 saved 줄 · 허브가 권하는 스크립트(wait-inbox · run-on-machine)는 스스로 고릅니다 — 직접 짠 스크립트는 그 자리를 읽으세요.":
    "If this device keeps this hub's files per hub (a hub added later to a device connected to several hubs — ~/.claude/mcphub-ca.d/{0}.own-tokens), the pickup command puts the token in token_file_per_hub · otherwise token_file · the actual place = the saved line the pickup command prints · the hub's recommended scripts (wait-inbox · run-on-machine) pick it themselves — scripts you wrote yourself should read that place.",
  // src/tools/script-token.ts:73
  "이 세션은 로그인하지 않았습니다 — 이 허브는 로그인 없는 연결을 받는 허브(루프백 · 평문 · 계정 0개)라 스크립트도 토큰 없이 붙습니다. 로그인이 켜진 허브(HTTPS + 계정 · 2a-3)에선 로그인 없이 붙을 수 없고, 그때 = 설정 스크립트 --oauth → Claude Code /mcp 로그인 → 이 툴.":
    "This session is not signed in — this hub accepts connections without sign-in (loopback · plain HTTP · no account), so scripts connect without a token too. On a hub with sign-in on (HTTPS + an account · 2a-3) nothing connects without sign-in; there: setup script --oauth → Claude Code /mcp sign-in → this tool.",
  // src/tools/script-token.ts:79
  "이 머신은 짝지은 머신(기기 토큰)입니다 — 새 토큰 없이 스크립트는 ~/.claude/mcphub-device-token 을 읽어 같은 머리(Authorization: Bearer)로 싣습니다(그 기기 토큰은 짝지은 주소에서만 통한다 · 허브 여럿에 붙은 기기가 이 허브를 허브별로 두었으면 ~/.claude/mcphub-ca.d/<이름표>.device-token — 허브가 권하는 스크립트는 스스로 고른다).":
    "This machine is a paired machine (device token) — with no new token, scripts read ~/.claude/mcphub-device-token and send it in the same header, Authorization: Bearer (that device token works only from the paired address · on a device connected to several hubs that keeps this hub's files per hub, ~/.claude/mcphub-ca.d/<label>.device-token — the hub's recommended scripts pick it themselves).",
  // src/tools/script-token.ts:85
  "허브 PC 운영 세션입니다 — 허브 PC 의 운영 스크립트는 키 폴더의 운영 토큰 파일(ops-token.txt · 기동마다 새로)을 같은 머리로 싣습니다(루프백에서만 통한다).":
    "This is a hub PC ops session — ops scripts on the hub PC send the ops token from the key folder's ops token file (ops-token.txt · new at every hub start) in the same header (works only over loopback).",
  // src/tools/script-token.ts:88
  "스크립트 토큰으로 연 세션은 새 스크립트 토큰을 받을 수 없습니다 — 로그인한 Claude Code 세션의 에이전트가 부르세요":
    "A session opened with a script token cannot get a new script token — call it from the agent of a signed-in Claude Code session",
  // src/tools/script-token.ts:91
  "이 세션의 로그인이 끝났습니다 — Claude Code 에서 /mcp 로 다시 로그인한 뒤 부르세요":
    "This session's sign-in has ended — sign in again with /mcp in Claude Code, then call it",
  // src/tools/script-token.ts:96
  "스크립트 토큰 받는 표를 너무 많이 받았습니다(열린 표 · 이 로그인의 열린 표 3 · 이 주소의 1시간 30) — 받은 명령을 먼저 돌리거나 잠시 뒤 다시":
    "Too many script token pickup tickets were issued (open tickets · 3 open tickets for this sign-in · 30 per hour for this address) — use the pickup commands already received first, or try again in a while",
  // src/tools/tool-changes.ts:53
  "새 도구: {0}":
    "New tools: {0}",
  // src/tools/tool-changes.ts:54
  "인자가 바뀐 도구: {0}":
    "Tools with changed arguments: {0}",
  // src/tools/tool-changes.ts:55
  "없어진 도구: {0}":
    "Removed tools: {0}",
  // src/tools/tool-changes.ts:56
  "설명만 바뀐 도구: {0}":
    "Tools with only description changes: {0}",
  // src/tools/tool-changes.ts:58
  "허브 도구가 바뀌었습니다{0}":
    // {0} = "(<commit>)" or "" — a space before it in English
    (commit) => `The hub's tools have changed${String(commit) === '' ? '' : ` ${commit}`}`,
  // src/tools/tool-changes.ts:61
  "지금 세션의 도구 목록이 옛것일 수 있습니다 — 새 도구가 안 보이면 다음 허브 호출 때 MCP 가 다시 붙으며 새 목록을 받습니다":
    "The tool list of the current session may be outdated — if a new tool does not show up, MCP reconnects on the next hub call and receives the new list",
  // src/tools/tool-changes.ts:62
  "(그래도 없으면 MCP 를 다시 연결). 인자 · 설명은 도구 목록(tools/list)이나 대시보드 Tools 탭에서 보세요.":
    "; if it is still missing, reconnect MCP. Arguments · descriptions are in the tool list (tools/list) and on the dashboard Tools tab.",
  // src/tools/tool-effects.ts:186
  "list_reports(workspace, from_agent_id) 나 get_report(workspace, name, head=true) 로 판이 늘었는지 보세요":
    "list_reports(workspace, from_agent_id) or get_report(workspace, name, head=true) shows whether a new version was added",
  // src/tools/tool-effects.ts:187
  "list_entries(workspace, role, limit=3) 로 엔트리가 생겼는지 보세요":
    "list_entries(workspace, role, limit=3) shows whether the entry was created",
  // src/tools/tool-effects.ts:188
  "get_entry 의 status 가 acked 면 된 것입니다(다시 불러도 already)":
    "if get_entry shows status acked, it is done (calling again just returns already)",
  // src/tools/tool-effects.ts:190
  "그 자료를 읽는 get_* · list_* 툴로 반영됐는지 보세요":
    "the get_* · list_* tools that read that data show whether it was applied",
  // src/tools/unknown-args.ts:23
  "답장은 reply_message(ref_msg_id=그 번호) — send_message 는 답장 연결을 만들지 않습니다":
    "To reply, use reply_message(ref_msg_id=that number) — send_message does not create a reply link",
  // src/tools/unknown-args.ts:25
  "번호로 열 때는 id 칸입니다 — get_report(id=그 번호) · 또는 workspace + name 으로 그 이름의 최신본":
    "To open by number, the argument is id — get_report(id=that number) · or workspace + name for the latest version of that name",
  // src/tools/unknown-args.ts:27
  "옛 이름은 받지 않습니다 — 지금 이름은 include_hidden 입니다(같은 뜻)":
    "The old name is no longer accepted — the name is now include_hidden (same meaning)",
  // src/tools/unknown-args.ts:68
  "{0} 는 칸 {1}{2} 를 받지 않습니다 — 아무것도 하지 않았습니다. 받는 칸: {3}":
    "{0} does not accept {1}{2} — nothing was done. Accepted arguments: {3}",
  // src/tools/unknown-args.ts:66
  " 외 {0}개":
    " and {0} more",
  // src/util/secret-shapes.ts:33
  "개인 키(PEM)":
    "private key (PEM)",
  // src/util/secret-shapes.ts:36
  "AWS 액세스 키":
    "AWS access key",
  // src/util/secret-shapes.ts:39
  "GitHub 토큰":
    "GitHub token",
  // src/util/secret-shapes.ts:42
  "GitHub 토큰(fine-grained)":
    "GitHub token (fine-grained)",
  // src/util/secret-shapes.ts:45
  "Anthropic API 키":
    "Anthropic API key",
  // src/util/secret-shapes.ts:48
  "OpenAI API 키":
    "OpenAI API key",
  // src/util/secret-shapes.ts:51
  "Slack 토큰":
    "Slack token",
  // src/util/secret-shapes.ts:55
  "허브 토큰(MCP 로그인 · 기기 · 스크립트)":
    "hub token (MCP sign-in · device · script)",
  // src/util/secret-shapes.ts:250
  "(가린 키)":
    "(masked key)",
  // src/util/secret-shapes.ts:325
  "메시지는 고치거나 지울 길이 없습니다(툴 · 대시보드 모두)":
    "There is no way to edit or delete a message (neither by tools nor on the dashboard)",
  // src/util/secret-shapes.ts:328
  "리포트 판은 지울 수 없습니다(append-only) — 새 판에서 빼도 이 판에는 남습니다":
    "A report version cannot be deleted (append-only) — leaving it out of a new version still keeps it in this version",
  // src/util/secret-shapes.ts:331
  "set_context 로 덮어쓰거나 delete_context 로 지워도 직전 값이 스냅샷(키당 최근 {0}개)에 남습니다":
    "Even if you overwrite it with set_context or delete it with delete_context, the previous value stays in the snapshots (the latest {0} per key)",
  // src/util/secret-shapes.ts:355
  "키처럼 보이는 글({0})이 {1} 의 {2}번째 글자{3}에 있습니다 — ":
    "Text that looks like a key ({0}) is at character {2} of {1}{3} — ",
  // src/util/secret-shapes.ts:355
  " 등 {0}곳":
    " ({0} spots in all)",
  // src/util/secret-shapes.ts:356
  "쓰기는 막지 않았고 이미 저장됐습니다(허브 DB 에 평문 · 대시보드에 보임). {0}. ":
    "the write was not blocked and is already saved (plain text in the hub DB · visible on the dashboard). {0}. ",
  // src/util/secret-shapes.ts:357
  "진짜 키라면 발급한 곳에서 폐기 · 재발급하세요(키가 아니면 무시해도 됩니다).":
    "If it is a real key, revoke · reissue it where it was issued (if it is not a key, you may ignore this).",
};
