-- FEAT: context_snapshots — shared_context 파괴적 쓰기의 직전 값 보관(되돌리기).
--
-- 배경(실사용 사고 보고): 한 에이전트가 33키→19키로 "압축"하다 **살아있는 3건(데이터 보존 지시 포함)**
-- 을 잃었다. shared_context는 upsert 단일 행이라 덮어쓰면 이전 값이 **영구 소멸**한다 — reports는
-- name별로 버전이 쌓이는데 컨텍스트는 안 쌓인다. 도구를 아무리 개선해도(항목 단위 조회/갱신)
-- 사람이 한 번 잘못 덮어쓰면 복구 수단이 없다.
--   · keys_only·paths·set_context_item 은 사고 **확률**을 낮춘다(쓸 줄 알아야 효과가 난다)
--   · 스냅샷은 사고 **비용**을 0으로 만든다(아무도 아무것도 안 해도 작동한다)
-- 둘은 대체재가 아니라서 함께 간다.
--
-- **모든 파괴적 쓰기를 보관하고 키당 최근 N개만 유지**한다(축소 표적 아님):
--   압축 사고는 정의상 크기가 줄지만, 사고 전체가 축소는 아니다 — "살아있는 항목을 장황한
--   플레이스홀더로 교체" 같은 비축소 파괴 쓰기를 축소 필터는 놓친다. 저장 비용은 키당 상한(N)으로
--   이미 유계라(전체 컨텍스트 ~618KB · N=5면 ~3MB) 필터로 더 줄일 이유가 없다.
--
-- 보관 시점 = 값이 바뀌기 **직전**(set_context 덮어쓰기 · patch_context · delete_context).
-- 최초 생성(created)은 잃을 이전 값이 없으므로 보관하지 않는다.
-- reason으로 어떤 경로에서 덮였는지 남긴다(사후 추적).
CREATE TABLE IF NOT EXISTS `context_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text,
	`summary` text,
	`owner_id` text,
	`updated_at` text,                 -- 덮이기 전 값의 updated_at(그 시점의 진실)
	`snapshot_at` text NOT NULL,       -- 보관 시각
	`reason` text NOT NULL,            -- set_context | patch_context | delete_context
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- (workspace, key) 최신순 조회 + prune 핫패스.
CREATE INDEX IF NOT EXISTS `idx_context_snapshots_key` ON `context_snapshots` (`workspace_id`, `key`, `id` DESC);
