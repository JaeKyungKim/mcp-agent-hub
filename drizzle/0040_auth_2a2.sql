-- 사람 로그인 2a-2 — 스크립트 토큰 · 파일 1회용 주소를 로그인에 묶기 · 에이전트 ID ↔ 기기(S1) · 셸 쓰기 기록 · 경고판(알림)
-- (2026-11-06 · 소유자 "인수후 작업 재개 진행" → "권장대로"(Q1 ~ Q8) → "1 진행" · docs/DESIGN-auth-2a-2.md 4 절)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 2a-1 은 사람이 앉은 Claude Code 를 로그인(가족)에 묶었다. 2a-2 는 사람이 없는 쪽 — MCP 를 직접 부르는 스크립트와 셸 쓰기
-- (머신 잠금 감싸기 · 이미지 올리기) — 을 같은 로그인에 묶는다. 이 파일은 그 일이 읽고 쓰는 표 · 칸만 만든다 — 툴 · 경로 · 문은
-- 다음 커밋들(코드가 이 표를 안 읽는 동안 허브는 지금과 같다).
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • script_tokens — 로그인한 세션의 에이전트가 툴로 받아 파일에 두는 스크립트 토큰(hubst_…)의 sha256. 살아 있나 = 그 가족이 살아 있고
--    ended_at 이 없음 — 가족 끝은 여기 따로 안 쓴다(끝 계산은 src/auth/oauth/store.ts 의 familyEndsAt 하나 · F2 를 바꾸면 같이 바뀐다).
--    한 가족에 산 토큰 하나(새로 받으면 옛것 = replaced). ⛔ 지우지 않는다(끝 표시만 · I2).
--  • hub_file_tokens + family_id · device_token_id — 그 1회용 주소를 받은 세션의 로그인. 쓸 때 끝났으면 거절(원칙 ① · S4 — 받는 쪽 주소는
--    안 묶는다) · 인증 없는 세션 = NULL(지금과 같다).
--  • agent_auth_seen — 에이전트 ID 를 쓴 기기(OAuth 클라이언트 · 기기 토큰)와 마지막 본 때 — 같은 ID 를 다른 기기가 24시간 안에 쓰면 경고
--    (S1 · 막지 않는다 · 같은 클라이언트의 새 가족 = 다시 로그인은 같은 기기라 경고 아님).
--  • shell_auth_daily — 셸 쓰기(머신 감싸기 · POST /images)의 머리 갈래(none · script · device · invalid · other)를 날 · 경로 · 주소별로 센다 —
--    2a-2 는 기록만(응답 그대로) · 2a-3 의 "토큰 없는 셸 쓰기 사흘 0" 숫자.
--  • hub_notices — 경고판과 에이전트를 거치는 알림(9-2 ③)이 같이 읽는 알림 한 줄씩. 같은 종류 · 대상은 열린 것 하나(부분 UNIQUE 색인 —
--    target_ref 를 NULL 대신 '' 로 두는 까닭: UNIQUE 는 NULL 끼리를 다르게 본다).
-- 토큰 원문은 어느 표에도 없다. 받는 표(1회용 · 10분) · 분 단위 거름 · 등록 속도 창은 메모리에만(2a-1 P2 결 · 결과는 auth_events).
-- ⚠️ 색인(uq_script_tokens_hash · uq_hub_notices_open)은 schema.ts 에 없고 여기에만 있다.
-- ⚠️ ALTER TABLE ADD COLUMN 은 다시 돌리면 실패한다(duplicate column) — apply-sql 의 _migrations 원장이 두 번 안 돌린다(0029 와 같다).
-- 새 표 · 새 칸(NULL 가능)뿐이라 옛 코드와 함께 있어도 안전하다(옛 코드는 이 표 · 칸을 안 읽는다) — DB 를 먼저 적용해도 된다.

CREATE TABLE IF NOT EXISTS `script_tokens` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'st_' + 16 hex(화면 · 기록에서 가르는 이름)
  `hash` text NOT NULL,                           -- sha256(토큰) hex — 원문(hubst_…)은 받아 갈 때 그 응답에 한 번뿐
  `family_id` text NOT NULL REFERENCES `oauth_families`(`id`),
  `created_at` text NOT NULL,                     -- 받아 간 때(토큰은 그때 만든다)
  `note` text,                                    -- 무슨 스크립트(자기신고 · 60자)
  `issued_agent` text,                            -- 받는 표를 받은 세션의 첫 신원(자기신고)
  `issued_ip` text,                               -- 받아 간 주소
  `last_used_at` text,                            -- 분에 한 번만 쓴다
  `last_ip` text,
  `ended_at` text,
  `end_reason` text                               -- replaced | revoked
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_script_tokens_hash` ON `script_tokens` (`hash`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_script_tokens_family` ON `script_tokens` (`family_id`, `ended_at`);
--> statement-breakpoint
ALTER TABLE `hub_file_tokens` ADD COLUMN `family_id` text REFERENCES `oauth_families`(`id`);
--> statement-breakpoint
ALTER TABLE `hub_file_tokens` ADD COLUMN `device_token_id` text REFERENCES `device_tokens`(`id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `agent_auth_seen` (
  `agent_id` text NOT NULL,                       -- 호출자 칸의 에이전트 ID(자기신고라 FK 를 안 건다 — 없는 ID 도 센다)
  `key_kind` text NOT NULL,                       -- client(OAuth 클라이언트 = 그 머신의 Claude Code) | device(기기 토큰)
  `key_ref` text NOT NULL,                        -- client_id | device_tokens.id
  `last_family_id` text,                          -- 마지막에 본 가족(OAuth · 스크립트)
  `first_seen_at` text NOT NULL,
  `last_seen_at` text NOT NULL,                   -- 분에 한 번만 쓴다
  `last_ip` text,
  PRIMARY KEY (`agent_id`, `key_kind`, `key_ref`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `shell_auth_daily` (
  `day` text NOT NULL,                            -- 허브 현지 날짜 YYYY-MM-DD(mcp_auth_daily 와 같은 시계)
  `route` text NOT NULL,                          -- wait | claims | extend | release | images
  `kind` text NOT NULL,                           -- none | script | device | invalid | other
  `ip` text NOT NULL,
  `requests` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `route`, `kind`, `ip`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_notices` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'ntc_' + 12 hex
  `kind` text NOT NULL,                           -- login_ended | ending_soon | new_device | reuse | other_ip | agent_two_devices | not_returned …
  `target_kind` text NOT NULL,                    -- client | device | agent | all
  `target_ref` text NOT NULL DEFAULT '',          -- 그 대상의 id('' = all)
  `severity` text NOT NULL,                       -- high | info
  `text` text NOT NULL,                           -- 정보만(명령 아님 · 300자 — PEER_CONTENT_NOTICE 결)
  `created_at` text NOT NULL,
  `resolved_at` text,                             -- 트리거가 풀린 때(새 가족 · 요청 처리 · 다시 붙음)
  `acked_at` text,                                -- 사람이 대시보드에서 확인한 때
  `acked_by` text                                 -- 확인한 대시보드 세션 id 앞 12자
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_hub_notices_open` ON `hub_notices` (`kind`, `target_kind`, `target_ref`) WHERE `resolved_at` IS NULL AND `acked_at` IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_notices_created` ON `hub_notices` (`created_at`);
