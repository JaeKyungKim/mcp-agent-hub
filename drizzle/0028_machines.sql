-- 머신 잠금 (2026-10-11 · 설계 docs/DESIGN-machine-lock.md · 허브 리포트 #933) — 공용 머신의 사용 순서를 잠금으로.
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- team_a 메시지의 45~51%가 "맥 혼자 사용" 통지(착수·END·철회)였고, 22초 만에 철회한 경합과 END 누락(737.8분)이
-- 실제로 났다(10-08~10 실측). 허브는 에이전트의 머신을 추론할 수 없다 — `agents.laptop` 도 접속 IP 도 머신이 아니다.
-- 그래서 에이전트가 머신에 **명시적으로** 등록하고, 등록된 에이전트만 모드를 붙여 잠금을 잡는다.
--
-- ── 소유자 결정 (D1~D10 · 설계 §2.1·§2.1b) ─────────────────────────────────────────
--  • 머신은 **허브 전역**이다 — 워크스페이스 칸이 없다(그 컴퓨터에 등록된 워크스페이스들의 공용 자산).
--  • 에이전트가 만들고 등록·탈퇴한다 · 중복은 **fingerprint**(OS 머신 ID 를 그 기계 안에서 해시한 값)로 막는다.
--  • 잠금은 등록된 에이전트만 · 겹침 규칙표도 에이전트가 바꾼다(전체 대체 + rules_version CAS + reason) · 엄격 선착순.
--  • 기한(임대)이 판정 기준이다 — `expires_at`. 표시용 예상 끝은 `expected_end_at`(D10).
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • machines — 규칙(modes·conflicts·rules_version)만 바뀐다. 지우는 길은 없다(툴·REST 모두).
--  • machine_members — 탈퇴 = 행 삭제(상태지 자산이 아니다). 이력은 events 에 남는다.
--  • machine_claims — 상태 칸만 바뀐다(queued → held → released|expired|forced · queued → yielded). 행은 지우지 않는다.
--  • machine_events — **append-only**. 사용 현황·규칙 변경 이력의 정본이라 DB 가 UPDATE·DELETE 를 거부한다
--    (reports 0023 · entries 0027 과 같은 결). 정말 고쳐야 하면 트리거를 먼저 DROP 한다.
-- ⚠️ 트리거는 schema.ts 에 없다(다른 트리거들과 같이 SQL 에만) — 코드만 읽으면 안 보인다.
-- 새 표뿐이라 옛 코드와 함께 있어도 안전하다(옛 코드는 이 표를 안 읽는다) — DB 를 먼저 적용해도 된다.

CREATE TABLE IF NOT EXISTS `machines` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'm_' + 16 hex
  `name` text NOT NULL,                           -- 사람이 부르는 이름표(소문자 a-z 0-9 - _ · 1~32자) — 유일성의 정본은 fingerprint
  `fingerprint` text NOT NULL,                    -- sha256("mcp-agent-hub machine v1:" + OS 머신 ID) — 64 hex 소문자
  `modes` text NOT NULL,                          -- JSON ["exclusive","shared",…] — exclusive·shared 는 항상 있다
  `conflicts` text NOT NULL,                      -- JSON [["dds","dds"],…] — 더한 모드끼리·더한 모드와 shared 의 충돌 쌍(배타는 불변식)
  `rules_version` integer NOT NULL DEFAULT 1,     -- set_machine_modes 의 base_version 이 맞아야 바뀐다(CAS)
  `created_by` text NOT NULL REFERENCES `agents`(`id`),
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_machines_name` ON `machines` (`name`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_machines_fingerprint` ON `machines` (`fingerprint`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `machine_members` (
  `machine_id` text NOT NULL REFERENCES `machines`(`id`),
  `agent_id` text NOT NULL REFERENCES `agents`(`id`),
  `joined_at` text NOT NULL,
  PRIMARY KEY (`machine_id`, `agent_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_members_agent` ON `machine_members` (`agent_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `machine_claims` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'mc_' + 16 hex — 대기 주소·연장·풀기가 이 id 로 부른다
  `machine_id` text NOT NULL REFERENCES `machines`(`id`),
  `agent_id` text NOT NULL REFERENCES `agents`(`id`),
  `workspace_id` text NOT NULL,                   -- 잡을 때 그 에이전트의 워크스페이스(기록용 — 머신은 전역)
  `mode` text NOT NULL,
  `note` text,                                    -- 자유 글(무엇·봉인 md5 등)
  `status` text NOT NULL,                         -- queued | held | released | yielded | expired | forced
  `lease_minutes` integer NOT NULL,               -- 임대 길이(연장할 때의 기본값)
  `requested_at` text NOT NULL,                   -- 줄 순서의 정본(같은 값이면 rowid 순)
  `granted_at` text,
  `expires_at` text,                              -- 임대 끝 — 판정 기준(held 부터)
  `expected_end_at` text,                         -- 예상 끝 — 표시용(D10 · 없으면 임대 끝)
  `expected_minutes` integer,                     -- 예상 걸리는 시간(잡힐 때 예상 끝을 이것으로 계산)
  `last_seen_at` text NOT NULL,                   -- 줄 생존 확인(대기 주소 호출이 갱신)
  `ended_at` text,
  `end_reason` text,                              -- released | yielded | queue_timeout | expired | forced
  `group_id` text                                 -- 여러 머신 한 번에(§6.4 — 첫 판은 쓰지 않는다)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_claims_machine_status` ON `machine_claims` (`machine_id`, `status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_claims_agent_status` ON `machine_claims` (`agent_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `machine_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `machine_id` text NOT NULL REFERENCES `machines`(`id`),
  `kind` text NOT NULL,                           -- created | joined | left | rules_changed | requested | granted | extended | released | yielded | queue_timeout | expired | forced
  `agent_id` text,                                -- 관련 에이전트 — 잠금 사건은 그 잠금의 주인 · 등록·규칙 변경은 한 에이전트(강제 해제의 사용자는 ip·ua 로)
  `claim_id` text REFERENCES `machine_claims`(`id`),
  `reason` text,                                  -- 규칙 변경 이유(필수) · 강제 해제 사유 등
  `before` text,                                  -- 규칙 변경 전(JSON)
  `after` text,                                   -- 규칙 변경 후(JSON)
  `ip` text,
  `ua` text,
  `at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_machine_events_machine` ON `machine_events` (`machine_id`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `machine_events_no_update`
BEFORE UPDATE ON `machine_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'machine_event_immutable: 머신 사용 기록은 바꿀 수 없습니다(append-only — 사용 현황·규칙 변경 이력의 정본)');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `machine_events_no_delete`
BEFORE DELETE ON `machine_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'machine_event_delete_forbidden: 머신 사용 기록은 지울 수 없습니다(append-only)');
END;
