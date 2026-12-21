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
  "이미 폐기된 카드입니다.":
    "This card is already dropped.",
  "승인 완료나 폐기된 카드만 다시 열 수 있습니다(지금 {0}).":
    "Only a done or dropped card can be reopened (now {0}).",
  "멈춘 카드만 풀 수 있습니다 — 실행 중이고 맡은 에이전트가 {0}시간 넘게 소식이 없는 카드.":
    "Only a stalled card can be unstalled — a card in doing whose holder has been silent for more than {0} hours.",
  // src/kanban/store.ts
  "워크스페이스 {0} 에 카드 #{1} 가 없습니다.":
    "Workspace {0} has no card #{1}.",
  "lane 은 {0} 중 하나입니다.":
    "lane is one of {0}.",
  "checklist 나 body 중 하나는 있어야 합니다.":
    "Give checklist or body (at least one).",
  "카드 #{0} 가 방금 바뀌었습니다 — 다시 읽고 하세요.":
    "Card #{0} just changed — read it again and retry.",
  "카드 #{0} 반려 — {1}":
    "Card #{0} rejected — {1}",
  "사람이 결정 대기에서 반려했습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: {0}":
    "A person rejected it in review. The card is back in doing and you still hold it.\nComment: {0}",
  "코멘트대로 고친 뒤 submit_kanban_card 로 다시 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).":
    "Fix it as the comment says and submit it again with submit_kanban_card, or release it with release_kanban_card if you cannot (get_kanban_card shows the history).",
  "반려에는 코멘트(note)가 필요합니다 — 맡은 에이전트가 무엇을 고칠지 읽습니다.":
    "A reject needs a comment (note) — the holding agent reads it to know what to fix.",
  "폐기에는 까닭(note)이 필요합니다 — 기록에 남습니다.":
    "A drop needs a reason (note) — it stays in the history.",
  "다시 열기에는 까닭(note)이 필요합니다 — 기록에 남습니다.":
    "A reopen needs a reason (note) — it stays in the history.",
  // src/messaging/system.ts — sender label of the kanban hub notice
  "칸반":
    "Kanban",
};
