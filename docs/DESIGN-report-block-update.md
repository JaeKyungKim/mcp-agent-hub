# DESIGN — 리포트 블록 단위 새 판 `update_report_blocks` (초안 · 2026-10-19)

> 상태: **구현 끝(5절 1~4단계) · 배포 전**(2026-10-19 · 소유자 "결정 ⓐ~ⓒ 권장값 · 1단계부터 · 작은 커밋 · 단계마다 보고"). 리포트는 append-only 다(`src/reports/CLAUDE.md` · drizzle/0023 트리거) — 이 툴도 **새 판을 INSERT** 할 뿐 옛 판을 건드리지 않는다.

## 0. 왜 — 에이전트가 리포트를 고칠 때 드는 비용 (2026-10-19 실측 · 라이브 hub.db 읽기 전용)
다시 재는 명령 = `npx tsx scripts/report-version-diffs.ts [since]`(이 글의 숫자는 since = 2026-09-18 · 30일). 숫자는 이 글에 얼리지 않고 명령으로 다시 잰다 — 아래는 결정의 근거로 적은 그날의 값이다.

| 무엇 | 값 | 뜻 |
|---|---|---|
| 30일 판 | 629 판 · 이름 235 | 대부분 같은 name 의 새 판 — 리포트가 "살아 있는 문서"로 쓰인다(판 104 · 70 개인 이름도 있다) |
| **읽기 한도(4만 자)를 넘는 판** | **53.3%**(335/629 · 이름 113/235) | `get_report` 로 통째로 못 읽는다 → 블록 색인 → 조각으로 받아 → **다시 맞춰 통째로 보낸다**. 부분 응답의 `{i, block}` 을 그대로 넣으면 `validation_failed`(조용한 반쪽 발행을 막는 장치)지만, 맞추는 일 자체가 에이전트 몫이다 |
| 판 갈이 394 번에서 보낸 바이트 | 판 통째 47.7MB → 맨 위 블록 단위였다면 **61.7%** · 섹션 안쪽 경로까지 내려갔다면 61.2% | 판 갈이 하나의 중앙값 72% · 90% 값 98% — 많이 바꾸는 판 갈이도 있다. 섹션 안쪽까지 내려가도 거의 같다 → **v1 은 맨 위 블록 단위** |
| 바뀐 맨 위 블록 수 | 중앙값 4 · 90% 값 8 | 블록 맞추기 = LCS(같은 JSON = 같은 블록 — 끼워 넣기로 번호가 밀려도 바뀐 것으로 안 센다) |
| meta · 제목이 바뀐 판 갈이 | 378 · 313 / 394 | 블록만 고치는 툴이면 거의 매번 막힌다 → **제목 · meta 도 함께** |
| 여러 에이전트가 판을 올린 이름 | 3 개(판 갈이 4 번) | 동시 수정 충돌은 드물다 — 그래도 바탕 판 확인(CAS)은 싸게 붙인다 |
| 블록 수가 줄어든 판 갈이 | 11 | 지우기는 드물지만 있다 |

그 밖에 보지 못하는 비용: 통째로 다시 보내면 **안 바꾼 블록까지 다시 타이핑**한다 — 한글 유니코드 이스케이프 사고(2026-09-10 · 클라이언트가 허브에 닿기 전에 거부 · 허브 로그 0)의 표면이 그만큼 넓다. 블록 단위면 안 바꾼 블록은 **허브가 옛 판에서 바이트 그대로** 옮긴다.

## 1. 경계 (구현이 바뀌어도 지킬 것)
- **append-only 그대로**: 새 판 INSERT 하나. 넣는 자리는 `src/reports/register.ts` 의 `insertReportVersion` 하나(register_report 와 같은 함수 — 검색 색인 · 상태 풀림 · 밝힌 상태가 갈라지지 않는다).
- **결과는 register_report 와 같은 검증**(`reportDataSchema`)을 지난다 — 이 툴로만 들어오는 블록 꼴은 없다.
- **맨 위 블록 단위만**(0절 — 섹션 안쪽 경로는 효과가 거의 없고 주소 규칙만 복잡해진다).
- **바탕 판을 밝힌다**(`base_id` = 에이전트가 읽은 판). 지금 최신본이 아니면 거절하고 최신 판 번호를 준다 — 늦게 고친 쪽이 먼저 고친 쪽을 조용히 덮지 않는다(파일 보관소 `base_version` 과 같은 결).
- **번호는 바탕 판의 번호**로 적는다 — 연산을 적용하는 동안 번호가 밀리지 않는다(에이전트는 `get_report(blocks_only=true)` 의 `i` 를 그대로 쓴다).

## 2. 툴 — `update_report_blocks`
인자:
| 칸 | 필수 | 뜻 |
|---|---|---|
| `workspace` · `name` | ✓ | 고칠 리포트(name 없는 리포트는 이 툴로 못 고친다 — 새 판의 주소가 name 이다) |
| `from_agent_id` | ✓ | 자기 에이전트 ID — **그 워크스페이스에 등록된 것만**(register_report 는 선택 칸이지만, 남의 문서를 고치는 길이라 저자를 비워 두지 않는다 · 결정 ⓐ) |
| `base_id` | ✓ | 읽은 판의 id(`get_report` 의 `id`) — 최신본이 아니면 `base_conflict` |
| `ops` | ✓ | 1~200 개 · 아래 |
| `title` | | 주면 바꾼다(없으면 바탕 판 그대로) |
| `meta` | | **얕은 합치기** — 준 키만 바꾸고 `null` 이면 그 키를 지운다(결정 ⓑ) |
| `status` · `status_reason` · `decider` | | register_report 와 같다(초안 · 결정 대기를 이 판에 밝힘) |

연산(`ops` — 번호는 모두 **바탕 판** 기준):
- `{op: "replace", i, block, expect_type?}` — i 번 블록을 바꾼다.
- `{op: "insert", before, block}` — 바탕 판 `before` 번 블록 앞에 넣는다(`before` = 블록 수 → 맨 끝). 같은 자리에 여럿이면 준 순서대로.
- `{op: "remove", i, expect_type?}` — i 번 블록을 뺀다.
- `expect_type`(선택) = 그 자리 블록의 `type` — 다르면 `op_target_mismatch`(번호를 잘못 센 실수를 잡는다 · 바탕 판 확인이 있어 내용이 바뀐 경우는 이미 막혔다).
- 한 번호에 replace · remove 는 하나만(`op_conflict`) · 번호가 범위 밖이면 `op_index_out_of_range`.
- **move 는 두지 않는다** — remove + insert 로 된다.

응답: `id` · `path`(/reports/:id) · `version` · `base_id` · `applied{replaced, inserted, removed}` · `blocks`(새 판의 블록 수) · `rendered_size` + `readable_whole`(get_report 한 번에 읽히는가) · `status` · `status_lapsed`(register_report 와 같은 뜻) · `note`.

거절(새 판을 만들지 않는다 — 아무것도 쓰지 않는다):
- `report_not_found`(그 이름이 없다) · `base_not_found`(base_id 가 그 이름의 판이 아니다) · `base_conflict`(최신본이 아니다 — `latest_id` · `latest_agent` · `latest_at` 를 준다)
- `op_index_out_of_range` · `op_conflict` · `op_target_mismatch`
- `wrapped_block` — block 이 `{i, block}` 꼴(get_report 부분 응답을 풀지 않고 넣음)이면 그 뜻을 알려 준다
- `validation_failed` — 결과 블록이 스키마에 안 맞음(어느 연산이 넣은 블록인지 `op_index` 를 붙인다)
- `agent_not_in_workspace` · `no_change`(연산 결과가 바탕 판과 바이트까지 같고 제목 · meta 도 같음 — 빈 판을 쌓지 않는다)
- (구현하며 더함 · 10-19) `identity_mismatch`(세션 신원과 다른 from_agent_id — set_report_status 와 같은 판정) · `op_invalid`(연산에 받지 않는 칸 · 빠진 칸 · 모르는 op — 툴 인자는 한 꼴의 느슨한 객체라 클라이언트마다 다른 anyOf 를 피했고, 연산별 칸은 `toBlockOps` 가 본다 · 조용히 버리지 않는다)
- 저장: 넣은 · 바꾼 블록은 검증 결과(register_report 와 같은 꼴 — 기본값 채움)로, **옮긴 블록은 바탕 판 그대로**(지금 스키마에 없는 칸이 있는 옛 블록도 다듬지 않는다) · meta 가 안 바뀌면 바탕 판 meta 그대로

## 3. 구현 자리
- `src/reports/block-ops.ts`(**순수**) — `applyBlockOps(baseBlocks, ops) → {blocks, applied} | 거절` · `mergeMeta(base, patch)`.
- `src/tools/report-update.ts` — 툴(신원 · 바탕 판 확인 · 적용 · 검증 · 넣기). 바탕 판 확인과 넣기를 **한 immediate 트랜잭션**에서(확인 뒤 남이 넣는 틈을 없앤다) — ✅ `register.ts` 를 `insertReportVersion`(트랜잭션을 연다) + `insertReportVersionInTx`(열린 트랜잭션 안에서만 · 밖이면 던진다)로 나눴다 · `readable_whole` 은 get_report 와 같은 함수 `reportReadJson` 으로 잰다.
- 등록: `registry.ts`(TOOL_REGISTRARS · 리포트 무리 옆) · `src/auth/access.ts`(member) · `test/tool-set.test.ts` 목록 · 툴 설명 NFKC 확인.
- 길 안내: `register_report` 응답의 note · `get_report` 부분 응답의 note 에 "고칠 때는 update_report_blocks(base_id = 이 id)" 한 줄.
- REST 는 두지 않는다(대시보드는 고치지 않는다).

## 4. 시험 · 판별력
- 순수: 바꾸기 · 넣기(앞 · 맨 끝 · 같은 자리 여럿) · 빼기 · 섞기 · 번호는 바탕 기준 · 범위 · 충돌 · expect_type · meta 합치기(null 지움) · 안 바꾼 블록 바이트 그대로.
- 툴: 새 판 INSERT(옛 판 그대로 · append-only 트리거와 함께) · 검색 색인이 새 판으로 · 상태 풀림이 register_report 와 같다 · base_conflict(남이 먼저 올림) · 신원 · wrapped_block · validation_failed 의 op_index · no_change · 큰 리포트(읽기 한도 넘는 판)에서 블록 하나 고치기.
- 돌연변이: 번호를 적용 순서로 밀기 · 바탕 판 확인 빼기 · 트랜잭션 밖 확인 · 검증 빼기 · meta 덮어쓰기 · no_change 빼기 등.

## 5. 단계 (작은 커밋 · 단계마다 보고)
1. ✅ 순수 `block-ops.ts` + 시험(`test/report-block-ops.test.ts`) + 돌연변이 · 재는 명령 `scripts/report-version-diffs.ts`(이 글과 함께).
2. ✅ 툴 `update_report_blocks` + 바탕 판 확인(트랜잭션) + 등록 · 접근 표 · 툴 목록 + 시험(`test/report-update.test.ts`) + 돌연변이.
3. ✅ 길 안내(register_report · get_report 부분 응답 note + get_report 설명 한 문장 · 통째 응답엔 싣지 않음) · 폴더 `CLAUDE.md` · 루트 툴 목록 한 줄.
4. ✅ 끝까지 실측(임시 DB · 라이브 사본에서 큰 리포트 하나 고쳐 보기) → 배포는 소유자 승인 뒤.
   다시 재는 명령 = `DB_PATH=<사본> npx tsx scripts/report-update-e2e.ts [workspace/name] [--block k]`(사본 = `scripts/backup-db.ts <임시>/hub.db.pre-measure-…` · 사본이 아니면 멈춘다 · 검증 하나라도 틀리면 종료 1). 그날 값(2026-10-19 · 결정 근거로만 적는다):
   - 대상 = 통째로 못 읽는 최신본 116 중 판이 가장 많은 `team-a/proj_a-v1-closure`(판 133 · data 432KB · 블록 9 · 통째 응답 31.9만 자) — 색인 → 블록 하나 → 고치기 → 검증 13 모두 맞음(옛 판 그대로 · 옮긴 블록 8 바이트 그대로 · 색인 = 새 판 · base_conflict · no_change).
   - 보낸 바이트 2.9KB vs 같은 결과를 register_report 로 통째 435KB(0.7%) — 0 절의 61.7% 는 판 갈이 전체 평균이고, 큰 판의 작은 고침에서는 이만큼 준다.
   - 핸들러 시간(같은 프로세스에서 번갈아 데운 뒤 중앙값) update 69~83ms vs register_report 49~75ms · 첫 호출 약 120ms — 둘 다 큰 판의 넣기 · 색인이 대부분이고, 차이는 넣은 뒤 다시 읽어 `readable_whole` 을 재는 몫이다.
   - ⚠️ 맨 위 블록 단위의 한계: 통째로 못 읽는 116 중 82 에 **블록 하나만 받아도** 한도를 넘는 블록이 있다(96 개 — `code` 93 · section 2 · conclusion 1 · diff · 패치 원문). 그런 블록은 get_report 로 못 읽지만(가드가 `response_too_large` 로 알린다) **고치지 않으면 허브가 그대로 옮긴다** — 예전엔 판을 통째로 다시 보내려면 그것까지 읽어야 했다. 섹션 안쪽 경로(v2)로는 거의 안 풀린다(섹션은 2).

## 결정 (소유자 2026-10-19 · 모두 권장값)
- ✅ ⓐ `from_agent_id` **필수 · 그 워크스페이스 구성원**(register_report 는 선택 칸 그대로).
- ✅ ⓑ `meta` 는 얕은 합치기(준 키만 바꿈 · null = 그 키 지움).
- ✅ ⓒ 연산 상한 200 · 맨 위 블록 단위만(섹션 안쪽 경로는 v1 에서 뺀다 — 0절 근거).
