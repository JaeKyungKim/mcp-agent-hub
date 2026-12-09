// Files 탭 — **표시 규칙과 서버 응답 모양**이 맞는가.
//
// 이 탭의 실패는 조용하다: 서버가 키 이름을 바꾸면 화면은 예외 없이 '—' 로 채워지고, 범위 값을 잘못 읽으면
// "자신만" 파일이 "공용"처럼 그려진다(사용자가 지켜야 할 파일을 못 알아본다). 그래서 ① 서버 소스의 응답 키를
// **텍스트로 읽어** UI 의 인터페이스 키와 대조하고(tech-scope.test.ts 와 같은 이유 — BE 를 import 하면 DB 가 열린다),
// ② 판 이력을 실제로 그려 지운 판·최신 표시·삭제 버튼 유무를 **문자열로** 단언한다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { VersionTable } from '../src/components/files/FileVersions';
import {
  formatBytes,
  scopeBadge,
  usageRatio,
  deleteVersionWarning,
  filesUrl,
  prunePlan,
  pruneWarning,
  tagChips,
  tagSuggestions,
  type VersionsResponse,
} from '../src/components/files/filesView';
import { TagFilter } from '../src/components/files/FilesPage';

/** `start` 줄 뒤 첫 `})` 또는 `}` 까지의 블록에서 `키:` 이름들을 뽑는다. 못 찾으면 던진다(빈손 초록 금지). */
function keysOf(src: string, start: string, end: RegExp): string[] {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `블록을 못 찾음: ${start}`);
  const rest = src.slice(at + start.length);
  const stop = rest.search(end);
  assert.ok(stop > 0, `블록 끝을 못 찾음: ${start}`);
  const keys = [...rest.slice(0, stop).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 5, `키가 너무 적다(${keys.length}) — 파싱이 헛돈다: ${start}`);
  return keys.sort();
}

describe('Files 탭 — 서버 응답과 UI 의 키가 같다', () => {
  const server = readFileSync(new URL('../../src/api/routes/files.ts', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/components/files/filesView.ts', import.meta.url), 'utf8');

  test('⭐ 파일 항목(GET /files 의 files[])', () => {
    assert.deepEqual(
      keysOf(ui, 'export interface FileItem {', /\n}/),
      keysOf(server, 'const fileJson = (s: FileSummary, fileTags: string[]) => ({', /\n}\);/),
    );
  });

  test('⭐ 판 항목(GET /files/:id/versions 의 versions[])', () => {
    // 판 칸 목록 = src/files/store.ts versionView 하나(REST 는 그대로 · MCP 는 snakeKeys — 리포트 #2211 묶음 G3) · 라우트가 그것을 싣는다
    const store = readFileSync(new URL('../../src/files/store.ts', import.meta.url), 'utf8')
    assert.match(server, /versions: listVersions\(file\.id\)\.map\(versionView\)/)
    assert.deepEqual(
      keysOf(ui, 'export interface VersionItem {', /\n}/),
      keysOf(store, 'export function versionView(v: VersionRow) {', /\n {2}\};/),
    );
  });

  test('UI 가 부르는 관리 주소가 서버에 실제로 있다', () => {
    const page =
      readFileSync(new URL('../src/components/files/FilesPage.tsx', import.meta.url), 'utf8') +
      readFileSync(new URL('../src/components/files/FileVersions.tsx', import.meta.url), 'utf8') +
      readFileSync(new URL('../src/components/files/filesView.ts', import.meta.url), 'utf8'); // 목록 주소 = filesUrl(3단계 꼬리표 거르기)
    for (const [method, route, uiNeedle] of [
      ['get', "'/files'", '/files?workspace='],
      ['get', "'/files/:id/versions'", '/versions`'],
      ['delete', "'/files/:id/versions/:version'", '/versions/${v.version}'],
      ['delete', "'/files/:id'", 'axios.delete(`${API}/files/${encodeURIComponent(f.fileId)}`'],
      ['patch', "'/files/:id/owner'", '/owner`'],
      ['patch', "'/files/:id/tags'", '/tags`'],
    ] as const) {
      assert.ok(new RegExp(`app\\.${method}<[^>]*>\\(\\s*${route.replace(/[/:]/g, (c) => `\\${c}`)}`).test(server), `서버에 ${method} ${route}`);
      assert.ok(page.includes(uiNeedle), `UI 가 ${method} ${route} 를 부른다`);
    }
  });
});

describe('Files 탭 — 표시 규칙', () => {
  test('크기 · 사용 비율(한도 0 은 "찼다") · 범위 배지(모르는 값을 공용으로 그리지 않는다)', () => {
    assert.equal(formatBytes(null), '—');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(3 * 1024 * 1024), '3.00 MB');
    assert.equal(formatBytes(500 * 1024 * 1024), '500 MB');
    assert.equal(usageRatio(5, 0), 1);
    assert.equal(usageRatio(50, 100), 0.5);
    assert.equal(usageRatio(500, 100), 1);
    assert.equal(scopeBadge('workspace').label, '공용');
    assert.equal(scopeBadge('agent').label, '자신만');
    assert.equal(scopeBadge('team').label, 'team');
  });

  test('⭐ 판 이력 — 지운 판은 기록으로 남고 삭제 버튼이 없다 · 최신 표시 · 마지막 판 경고', () => {
    const data: VersionsResponse = {
      fileId: 'f_1',
      name: 'spec.pdf',
      scope: 'agent',
      owner: 'a',
      status: 'active',
      latestVersion: 3,
      pendingUploads: 1,
      versions: [
        { version: 3, status: 'ready', size: 2048, sha256: 'ab'.repeat(32), uploadedBy: 'b', baseVersion: 1, note: '표 수정', completedAt: '2026-10-01T03:00:00.000Z', deletedAt: null },
        { version: 2, status: 'deleted', size: 1500, sha256: 'cd'.repeat(32), uploadedBy: 'a', baseVersion: 1, note: null, completedAt: '2026-10-01T02:00:00.000Z', deletedAt: '2026-10-01T04:00:00.000Z' },
        { version: 1, status: 'ready', size: 1024, sha256: 'ef'.repeat(32), uploadedBy: 'a', baseVersion: null, note: null, completedAt: '2026-10-01T01:00:00.000Z', deletedAt: null },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(VersionTable, { data, confirm: null, busy: false, onAsk: () => {}, onDelete: () => {} }),
    );
    assert.match(html, /v3<span[^>]*>최신<\/span>/);
    assert.match(html, /삭제됨/);
    assert.equal((html.match(/판 삭제/g) ?? []).length, 2, 'ready 판 둘에만 삭제 버튼');
    assert.match(html, /표 수정/);
    assert.match(html, /진행 중인 업로드 1건/);
    assert.match(deleteVersionWarning(data.versions[0], 2), /이력 기록은 남음/);
    assert.match(deleteVersionWarning(data.versions[0], 1), /파일도 함께 지워집니다/);
  });
});

// 옛 판 정리(소유자 결정 2026-10-10) — 사용자가 누르는 일괄 정리. 자동 만료가 아니다.
describe('Files 탭 — 옛 판 정리(최신 N판만 남기기)', () => {
  const MB = 1024 * 1024;
  const v = (version: number, status = 'ready', size = 10 * MB) => ({
    version,
    status,
    size,
    sha256: 'ab'.repeat(32),
    uploadedBy: 'a',
    baseVersion: version > 1 ? version - 1 : null,
    note: null,
    completedAt: '2026-10-01T01:00:00.000Z',
    deletedAt: status === 'deleted' ? '2026-10-02T01:00:00.000Z' : null,
  });
  // v1~v8 · v3 은 이미 지움 · 응답 순서는 최신순(서버와 같게) — 함수가 순서에 기대지 않는지도 본다.
  const versions = [8, 7, 6, 5, 4, 3, 2, 1].map((n) => v(n, n === 3 ? 'deleted' : 'ready'));

  test('⭐ 최신 N개를 남기고 나머지 ready 판을 오래된 것부터 · 지운 판은 손대지 않는다', () => {
    const p = prunePlan(versions, 5);
    assert.deepEqual(p.kept, [8, 7, 6, 5, 4]);
    assert.deepEqual(p.targets.map((t) => t.version), [1, 2], '오래된 것부터 · 이미 지운 v3 은 빠진다');
    assert.equal(p.freedBytes, 20 * MB);
    assert.deepEqual(prunePlan([...versions].reverse(), 5).targets.map((t) => t.version), [1, 2], '입력 순서와 무관');
  });

  test('⭐ 최소 1개는 남긴다 — 0·음수·NaN 도 1 로 · 남길 수보다 적으면 지울 것 없음', () => {
    for (const k of [0, -3, Number.NaN]) {
      const p = prunePlan(versions, k);
      assert.equal(p.keep, 1);
      assert.deepEqual(p.kept, [8], `keep=${k}`);
      assert.equal(p.targets.length, 6);
    }
    const none = prunePlan(versions, 100);
    assert.equal(none.targets.length, 0);
    assert.match(pruneWarning(none), /지울 옛 판이 없습니다/);
  });

  test('확인 문구 — 개수·범위·크기·남기는 판', () => {
    assert.equal(
      pruneWarning(prunePlan(versions, 5)),
      '옛 판 2개(v1~v2 · 20.0 MB)의 바이트를 지우고 최신 5개(v4~v8)를 남깁니다. 이력 기록은 남습니다. 되돌릴 수 없습니다.',
    );
  });

  test('막대 그리기 — 버튼 · 확인 · 진행 · 단건 삭제 버튼은 그대로', () => {
    const data: VersionsResponse = {
      fileId: 'f_1',
      name: 'rig.tar.gz',
      scope: 'agent',
      owner: 'a',
      status: 'active',
      latestVersion: 8,
      pendingUploads: 0,
      versions,
    };
    const prune = (over: Record<string, unknown> = {}) => ({
      keep: 5,
      asking: false,
      progress: null,
      message: null,
      onKeep: () => {},
      onAsk: () => {},
      onRun: () => {},
      ...over,
    });
    const draw = (p: ReturnType<typeof prune>) =>
      renderToStaticMarkup(
        createElement(VersionTable, { data, confirm: null, busy: false, onAsk: () => {}, onDelete: () => {}, prune: p }),
      );
    const idle = draw(prune());
    assert.match(idle, /옛 판 2개 지우기/);
    assert.equal((idle.match(/판 삭제/g) ?? []).length, 7, '단건 삭제 버튼은 ready 판마다 그대로');
    assert.doesNotMatch(idle, /되돌릴 수 없습니다/, '누르기 전엔 확인 문구가 없다');
    const asking = draw(prune({ asking: true }));
    assert.match(asking, /옛 판 2개\(v1~v2/);
    assert.match(asking, /2개 지우기/);
    const running = draw(prune({ asking: false, progress: { done: 1, total: 2 } }));
    assert.match(running, /지우는 중 1\/2/);
    assert.doesNotMatch(running, /옛 판 2개 지우기/, '도는 동안엔 다시 못 누른다');
    // 판이 하나뿐이면 막대 자체가 없다(남길 것만 있다)
    const single = renderToStaticMarkup(
      createElement(VersionTable, {
        data: { ...data, versions: [v(1)] },
        confirm: null,
        busy: false,
        onAsk: () => {},
        onDelete: () => {},
        prune: prune(),
      }),
    );
    assert.doesNotMatch(single, /옛 판 정리/);
  });
});

// ── 꼬리표(관리 탭 3단계 D4 · 11-21) — 사람만 이 탭에서 · 규칙 · 거르기는 서버(src/files/tags.ts · GET /files?tag=) ──
describe('Files 탭 — 꼬리표', () => {
  test('⭐ 목록 응답의 tag · tags 칸 = 서버가 싣는 칸', () => {
    const server = readFileSync(new URL('../../src/api/routes/files.ts', import.meta.url), 'utf8');
    const ui = readFileSync(new URL('../src/components/files/filesView.ts', import.meta.url), 'utf8');
    assert.match(server, / {6}tag,\n {6}tags: workspaceTags\(ws\),\n {6}files: rows\.map/);
    assert.match(ui, / {2}tag: string \| null;/);
    assert.match(ui, / {2}tags: TagCount\[\];/);
    assert.match(server, /onlyIds: tag === null \? undefined : fileIdsWithTag\(ws, tag\)/, '거르기는 서버(상한 자르기 전)');
  });
  test('⭐ 주소 — 고른 꼬리표만 tag= 로(주소 글자로 감싸기) · 없으면 예전 주소 그대로', () => {
    assert.equal(filesUrl('/api', 'w s', null), '/api/files?workspace=w%20s');
    assert.equal(filesUrl('/api', 'ws', 'rig 스냅샷&x'), '/api/files?workspace=ws&tag=rig%20%EC%8A%A4%EB%83%85%EC%83%B7%26x');
  });
  test('⭐ 거르개 단추 — 전부 + 서버 차례 그대로 · 고른 것이 사라졌으면 0 으로 남긴다(조용히 전부로 안 돌아간다)', () => {
    const tags = [{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }];
    assert.deepEqual(tagChips(tags, null), [
      { tag: null, count: null, on: true },
      { tag: 'a', count: 2, on: false },
      { tag: 'b', count: 1, on: false },
    ]);
    assert.deepEqual(tagChips(tags, 'b').map((c) => c.on), [false, false, true]);
    assert.deepEqual(tagChips(tags, 'gone').at(-1), { tag: 'gone', count: 0, on: true });
    assert.equal(tagChips(tags, 'gone').length, 4);
  });
  test('달기 칸 추천 = 워크스페이스 꼬리표 중 이 파일에 없는 것', () => {
    assert.deepEqual(tagSuggestions([{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }, { tag: 'c', count: 3 }], ['b']), ['a', 'c']);
  });
  test('거르개 그리기 — 눌린 것 aria-pressed · 전부 · 꼬리표 수', () => {
    const h = renderToStaticMarkup(createElement(TagFilter, { tags: [{ tag: 'rig', count: 2 }], selected: 'rig', onPick: () => {} }));
    assert.match(h, /data-tag-filter/);
    assert.match(h, /aria-pressed="false">전부<\/button>/);
    assert.match(h, /aria-pressed="true">rig 2<\/button>/);
  });
  test('⛔ 화면에 꼬리표 규칙이 없다 — 길이 · 수 · 글자 검사는 서버 글을 그대로 보인다', () => {
    const src = readFileSync(new URL('../src/components/files/FilesPage.tsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/components/files/filesView.ts', import.meta.url), 'utf8');
    assert.ok(!/TAG_MAX|\b32\b|normalize\('NFC'\)|u202e/.test(src), '화면이 꼬리표 규칙을 다시 짰다');
    assert.match(src, /axios\.patch\(`\$\{API\}\/files\/\$\{encodeURIComponent\(f\.fileId\)\}\/tags`, body\)/);
  });
});
