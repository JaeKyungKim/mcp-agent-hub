-- 사람 로그인 2a-1 — OAuth(MCP 로그인) · 승인된 브라우저 · 짝지은 머신의 기기 토큰 · 인증 갈래별 세션 수
-- (2026-11-04 · 소유자 "2a-1 프리뷰 진행" → "권장대로 진행" → "1번부터 시작" · 기획 리포트 hub-auth-2a1-plan #2036 · docs/DESIGN-auth-2a-1.md 3 절)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 4000 /mcp 앞에 고르는 문을 단다(머리 X-Hub-Auth: oauth 인 머신만 OAuth · 짝지은 머신은 기기 토큰 · 나머지는 지금과 같다).
-- 이 파일은 그 문이 읽고 쓰는 표만 만든다 — 경로 · 문은 다음 커밋들(코드가 이 표를 안 읽는 동안 허브는 지금과 같다).
--
-- ── 무엇이 바뀌나 ────────────────────────────────────────────────────────────────
--  • oauth_clients — 동적 등록(DCR)한 클라이언트. ⛔ 지우지 않는다(트리거) — 허브가 등록을 잊으면 그 머신의 CLI 는 저장해 둔
--    client_id 를 다시 써서 승인 화면에서 invalid_client 로 막히고 스스로 못 빠져나온다(I14 · 11-04 K7). kind = redirect_uri 꼴
--    (app = claude:// · cli = http://localhost · other = 섞임) — 대시보드가 그 머신의 할 일 문구를 고른다.
--  • oauth_families — 로그인 하나 = 가족 하나(사람 · 클라이언트 · 승인한 브라우저). F2 를 바꿀 수 있게 칸 넷(started_at · absolute_at ·
--    last_refresh_at · last_call_at)을 처음부터 둔다 — 끝 계산은 src/auth/oauth/store.ts 의 familyEndsAt() 하나(규칙을 바꿔도 마이그레이션 0).
--  • oauth_tokens — access · refresh 의 sha256 만(원문은 응답에 한 번). used_at = refresh 가 쓰인 때(다시 오면 재사용 → 가족 끝).
--  • hub_devices — 승인된 브라우저(쿠키 __Host-hub_device 의 sha256). 새 브라우저는 번호 맞추기(또는 첫 기기 일회용 코드)로 여기에 든다.
--  • device_tokens — 짝지은 머신(화면 없는 서버)의 고정 토큰 sha256 · 묶인 IP · 30일 · 연장은 expires_at 만.
--  • mcp_auth_daily — 날 · 인증 갈래(none · oauth · device · ops) · 주소 · 클라이언트별 세션 수 — "인증 없는 세션 사흘 0"(2a-3 으로 넘어가는 숫자).
-- 토큰 · 쿠키 원문은 어느 표에도 없다. 기다리는 요청(번호 맞추기 · 짝짓기) · 인가 코드 · refresh 유예는 메모리에만(P2 · P5 · 결과는 auth_events).
-- ⚠️ 트리거(oauth_clients_no_delete)는 schema.ts 에 없다(다른 트리거들과 같이 SQL 에만).
-- 새 표뿐이라 옛 코드와 함께 있어도 안전하다(옛 코드는 이 표를 안 읽는다) — DB 를 먼저 적용해도 된다.

CREATE TABLE IF NOT EXISTS `oauth_clients` (
  `client_id` text PRIMARY KEY NOT NULL,          -- 등록 때 만든 무작위 id(PKCE 공개 클라이언트 — 비밀 없음 · P6)
  `client_name` text,                             -- 클라이언트가 밝힌 이름(자기신고 · 200자)
  `redirect_uris` text NOT NULL,                  -- JSON 배열 — claude:// · http://localhost · http://127.0.0.1 · http://[::1] 꼴만 받는다
  `kind` text NOT NULL,                           -- app | cli | other
  `created_at` text NOT NULL,
  `created_ip` text,
  `last_used_at` text                             -- 마지막 토큰 발급
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `oauth_clients_no_delete`
BEFORE DELETE ON `oauth_clients`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'oauth_client_delete_forbidden: 클라이언트 등록은 지울 수 없습니다(지우면 그 머신이 승인 화면에서 못 빠져나온다 — I14)');
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_devices` (
  `id` text PRIMARY KEY NOT NULL,                 -- sha256(쿠키 값) hex — 원문은 저장하지 않는다
  `user_id` text NOT NULL REFERENCES `hub_users`(`id`),
  `label` text,                                   -- 브라우저 UA 요약(200자)
  `approved_at` text NOT NULL,
  `approved_via` text NOT NULL,                   -- number(다른 승인된 기기에서 번호 맞추기) | code(허브 PC 키 폴더의 일회용 코드 — 첫 기기)
  `approved_by_session` text,                     -- 허용을 누른 대시보드 세션 id 앞 12자
  `ip` text,                                      -- 승인 때 그 브라우저의 주소
  `last_seen_at` text,                            -- 분에 한 번만 쓴다
  `revoked_at` text,
  `revoke_reason` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_devices_user` ON `hub_devices` (`user_id`, `revoked_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `oauth_families` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'fam_' + 16 hex
  `user_id` text NOT NULL REFERENCES `hub_users`(`id`),
  `client_id` text NOT NULL REFERENCES `oauth_clients`(`client_id`),
  `approved_by_device` text REFERENCES `hub_devices`(`id`),
  `started_at` text NOT NULL,                     -- 로그인(코드 교환) 때
  `absolute_at` text NOT NULL,                    -- 로그인 때 정한 절대 끝(지금 규칙 A = started_at + 24시간)
  `last_refresh_at` text,                         -- 마지막 refresh 회전
  `last_call_at` text,                            -- 마지막 tools/call(원칙 ② 실제 호출만 · 분에 한 번)
  `start_ip` text,
  `last_ip` text,                                 -- 마지막 refresh 를 보낸 주소
  `ended_at` text,
  `end_reason` text                               -- revoked | expired | reuse | logout | …
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_oauth_families_client` ON `oauth_families` (`client_id`, `ended_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_oauth_families_user` ON `oauth_families` (`user_id`, `ended_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `oauth_tokens` (
  `hash` text PRIMARY KEY NOT NULL,               -- sha256(토큰) hex — 원문(hubat_… · hubrt_…)은 응답에 한 번뿐
  `family_id` text NOT NULL REFERENCES `oauth_families`(`id`),
  `kind` text NOT NULL,                           -- access | refresh
  `issued_at` text NOT NULL,
  `expires_at` text NOT NULL,                     -- access = min(발급 + 1시간, 가족 끝) · refresh = 가족 끝
  `used_at` text                                  -- refresh 가 쓰인 때 — 다시 오면(유예 밖) 재사용 = 가족 끝
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_oauth_tokens_family` ON `oauth_tokens` (`family_id`, `kind`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `device_tokens` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'dvt_' + 12 hex(화면 · 기록에서 가르는 이름)
  `hash` text NOT NULL,                           -- sha256(토큰) hex — 원문(hubdev_…)은 짝짓기 때 그 머신에 한 번뿐
  `user_id` text NOT NULL REFERENCES `hub_users`(`id`),
  `name` text NOT NULL,                           -- 머신이 밝힌 이름(자기신고 · 100자)
  `owner_label` text,                             -- 머신이 밝힌 '사용자@호스트'(자기신고)
  `bound_ip` text NOT NULL,                       -- 짝짓기를 요청한 주소 — 다른 주소에서 오면 거절 + 경고
  `created_at` text NOT NULL,
  `expires_at` text NOT NULL,                     -- 만든 때 + 30일 · 연장 = 지금 + 30일(토큰 그대로)
  `extended_at` text,
  `last_used_at` text,                            -- 분에 한 번만 쓴다
  `last_ip` text,
  `approved_by_session` text,                     -- 허용을 누른 대시보드 세션 id 앞 12자
  `revoked_at` text,
  `revoke_reason` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_device_tokens_hash` ON `device_tokens` (`hash`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `mcp_auth_daily` (
  `day` text NOT NULL,                            -- 허브 현지 날짜 YYYY-MM-DD(로그 줄 머리와 같은 시계)
  `kind` text NOT NULL,                           -- none | oauth | device | ops
  `ip` text NOT NULL,
  `client` text NOT NULL,                         -- clientInfo 이름 + 판(모르면 '')
  `sessions` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `kind`, `ip`, `client`)
);
