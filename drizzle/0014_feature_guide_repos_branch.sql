-- FEAT: feature_guide_repos에 branch 컬럼 추가 — freshness 기준을 미러 기본 HEAD(원격 default=main) 대신
-- (workspace, project) bucket별 지정 브랜치로 override. 미러는 bare `--mirror`라 전 브랜치(refs/heads/*)를
-- 처음부터 보유 → 브랜치 교체는 재클론·재등록·fetch·GitHub 전부 불요, 이 컬럼 값만 바꾸면 read-time
-- freshness가 `refs/heads/<branch>` tip 기준으로 재계산된다(재등록-free). '' = 기존 동작(미러 HEAD 기준) 유지.
--
-- 0013(PK 변경 → 테이블 재생성)과 달리 순수 additive: ALTER ADD COLUMN 한 줄. NOT NULL이지만 DEFAULT ''라
-- 기존 행은 자동으로 ''(하위호환)로 백필된다. 테이블 재생성/FK 재배선 없음.
ALTER TABLE `feature_guide_repos` ADD COLUMN `branch` text DEFAULT '' NOT NULL;
