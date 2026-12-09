-- entries 는 지울 수 없고 본문은 바뀌지 않는다 — 소유자 결정(2026-10-10): "삭제는 안 됩니다. 귀중한 자산이라서요".
--
-- ■ 왜 DB 가 막나
-- 엔트리(인계·보고)를 지우거나 본문을 고치는 코드는 지금도 없다(src 의 UPDATE 는 두 곳 — supersede 의 status,
-- ack_entry 의 status·acked_at·acked_by). 하지만 그건 **아무도 안 썼기 때문**이지 무언가가 막아서가 아니다 —
-- sqlite3 셸·백필 스크립트·실수한 정리 작업은 지금도 지울 수 있다. reports(0023)가 같은 이유로 트리거를 둔 선례다.
-- 설계 문서의 "본문 불변, 정정은 새 엔트리가 supersede"(CLAUDE.md Entries 절)를 관례가 아니라 **불변식**으로 만든다.
--
-- ■ 무엇을 허용하나
-- 바뀌어도 되는 칸은 셋뿐이다: status(active→acked|superseded) · acked_at · acked_by. 나머지(작성자·수신 role·
-- 종류·요약·결정·남은 일·다음 할 일·포인터·계보·작성 시각)는 한 번 쓰면 끝이다. 오래된 엔트리를 "보관"하는 일은
-- 행을 옮기거나 압축하지 않고 **읽을 때 접는다**(src/entries/fold.ts — 같은 날 결정).
--
-- 정말 고쳐야 할 때(비밀 정보 유출 등)는 트리거를 먼저 DROP 한다 — 그 한 단계가 "실수로 지움"과 "지우기로
-- 결정함"을 가른다(0023 과 같은 원칙).
CREATE TRIGGER IF NOT EXISTS `entries_no_delete`
BEFORE DELETE ON `entries`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'entry_delete_forbidden: 엔트리(인계·보고)는 삭제할 수 없습니다 — 끝난 일은 ack_entry 나 정정(supersedes)으로 상태만 바꿉니다');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `entries_body_immutable`
BEFORE UPDATE ON `entries`
FOR EACH ROW
WHEN NEW.`id` IS NOT OLD.`id`
	OR NEW.`workspace_id` IS NOT OLD.`workspace_id`
	OR NEW.`kind` IS NOT OLD.`kind`
	OR NEW.`from_agent_id` IS NOT OLD.`from_agent_id`
	OR NEW.`to_role` IS NOT OLD.`to_role`
	OR NEW.`summary` IS NOT OLD.`summary`
	OR NEW.`decided` IS NOT OLD.`decided`
	OR NEW.`pending` IS NOT OLD.`pending`
	OR NEW.`next_actions` IS NOT OLD.`next_actions`
	OR NEW.`pointers` IS NOT OLD.`pointers`
	OR NEW.`supersedes_id` IS NOT OLD.`supersedes_id`
	OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'entry_body_immutable: 엔트리 본문은 바꿀 수 없습니다(바뀌어도 되는 칸은 status·acked_at·acked_by 뿐) — 고치려면 supersedes 로 새 엔트리를 만드세요');
END;
