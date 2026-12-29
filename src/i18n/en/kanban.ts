// English — kanban (src/kanban/* · kanban tools · the reject notice)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const kanban: Msgs = {
  // src/kanban/rules.ts
  "{0} 가 비었습니다 — 꼭 적어야 합니다.":
    "{0} is empty — it is required.",
  "{0} 는 글이어야 합니다.":
    "{0} must be text.",
  "{0} 가 너무 깁니다({1}자 · 한도 {2}자).":
    "{0} is too long ({1} characters · limit {2}).",
  "{0} 는 글의 배열이어야 합니다.":
    "{0} must be an array of text.",
  "{0} 는 {1}개까지입니다({2}개).":
    "{0} takes up to {1} items ({2} given).",
  "{0} 한 줄은 {1}자까지입니다.":
    "One line of {0} takes up to {1} characters.",
  "checklist 는 배열이어야 합니다.":
    "checklist must be an array.",
  "checklist 의 한 줄은 글이거나 {text, done} 이어야 합니다.":
    "Each checklist line must be text or {text, done}.",
  "checklist 한 줄은 {0}자까지입니다.":
    "One checklist line takes up to {0} characters.",
  "checklist 는 {0}줄까지입니다({1}줄).":
    "checklist takes up to {0} lines ({1} given).",
  "images 는 배열이어야 합니다.":
    "images must be an array.",
  "images 의 한 줄은 {image_id, caption} 이어야 합니다.":
    "Each line of images must be {image_id, caption}.",
  "이 카드에 없는 이미지입니다: {0}":
    "This image is not on the card: {0}",
  "{0} 이(가) 붙인 이미지입니다 — 에이전트는 자기가 붙인 이미지만 뗄 수 있습니다.":
    "This image was added by {0} — an agent can take off only the images it added itself.",
  "한 카드에 이미지는 {0}장까지입니다({1}장이 됩니다).":
    "A card takes up to {0} images (this would make {1}).",
  "승인 · 반려 · 폐기 · 다시 열기 · 풀기는 사람만 대시보드에서 합니다 — 에이전트는 결정 대기로 내는 데까지입니다.":
    "Approve · reject · drop · reopen · unstall are for a person, on the dashboard — an agent goes as far as submitting a card for review.",
  "카드를 집고 · 고치고 · 내려놓고 · 내는 것은 에이전트가 합니다.":
    "Claiming, updating, releasing and submitting a card are an agent's moves.",
  "이미 {0} 가 집은 카드입니다.":
    "{0} has already claimed this card.",
  "등록/대기에 있는 카드만 집을 수 있습니다(지금 {0}).":
    "Only a card in todo can be claimed (now {0}).",
  "실행 중인 카드만 고치거나 내려놓거나 낼 수 있습니다(지금 {0}).":
    "Only a card in doing can be updated, released or submitted (now {0}).",
  "이 카드를 집은 에이전트({0})만 할 수 있습니다.":
    "Only the agent holding this card ({0}) can do that.",
  "결정 대기에 있는 카드만 승인 · 반려할 수 있습니다(지금 {0}).":
    "Only a card in review can be approved or rejected (now {0}).",
  "등록/대기나 실행 중인 카드만 폐기를 제안할 수 있습니다(지금 {0}).":
    "Only a card in todo or doing can be proposed for dropping (now {0}).",
  "폐기를 요청한 카드입니다 — 승인이 아니라 폐기하거나 계속하게(반려) 하세요.":
    "This card proposes a drop — drop it or keep it (reject) instead of approving it.",
  "이미 폐기된 카드입니다.":
    "This card is already dropped.",
  "승인 완료나 폐기된 카드만 다시 열 수 있습니다(지금 {0}).":
    "Only a done or dropped card can be reopened (now {0}).",
  "멈춘 카드만 풀 수 있습니다 — 실행 중이고 맡은 에이전트가 {0}시간 넘게 소식이 없는 카드.":
    "Only a stalled card can be unstalled — a card in doing whose holder has been silent for more than {0} hours.",
  // src/kanban/store.ts
  "워크스페이스 {0} 에 카드 #{1} 가 없습니다.":
    "Workspace {0} has no card #{1}.",
  "카드 #{0} 가 없습니다.":
    "There is no card #{0}.",
  "lane 은 {0} 중 하나입니다.":
    "lane is one of {0}.",
  "checklist · body · images · remove_images 중 하나는 있어야 합니다.":
    "Give at least one of checklist · body · images · remove_images.",
  "허브에 없는 이미지입니다: {0} — 먼저 REST POST /images 로 올리고 받은 image_id 를 적으세요.":
    "The hub has no such image: {0} — upload it first with REST POST /images and give the image_id you get.",
  "이미지마다 path 만 바꿉니다 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다":
    "change only the path for each image · on a device without the token file, issue_script_token makes it",
  "응답의 image_id 를 images 에 적습니다 · PNG · JPEG · WebP(Content-Type 도 맞게) · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다":
    "the image_id in the answer goes in images · PNG · JPEG · WebP (with the matching Content-Type) · up to 8 MB · on a device without the token file, issue_script_token makes it",
  "images 는 \"none\" 이거나 [{image_id, caption}] 배열이어야 합니다.":
    "images must be \"none\" or an array [{image_id, caption}].",
  "{0} 칸의 카드를 다른 보드로 옮기는 것은 사람만 대시보드에서 합니다.":
    "Only a person takes a card in {0} to another board, on the dashboard.",
  "옮길 보드의 참여자가 아닙니다 — 보드 주인({0})에게 참여자로 넣어 달라고 하세요.":
    "You do not take part in the board the card would go to — ask its owner ({0}) to add you.",
  "이 카드가 있는 보드의 참여자가 아닙니다 — 보드 주인({0})에게 참여자로 넣어 달라고 하세요.":
    "You do not take part in the board the card is on — ask its owner ({0}) to add you.",
  "옮길 카드의 번호를 배열로 적어야 합니다.":
    "Give the numbers of the cards to move as an array.",
  "한 번에 {0}장까지 옮깁니다({1}장).":
    "One call moves up to {0} cards ({1} given).",
  "옮길 수 없는 카드가 있어 아무것도 옮기지 않았습니다.":
    "Nothing was moved — some of the cards cannot be.",
  "그 밖에 {0}장":
    "and {0} more",
  "맡은 카드 {0}장을 사람이 다른 보드로 옮겼습니다 — {1}":
    "A person moved {0} of the cards you hold to another board — {1}",
  "까닭: {0}":
    "Why: {0}",
  "하던 대로 이어서 하기 — 카드 번호 · 칸 · 체크리스트 · 맡은 에이전트는 그대로이고 낼 때도 같은 번호를 씁니다.":
    "Carry on as before — the card number, lane, checklist and holder are the same, and you submit it with the same number.",
  "카드 #{0} 가 방금 바뀌었습니다 — 다시 읽고 하세요.":
    "Card #{0} just changed — read it again and retry.",
  "카드 #{0} 반려 — {1}":
    "Card #{0} rejected — {1}",
  "사람이 결정 대기에서 반려했습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: {0}":
    "A person rejected it in review. The card is back in doing and you still hold it.\nComment: {0}",
  "코멘트대로 고친 뒤 submit_kanban_card 로 다시 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).":
    "Fix it as the comment says and submit it again with submit_kanban_card, or release it with release_kanban_card if you cannot (get_kanban_card shows the history).",
  "카드 #{0} 계속하기 — {1}":
    "Card #{0} kept — {1}",
  "사람이 폐기 제안을 받아들이지 않았습니다. 카드는 등록/대기로 돌아갔고 맡은 에이전트가 없습니다.\n코멘트: {0}":
    "A person did not take the drop proposal. The card is back in todo and nobody holds it.\nComment: {0}",
  "사람이 폐기 제안을 받아들이지 않았습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: {0}":
    "A person did not take the drop proposal. The card is back in doing and you still hold it.\nComment: {0}",
  "이 일을 하려면 claim_kanban_card 로 집기(get_kanban_card 로 기록 보기).":
    "To do this work, claim it with claim_kanban_card (get_kanban_card shows the history).",
  "코멘트대로 이어서 한 뒤 submit_kanban_card 로 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).":
    "Carry on as the comment says and submit it with submit_kanban_card, or release it with release_kanban_card if you cannot (get_kanban_card shows the history).",
  "반려에는 코멘트(note)가 필요합니다 — 맡은 에이전트가 무엇을 고칠지 읽습니다.":
    "A reject needs a comment (note) — the holding agent reads it to know what to fix.",
  "폐기에는 까닭(note)이 필요합니다 — 기록에 남습니다.":
    "A drop needs a reason (note) — it stays in the history.",
  "다시 열기에는 까닭(note)이 필요합니다 — 기록에 남습니다.":
    "A reopen needs a reason (note) — it stays in the history.",
  // src/messaging/system.ts — sender label of the kanban hub notice
  "칸반":
    "Kanban",
  // src/kanban/report.ts — the live kanban report
  "등록/대기":
    "To do",
  "결정 대기{0}":
    "Review{0}",
  "실행 중":
    "Doing",
  "승인 완료":
    "Done",
  "드랍/폐기":
    "Dropped",
  "에이전트가 집기를 기다린다":
    "Waiting for an agent to claim it",
  "맡은 에이전트가 일하는 중":
    "The holding agent is working on it",
  "사람의 결정을 기다린다":
    "Waiting for a person's decision",
  "사람이 승인했다":
    "Approved by a person",
  "진행률에서 뺀다":
    "Left out of the progress",
  "{0}분":
    "{0} min",
  "{0}시간":
    "{0} h",
  "{0}일 {1}시간":
    "{0} d {1} h",
  "칸반 · 실시간":
    "Kanban · live",
  "칸반 현황":
    "Kanban status",
  "기본 보드":
    "Default board",
  "보관한 보드":
    "archived board",
  "열 때마다 칸반 보드에서 새로 그린 리포트입니다 — 저장하지 않으니 여기서는 고칠 수 없습니다. 카드는 칸반 탭에서만 바뀝니다.":
    "Drawn from the kanban board each time it opens — it is never stored, so it cannot be edited here. Cards change only on the Kanban tab.",
  "전체 카드":
    "All cards",
  "멈춤":
    "Stalled",
  "진행률 — 승인 완료 ÷ (전체 − 폐기)":
    "Progress — done ÷ (all − dropped)",
  "보드 전체":
    "Whole board",
  "{0} / {1} — 폐기 {2}장은 뺀다":
    "{0} / {1} — the {2} dropped are left out",
  "셀 카드가 없습니다":
    "No cards to count",
  "실행 중 카드의 체크리스트":
    "Checklists of the cards in doing",
  "체크리스트 없음":
    "No checklist",
  "실행 중 카드 {0}장 중 {1}장만 그렸습니다 — 나머지는 칸반 탭에서 봅니다.":
    "Drawn {1} of the {0} cards in doing — see the rest on the Kanban tab.",
  "{0} 실행 중 {1}장(모든 보드)":
    "{0} doing {1} (all boards)",
  "결정 대기 {0}장":
    "{0} in review",
  "WIP 경고(막지 않음) — {0}":
    "WIP warning (nothing is blocked) — {0}",
  "진행":
    "Progress",
  "칸마다 지금 몇 장인지 — 위에서 아래로 일이 흐른다.":
    "How many cards each lane holds now — work flows from top to bottom.",
  "에이전트":
    "Agents",
  "아직 카드를 맡은 에이전트가 없습니다 — 등록/대기 카드는 에이전트가 집으면 여기 나옵니다.":
    "No agent holds a card yet — a card in to do shows up here once an agent claims it.",
  "에이전트마다 맡은 카드":
    "Cards each agent holds",
  "에이전트 {0}곳 중 카드가 많은 {1}곳만 그렸습니다.":
    "Drawn the {1} agents with the most cards, of {0}.",
  "최근 {0}일":
    "Last {0} days",
  "카드 기록(고칠 수 없는 사건 표)에서 날마다 다시 센다 — 날짜는 허브 PC 의 시각.":
    "Counted again for each day from the card history (an append-only event table) — dates in the hub PC's time.",
  "하루에 승인된 카드":
    "Cards approved per day",
  "칸별 카드 수 — 그날이 끝날 때(오늘은 지금)":
    "Cards in each lane — at the end of the day (today: now)",
  "오래 기다린 결정 대기 카드":
    "Cards waiting longest in review",
  "맡은 에이전트":
    "Holder",
  "기다린 시간":
    "Waiting",
  "폐기 요청 — {0}":
    "Drop request — {0}",
  "결정 대기 {0}장 중 오래된 {1}장만 적었습니다.":
    "Listed the {1} oldest of the {0} cards in review.",
  "결정을 기다리는 카드가 없습니다.":
    "No card is waiting for a decision.",
  "멈춘 카드 — 맡은 에이전트가 오래 소식이 없다(사람이 칸반 탭에서 푼다)":
    "Stalled cards — the holder has been silent too long (a person unstalls them on the Kanban tab)",
  "소식 없음":
    "Silent for",
  "멈춘 카드 {0}장 중 {1}장만 적었습니다.":
    "Listed {1} of the {0} stalled cards.",
  "멈춘 카드가 없습니다.":
    "No card is stalled.",
  "칸반 현황 — {0}":
    "Kanban status — {0}",
  "저장하지 않는 리포트 · 기준 시각 {0} · 카드는 칸반 탭에서만 바뀐다":
    "A report that is never stored · as of {0} · cards change only on the Kanban tab",
  // src/kanban/rules.ts — boards (plan v4)
  "사람":
    "a person",
  "보관한 보드입니다 — 읽기만 됩니다(꺼내는 것은 사람이 대시보드에서 합니다).":
    "This board is archived — it is read only (a person takes it out of the archive on the dashboard).",
  "보관한 보드를 꺼내는 것은 사람만 대시보드에서 합니다.":
    "Only a person takes a board out of the archive, on the dashboard.",
  "보관한 보드가 아닙니다.":
    "This board is not archived.",
  "보드 주인({0})만 이름 · 목적 · 참여자를 고치고 보관할 수 있습니다.":
    "Only the board owner ({0}) can change its name · purpose · participants or archive it.",
  "실행 중 {0}장 · 결정 대기 {1}장이 남아 보관할 수 없습니다 — 끝내거나 내려놓은 뒤 보관하세요.":
    "{0} cards in doing · {1} in review are left, so the board cannot be archived — finish or release them first.",
  "이 보드의 참여자만 카드를 올리고 집을 수 있습니다 — 보드 주인({0})에게 참여자로 넣어 달라고 하세요.":
    "Only participants of this board raise and claim cards on it — ask the board owner ({0}) to add you.",
  "{0} 를 넣기와 빼기에 함께 적었습니다.":
    "{0} is in both add and remove.",
  "보드 주인은 참여자에서 뺄 수 없습니다.":
    "The board owner cannot be removed from its participants.",
  // src/kanban/store.ts — boards
  "워크스페이스 {0} 에 보드 {1} 가 없습니다(list_kanban_boards).":
    "Workspace {0} has no board {1} (list_kanban_boards).",
  "board_id 가 필요합니다(list_kanban_boards).":
    "board_id is required (list_kanban_boards).",
  "워크스페이스 {0} 에 열린 보드가 없습니다 — create_kanban_board 로 먼저 만드세요.":
    "Workspace {0} has no open board — create one first with create_kanban_board.",
  "워크스페이스 {0} 에 열린 보드가 {1}개 있습니다 — board_id 로 하나를 고르세요(list_kanban_boards).":
    "Workspace {0} has {1} open boards — pick one with board_id (list_kanban_boards).",
  "워크스페이스 {0} 에 이름이 {1} 인 보드가 이미 있습니다(보관한 보드 포함).":
    "Workspace {0} already has a board named {1} (archived boards included).",
  "워크스페이스 {0} 의 에이전트가 아닙니다: {1} — 참여자는 같은 워크스페이스의 에이전트만 넣습니다.":
    "Not agents of workspace {0}: {1} — participants come from the same workspace only.",
  "name · purpose · add · remove 중 하나는 있어야 합니다.":
    "Give at least one of name · purpose · add · remove.",
};
