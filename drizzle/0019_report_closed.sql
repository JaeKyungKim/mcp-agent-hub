-- FEAT: report_closed — 리포트 "종료"(끝난 일 접기). 하드 삭제가 아니라 목록에서 숨기는 소프트 상태.
--
-- 리포트는 **일의 기록**이라 잘못 만든 게 아니라 *끝난* 것이면 지우는 게 아니라 접는 게 맞다
-- (agents의 status='deleted' 소프트 삭제, entries의 superseded 계보와 같은 결). 워딩도 "삭제"가 아니라
-- "종료" — 삭제는 '잘못 만들었다', 종료는 '끝났다'는 뜻이고 실제로 필요한 건 후자다.
-- report_favorites(0018)와 같은 모양·같은 파이프라인(workspace_id + name, PUT/DELETE 토글)을 재사용한다.
--
-- **closed_report_id = 종료할 당시의 최신 버전 id**. 이게 핵심이다:
--   목록은 name별 최신본만 보여주므로(MAX(id) per name), "아직 종료 상태인가"는
--   `closed_report_id >= 그 name의 현재 최신 id`로 판정한다.
--   → 같은 name으로 **새 버전이 등록되면(새 id > closed_report_id) 자동으로 다시 나타난다**.
--   새 작업이 생겼으면 더는 "종료"가 아니기 때문이고, 무엇보다 에이전트가 올린 새 리포트가
--   조용히 안 보이는 사고(무음 실패)를 막는다. 명시적으로 다시 접으려면 한 번 더 종료하면 된다.
--
-- reports에 FK 없음(name은 버전마다 중복이라 유일 키가 아니고, 리포트가 사라져도 미매칭 행일 뿐 무해).
-- 로그인 부재로 워크스페이스 공용 상태다(개인별은 인증 도입 후 user_id 축 추가 = additive).
-- 순수 additive · 신규 테이블 1개.
CREATE TABLE IF NOT EXISTS `report_closed` (
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`closed_report_id` integer NOT NULL,
	`closed_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`workspace_id`, `name`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
