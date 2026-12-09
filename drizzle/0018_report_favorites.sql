-- FEAT: report_favorites — 리포트 즐겨찾기(★). 워크스페이스당 리포트가 수십 장(team_a 57 · team_b 48)
-- 쌓여 자주 보는 리포트를 매번 스크롤로 찾아야 했다. ★을 켜면 목록 최상단으로 정렬된다(별도 고정 구역 없음).
--
-- **리포트 id가 아니라 `name`에 별을 건다**: register_report는 같은 name으로 재등록하면 새 행(새 버전)을
-- 만들고 목록은 name별 최신본만 보여준다(MAX(id) per name). id에 걸면 새 버전이 올라올 때마다 별이
-- 풀려버리므로, 안정 식별자인 name에 걸어야 버전이 바뀌어도 별이 따라간다.
-- (feature_guides·tech가 불변 id에 링크를 거는 것과 같은 원리 — "가리키는 대상은 안정 키여야 한다".)
--
-- 로그인이 없어 사용자 구분이 불가하므로 이 별은 **워크스페이스 공용**이다(모두가 같은 ★을 본다).
-- 개인별 즐겨찾기는 로그인/인증 도입 후 user_id 축을 더하면 된다(PK 확장 = additive).
--
-- reports 테이블에는 FK를 걸지 않는다: name은 reports에서 유일하지 않고(버전마다 행), 리포트가 사라져도
-- 남은 즐겨찾기는 그저 매칭되지 않을 뿐 무해하다(dangling이 아니라 미사용 행). 순수 additive · 신규 테이블 1개.
CREATE TABLE IF NOT EXISTS `report_favorites` (
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`workspace_id`, `name`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
