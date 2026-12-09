-- FEAT: 허브 문서 검색 — context + reports 전문 색인 (기획서 리포트 #317)
--
-- 배경: "어딘가에 있는 줄 아는데 갈 방법이 없다." 관측된 사례 — 소유자가 "이전에 벡터 DB 개선안
-- 문서를 써둔 게 있는데 찾아줘"를 요청했을 때 허브가 주는 수단(list_reports=제목만)으로는 못 갔고,
-- 결국 DB 전 테이블을 훑는 일회성 스크립트를 새로 짜서 찾았다. 정답은 다른 워크스페이스에 있었다.
--
-- ── 왜 이 모양인가 ──────────────────────────────────────────────────────────
-- ① **search_chunks(일반 테이블) + search_fts(external content) + 트리거**
--    FTS5 가상테이블 하나에 메타데이터를 UNINDEXED 로 얹는 방법도 있지만, 그러면 문서 갱신 시
--    (workspace, ref)로 옛 행을 지우는 일이 FTS 전량 스캔이 되고, 무엇보다 **색인과 본문의 동기화가
--    애플리케이션 코드의 성실함에 달린다**. 여기서는 앱이 search_chunks(보통 테이블·인덱스 있음)만
--    건드리고 FTS 동기화는 **트리거가 DB 안에서** 한다 — 훅을 빠뜨려도 갈라질 수 없는 구조로 둔다.
--    (이 저장소의 반복 실패 형태가 "검출기를 더 만드는 것"이라, 검출 대신 불가능하게 만든다.)
-- ② **tokenize='unicode61'** — 한국어를 형태소로 쪼개지 않는다. 접두 검색(`스냅샷*`)이 조사를 흡수하고,
--    커밋 해시·대문자 상수·경로형 식별자가 그대로 잡히는 것을 라이브 값으로 실측했다. 새 의존성 0.
-- ③ **ref 는 id 가 아니라 이름** — context=key, report=name. 리포트는 같은 name 의 최신본만 색인한다
--    (옛 판이 본문 바이트의 64%이고, `list_reports`·`get_report(ws,name)` 가 이미 최신본만 주소로
--    인정한다. 옛 판을 색인하면 검색이 시스템의 나머지가 감추는 위치를 가리키게 된다).
-- ④ **item = 청크 주소** — context 는 `get_context(paths=[item])` 로 여는 최상위 항목명 그대로다.
--    검색 결과를 복사해 붙이면 바로 열려야 회수가 끝난다. report 의 item(`block[i]`)은 주소가 아니라
--    위치 표시다(블록 단위 조회 API 가 없어 `get_report(id)` 로 연다).
--
-- 기존 테이블은 건드리지 않는다 — 추가만.
CREATE TABLE IF NOT EXISTS `search_chunks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,                       -- context | report
	`workspace_id` text NOT NULL,
	`ref` text NOT NULL,                        -- context=key · report=name (name 없는 리포트는 '#<id>')
	`item` text NOT NULL DEFAULT '',            -- context=최상위 항목명 · report=block[i] · 통값이면 ''
	`doc_id` text,                              -- report=최신 리포트 id · context=NULL
	`body` text NOT NULL
);
--> statement-breakpoint
-- 문서 하나를 다시 색인할 때 옛 청크를 지우는 핫패스.
CREATE INDEX IF NOT EXISTS `idx_search_chunks_src` ON `search_chunks` (`kind`, `workspace_id`, `ref`);
--> statement-breakpoint
CREATE VIRTUAL TABLE IF NOT EXISTS `search_fts` USING fts5(
	body,
	content='search_chunks',
	content_rowid='id',
	tokenize='unicode61'
);
--> statement-breakpoint
-- external content 는 자동 동기화가 아니다 — 트리거로 붙인다(SQLite 공식 패턴).
-- 삭제는 원본 body 를 함께 넘겨야 색인에서 정확히 빠진다.
CREATE TRIGGER IF NOT EXISTS `search_chunks_ai` AFTER INSERT ON `search_chunks` BEGIN
	INSERT INTO `search_fts`(rowid, body) VALUES (new.id, new.body);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `search_chunks_ad` AFTER DELETE ON `search_chunks` BEGIN
	INSERT INTO `search_fts`(`search_fts`, rowid, body) VALUES ('delete', old.id, old.body);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `search_chunks_au` AFTER UPDATE ON `search_chunks` BEGIN
	INSERT INTO `search_fts`(`search_fts`, rowid, body) VALUES ('delete', old.id, old.body);
	INSERT INTO `search_fts`(rowid, body) VALUES (new.id, new.body);
END;
