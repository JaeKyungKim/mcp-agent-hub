-- 메인 화면(Flow 탭) 개편 — 색인 둘 + 허브 기동 기록 (2026-11-07 · 기획 hub-main-page-plan #2196 §05 · 소유자 "추천대로").
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- Flow 탭 가운데 · 오른쪽을 "지금 기다리는 것 · 대화 줄기 · 실행 히스토리"로 바꾼다(src/flow/CLAUDE.md). 셋 다 메시지의
-- 종류 · 답 대상 · 시각 · 받는 쪽을 읽는데, 종류(type) · 답 대상(ref_msg_id) · 시각(created_at) · 허브 알림 발신(from_system)은
-- 본문(content) **뒤** 칸이다 — 줄마다 표에서 읽으면 본문 넘침 페이지를 끝까지 따라간다(루트 규칙 "content 뒤 칸 훑기 금지").
-- 그래서 그 칸들을 **색인에 실어** 표를 안 열고 읽는다. 받는 쪽은 message_targets(message_id) 로 찾는다(그동안 색인이 없어
-- get_message 도 받는 쪽 하나를 찾으려 message_targets 를 다 훑었다 — #1788 §05).
-- 허브가 다시 떴다 · 얼마나 꺼져 있었나는 지금 로그(자정마다 새 파일)와 /health 의 지금 값뿐 → 기동마다 한 줄을 남긴다.
-- (5분 "살아 있음"은 이미 있다 — hub_state.alive_at · src/mcp/alive-mark.ts — 그 값이 다음 기동의 "내려간 때"다.)
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • idx_messages_ws_meta — (workspace_id, id, 종류 · 답 대상 · 시각 · 보낸 쪽 · 허브 알림 발신). 워크스페이스 안에서 id 순이라
--    기간은 id 경계(src/messaging/session-counts.ts 의 이분 탐색)로 거른다. from_system 은 기획의 칸 목록에 하나 더한 것이다 —
--    허브 알림(워크스페이스 NULL)이 무슨 알림인지(hub:tools · hub:machines)도 표를 안 열고 읽게.
--    옛 idx_messages_workspace_id(0034)는 그대로 둔다 — 본문을 읽는 GET /messages?workspace= 는 더 작은 그 색인을 고른다(시험).
--  • idx_message_targets_message_id — 메시지 → 받는 쪽.
--  • hub_boots — 기동마다 한 줄(시각 · 커밋 · 커밋 안 된 변경 · 기동 방식 · package 판 · 지난 살아 있음). **append-only** —
--    DB 가 UPDATE · DELETE 를 거부한다(machine_events 0028 · report_status_events 0030 · auth_events 0038 과 같은 결).
--    쓰는 곳 = src/mcp/hub-boots.ts 하나(기동 때 · 실패해도 허브는 뜬다). 변경 토큰 감시 표가 아니다(WATCHED_TABLES 그대로).
-- ⚠️ 트리거는 schema.ts 에 없다(다른 트리거들과 같이 SQL 에만) — 코드만 읽으면 안 보인다.
--
-- ── 순서 — DB 먼저 ───────────────────────────────────────────────────────────────
-- 옛 코드와 함께 있어도 안전하다(색인 · 새 표만 더한다 · 옛 코드는 hub_boots 를 모른다). 거꾸로(새 코드 + 옛 DB)도 허브는
-- 뜬다 — 기동 기록은 로그 한 줄(hub.boot_record_failed)로 건너뛰고, 새 화면의 질의는 색인 없이 느려질 뿐이다.
-- deploy-live.sh 가 새 drizzle 이면 종료 2 로 멈추니: 백업 → apply-sql → deploy-live.sh <커밋> --migrated.
-- 만들기는 messages 를 한 번 끝까지 읽는다(덮는 색인이 본문 뒤 칸을 모아야 한다 — 그동안 쓰기 잠금 · 사본으로 잰 시간 = 보고).
CREATE INDEX IF NOT EXISTS `idx_messages_ws_meta`
  ON `messages` (`workspace_id`, `id`, `type`, `ref_msg_id`, `created_at`, `from_agent_id`, `from_system`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_message_targets_message_id`
  ON `message_targets` (`message_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_boots` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `started_at` text NOT NULL,                     -- 이 프로세스의 기동 시각(ISO+Z · /health 의 started_at)
  `build_commit` text,                            -- 짧은 커밋(모르면 NULL — 추측하지 않는다)
  `build_dirty` integer,                          -- 1 = 커밋 안 된 변경 있음 · 0 = 깨끗 · NULL = 모름
  `boot_kind` text NOT NULL,                      -- bundle(실행 폴더의 묶은 판) · tsx
  `build_version` text,                           -- package.json 의 version(모르면 NULL)
  `prev_alive_at` text                            -- 지난 프로세스의 마지막 살아 있음(5분 단위) = 내려간 때 · NULL = 모름
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `hub_boots_no_update`
BEFORE UPDATE ON `hub_boots`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'hub_boot_immutable: 허브 기동 기록은 바꿀 수 없습니다(append-only)');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `hub_boots_no_delete`
BEFORE DELETE ON `hub_boots`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'hub_boot_immutable: 허브 기동 기록은 지울 수 없습니다(append-only)');
END;
