// 리포트 경고(src/reports/lint.ts · 리포트 지원 방안 ② — 등록 응답의 warnings) — 계약을 고정한다:
//   ① 오탐 없음 — 카탈로그의 블록 샘플(list_report_templates 가 주는 "형태") 전부가 경고 0 · code · mermaid 본문 · 인라인 코드는 보지 않는다
//   ② 잡는 것 — 글 칸 속 마크다운 표 · # 제목 줄 · HTML 태그 · 표 줄 칸 수 · 긴 제목 · 하나만으로 읽기 한도를 넘는 블록 · 섹션 안쪽까지
//   ③ 자리 — 맨 위 번호 i(update_report_blocks 의 i) · 경로 · only(넣은 · 바꾼 블록만) · 상한(MAX_WARNINGS)과 total
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LONG_TITLE_CHARS, MAX_WARNINGS, lintReport, type LintInput } from '../src/reports/lint';
import { BRIEF_LIMITS } from '../src/reports/schema';
import { REPORT_CATALOG } from '../src/reports/catalog';

const LIMIT = 40_000;
const lint = (blocks: unknown[], extra: Partial<LintInput> = {}) => lintReport({ blocks, readLimit: LIMIT, ...extra });
const codes = (r: ReturnType<typeof lintReport>) => r.warnings.map((w) => w.code);

test('① 카탈로그 샘플 전부 경고 0 — 권하는 꼴을 경고하지 않는다', () => {
  for (const theme of [undefined, 'brief'] as const) {
    const r = lint(REPORT_CATALOG.samples as unknown[], { title: '보통 제목', theme });
    assert.deepEqual(r.warnings, []);
    assert.equal(r.total, 0);
  }
});

// ─── The "brief" look: lengths, and a tally against its table ───────────

const ko = (n: number) => '가'.repeat(n);
const long = (n: number) => [
  { type: 'hero', title: 'h', subtitle: ko(BRIEF_LIMITS.subtitle + n), stats: [{ value: '1', label: ko(BRIEF_LIMITS.stat + n) }, { value: '2', label: 'short' }] },
  {
    type: 'section',
    title: ko(BRIEF_LIMITS.section + n),
    blocks: [
      { type: 'table', columns: ['a', 'b'], rows: [[ko(BRIEF_LIMITS.cell + n), 'x'], { cells: [{ text: ko(BRIEF_LIMITS.cell + n + 5) }, { code: ko(400) }] }] },
      { type: 'bullets', items: [{ text: ko(400) }] },
    ],
  },
];

test('brief — a text over its length is told once for each kind, with the longest place; at the limit nothing is said', () => {
  assert.deepEqual(lint(long(0).slice(0, 1), { theme: 'brief', title: ko(BRIEF_LIMITS.title) }).warnings, []);
  const r = lint(long(1), { theme: 'brief', title: ko(BRIEF_LIMITS.title + 1) });
  assert.deepEqual(r.warnings.map((w) => [w.code, w.path, w.count, w.i]), [
    ['long_text', 'title', 1, undefined],
    ['long_text', 'blocks[0].subtitle', 1, 0],
    ['long_text', 'blocks[0].stats[0].label', 1, 0],
    ['long_text', 'blocks[1].title', 1, 1],
    ['long_text', 'blocks[1].blocks[0].rows[1] · 0', 2, 1],
  ]);
  assert.match(r.warnings[4].message, new RegExp(`2칸.*${BRIEF_LIMITS.cell + 6}자.*${BRIEF_LIMITS.cell}자`));
});

test('brief — only in that look, only the changed blocks, and what the reader sees is counted', () => {
  for (const theme of [undefined, 'dark', 'paper'] as const) assert.deepEqual(lint(long(9), { theme, title: ko(60) }).warnings, [], theme);
  assert.deepEqual(lint(long(9), { theme: 'brief', only: new Set([0]) }).warnings.map((w) => w.path), ['blocks[0].subtitle', 'blocks[0].stats[0].label']);
  const cell = (text: string) => lint([{ type: 'table', columns: ['a'], rows: [[text]] }], { theme: 'brief' }).total;
  assert.equal(cell(`**${ko(99)}** \`${ko(5)}\` [${ko(4)}](https://example.com/${'x'.repeat(80)})`), 0, 'marks and addresses are not read');
  assert.equal(cell('w'.repeat(BRIEF_LIMITS.cell * 2)), 0, 'letters of an alphabet are narrower');
  assert.equal(cell('w'.repeat(BRIEF_LIMITS.cell * 2 + 1)), 1);
});

test('a tally that counts other than the rows of the table under it is told, in any look', () => {
  const tally = (n: number) => ({ type: 'tally', title: 't', items: [{ label: 'ok', count: n - 1, kind: 'pass' }, { label: 'no', count: 1, kind: 'unseen' }] });
  const table = (n: number) => ({ type: 'table', columns: ['a'], rows: Array.from({ length: n }, () => ['x']) });
  const text = { type: 'callout', kind: 'info', text: 'x' };
  assert.deepEqual(lint([tally(5), text, table(5)]).warnings, []);
  assert.deepEqual(lint([tally(5)]).warnings, [], 'no table to compare');
  assert.deepEqual(lint([table(3), tally(5)]).warnings, [], 'a table above it is another one');
  const nested = lint([text, { type: 'section', title: 's', blocks: [tally(5), table(6)] }]);
  assert.deepEqual(nested.warnings.map((w) => [w.code, w.i, w.path]), [['tally_differs', 1, 'blocks[1].blocks[0]']]);
  assert.match(nested.warnings[0].message, /5건.*6줄.*blocks\[1\]\.blocks\[1\]/);
  // update_report_blocks: told when either of the two was changed, not again for blocks that were only moved
  const pair = [tally(5), table(6), text];
  assert.deepEqual([0, 1, 2].map((k) => lint(pair, { only: new Set([k]) }).total), [1, 1, 0]);
});

test('① code · mermaid 본문 · 인라인 코드 안의 표 · 제목 · 태그는 보지 않는다 · #번호는 제목 줄이 아니다', () => {
  const r = lint([
    { type: 'code', content: '| a | b |\n| --- | --- |\n# 주석\n<br>' },
    { type: 'mermaid', content: 'graph LR; A-->B' },
    { type: 'callout', kind: 'info', text: '`| --- | --- |` 는 구분 줄 · `Vec<b>` 는 타입 · #675 는 리포트 번호' },
    { type: 'bullets', items: [{ text: 'Vec<T> 와 Option<u8> · Server<A> · Pair<B, I> 는 태그가 아니다' }] },
    { type: 'table', columns: ['타입'], rows: [[{ code: 'StandardActionServer<A> · <br> 도 코드 칸이면 그대로' }]] },
  ]);
  assert.deepEqual(r.warnings, []);
});

test('② 글 칸 속 마크다운 표 — 맨 위 번호와 경로', () => {
  const r = lint([
    { type: 'hero', title: '머리' },
    { type: 'callout', kind: 'info', text: '**결과**\n\n| 칸 | 예측 | 값 |\n| --- | --- | --- |\n| A1 | T | T |' },
  ]);
  assert.deepEqual(codes(r), ['markdown_table_in_text']);
  assert.equal(r.warnings[0].i, 1);
  assert.equal(r.warnings[0].path, 'blocks[1].text');
  assert.match(r.warnings[0].message, /table 블록/);
});

test('② 섹션 안쪽까지 — # 제목 줄 · HTML 태그 · 표 칸(셀) 안', () => {
  const r = lint([
    { type: 'hero', title: '머리' },
    {
      type: 'section', num: '01', title: '절',
      blocks: [
        { type: 'bullets', items: [{ text: '## 소제목\n본문' }] },
        { type: 'table', columns: ['a', 'b'], rows: [['x', '줄<br>나눔'], { cells: ['y', { text: '<b>굵게</b>' }], tone: 'good' }] },
      ],
    },
  ]);
  assert.deepEqual(codes(r), ['markdown_heading_in_text', 'html_in_text', 'html_in_text']);
  assert.deepEqual(r.warnings.map((w) => w.path), [
    'blocks[1].blocks[0].items[0].text',
    'blocks[1].blocks[1].rows[0][1]',
    'blocks[1].blocks[1].rows[1].cells[1].text',
  ]);
  assert.ok(r.warnings.every((w) => w.i === 1));
});

test('② 표 줄 칸 수 — 배열 줄 · {cells, tone} 줄 모두', () => {
  const r = lint([{ type: 'table', columns: ['a', 'b'], rows: [['1'], { cells: ['1', '2', '3'] }, ['1', '2']] }]);
  assert.deepEqual(codes(r), ['table_row_width', 'table_row_width']);
  assert.deepEqual(r.warnings.map((w) => w.path), ['blocks[0].rows[0]', 'blocks[0].rows[1]']);
});

test('② 긴 제목 — 300 자 넘으면(경계 포함 아님)', () => {
  assert.deepEqual(codes(lint([], { title: '가'.repeat(LONG_TITLE_CHARS) })), []);
  const r = lint([], { title: '가'.repeat(LONG_TITLE_CHARS + 1) });
  assert.deepEqual(codes(r), ['long_title']);
  assert.equal(r.warnings[0].path, 'title');
  assert.equal(r.warnings[0].i, undefined);
});

test('② 하나만 받아도 읽기 한도를 넘는 블록 — get_report(blocks=[i]) 응답 크기로 · 한도 아래면 없음', () => {
  const big = { type: 'code', lang: 'diff', content: '+ 줄\n'.repeat(12_000) };
  const r = lint([{ type: 'hero', title: '머리' }, big]);
  assert.deepEqual(codes(r), ['block_too_large_to_read']);
  assert.equal(r.warnings[0].i, 1);
  assert.match(r.warnings[0].message, /blocks=\[1\]/);
  assert.deepEqual(codes(lintReport({ blocks: [big], readLimit: 10_000_000 })), []);
});

test('③ only — 고른 맨 위 블록만 본다(제목은 준 경우에만)', () => {
  const bad = { type: 'callout', kind: 'info', text: '| a | b |\n| --- | --- |' };
  const r = lint([bad, { type: 'hero', title: '머리' }, bad], { only: new Set([2]) });
  assert.deepEqual(r.warnings.map((w) => w.i), [2]);
  assert.deepEqual(codes(lint([bad], { only: new Set() })), []);
});

test('③ 상한 — 앞의 MAX_WARNINGS 개만 싣고 total 은 전부', () => {
  const bad = { type: 'callout', kind: 'info', text: 'a<br>b' };
  const r = lint(Array.from({ length: MAX_WARNINGS + 5 }, () => bad));
  assert.equal(r.warnings.length, MAX_WARNINGS);
  assert.equal(r.total, MAX_WARNINGS + 5);
});
