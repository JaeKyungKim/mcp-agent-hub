-- 사람 로그인 1단계 — 사람 계정 · 웹 세션 · 인증 기록 (2026-11-02 · 소유자 "사람 로그인을 작업을 승인 합니다" · 리포트 hub-auth-login-plan #1890 §08b)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 대시보드(5173)와 사람용 REST 는 LAN 누구나 읽고 쓴다 — "사용자만"인 리포트 확정 · 파일 삭제 · 잠금 강제 해제도 약속뿐이다.
-- 1단계는 사람이 들어오는 문을 단다: 소유자 계정(비밀번호 + TOTP) · 대시보드 쿠키 세션 · 무슨 일이 있었나의 기록.
-- 설계 = docs/DESIGN-hub-auth.md 0-2 · 0-3 · 5 절. 에이전트(MCP · inbox · 머신 셸 · 1회용 주소)는 바뀌지 않는다.
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • hub_users — 사람 계정(F3 소유자 1명부터). 비밀번호 = scrypt 해시 · TOTP 비밀 = 키 파일로 암호화한 암호문(R2 — 키는 DB 밖
--    키 폴더) · totp_last_step = 마지막으로 받은 30초 칸(같은 칸 숫자 두 번 거절) · state = active | reset(다시 정하기 —
--    scripts/auth-reset.ts 가 바꾼다 · 그 뒤 허브 PC localhost 의 /setup 에서 새로 정한다).
--  • hub_sessions — 대시보드 쿠키 세션. 키 = 쿠키 값의 sha256(원문은 저장하지 않는다 — 설계 2 절) · 유휴 1시간(last_used_at) ·
--    절대 24시간(expires_at) · TOTP 다시 받은 때(step_up_at — C2) · 회수 = revoked_at(행은 지우지 않는다 — 누가 언제 끊었나).
--  • auth_events — **append-only**(첫 등록 · 로그인 성공 · 실패 · 늦춤 · 로그아웃 · 회수 · 다시 정하기 · TOTP 다시 · 사람 열람
--    기록). 누가 무엇을 했나의 정본이라 DB 가 UPDATE · DELETE 를 거부한다(reports 0023 · entries 0027 · machine_events 0028 과
--    같은 결). 정말 고쳐야 하면 트리거를 먼저 DROP 한다.
-- ⚠️ 트리거는 schema.ts 에 없다(다른 트리거들과 같이 SQL 에만) — 코드만 읽으면 안 보인다.
-- 새 표뿐이라 옛 코드와 함께 있어도 안전하다(옛 코드는 이 표를 안 읽는다) — DB 를 먼저 적용해도 된다. 계정이 0개인 동안
-- 허브는 지금과 같다(D3 — 계정이 생기는 순간 사람용 REST · 대시보드가 로그인 필수).

CREATE TABLE IF NOT EXISTS `hub_users` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'u_' + 16 hex
  `login` text NOT NULL COLLATE NOCASE,           -- 로그인 ID(대소문자 가리지 않고 유일)
  `password_hash` text NOT NULL,                  -- 'scrypt$N$r$p$<salt b64>$<hash b64>' (src/auth/password.ts)
  `totp_box` text NOT NULL,                       -- TOTP 비밀의 암호문 'v1.<iv>.<tag>.<ct>'(src/auth/secret-box.ts · 키 = 키 폴더 파일)
  `totp_last_step` integer,                       -- 마지막으로 받은 30초 칸(floor(unix/30)) — 같은 칸 다시 거절
  `state` text NOT NULL DEFAULT 'active',         -- active | reset
  `created_at` text NOT NULL,
  `created_ip` text,
  `created_ua` text,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_hub_users_login` ON `hub_users` (`login`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_sessions` (
  `id` text PRIMARY KEY NOT NULL,                 -- sha256(쿠키 값) hex — 원문은 저장하지 않는다
  `user_id` text NOT NULL REFERENCES `hub_users`(`id`),
  `created_at` text NOT NULL,
  `last_used_at` text NOT NULL,                   -- 유휴 1시간의 기준(1분에 한 번만 쓴다)
  `expires_at` text NOT NULL,                     -- 절대 만료(만든 때 + 24시간)
  `step_up_at` text,                              -- TOTP 를 다시 받은 때(영향 큰 동작 — C2)
  `ip` text,
  `ua` text,
  `revoked_at` text,
  `revoke_reason` text                            -- logout | revoked | reset | …
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_sessions_user` ON `hub_sessions` (`user_id`, `revoked_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `auth_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `at` text NOT NULL,
  `kind` text NOT NULL,                           -- setup | login_ok | login_fail | slowdown | logout | revoke | reset | step_up_ok | step_up_fail | read | …
  `user_id` text,
  `session_ref` text,                             -- 세션 id(sha256) 앞 12자 — 어느 세션인지 가르는 데만
  `ip` text,
  `ua` text,
  `detail` text                                   -- 짧은 글(사유 · 읽은 것 'GET /reports/:id 1890' 등) — 비밀은 넣지 않는다
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_auth_events_user` ON `auth_events` (`user_id`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_auth_events_kind` ON `auth_events` (`kind`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `auth_events_no_update`
BEFORE UPDATE ON `auth_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'auth_event_immutable: 인증 기록은 바꿀 수 없습니다(append-only — 누가 언제 무엇을 했나의 정본)');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `auth_events_no_delete`
BEFORE DELETE ON `auth_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'auth_event_delete_forbidden: 인증 기록은 지울 수 없습니다(append-only)');
END;
