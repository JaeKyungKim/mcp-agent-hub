-- FEAT (E, 강화안): feature_guides의 verified 신호를 "맨 불리언"에서 provenance+커밋 고정으로 강화.
--
-- 기존 `verified`(0|1)는 작성자 self-report boolean이라 "누가·언제(어느 커밋)"를 몰라서 신뢰 신호로
-- 약했다(실측 32개 중 5개만·16%). 여기에:
--   • verified_by : 검증한 에이전트 id (누가)
--   • verified_at : 검증 시점 커밋 SHA (언제/어느 코드 상태)
-- 를 더해, read-time에 anchor freshness와 똑같이 computeFreshness(repo, verified_at, key_files)로
-- "검증 이후 감시 파일이 얼마나 움직였나"를 계산한다 → "검증 @ 커밋 + 이후 fresh = 신뢰 / drift = 재검증".
-- verified(boolean)는 verified_at != null 의 빠른 플래그(list/badge)로 유지.
--
-- 검증은 이제 편집과 분리된 행위(verify_feature_guide 툴)다. set_feature_guide는 콘텐츠 편집 시
-- 검증을 명시적으로 리셋(verified/by/at 클리어) — "편집=재검증 필요"를 문서화된 동작으로(기존 silent
-- reset footgun 정리).
--
-- 백필: 현 verified=1 행은 "작성 시점에 작성자가 자기검증"으로 간주 → verified_at=anchor_commit,
-- verified_by=author_agent_id. (verified_at==anchor_commit이라 검증 신선도 = anchor 신선도로 시작.)
--
-- 순수 additive: ALTER ADD COLUMN 2개(둘 다 nullable, FK 없음 — verified_by는 provenance 텍스트),
-- 0014/0015와 동일하게 테이블 재생성/FK 재배선 없음. verified_by를 FK로 안 두는 이유 = SQLite
-- ADD COLUMN + REFERENCES 제약 회피 + 값은 verify 툴이 검증한 agent_id라 무결성은 툴에서 보장.
ALTER TABLE `feature_guides` ADD COLUMN `verified_by` text;
--> statement-breakpoint
ALTER TABLE `feature_guides` ADD COLUMN `verified_at` text;
--> statement-breakpoint
UPDATE `feature_guides` SET `verified_at` = `anchor_commit`, `verified_by` = `author_agent_id` WHERE `verified` = 1;
