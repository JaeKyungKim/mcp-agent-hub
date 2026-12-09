-- 파일 보관소 (LAN 시제품 · 2026-10-01) — 에이전트가 파일을 올리고 내려받는다. **판 이력 · 범위(공용/에이전트)**.
--
-- ── 왜 이 모양인가 ────────────────────────────────────────────────────────────
-- 허브는 원격 MCP 서버라 툴의 인자·결과가 전부 **모델을 거친다**. 파일 바이트를 툴로 실으면 모델이
-- base64 를 직접 타이핑해야 하고(4/3 로 부풂 · 출력 한도), 결과는 약 5만 자에서 클라이언트가 통째로
-- 거부하고, 한 글자만 틀려도 파일이 깨진다. 그래서 **툴은 1회용 주소를 발급하고(제어), 바이트는
-- 에이전트의 셸이 HTTP 로 직접 옮긴다(데이터)** — 리포트 image 블록(REST 업로드 → id 만 MCP)과 같은 결.
--
-- ── 소유자 결정 (2026-10-01) ─────────────────────────────────────────────────
--  • 범위는 등록 때 고른다: `workspace`(공용 — 그 워크스페이스 에이전트 누구나 보기·받기·**새 판**) /
--    `agent`(소유자와 그 계보만 — parent_agent_id 로 이어진 부모·자식). 동기: "수정되면 안 되는데 다른
--    에이전트가 조금만 고치면 쓰겠다"는 접근을 막는다.
--  • **리포트처럼 판 이력**이 남는다 — 판은 한 번 ready 가 되면 바뀌지 않는다(sha256 고정). 최신 = 가장 큰 판.
--  • **삭제는 사용자만**(대시보드). 에이전트 툴에는 삭제가 없다. 지운 판도 행은 남는다(무엇이 있었고 언제
--    지웠나 = 이력) — 바이트만 사라진다. **자동 만료는 없다**(사용자만 지운다 · 용량이 차면 업로드가 거부된다).
--  • 인계로 에이전트가 바뀌면 계보가 자동으로 잇고(실측: ack 된 인계 243건 중 같은 id 195 · 부모·자식 42),
--    나머지는 사용자가 대시보드에서 소유자를 바꾼다(`owner_agent_id` — `created_by` 는 그대로).
--
-- ── 판 번호는 **ready 가 되는 순간** 매긴다 ─────────────────────────────────
-- 요청 때 매기면 실패한 시도가 번호를 먹고(v3 실패 · v4 성공), 늦게 끝난 업로드가 먼저 끝난 것보다 작은
-- 번호를 받아 "최신"이 뒤집힌다. pending 행은 version 이 NULL 이다(UNIQUE 는 NULL 을 여럿 허용한다).
-- 새 판은 `base_version`(바탕으로 삼은 판)을 밝혀야 하고, 끝나는 순간 최신이 그 판이 아니면 거부된다 —
-- 바이너리는 합칠 수 없어서, 이게 없으면 동시에 고친 쪽 하나가 **조용히** 묻힌다.
--
-- ── 저장 ──────────────────────────────────────────────────────────────────────
-- 바이트는 DB 가 아니라 **디스크**(HUB_FILES_DIR)에 둔다 — 500MB 를 blob 으로 넣으면 WAL·백업
-- (backup-db.ts 의 VACUUM INTO)이 같이 부푼다. 디스크 파일 이름 = `hub_file_versions.id` 라 **사용자가 준
-- 이름은 경로에 절대 들어가지 않는다**(경로 조작 불가). 표시 이름은 `hub_files.name` 에만 있다.
--
-- ── 1회용 토큰 ────────────────────────────────────────────────────────────────
-- 원문은 저장하지 않고 sha256 만 둔다(DB 사본이 새도 주소를 못 만든다). **쓰는 순간** `used_at` 을
-- 찍어 두 번 못 쓴다. 만료는 기본 15분. 토큰은 URL 경로에 실리므로 REST 요청 집계(`[HTTP] Reqs`)는
-- 경로 **패턴**만 센다 — 토큰이 로그에 안 남는다.
--
-- ⚠️ LAN 시제품: 인증이 없다(인증은 향후 일괄 작업). 신원은 에이전트가 적어 보내는 `from_agent_id` 라
-- `agent` 범위도 **의도적 위장**은 못 막는다(같은 MCP 세션에서 남의 id 를 적는 우회는 막는다 —
-- src/mcp/session-identity.ts). 전송 라우트는 사설망 주소만 받는다.

CREATE TABLE IF NOT EXISTS `hub_files` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'f_' + 16 hex — 판이 바뀌어도 그대로인 파일 주소
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,                           -- 표시 이름(정제됨 — 경로 구분자·제어문자 없음)
  `scope` text NOT NULL,                          -- 'workspace'(공용) | 'agent'(소유자·계보만) — 툴이 강제
  `owner_agent_id` text NOT NULL REFERENCES `agents`(`id`),  -- 지금 소유자(사용자가 대시보드에서 바꿀 수 있다)
  `created_by` text NOT NULL REFERENCES `agents`(`id`),      -- 처음 만든 에이전트(바뀌지 않는다)
  `status` text NOT NULL DEFAULT 'active',        -- active | deleted(사용자만 지운다) | abandoned(첫 판이 끝내 안 온 빈 자리 — 스위퍼)
  `created_at` text NOT NULL,
  `deleted_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_files_ws_status` ON `hub_files` (`workspace_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_file_versions` (
  `id` text PRIMARY KEY NOT NULL,                 -- 'fv_' + 16 hex — 디스크 파일 이름이기도 하다
  `file_id` text NOT NULL REFERENCES `hub_files`(`id`),
  `version` integer,                              -- 1,2,3… — ready 가 되는 순간 매긴다(pending·failed 는 NULL)
  `base_version` integer,                         -- 새 판이 바탕으로 삼은 판(첫 판은 NULL)
  `status` text NOT NULL DEFAULT 'pending',       -- pending | ready | failed | deleted
  `declared_size` integer,                        -- 요청 때 밝힌 크기(선택 — 주면 받은 바이트와 대조)
  `declared_sha256` text,                         -- 요청 때 밝힌 sha256(선택 — 주면 대조)
  `size` integer,                                 -- 실제로 받은 바이트 수(ready 부터)
  `sha256` text,                                  -- 실제로 받은 바이트의 sha256(ready 부터)
  `note` text,                                    -- 이 판의 설명(무엇을 바꿨나)
  `uploaded_by` text NOT NULL REFERENCES `agents`(`id`),
  `created_at` text NOT NULL,
  `completed_at` text,
  `deleted_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_hub_file_versions_num` ON `hub_file_versions` (`file_id`, `version`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_file_versions_file` ON `hub_file_versions` (`file_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `hub_file_tokens` (
  `token_hash` text PRIMARY KEY NOT NULL,         -- sha256(토큰) — 원문은 저장하지 않는다
  `version_id` text NOT NULL REFERENCES `hub_file_versions`(`id`),
  `kind` text NOT NULL,                           -- upload | download
  `issued_to` text NOT NULL REFERENCES `agents`(`id`),
  `created_at` text NOT NULL,
  `expires_at` text NOT NULL,
  `used_at` text                                  -- 1회용 — 쓰는 순간 찍는다
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_file_tokens_version` ON `hub_file_tokens` (`version_id`);
