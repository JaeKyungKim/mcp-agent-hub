# DESIGN — anchor 도구 개선 요청 중 큰 기능 다섯 (초안 · 2026-10-19)

> 상태: **설계 초안 · 소유자 결정 전**. 근거 = anchor(team-a-proj_a-mac) DM **#7610**(10-19 · 답 불요). 소유자 결정(10-19): 요청 중 작은 것 셋은 이번 배포에 넣고(아래 0절), **큰 기능은 설계 먼저**.
> 숫자는 10-19 라이브 DB 를 읽기 전용으로 잰 그날 값이다(결정 근거로만 적는다 — 구현 단계에서 재는 명령을 둔다).

## 0. 이미 한 것(이번 배포 묶음 · dev)
| 요청 | 한 것 | 커밋 |
|---|---|---|
| ① 모르는 인자 거절 | 모든 툴 — `unknown_arguments`(칸 이름 · 받는 칸 · 힌트) · 핸들러 전에 거절 | `6ba7efc` |
| ② 배포 때 새 · 바뀐 도구 알림 | 기동 때 지난 도구 지문과 견줘 `hub:tools` 알림(새 · 없어짐 · 인자 바뀜) | `b86867c` |

남은 넷 = ③ 큰 블록 읽기 · 고치기 · ④ search_hub 메시지 색인 · ⑤ get_flow_graph 거르기 · ⑧ get_session_summary 수(⑥ · ⑦ · ⑨ 는 그 기능을 10-28 걷으며 이 글에서도 지웠다 · 소유자).

~~권장 순서(작은 것부터): ⑧ → ⑤ → ③ → ④~~ → **리뷰(아래 끝 절)로 바꿈: ③ 읽기 → ③ 고치기 → ⑧ → ④ → ⑤** (쓰임새 · 코드 사실로 다시 봄).

---

## ⑧ get_session_summary 의 수 (작음)
**지금(코드)**: `src/tools/get-session-summary.ts` — 이미 **에이전트 기준**이다(세션 id 는 그대로 돌려줄 뿐). 그런데 `sent_count` · `received_count` 는 **`last_n`(기본 20 · 최대 200)으로 자른 목록의 길이**이고 `pending_count` 도 그 안에서만 센다 → "오늘 sent 3 · received 3" 처럼 전체 수가 아닌 값이 전체 수처럼 읽힌다. 부를 때마다 `touchAgent`(쓰기).
**안(권장)**: 지금 칸은 바이트까지 그대로 두고 `totals: {sent, received, pending}`(전체) 와 선택 인자 `since`(ISO · 그 뒤만 센다 — "오늘") 를 더한다. 셈은 색인으로(`messages(from_agent_id)` · `message_targets(to_agent_id, status)`) — messages 전량 스캔 금지 규칙(content 뒤 칸을 읽지 않는다)을 지킨다.
**결정**: `since` 를 둘지 · 옛 `*_count` 칸 설명을 "최근 n 건 안의 수"로 고칠지(값은 그대로).

## ⑤ get_flow_graph 거르기 (작음~중간)
**지금**: MCP `get_flow_graph(workspace)` 는 그 워크스페이스의 노드 전부 + **엣지 전부**를 준다. 엣지는 메시지 받는 쪽마다 하나(`src/messaging/deliver.ts`)라 team-a 는 노드 16 · **엣지 10,646** → 약 156만 자로 늘 `response_too_large`(가드가 잡는 유일한 툴 · 3주 호출 0). REST `GET /flow-graph` 는 **짝마다 최신 엣지 하나**만 남기고 ETag/304 를 거는데, **MCP 와 서비스 함수를 나눠 쓰지 않는다**(라우트에 쿼리가 따로 — 루트 규칙 "같은 일을 하는 MCP 툴과 같은 서비스 함수" 위반).
**안(권장)**:
1. 서비스 함수 하나(`src/flow/graph.ts`)로 REST 와 MCP 가 같은 쿼리를 쓴다.
2. MCP 에 선택 인자: `mode: 'pairs'`(짝마다 최신 엣지 + 그 짝의 메시지 수 · 마지막 시각 — 대시보드가 그리는 그래프와 같다) · `since` / `until` · `agent`(그 에이전트가 낀 엣지만) · `limit`(최신부터 · `next_before_id`). 인자 없이 부르면 예전과 같다(툴 공통 규약 "무엇을 돌려주는지는 바꾸지 않는다").
3. `NARROW_HINTS` 의 get_flow_graph 안내를 이 인자들로 바꾼다.
**결정**: 기본을 그대로 둘지(권장) · `pairs` 를 기본으로 바꿀지(응답 모양이 바뀐다).

## ③ 큰 블록 읽기 · 고치기 (중간)
**지금**: `get_report(blocks=[i])` 는 크기 확인 없이 블록 통째 — 블록 하나가 한도(4만 자)를 넘으면 가드가 `response_too_large` 로 바꿔 **읽을 길이 없다**(REST 로만). 10-19 실측: 통째로 못 읽는 최신본 116 중 **82** 에 그런 블록이 있다(96 개 · code 93 · section 2 · conclusion 1). anchor #1175 는 블록 8 = 149,908 B · 블록 7 = 77,351 B. `update_report_blocks` 는 블록 통째 교체라 한 줄 고칠 때도 77~150 KB 를 보낸다. 등록 경고 `block_too_large_to_read` 가 새로 생기는 것을 알리기는 한다(막지 않음).
**안(권장)**:
- **읽기** — `get_report(…, block=i, field, offset?, max_chars?)`: 그 블록의 **글 칸 하나**를 창으로(`get_message` 와 같은 `sliceText` · 기본 20,000 · 최대 100,000 · `content_size` · `offset` · `next_offset` 늘 실음). `field` = 블록 안 경로(`content` · `body` · `body[2]` · `items[3].detail` · `rows`). `rows` 는 글이 아니라 줄 범위(`row_offset` · `row_limit`). 색인 모드의 `block_index` 에 큰 블록마다 `fields: [{path, size}]` 를 붙여 무엇을 창으로 받을지 고르게 한다.
- **고치기** — `update_report_blocks` 에 연산 둘:
  - `{op: "edit_text", i, field, offset, delete, insert, expect}` — 글 칸 안을 잘라 바꾼다. `expect` = 지울 글(필수 · 다르면 `op_target_mismatch` — 번호 실수를 잡던 `expect_type` 과 같은 결). 바탕 판 확인(base_id)은 그대로라 남이 그 사이 고쳤으면 이미 막힌다.
  - `{op: "replace_rows", i, field: "rows", from, to, rows}` — 표 줄 범위 바꾸기.
  - 둘 다 결과 블록은 `reportDataSchema` 를 지나고, 같은 블록에 통째 replace 와 섞지 못한다(`op_conflict`).
- 대안: 섹션 안쪽 경로(v2)는 효과가 작다(큰 블록 중 섹션 2) · "큰 블록을 만들지 않게"는 경고로 이미 하고 있다(원문은 파일 보관소에 두고 블록엔 요약 + 파일 id).
**결정**: 글 위치를 글자(offset)로 셀지 줄(line)로 셀지(diff · 패치 원문은 줄이 자연스럽다 — 권장: 둘 다 받되 응답은 글자) · 고치기까지 이번에 할지(읽기만 먼저도 가능).

## ④ search_hub 메시지(+엔트리) 색인 (큼)
**지금**: 색인 = context · report 뿐(`NOT_INDEXED` = entries · messages · feature_guides · tech — 늘 알린다 · 왜 뺐는지 적힌 곳은 없다). FTS5 external content + DB 트리거(`search_chunks` → `search_fts` · 0021) · 쓰기 훅은 호출부 트랜잭션 안. 리포트 색인을 넣을 때 +4.34MB(청크 2,702). anchor: 결정 근거의 대부분이 메시지에 있다(10-16 "cargo tree 대신"은 DM 에만 있어 0 건).
**크기(10-19)**: 메시지 7,608 건 · 본문 1,565만 자(team-a 5,505 · 72%) · 30일 2,644 건 · 엔트리 840 건 · 요약 82만 자.
**안(권장)**:
- 청크 = 메시지 하나(긴 본문은 4,000자 단위로 나눔) · `kind='message'` · `ref='#<msg_id>'` · `open = get_message(msg_id, workspace)`. 엔트리도 같은 길(`kind='entry'` · `open = get_entry`) — 작고(82만 자) 인계 결정이 거기 있다.
- **누가 보나** — 메시지는 워크스페이스 메시지(그 워크스페이스 누구나 `get_message` 로 연다)와 DM(보낸 쪽 · 받는 쪽)이 다르다. DM 은 받는 쪽 워크스페이스마다 청크를 하나씩 둬서 `scope=workspace` 검색이 자기 워크스페이스에 온 DM 을 찾게 한다(`get_message` 의 격리 규칙과 같게 — 자기신고 신원이라 보안 경계가 아니라 실수 방지). `hub:` 허브 알림은 색인하지 않는다.
- **쓰기 비용** — 보내기(`deliver` · `deliverDirect`)의 트랜잭션 안에서 청크를 쓴다 → 메시지 쓰기가 FTS 삽입만큼 느려진다. 구현 1단계에서 사본으로 잰다(메시지 쓰기 p50 · p99 · 색인 크기 · 되채우기 시간 — `scripts/backfill-search-index.ts` 확장).
- **되채우기** — 전량(7,608) 또는 최근 N일. 전량이 FTS 로 약 15~30MB 로 예상(사본에서 잰다).
**결정**: 메시지만 · 엔트리도(권장 둘 다) · 전량 · 최근 N일 · DM 을 받는 쪽 워크스페이스에도 둘지(권장) · 이 기능에 마이그레이션(색인 kind 늘림은 스키마 변경 없음 — 되채우기만)을 받아들일지.

---

## 리뷰 (2026-10-19 · 쓰임새 · 코드 사실로 순서와 작업 내역을 다시 봄 — 소유자 요청)
**쓰임새**(로그 10-01~10-19 `Calls(5m)` 합 · 라이브 읽기 전용):
| 기능 | 관련 툴 호출 | 그 밖의 근거 |
|---|---|---|
| ③ 큰 블록 | get_report 836 · update_report_blocks 5(새) | 큰 블록 있는 최신본 82 중 **25 이름이 30일 안에 여러 번 고쳐짐**(그 이름들 30일 판 219) · anchor #1175(블록 77 · 150 KB) |
| ④ 메시지 색인 | search_hub 55 | 메시지 7,608 · 1,565만 자 · 결정 근거가 메시지에(anchor) |
| ⑧ 세션 요약 수 | get_session_summary **2** | 수가 틀리게 읽힘(정확성) |
| ⑤ flow_graph | get_flow_graph **2** | 대시보드는 REST 를 쓴다 |
⇒ "작은 것부터"(⑧ · ⑤ 먼저)는 **쓰임새가 거의 없는 것부터**였다. 값어치(쓰임새) ÷ 비용으로 다시 줄 세운다.

**코드 사실에서 나온 고칠 점**(설계 본문의 안을 이대로 만들면 틀리거나 막힌다):
1. ③ ⛔ **부분 응답의 머리가 크다** — 부분 응답(색인 · 블록 · 창)은 제목 · meta 를 통째로 싣는데 #1175 는 **제목 2,183자 + meta 21,504자 = 머리 23,743자**다. 2만 자 창 + 머리 = 한도(4만) 초과 → 설계대로면 anchor 가 고치려는 바로 그 리포트에서 창 읽기가 `response_too_large` 다. ⇒ 창 모드(그리고 색인 · 블록 모드도)에서 머리를 줄인다: 제목 앞 160자(`headText` — 목록 응답과 같은 부품) · meta 는 키와 크기만(`meta_keys: [{key, size}]`) · 전체 머리는 `head=true` 로 따로. 창 크기 상한 = `REPORT_SAFE_CHARS` − 줄인 머리 − 여유(고정 20,000 이 아니라 계산).
2. ③ 창 상한 — `get_message` 의 `MAX_TEXT_CHARS`(100,000)를 그대로 쓰면 가드가 거절한다(4만). 리포트 창은 위 1 의 계산값으로 묶는다.
3. ⑧ `since` — messages 칸 순서가 `id · from_agent_id · workspace_id · content · type · ref_msg_id · created_at …` 라 `created_at` 을 줄마다 읽으면 넘침 페이지를 따라간다(messages 전량 스캔 금지 규칙). ⇒ id 가 시간 순이므로 **id 경계를 이분 탐색**(행 몇 개만 읽음)으로 구하고 `id >= 경계` 로 센다(색인 `idx_messages_from_agent_id` · `idx_message_targets_to_agent_status`).
4. ⑤ `since/until` — `flow_edges` 에 시각 칸이 없다(`id · workspace_id · from_node_id · to_node_id · message_id · label · status`). ⇒ 시각 대신 message_id 경계(위 3 과 같은 이분 탐색) · 또는 시간 거르기를 빼고 `pairs` · `agent` · `limit` 만.
5. ④ ⛔ **워크스페이스를 넘는 노출** — search_hub 는 `scope=all`(또는 workspace 없음)이면 모든 워크스페이스 적중을 준다(context · report 는 그래도 된다고 정했다). 메시지는 **그러면 안 된다**: 메시지 청크는 `scope` 와 상관없이 부른 쪽 워크스페이스(그리고 그 워크스페이스가 보내거나 받은 DM)만 · 다른 워크스페이스는 수도 알리지 않는다(context/report 의 "저기 N 건"과 다르게). 허브 알림(`hub:`) 제외. 설계 본문 ④ 에 이 규칙이 빠져 있었다.
6. ④ 쓰기 비용 — 보내기 트랜잭션 안에 FTS 삽입이 붙는다(메시지 하루 수백 건). 구현 첫 단계 = 라이브 **사본**에서 되채우기 시간 · 색인 크기 · 보내기 p50/p99 를 재고 넘으면 멈춘다(통과선은 비율로 — 처음 ×1.5 · 10-19 실측 ×1.51 뒤 소유자가 **×1.6** 으로 고침).
8. ⑤ 서비스 함수 공유는 쓰임새와 상관없이 규칙 위반이다 — flow 코드를 만질 때 가장 먼저(리팩터 · 동작 무변경 · REST 응답 바이트 그대로 시험).

**바꾼 순서와 작업 내역**(각 단계 = 작은 커밋 · 시험 · 돌연변이 · 단계마다 보고 · 배포는 승인 뒤):
| 순서 | 단계 | 내용 | 크기 | 마이그레이션 |
|---|---|---|---|---|
| 1 | ③-1 읽기 ✅ `9d9acf6` · `3bf8047` · `c433381`(10-19 · 배포 전) | 부분 응답 머리 줄이기(위 1 — 결정대로 넘을 때만) · `block=i, field, offset, max_chars`(줄 범위 `row_offset/limit`) · 색인에 `fields:[{path,size}]` · 경로 해석기(순수 · ③-2 와 공유) · #1175 꼴 시험(큰 머리 + 큰 블록) | 중 | 없음 |
| 4 | ③-2 고치기 ✅ `25b0025` · `4ddba0b` · 3단계(10-19 · 배포 전 · delete 칸은 두지 않음 — 지울 길이 = expect 길이 · 빈 expect 는 빈 칸만 · 고친 블록은 다듬지 않고 저장 · 사본 실측 `scripts/report-edit-e2e.ts`: #1175 블록 8 body[213] 한 곳 = 보낸 0.3KB(블록 통째 219.5KB · 판 통째 434.9KB) · #1154 글 칸 + 표 줄 = 0.8KB(319.7KB · 324.0KB) · 검증 모두 통과) | `edit_text`(expect 필수) · `replace_rows` — block-ops(순수) 확장 · 같은 블록 통째 replace 와 충돌 | 중 | 없음 |
| 6 | ⑧ ✅ `6811e5f` · `c5f5151` · 3단계(10-19 · 배포 전 · 결정 E1 since 둠 · E2 touchAgent 뺌 · E3 id 순 · 사본 실측: 경계 15행 1ms 안 · totals = GROUP BY 정답 · 보낸 목록 6~7ms → 0.1ms) | `totals` + `since`(id 경계 이분 탐색) · 옛 칸 그대로 — 작아서 아무 배포에나 함께 | 소 | 없음 |
| 7 | ④ ✅ `3025429` · `a5cbae4` · `86bf26a` · 4단계(10-19 · 배포 전 · 사본 끝까지: "cargo tree" team-a 38건 중 메시지 16 · mcp_hub scope=all 은 메시지가 mcp_hub 청크만 · 열기 둘 다 열림 · 색인 37 → 88MB · 되채우기 메시지 7,683 + 엔트리 846 = 9초 · 두 번 돌려도 같음 · ⚠️ 라이브는 배포 **뒤** `--kinds=message,entry`(승인) — 기본 전체 모드는 rebuild 가 12.9초 락) · 결정 F1 메시지 + 엔트리 · F2 엔트리는 context · report 와 같은 격리 · F3 전량 되채우기 · F4 통과선) — **0단계 ✅ `4c9f15c`**(`scripts/search-messages-measure.ts` · 사본 · 1,000 번 · 본문 평균 2,020자): 되채우기 8.2초(≤ 120) · 색인 +48.5MB(≤ 60 · 파일 161 → 215MB) · 보내기 p99 10.80 → 16.29ms = ×1.51 · p50 1.96 → 2.50ms(큰 DB 영향 없음 · 따로 트랜잭션 덧비용 0.04ms · 튐은 FTS 병합으로 보임 · 4,000자 넘는 본문 p99 20ms) · "cargo tree" team-a 메시지 16 건. ⇒ 소유자 10-19: 넘은 폭이 작고(p99 +5.5ms · p50 +0.5ms) 실제 영향이 없다 — **같은 트랜잭션 색인으로 진행 · 통과선 p99 ×1.6 으로 고침**(처음 ×1.5) | 0 사본 실측(통과선) → 1 청크 · 격리 규칙(위 5) · 2 보내기 훅 · 3 되채우기 · 4 search_hub 표시 | 대 | 없음(kind 만 늘림 — 되채우기 스크립트) |
| 8 | ⑤ ✅ `c61237f` · `401e263` · 3단계(10-19 · 배포 전 · 결정 G1 기본 all 그대로 · G2 since 둠(⑧ 경계 재사용) · G3 리팩터 + 인자 넷 · 사본 team-a 엣지 10,748: 인자 없음 167만 자 → 가드 + 새 인자 안내 · pairs 17,794자(짝 76) · since 오늘 29,196자 · limit 100 19,173자 · pairs+since 6,330자 · agent 하나만은 여전히 넘음(다른 인자와 함께) · REST 바이트 그대로 · `scripts/flow-graph-measure.ts`) | 서비스 함수 공유(리팩터 먼저) → `mode:'pairs'` · `agent` · `limit`(시간 거르기는 message_id 경계 또는 뺌) | 소~중 | 없음 |

**결정(소유자 2026-10-19 · 셋 모두 권장안)**:
- ✅ ③ 머리 = **넘을 때만 줄임** — 색인 · 고른 블록 · 창 모드 모두, 머리를 실어 한도 안이면 예전과 바이트까지 같고 넘을 때만 제목 앞 160자 · meta 는 키와 크기만(표시 칸 + 전체 머리는 `head=true`). 툴 공통 응답 예산 규약과 같은 결(위 1 의 "늘 줄임"을 이것으로 바꾼다).
- ✅ ④ 범위 = **자기 워크스페이스만** — 메시지 청크는 scope 와 상관없이 부른 쪽 워크스페이스 메시지 + 그 워크스페이스가 오간 DM 만 · 다른 워크스페이스는 적중 수도 알리지 않는다 · `hub:` 알림은 색인하지 않는다.

## 결정할 것 한눈에
| | 권장 | 대안 |
|---|---|---|
| ⑧ | totals + since · 옛 칸 그대로 | since 없이 totals 만 |
| ⑤ | 서비스 함수 하나 + `mode:'pairs'` · since · agent · limit · 기본은 그대로 | pairs 를 기본으로 |
| ③ | 블록 글 칸 창 읽기 + `edit_text` · `replace_rows` | 읽기만 먼저 |
| ④ | 메시지 + 엔트리 · 전량 · DM 은 받는 쪽에도 | 메시지만 · 최근 N일 |
