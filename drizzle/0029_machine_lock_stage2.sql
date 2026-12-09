-- 머신 잠금 2단계 — 서버가 지키는 잠금(2026-10-13 · 설계 docs/DESIGN-machine-lock-2.md · 소유자 결정 E1~E3).
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • messages.from_system — 허브가 보낸 알림의 발신 ID(`hub:machines`). 그때 from_agent_id·workspace_id 는 NULL.
--    발신자를 에이전트 표에 만들지 않는다(목록·온라인·Flow 에 유령이 생긴다 — E1). 칸 추가뿐이라 기존 행은 그대로(NULL).
--  • machine_events(claim_id, kind) 색인 — 판정(settle)이 쥔 잠금마다 "어느 길로 잡았나(requested)·직접 연장 끝(extended)·
--    상한 알림을 보냈나(auto_extend_stopped)·잃음 알림을 보냈나(lost_notice)"를 사건에서 읽는다. 사건은 쌓이기만 한다.
--  • machine_claims(status, ended_at) 색인 — 1분 쓸기가 "최근 24시간에 만료·강제로 끝난 잠금"(잃음 알림 후보)을 찾는다.
--
-- ── 순서 ─────────────────────────────────────────────────────────────────────────
-- 옛 코드와 함께 있어도 안전하다 — 옛 코드는 from_system 을 안 읽고 안 쓴다(INSERT 는 칸을 밝혀 쓰므로 NULL 이 들어간다).
-- 그래서 DB 를 먼저 적용해도 된다(백업 → apply-sql → deploy-live.sh <커밋> --migrated).
-- ⚠️ ALTER TABLE ADD COLUMN 은 다시 돌리면 실패한다(duplicate column) — apply-sql 의 _migrations 원장이 두 번 안 돌린다.
ALTER TABLE `messages` ADD COLUMN `from_system` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_events_claim` ON `machine_events` (`claim_id`, `kind`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_claims_status_ended` ON `machine_claims` (`status`, `ended_at`);
