// English — tech registry (src/tech/* · tech tools)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const tech: Msgs = {
  // src/tech/category-nodes.ts:116
  "path가 비어 있습니다.":
    "path is empty.",
  // src/tech/category-nodes.ts:119
  "경로 \"{0}\"를 노드로 만들 수 없습니다.":
    "Cannot make path \"{0}\" into a node.",
  // src/tech/category-nodes.ts:127
  "경로 \"{0}\" 노드를 확인할 수 없습니다.":
    "Cannot confirm the node for path \"{0}\".",
  // src/tech/category-nodes.ts:139 (+1)
  "카테고리 \"{0}\"를 찾을 수 없습니다.":
    "Category \"{0}\" not found.",
  // src/tech/category-nodes.ts:144
  "새 이름은 단일 세그먼트여야 합니다('/' 불가).":
    "The new name must be a single segment (no '/').",
  // src/tech/category-nodes.ts:155
  "부모 경로 \"{0}\"를 찾을 수 없습니다.":
    "Parent path \"{0}\" not found.",
  // src/tech/category-nodes.ts:166
  "이동 시 사이클이 발생합니다(자기 자신/자손을 부모로 지정할 수 없음).":
    "The move would create a cycle (a node cannot take itself or a descendant as its parent).",
  // src/tech/category-nodes.ts:170
  "부모 아래 이미 \"{0}\" 형제가 있습니다.":
    "A sibling \"{0}\" already exists under the parent.",
  // src/tech/category-nodes.ts:196
  "삭제 mode {0} 는 없습니다 — {1} 중 하나(생략 = block).":
    "There is no delete mode {0} — mode is one of {1} (omitted = block).",
  // src/tech/category-nodes.ts:217
  "카테고리 \"{0}\"에 자식 {1}개·소속 tech {2}개가 있습니다. reassign 또는 cascade 모드로 삭제하세요.":
    "Category \"{0}\" has sub-categories ({1}) · member tech ({2}). Delete it with reassign or cascade mode.",
  // src/tech/category-nodes.ts:237
  "reassign 모드에는 대상 경로가 필요합니다.":
    "reassign mode requires a target path.",
  // src/tech/category-nodes.ts:239
  "reassign 대상 \"{0}\"를 찾을 수 없습니다.":
    "reassign target \"{0}\" not found.",
  // src/tech/category-nodes.ts:240
  "reassign 대상이 삭제 대상 서브트리 안에 있습니다.":
    "The reassign target is inside the subtree being deleted.",
  // src/tools/tech/curate.ts:62
  "tech_key가 비어 있습니다.":
    "tech_key is empty.",
  // src/tools/tech/curate.ts:63
  "title이 비어 있습니다.":
    "title is empty.",
  // src/tools/tech/curate.ts:74
  "카테고리 \"{0}\"의 루트가 등록된 루트 카테고리가 아닙니다. 새 루트는 set_tech_category로 먼저 생성하세요.":
    "The root of category \"{0}\" is not a registered root category. Create the new root with set_tech_category first.",
  // src/tools/tech/curate.ts:100
  "자기 자신을 supersedes 할 수 없습니다.":
    "A node cannot list itself in supersedes.",
  // src/tools/tech/curate.ts:102
  "supersedes 대상 tech_key \"{0}\"가 없습니다.":
    "The supersedes target tech_key \"{0}\" does not exist.",
  // src/tools/tech/curate.ts:192 (+7)
  "tech_key \"{0}\"가 없습니다.":
    "tech_key \"{0}\" does not exist.",
  // src/tools/tech/curate.ts:275
  "new_key가 비어 있습니다.":
    "new_key is empty.",
  // src/tools/tech/curate.ts:284
  "tech_key \"{0}\"는 이미 다른 노드가 사용 중입니다.":
    "tech_key \"{0}\" is already used by another node.",
  // src/tools/tech/curate.ts:316
  "review_date 는 YYYY-MM-DD 날짜입니다(예: 2026-12-01) — 아무것도 바꾸지 않았습니다.":
    "review_date is a YYYY-MM-DD date (e.g. 2026-12-01) — nothing was changed.",
  // src/tools/tech/curate.ts:359
  "{0}/{1}는 folder 노드입니다 — guide 노드에만 링크할 수 있습니다.":
    "{0}/{1} is a folder node — links can go only to guide nodes.",
  // src/tools/tech/curate.ts:445
  "변경 없음 — related 집합이 동일해 갱신하지 않았습니다(updatedAt 불변).":
    "No change — the related set is identical, so nothing was updated (updatedAt unchanged).",
  // src/tools/tech/curate.ts:456
  "관련 링크만 갱신했습니다 — 콘텐츠·상태·supersedes는 불변. 링크는 tech_id로 저장되어 대상 rename에도 유지됩니다.":
    "Updated only the related links — content · status · supersedes unchanged. Links are stored as tech_id, so they survive a rename of the target.",
  // src/tools/tech/read.ts:49
  "이 기술 노드":
    "this tech node",
  // src/tools/tech/read.ts:50
  "대시보드 Tech 탭(REST GET /tech/{0})":
    "the dashboard Tech tab (REST GET /tech/{0})",
  // src/tools/tech/read.ts:103
  "q(검색어)가 비어 있습니다.":
    "q (search term) is empty.",
  // src/tools/tech/usage.ts:29 (+1)
  "{0}가 존재하지 않습니다.":
    "{0} does not exist.",
  // src/tools/tech/usage.ts:30 (+1)
  "{0}는 삭제됨.":
    "{0} is deleted.",
  // src/tools/tech/_shared.ts:89
  "이 큐레이터 쓰기는 이 허브에 로그인한 세션만 할 수 있습니다.":
    "Only sessions logged in to this hub can make this curator write.",
};
