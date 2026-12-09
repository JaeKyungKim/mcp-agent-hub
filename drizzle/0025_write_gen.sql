-- 싼 변경 토큰 — 표별 쓰기 세대(generation) 카운터 (폴링 비용 5단계)
--
-- ── 무엇이 문제였나 (2026-09-18 실측) ─────────────────────────────────────────
-- 3단계(조건부 GET/ETag)는 **네트워크만** 아꼈다. ETag 는 본문의 sha1 이라 해시를 내려면
-- 응답을 **일단 다 만들어야** 하고, 그래서 **304 를 돌려줄 때도 서버는 전액을 낸다**.
-- 직접·직렬 재측정(각 5회 중앙값, 127.0.0.1:4001):
--   GET /agents/:id/conversations   763,986B   200 79ms / **304 72ms**
--   GET /agents/:id/entries         615,858B   200 18ms / **304 18ms**
--   GET /agents?workspace=           20,076B   200 105ms / **304 92ms**
--   GET /workspaces/summary           2,487B   200 35ms / **304 45ms**
--   GET /context?workspace=          10,333B   200 3ms  / **304 3ms**
-- Explorer 가 5초마다 저것을 묻고 실제 이벤트는 시간당 약 2건이다 — 즉 **720번 중 약 718번이
-- "안 바뀌었다"를 말하기 위해 전액을 쓴다**.
--
-- ── 왜 집계(MAX(id)·COUNT)가 아니라 트리거인가 ────────────────────────────────
-- 후보였던 "MAX(id)+COUNT 선검사"는 **변이(UPDATE)를 못 본다** — `message_targets.status`
-- pending→read, `entries.status` active→acked, `shared_context.value` 덮어쓰기는 행 수도
-- 최대 id 도 바꾸지 않는다. 그걸 집계로 따라잡으려면 표마다 "가변 컬럼이 무엇인가"를 손으로
-- 열거해야 하고, **하나만 빠뜨리면 화면이 영원히 낡는다**(에러도 안 난다 — 조용한 실패).
-- 그래서 세는 자리를 DB 안으로 옮긴다: 어떤 경로로 쓰든(앱·sqlite3 셸·백필) 트리거가 센다.
-- 이 저장소의 선례와 같은 결이다 — `search_fts` 동기화도 앱이 아니라 트리거가 한다
-- ("검출기를 더 두는 대신 불가능하게 만든다"). `reports_no_update` 도 같은 자리에 있다.
--
-- ⚠️ **트리거는 schema.ts 에 없다**(FTS·reports 트리거와 같이 SQL 에만) — 코드만 읽으면 안 보인다.
--
-- ── 무엇을 보장하나 ─────────────────────────────────────────────────────────
-- ① INSERT·UPDATE·DELETE 어느 것이든 그 표의 gen 이 +1 된다(실측 확인).
-- ② **0행 UPDATE 는 안 센다** — 바뀐 게 없으므로. 캐시를 헛되게 깨지 않는다.
-- ③ 롤백된 쓰기는 gen 도 원복된다(트리거가 같은 트랜잭션 안).
-- ④ write_gen 행이 사라져도 upsert 가 되살린다(자기치유). 그래도 읽는 쪽은 **행이 없으면
--    304 를 절대 주지 않는다**(fail-open) — 낡은 화면보다 낭비가 낫다.
-- 쓰기 오버헤드 실측: 트리거 3개를 단 표에 3,000건 삽입 = **건당 +1.3µs**.
-- 읽기 비용 실측: `SELECT name,gen FROM write_gen WHERE name IN (…)` = **0.008~0.023ms**.
--
-- 기존 표는 건드리지 않는다 — 추가만.
CREATE TABLE IF NOT EXISTS `write_gen` (
	`name` text PRIMARY KEY NOT NULL,           -- 감시 대상 표 이름
	`gen` integer DEFAULT 0 NOT NULL            -- 쓰기마다 +1 (영속 · 단조 증가)
);
--> statement-breakpoint
-- ⚠️ gen 은 **DB 에 영속**해야 한다. 메모리 카운터면 재기동으로 0 이 되고, 다시 같은 값에
-- 도달했을 때 내용은 다른데 토큰이 같아진다 = 낡은 304. 그래서 표로 둔다.
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('workspaces', 0),
	('agents', 0),
	('messages', 0),
	('message_targets', 0),
	('entries', 0),
	('shared_context', 0),
	('flow_nodes', 0),
	('flow_edges', 0);
--> statement-breakpoint
-- workspaces
CREATE TRIGGER IF NOT EXISTS `write_gen_workspaces_ai` AFTER INSERT ON `workspaces` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('workspaces', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_workspaces_au` AFTER UPDATE ON `workspaces` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('workspaces', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_workspaces_ad` AFTER DELETE ON `workspaces` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('workspaces', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- agents (⚠️ last_seen 은 MCP 호출마다 바뀐다 — 그게 응답에 실리므로 세는 것이 맞다)
CREATE TRIGGER IF NOT EXISTS `write_gen_agents_ai` AFTER INSERT ON `agents` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('agents', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_agents_au` AFTER UPDATE ON `agents` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('agents', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_agents_ad` AFTER DELETE ON `agents` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('agents', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- messages
CREATE TRIGGER IF NOT EXISTS `write_gen_messages_ai` AFTER INSERT ON `messages` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('messages', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_messages_au` AFTER UPDATE ON `messages` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('messages', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_messages_ad` AFTER DELETE ON `messages` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('messages', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- message_targets (⚠️ status pending→read 가 여기서만 보인다 — 집계로는 안 보이던 축)
CREATE TRIGGER IF NOT EXISTS `write_gen_message_targets_ai` AFTER INSERT ON `message_targets` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('message_targets', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_message_targets_au` AFTER UPDATE ON `message_targets` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('message_targets', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_message_targets_ad` AFTER DELETE ON `message_targets` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('message_targets', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- entries (status active→acked·superseded)
CREATE TRIGGER IF NOT EXISTS `write_gen_entries_ai` AFTER INSERT ON `entries` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('entries', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_entries_au` AFTER UPDATE ON `entries` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('entries', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_entries_ad` AFTER DELETE ON `entries` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('entries', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- shared_context (upsert 단일 행 — 값 덮어쓰기는 행 수도 최대 id 도 안 바꾼다)
CREATE TRIGGER IF NOT EXISTS `write_gen_shared_context_ai` AFTER INSERT ON `shared_context` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('shared_context', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_shared_context_au` AFTER UPDATE ON `shared_context` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('shared_context', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_shared_context_ad` AFTER DELETE ON `shared_context` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('shared_context', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- flow_nodes (위치 PATCH 가 UPDATE 다)
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_nodes_ai` AFTER INSERT ON `flow_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_nodes_au` AFTER UPDATE ON `flow_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_nodes_ad` AFTER DELETE ON `flow_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- flow_edges (status pending→read→replied)
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_edges_ai` AFTER INSERT ON `flow_edges` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_edges', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_edges_au` AFTER UPDATE ON `flow_edges` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_edges', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_flow_edges_ad` AFTER DELETE ON `flow_edges` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('flow_edges', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
