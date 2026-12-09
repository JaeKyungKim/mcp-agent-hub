-- 에이전트 열람 기록 (2026-11-21 · 사람 로그인 3단계 ② D · 계획 리포트 #2584 06 절 Q4 · 소유자 "새 표 따로")
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 사람 열람 기록(G5 의 사람 몫 · 0038 auth_events `read`)은 대시보드 세션이 본문을 읽은 것만 남긴다. 에이전트가 MCP 읽기 툴과
-- 1회용 파일 받기로 같은 자료(리포트 · 컨텍스트 값 · 메시지 · 엔트리 · 검색 · 가이드 · 파일)를 읽은 것은 어디에도 없었다 — G5 완성.
-- Q4 = 사람 쪽과 같은 규칙(같은 대상 10분에 한 번) + **30일 뒤 정리**. 에이전트 읽기는 하루 수백 ~ 천여 번이라 쌓이는 것을 묶는다.
--
-- ── 왜 auth_events 가 아니라 새 표인가 ────────────────────────────────────────────
-- auth_events 는 지우기 금지 트리거(0038)가 걸린 인증 기록의 정본이다 — 30일 정리를 하려면 그 약속에 예외를 뚫어야 한다.
-- 소유자 11-21 "새 표 따로": 인증 기록은 그대로 절대 안 지우고, 에이전트 열람은 이 표에 · 지울 수 있는 것은 30일 지난 줄뿐.
--
-- ── 트리거(schema.ts 에 없다 — SQL 에만) ─────────────────────────────────────────
--  • agent_reads_no_update — 줄은 고칠 수 없다(누가 언제 무엇을 읽었나).
--  • agent_reads_recent_no_delete — 30일이 안 된 줄은 지울 수 없다(DB 가 날짜를 직접 본다). 정리(src/auth/retention.ts)는
--    하루 한 번 30일 지난 줄만 지운다. at 은 늘 ISO+Z(밀리초 · 24자) — strftime('%Y-%m-%dT%H:%M:%fZ') 와 같은 꼴이라 글자로 견준다.
--    정말 지워야 하면 트리거를 먼저 DROP 한다(그 한 단계가 실수와 결정을 가른다).
--
-- ── 칸 ──────────────────────────────────────────────────────────────────────────
-- what = 툴 이름(get_report …) | download · target = 대상(번호 · 키 · 검색어 앞 60자 · 파일 id 와 판) — ⛔ 본문 · 비밀은 싣지 않는다.
-- 누구 = agent_id(툴 = 세션의 첫 신원 · 받기 = 주소를 받은 에이전트) + 로그인(login_kind · family_id · device_token_id · user_id) +
-- ip · client(initialize 의 clientInfo.name — 자기신고). 외래 키 없음(auth_events 와 같은 결 — 기록은 가리키는 것이 사라져도 남는다).
-- 쓰는 쪽 = src/auth/agent-reads.ts(툴 = src/tools/read-log-layer.ts 의 등록 겹 · 받기 = src/api/routes/files.ts).
--
-- ── 배포 ────────────────────────────────────────────────────────────────────────
-- 새 표 하나(IF NOT EXISTS · 감시 표 아님) — 옛 코드는 이 표를 모른다 → DB 를 먼저 적용해도 안전 · 되돌리기 = 앞 커밋으로 같은 배포 명령(표는 남아도 무해).
-- 배포 = 백업(hub.db.pre-0046-<커밋>) → `DB_PATH=<라이브 DB> npx tsx scripts/apply-sql.ts drizzle/0046_agent_reads.sql` → `deploy-live.sh <커밋> --migrated`.
CREATE TABLE IF NOT EXISTS `agent_reads` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `at` text NOT NULL,                             -- ISO+Z(밀리초) — 지우기 트리거가 글자로 견준다
  `what` text NOT NULL,                           -- 툴 이름 | download
  `target` text NOT NULL,                         -- 'id=2584' · 'key=… workspace=…' · 'file=f_… v3' (본문 0)
  `agent_id` text,                                -- 툴 = 세션의 첫 신원 · 받기 = 주소를 받은 에이전트
  `login_kind` text,                              -- oauth | device | script | ops | none (툴) · NULL = 받기(아래 둘로 가른다)
  `family_id` text,                               -- OAuth · 스크립트 토큰 가족
  `device_token_id` text,                         -- 기기 토큰
  `user_id` text,                                 -- 로그인의 사용자(툴 · 있을 때)
  `ip` text,
  `client` text                                   -- initialize clientInfo.name(자기신고 · 툴)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_agent_reads_at` ON `agent_reads` (`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_agent_reads_agent` ON `agent_reads` (`agent_id`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `agent_reads_no_update`
BEFORE UPDATE ON `agent_reads`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'agent_read_immutable: 에이전트 열람 기록은 바꿀 수 없습니다(누가 언제 무엇을 읽었나)');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `agent_reads_recent_no_delete`
BEFORE DELETE ON `agent_reads`
FOR EACH ROW
WHEN OLD.`at` >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')
BEGIN
	SELECT RAISE(ABORT, 'agent_read_recent_delete_forbidden: 30일이 안 된 에이전트 열람 기록은 지울 수 없습니다');
END;
