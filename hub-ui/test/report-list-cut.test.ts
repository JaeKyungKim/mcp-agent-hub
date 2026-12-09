// 리포트 목록이 잘렸을 때 한 줄(M6 · 리포트 #2211 "3차 코드 점검" 01 절 · 11-12).
// 서버(`GET /workspaces/:ws/reports`)는 이제 total · limit · truncated 를 늘 싣는다 — 화면(ReportCardList · limit=500)은 잘렸으면
// 한 줄을 띄운다. 그동안 500 줄에서 조용히 잘려 오래된 줄(★ 포함)이 빠진 것도, 칩 수가 잘린 목록의 수라는 것도 안 보였다.
//
//   ① truncationNote — 잘렸을 때만 · 받은 수 · 전체 · 빠진 수 / 안 잘림 · 칸 없음(배포 창의 옛 서버) · 응답 없음 = null
//   ② 칸 이름이 서버와 같다 — 화면이 읽는 total · truncated 를 서버 라우트가 싣는다(이름이 갈리면 줄이 조용히 영영 안 뜬다)
//   ③ 배선 — ReportCardList 가 그 응답으로 truncationNote 를 부르고 그 줄을 그린다(JSX 라 글로 본다)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { truncationNote } from '../src/components/reports/reportList';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));

describe('① truncationNote', () => {
  test('⭐ 잘렸으면 받은 수 · 전체 · 빠진 수를 말한다', () => {
    const note = truncationNote({ data: rows(500), total: 1234, limit: 500, truncated: true });
    assert.ok(note, '잘렸는데 줄이 없다');
    assert.match(note, /가장 새 500개/);
    assert.match(note, /전체 1,234개/);
    assert.match(note, /오래된 734개/);
  });

  test('⭐ 안 잘렸으면 줄이 없다 — truncated=false · 칸 없음(옛 서버) · 응답 없음', () => {
    assert.equal(truncationNote({ data: rows(3), total: 3, limit: 500, truncated: false }), null);
    assert.equal(truncationNote({ data: rows(3) }), null, '옛 서버 — 칸이 없으면 말하지 않는다');
    assert.equal(truncationNote({ data: rows(3), truncated: true }), null, 'total 없이 잘렸다고만 하면 수를 지어내지 않는다');
    assert.equal(truncationNote(null), null);
    assert.equal(truncationNote(undefined), null);
  });
});

describe('② 칸 이름 = 서버가 싣는 이름', () => {
  test('서버 라우트가 total · limit · truncated 를 싣는다(글로 본다 — 서버 모듈은 DB 를 연다)', () => {
    const src = readFileSync(new URL('../../src/api/routes/reports.ts', import.meta.url), 'utf8');
    assert.match(src, /return \{ data: decorateRows\(rows\), total, limit: n, truncated: total > rows\.length \};/);
  });
});

describe('③ 배선 — ReportCardList', () => {
  const src = readFileSync(new URL('../src/components/reports/ReportCardList.tsx', import.meta.url), 'utf8');
  test('⭐ 목록 응답으로 truncationNote 를 부르고 그 줄을 그린다', () => {
    assert.match(src, /const cut = truncationNote\(raw\);/);
    assert.match(src, /\{cut && \(/);
    assert.match(src, /⚠ \{cut\}/);
  });
});
