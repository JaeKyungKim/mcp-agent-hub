-- 리포트 상태 (2026-10-15 · 소유자 결정 "추천대로") — 초안 · 결정 대기 · 보류 · 확정 · 종료 · 이관 · 대체 · 폐기 · 철회.
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 상태 칸이 "종료" 하나뿐이라 에이전트들이 제목·태그에 상태를 글로 적어 왔다(10-15 라이브 최신본 418 중 확정 11 ·
-- 초안 11 · 보류 8 · 결정 대기 6 · 철회 4 · 폐기 2 · "→ /reports/155 통합, deprecated" 1 …). 글이라 대시보드도 검색도
-- 거를 수 없고, 옛 주소(/reports/:id)로 들어온 사람은 그 문서가 폐기·철회됐는지 알 길이 없었다.
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • report_status — (workspace, name) 마다 지금 상태 한 줄. **리포트 행은 건드리지 않는다**(reports 는 append-only ·
--    0023 트리거). `status_report_id` = 정할 때의 최신 판 id — 같은 name 에 새 판이 오면 `status_report_id < 최신 id` 가
--    되어 **자동으로 풀린다**(종료 0019 의 규칙 그대로 · 새 작업 = 더는 그 상태가 아니다). 풀린 행은 지우지 않고 남겨
--    "판 #N 기준 확정이었다"를 보여 준다(lapsed). 상태 이름 검사는 코드가 한다(src/reports/status.ts — tech 상태 링 선례:
--    DB CHECK 를 두면 상태 하나 더할 때 표를 다시 만들어야 한다).
--  • report_status_events — 바뀔 때마다 한 줄(누가 · 어느 길 · 전후 · 그때의 최신 판 · 이유 · 갈 곳). **append-only** —
--    DB 가 UPDATE·DELETE 를 거부한다(machine_events 0028 · entries 0027 과 같은 결). 정말 고쳐야 하면 트리거를 먼저 DROP.
--  • 옛 report_closed 의 행을 report_status(state='closed')로 옮긴다. ⚠️ report_closed 표는 **지우지 않는다** — DB 를 먼저
--    적용하고 코드를 나중에 띄우는 사이(백업 → apply-sql → deploy --migrated) 옛 코드가 그 표를 읽고 쓴다. 새 코드는 안 쓴다.
--    그 사이 옛 코드로 바뀐 종료는 새 표에 안 온다(라이브 종료 6건 · 대시보드 사용자만) — 뒤에 다시 닫으면 된다.
-- ⚠️ 트리거는 schema.ts 에 없다(다른 트리거들과 같이 SQL 에만) — 코드만 읽으면 안 보인다.
-- 새 표뿐이라 옛 코드와 함께 있어도 안전하다 — DB 를 먼저 적용해도 된다.

CREATE TABLE IF NOT EXISTS `report_status` (
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,                           -- reports.name (안정 식별자) — name 없는 리포트는 상태를 못 가진다(종료와 같다)
  `state` text NOT NULL,                          -- draft·awaiting_decision·on_hold·confirmed·closed·transferred·superseded·discarded·retracted
  `status_report_id` integer NOT NULL,            -- 정할 때의 최신 reports.id — 이보다 새 판이 오면 풀린다
  `reason` text,                                  -- 왜(보류·폐기·철회는 필수 — 코드가 검사)
  `target` text,                                  -- 갈 곳(이관 = 어디든 · 대체 = 같은 워크스페이스의 리포트 name · 철회 = 바른 곳 선택)
  `decider` text,                                 -- 결정 대기: 누가 정하나(user 또는 role·에이전트 ID)
  `review_at` text,                               -- 보류: 다시 볼 날(YYYY-MM-DD · 선택)
  `set_by` text NOT NULL,                         -- 에이전트 ID 또는 'user'(대시보드)
  `set_via` text NOT NULL,                        -- mcp · dashboard · register(등록 때 밝힘) · migrate
  `set_at` text NOT NULL,
  PRIMARY KEY (`workspace_id`, `name`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `report_status_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `workspace_id` text NOT NULL,
  `name` text NOT NULL,
  `at` text NOT NULL,
  `actor` text NOT NULL,                          -- 에이전트 ID 또는 'user'
  `via` text NOT NULL,                            -- mcp · dashboard · register(새 판으로 풀림·등록 때 밝힘) · migrate
  `before_state` text,                            -- NULL = 상태 없음(진행)
  `after_state` text,                             -- NULL = 상태 없음(진행)
  `report_id` integer NOT NULL,                   -- 그때의 최신 판 id
  `reason` text,
  `target` text,
  `decider` text,
  `review_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_report_status_events_name` ON `report_status_events` (`workspace_id`, `name`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `report_status_events_no_update`
BEFORE UPDATE ON `report_status_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'report_status_event_immutable: 리포트 상태 기록은 바꿀 수 없습니다(append-only — 누가 언제 왜 바꿨나의 정본)');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `report_status_events_no_delete`
BEFORE DELETE ON `report_status_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'report_status_event_delete_forbidden: 리포트 상태 기록은 지울 수 없습니다(append-only)');
END;
--> statement-breakpoint
INSERT OR IGNORE INTO `report_status` (`workspace_id`, `name`, `state`, `status_report_id`, `set_by`, `set_via`, `set_at`)
SELECT `workspace_id`, `name`, 'closed', `closed_report_id`, 'user', 'migrate', COALESCE(`closed_at`, CURRENT_TIMESTAMP)
  FROM `report_closed`;
--> statement-breakpoint
INSERT INTO `report_status_events` (`workspace_id`, `name`, `at`, `actor`, `via`, `before_state`, `after_state`, `report_id`, `reason`)
SELECT `workspace_id`, `name`, COALESCE(`closed_at`, CURRENT_TIMESTAMP), 'user', 'migrate', NULL, 'closed', `closed_report_id`,
       '옛 종료(report_closed)를 옮김 — 0030'
  FROM `report_closed`
 WHERE NOT EXISTS (SELECT 1 FROM `report_status_events` e WHERE e.`via` = 'migrate');
