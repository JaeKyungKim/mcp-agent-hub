-- REA 점검 표를 걷는다 (2026-10-28 · 소유자 "REA 관련은 도구 · 코드 · 문서 기록 전부 삭제 — 사용하지 않겠다")
--
-- ── 무엇을 ─────────────────────────────────────────────────────────────────────────────────
-- 0031 이 만든 `rea_checks`(허브가 돌리던 REA 정적 점검의 줄 · 결과 요약 · 0033 의 summary 칸)와 그 색인 둘.
-- 그 표를 읽고 쓰던 코드(src/rea-runner/ · 툴 request_rea_check · get_rea_check · cancel_rea_check · REST /rea/prep)는
-- 같은 커밋에서 걷었다 — 0031 · 0033 파일도 저장소에서 지웠다(이 파일이 새 DB 에선 아무것도 안 한다).
-- 트리거 · 감시(write_gen) · 외래 키로 이 표를 가리키는 곳은 없었다(sqlite_master 확인 · 10-28).
--
-- ── 되돌리기 ───────────────────────────────────────────────────────────────────────────────
-- 배포 전 백업(hub.db.pre-<번호>-<커밋>)에 표와 행이 남는다(10-28 라이브 17행 · 10-18 ~ 19).
DROP INDEX IF EXISTS `idx_rea_checks_site_status`;
DROP INDEX IF EXISTS `idx_rea_checks_reuse`;
DROP TABLE IF EXISTS `rea_checks`;
