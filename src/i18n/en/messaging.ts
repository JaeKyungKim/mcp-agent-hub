// English — messages (src/messaging/*) · inbox check facts (inbox.ts — instructions · read_messages next_check · root index)
// Keys = the Korean originals (tr`…` · {0} {1} … = values).
import type { Msgs } from '.';

export const messaging: Msgs = {
  '<내 에이전트 ID>': '<your agent ID>',
  '응답 {"pending": N, "latestMsgId": M} — 개수만 답하고 쓰기·읽음 처리·MCP 세션이 없습니다.':
    'Response {"pending": N, "latestMsgId": M} — it answers counts only, with no writes · no mark-as-read · no MCP session.',
  '{0} 없는 ID 는 HTTP 404 {"error": ...}(0건이 아닙니다) · 연결 실패·5xx 는 일시 오류입니다.':
    '{0} An unknown ID is HTTP 404 {"error": ...} (not 0 messages) · a connection failure · 5xx is a temporary error.',
  // read_messages next_check.how — the Korean is an instruction; English states the same facts (#2201 ② "what it does · when")
  'read_messages 를 반복해서 부르지 말고 이 주소를 GET 하세요(curl 로 충분합니다). ':
    'This URL answers a GET (curl is all it needs) instead of repeated read_messages calls. ',
  'pending 이 1 이상일 때만 read_messages 를 부르세요. ': 'read_messages has something to deliver only when pending is 1 or more. ',
  '없는 ID 면 HTTP 404 {"error": ...} 입니다 — 0 으로 읽지 말고 멈추세요(연결 실패·5xx 는 잠시 뒤 다시).':
    'An unknown ID is HTTP 404 {"error": ...} — that is not 0, and waiting on it never ends (a connection failure · 5xx is temporary).',
  // ── 11-14 C · D 에서 더한 것 ──
  // src/messaging/deliver.ts:50
  "발신자 {0}가 워크스페이스 {1}에 존재하지 않습니다.":
    "Sender {0} does not exist in workspace {1}.",
  // src/messaging/deliver.ts:53 (+1)
  "발신자 {0}는 삭제된 에이전트입니다.":
    "Sender {0} is a deleted agent.",
  // src/messaging/deliver.ts:64
  "다음 수신자가 워크스페이스 {0}에 존재하지 않습니다: {1}":
    "These recipients do not exist in workspace {0}: {1}",
  // src/messaging/direct.ts:50
  "발신자 {0}가 존재하지 않습니다.":
    "Sender {0} does not exist.",
  // src/messaging/direct.ts:63
  "자기 자신에게는 DM을 보낼 수 없습니다.":
    "You cannot send a DM to yourself.",
  // src/messaging/direct.ts:78
  "다음 수신자가 존재하지 않거나 삭제됨: {0}":
    "These recipients do not exist or were deleted: {0}",
  // src/messaging/read-one.ts:42
  "메시지 #{0} 가 없습니다.":
    "Message #{0} does not exist.",
  // src/messaging/read-one.ts:62
  "메시지 #{0} 는 허브 알림이고 워크스페이스 {1} 의 에이전트가 받은 것이 아닙니다.":
    "Message #{0} is a hub notice and was not received by an agent of workspace {1}.",
  // src/messaging/read-one.ts:63
  "메시지 #{0} 는 워크스페이스 {1} 의 것이 아닙니다(다른 워크스페이스의 메시지는 열 수 없습니다).":
    "Message #{0} is not in workspace {1} (messages of another workspace cannot be opened).",
  // src/messaging/system.ts:33
  "머신 잠금":
    "Machine lock",
  // src/messaging/system.ts:34
  "도구 바뀜":
    "Tools changed",
  // src/messaging/system.ts:54
  "[허브 알림 · {0}] {1}\n{2}\n할 일: {3}":
    "[Hub notice · {0}] {1}\n{2}\nTo do: {3}",
  // src/messaging/system.ts:103
  "\"<내 워크스페이스>\"":
    "\"<your workspace>\"",
  // src/messaging/system.ts:107
  "{0} 는 허브가 보내는 수신 전용 창구라 답장을 받지 않습니다. ":
    "{0} is a receive-only channel the hub sends from, so it does not accept replies. ",
  // src/messaging/system.ts:109
  "이 알림에 따른 할 일은 알림 본문의 '할 일' 줄에 있습니다: get_message(msg_id={0}, workspace={1}).":
    "This notice's 'To do' line holds the step it reports: get_message(msg_id={0}, workspace={1}).",
  // src/messaging/system.ts:110
  "받은 알림에 따른 할 일은 그 알림 본문의 '할 일' 줄에 있습니다.":
    "A received notice's 'To do' line holds the step it reports.",
  // src/messaging/unread-guard.ts:30
  "안 읽은 메시지가 {0}건 있어 보내지 않았습니다. read_messages 로 받아 확인한 뒤 다시 보내세요.":
    "Not sent because there are unread messages ({0}). Receive them with read_messages and check them, then send again.",
  // src/tools/read-messages.ts:27
  " msg_id {0} 는 본문({1}자)이 길어 앞 {2}자만 실었습니다 — ":
    " The body of msg_id {0} is long ({1} characters), so only its first {2} characters are included — ",
  // src/tools/read-messages.ts:28
  "나머지는 get_message(msg_id={0}, workspace=\"{1}\", offset={2}).":
    "get the rest with get_message(msg_id={0}, workspace=\"{1}\", offset={2}).",
  // src/tools/read-messages.ts:58
  "최신 {0}건만 실었습니다(조회 {1}건).":
    "the hub included only the newest {0} of the {1} queried messages.",
  // src/tools/read-messages.ts:60
  " 더 오래된 것 이어 받기: read_messages(agent_id=\"{0}\", last_n={1}, before_id={2}":
    " Continue with older ones: read_messages(agent_id=\"{0}\", last_n={1}, before_id={2}",
  // src/tools/read-messages.ts:63
  " mark_read 는 실린 것만 읽음 처리했습니다.":
    " mark_read marked only the included messages as read.",
  // src/tools/read-messages.ts:81
  "미읽 {0}건을 통째로 보내면 {1}자라 허브의 응답 한도를 넘습니다(한도 {2}자) — ":
    "Sent whole, the unread messages ({0}) would be {1} characters, which exceeds the hub's response limit ({2} characters) — ",
  // src/tools/read-messages.ts:82
  "오래된 {0}건만 싣고 그것만 읽음 처리했습니다.":
    "the hub included only the oldest {0} and marked only those as read.",
  // src/tools/read-messages.ts:84
  " 남은 {0}건은 미읽 그대로입니다 — read_messages(agent_id=\"{1}\") 를 다시 부르면 이어서 받습니다.":
    " The rest ({0}) stay unread — calling read_messages(agent_id=\"{1}\") again continues with them.",
  // src/tools/read-messages.ts:134
  "에이전트 {0} 는 지워졌습니다(delete_agent) — 받은편지함을 읽을 수 없고 새 메시지도 오지 않습니다. 같은 ID 로는 다시 등록할 수 없습니다(새 ID = register_agent).":
    "Agent {0} was deleted (delete_agent) — its inbox cannot be read and no new messages arrive. The same ID cannot be registered again (new ID = register_agent).",
  // src/tools/read-messages.ts:143
  "mark_read 는 last_n 과 함께만 씁니다. last_n 없는 기본 호출은 미읽만 받아 항상 읽음 처리합니다.":
    "mark_read is used only together with last_n. The default call without last_n receives only unread messages and always marks them as read.",
  // src/tools/read-messages.ts:150
  "before_id 는 last_n 과 함께만 씁니다(조회 이어 받기). 미읽 기본 호출은 다시 부르면 남은 것을 이어서 받습니다.":
    "before_id is used only together with last_n (to continue a lookup). The default unread call continues with the remaining ones when called again.",
  // src/tools/read-messages.ts:157
  "<자기 워크스페이스>":
    "<your workspace>",
  // src/tools/reply-message.ts:42
  "원본 메시지 {0}가 존재하지 않습니다.":
    "Original message {0} does not exist.",
  // src/tools/reply-message.ts:75
  "#{0} 는 워크스페이스 {1} 의 {2}이고 {3} 는 그 메시지를 보내거나 받지 않았습니다 — ":
    "#{0} is a {2} in workspace {1}, and {3} neither sent nor received it — ",
  // src/tools/reply-message.ts:75
  "메시지":
    "message",
  // src/tools/reply-message.ts:76
  "DM 이나 다른 워크스페이스의 메시지에는 그 메시지를 받았거나 보낸 에이전트만 답할 수 있습니다.":
    "only an agent that sent or received a DM or a message of another workspace can reply to it.",
  // src/tools/reply-message.ts:99
  "DM(또는 다른 워크스페이스의 메시지)에 답해 DM 으로 보냈습니다(flow 그래프 비표시 · 받는 쪽은 read_messages 로 받습니다).":
    "Replied to a DM (or a message of another workspace), so it was sent as a DM (not shown in the flow graph · the recipient receives it with read_messages).",
  // src/tools/send-direct-message.ts:80
  "DM은 flow 그래프에 표시되지 않습니다. 수신측은 read_messages로 확인합니다.":
    "DMs are not shown in the flow graph. The recipient checks them with read_messages.",
};
