# Translation guide — MCP Agent Hub tool text, Korean → English (i18n phase 2 · report #2374)

> Used on 2026-11-14 to draft `tools.en.json` (three agents, one part each). Reuse it for phase 2 text (tool responses · REST messages) so the terms stay the same.

Source: `test/i18n-exp/tools.ko.json` (extracted from the hub's real `tools/list`; do not edit it).
Shape: `tools.<name> = { title, description, args: { <path>: text } }`. Translate only the tools assigned to you.

## Output
Write a part file (UTF-8, 2-space JSON) at the path the requester gives, e.g. `test/i18n-exp/results/translate/part-<X>.json`:
```json
{
  "tools": { "<name>": { "title": "...", "description": "...", "args": { "<path>": "..." } } },
  "notes": [ { "tool": "<name>", "where": "title | description | args.<path>", "note": "why the owner should look" } ]
}
```
- Exactly the same tool names and the same arg paths as the source. `title: null` stays `null`.
- Title: if the Korean title has no Hangul, copy it byte for byte. Otherwise translate only the Korean part.
- Self-check (must end with `오류 0`): `npx tsx test/i18n-exp/check.ts --part <part file>`
  Warnings: look at each. "원문 숫자가 안 보임" is fine when you converted a unit (e.g. 5만 자 → 50,000 characters). "줄 수" = keep the source's line breaks.

## Rules
1. **Meaning first.** Keep every fact, condition, limit, number, example and warning. Do not add explanations, do not drop or merge clauses. Keep `\n` line breaks where the source has them.
2. **Keep instruction strength.** ⛔ ⚠️ ⭐ marks stay. "~하지 마세요 / 마라 / 금지" → "Do not ..." / "Never ...". "반드시 · 필수" → "must" / "required". "~하세요" → imperative ("Use ...", "Call ..."). "권장" → "recommended" / "prefer". "~해도 된다" → "may". Bold `**...**` stays on the same phrase.
3. **Code names verbatim** — never translate or re-case: tool names, argument and field names (camelCase too), error codes, enum values, env vars, HTTP methods and paths (`/reports/:id`), file names, `#123` numbers, JSON or op shapes (`{op:"replace", i, block}`, `remove{i}`), and example values that are identifiers or formats (`calc-app`, `'user'`, `YYYY-MM-DD`). The checker fails if a snake_case / camelCase / path / `#number` token of the source is missing.
4. **Korean words inside the text** are translated. If a Korean word looks like a literal the server matches, translate it anyway and add a note (the output must contain no Hangul — the checker fails on Hangul). Example phrases people used to write (e.g. a title like "[폐기]") → translate ("[discarded]").
5. "한글을 \uXXXX 로 이스케이프하지 마세요" → "Do not escape non-ASCII text (e.g. Korean) as \uXXXX — send it as is." (keep `\uXXXX`).
6. **Units:** 자 → characters (chars in short arg text) · 초 → seconds (s) · 분 → minutes · 시간 → hours · 일 → days · 판 → version(s) · 건/개 → items/entries/messages as fits (or omit). 만 = ×10,000 (5만 → 50,000).
7. **NFKC-safe characters only:** no `…` (write `...`), no circled digits ①②③ (write (1) (2) (3)), no full-width punctuation, no `～`. `—` `·` `→` `↔` `≥` `≤` are fine. The checker fails otherwise.
8. **Dashboard menu names** (fixed names the dashboard shows): Flow, Explorer, Reports, Files, Guides, Machines, Tech, Tools, Search stay as they are. "접속 기기" → "Devices". "허브 전체" → "Hub-wide". "작업공간" → "Workspace". "대시보드 Reports 탭" → "the dashboard Reports tab".
9. **Terminology** (use consistently): 워크스페이스 workspace · 프로젝트 project · 에이전트 agent · 메시지 message · 질문/답/알림 question/answer/notify · 허브 알림 hub notice · 엔트리 entry · 인계 handoff · 보고 status report · 확인(ack) acknowledge / ack · 공유 컨텍스트 shared context · 키 key · 값 value · 요약 summary · 스냅샷 snapshot · 리포트 report · 판 version · 최신 판 latest version · 바탕 판 base version · 블록 block · 칸 field (table: column/cell) · 줄 row/line · 목록 list · 표 table · 상태 status · 기능 가이드 feature guide · 신선도 freshness · 앵커/닻 anchor · 기술 tech · 택소노미 taxonomy · 범주 category · 머신 잠금 machine lock · 쥔 쪽 holder · 잡기 claim · 줄(대기) queue · 연장 extend · 해제 release · 강제 해제 force release · 기한 lease/deadline · 모드 mode · 파일 보관소 file store · 공유/비공개 shared/private · 허브 hub · 허브 PC hub PC · 세션 session · 로그인 sign-in · 스크립트 토큰 script token · 운영 토큰 ops token · 주소 URL (IP: address) · 번호 number / id · 창 window (text window) · 읽음 처리 mark as read · 안 읽음 unread · 저자 author · 거절 reject · 오류 error · 경고 warning · 지우기 delete (soft delete = soft-delete).
10. **Style:** concise technical English written for an LLM agent reading tool docs. Keep " · " separators and "—" dashes where the source uses them to separate items. "예:" → "e.g.". Prefer the active voice and short sentences, but do not shorten content.

If a sentence is ambiguous, read the tool's source under `src/tools/` (or the feature folder's `CLAUDE.md`) to get the meaning right, then translate the meaning and add a note.
Do not edit any other file, do not start the hub or Claude Code, do not commit.
