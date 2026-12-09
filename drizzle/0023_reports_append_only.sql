-- REVERT + 강화: 리포트 정정 경로(update_report)를 되돌리고, **주소 불변을 DB 가 강제**한다.
--
-- ■ 왜 되돌리나 (측정)
-- 0022 는 reports 에 제자리 UPDATE 를 열었다. 그런데 라이브 문서를 재보니 `/reports/N` 주소가
-- **212건 · 101개 문서**에 박혀 있었고(shared_context 6 + reports 95), 서로 다른 리포트 id 68개가
-- 참조되고 있었다. 그중 29개(43%)는 히스토리라 어차피 잠기지만 **39개(57%)는 현재 tip 이라
-- 정정으로 내용이 움직인다** — 즉 "그 링크가 가리키던 것"이 조용히 달라진다.
--
-- 트레이드오프에 공짜 점심이 없다: 주소가 불변이면 오타가 영원히 남고, 정정을 추적하면 주소가
-- 움직인다. 이 코퍼스는 작업 흐름 자체가 id 로 엮여 있어(예: sims/work-queue → /reports/405,
-- /reports/414) **주소 불변 쪽이 값이 크다**고 판단했다. 히스토리 가시성은 정정 경로가 아니라
-- 버전 목록(P2)으로 푼다 — 원래 문제였던 "히스토리가 안 보인다"는 그쪽이 담당이다.
--
-- ■ 그런데 트리거는 **남기고 더 조인다**
-- 0022 이전에도 reports 는 사실상 append-only 였다(코드에 UPDATE 가 없었다). 하지만 그건
-- **아무도 안 썼기 때문**이지 무언가가 막아서가 아니었다 — 테스트도 트리거도 없었다.
-- 이제 그 성질을 DB 가 보장한다: 어떤 경로로도(앱·sqlite3 셸·백필 스크립트) reports 행은
-- 바뀌지도 지워지지도 않는다. `/reports/:id` 가 영구 고정 주소라는 계약이 관례가 아니라
-- **불변식**이 된다.
--
-- 정말 고쳐야 할 때(비밀 정보 유출 등)는 트리거를 먼저 DROP 한다 — 그 한 단계가
-- "실수로 바꿈"과 "바꾸기로 결정함"을 가른다.
DROP TRIGGER IF EXISTS `reports_no_update_history`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `reports_immutable_identity`;
--> statement-breakpoint
-- 0022 의 두 트리거(히스토리만 잠금 + 정체성만 잠금)를 **전면 금지 하나**로 합친다.
CREATE TRIGGER IF NOT EXISTS `reports_no_update`
BEFORE UPDATE ON `reports`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'report_immutable: 리포트 행은 수정할 수 없습니다 — 내용을 바꾸려면 같은 name 으로 register_report 를 호출해 새 판을 발행하세요(/reports/:id 는 영구 고정 주소입니다)');
END;
--> statement-breakpoint
-- 0022 의 삭제 금지는 그대로 유지한다(재선언은 IF NOT EXISTS 라 무해).
CREATE TRIGGER IF NOT EXISTS `reports_no_delete`
BEFORE DELETE ON `reports`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'report_delete_forbidden: 리포트 행은 삭제할 수 없습니다 — 목록에서 감추려면 종료(report_closed)를 쓰세요');
END;
--> statement-breakpoint
-- 정정 경로가 사라지면 스냅샷을 쓸 곳이 없다(덮어쓰기가 불가능하므로 잃을 값이 없다).
-- 라이브 실측: 이 표에 있던 행은 P1 스모크 1건뿐 — 실사용 정정은 0건이다.
DROP TABLE IF EXISTS `report_snapshots`;
