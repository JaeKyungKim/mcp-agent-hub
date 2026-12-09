// 대시보드 글 사전의 구조(../src/i18n · 다국어 기획 #2374 1단계)
// 지키는 것: ① 모듈 맨 위에서 t() 를 부르지 않는다(언어를 바꾸면 옛 언어가 남는다 — 모듈 맨 위의 표는 liveTable)
//   ② liveTable = 그 표 그대로(키 · 값 · in · entries) + 읽을 때마다 다시 고른다 ③ rich = 자리표에 요소 · 글은 글자 그대로
//   ④ 한국어 사전(키의 정본)에 빈 값이 없다 · 값은 글 · 함수 · 칸 묶음뿐
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

import { liveTable, t } from '../src/i18n';
import { rich } from '../src/i18n/rich';
import { ko } from '../src/i18n/ko';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => /\.(ts|tsx)$/.test(f))
  .map((f) => f.split('\\').join('/'));

/** 함수 밖에서 부른 t() — 파일:줄 */
function topLevelT(rel: string): string[] {
  const src = readFileSync(join(SRC, rel), 'utf8');
  const sf = ts.createSourceFile(
    rel,
    src,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out: string[] = [];
  const visit = (n: ts.Node, inFn: boolean) => {
    if (
      !inFn &&
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 't' &&
      n.arguments.length === 0
    )
      out.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
    ts.forEachChild(n, (c) =>
      visit(c, inFn || ts.isFunctionLike(n) || ts.isClassStaticBlockDeclaration(n)),
    );
  };
  visit(sf, false);
  return out;
}

describe('⭐ 모듈 맨 위에서 t() 를 부르지 않는다', () => {
  test('빈손 금지 — 화면 소스를 실제로 읽었다', () => {
    assert.ok(files.length > 50, `src 파일 ${files.length}`);
  });
  test('⭐ 함수 밖 t() 0 — 표는 liveTable(() => …) 로', () => {
    const bad = files.filter((f) => !f.startsWith('i18n/')).flatMap(topLevelT);
    assert.deepEqual(bad, [], `모듈을 읽을 때 굳는 글: ${bad.join(' · ')}`);
  });
  test('검사기가 실제로 잡는다(대조군)', () => {
    const sf = (code: string) => {
      const s = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      let hit = 0;
      const visit = (n: ts.Node, inFn: boolean) => {
        if (
          !inFn &&
          ts.isCallExpression(n) &&
          ts.isIdentifier(n.expression) &&
          n.expression.text === 't'
        )
          hit++;
        ts.forEachChild(n, (c) => visit(c, inFn || ts.isFunctionLike(n)));
      };
      visit(s, false);
      return hit;
    };
    assert.equal(sf('const A = t().nav;'), 1);
    assert.equal(sf('const A = () => t().nav; function f() { return t(); }'), 0);
  });
});

describe('liveTable — 표 그대로 · 읽을 때마다 다시 고른다', () => {
  test('키 · 값 · in · entries · 펼치기', () => {
    const table = liveTable(() => ({ a: '가', b: '나' }));
    assert.equal(table.a, '가');
    assert.deepEqual(Object.keys(table), ['a', 'b']);
    assert.deepEqual(Object.entries(table), [
      ['a', '가'],
      ['b', '나'],
    ]);
    assert.ok('b' in table);
    assert.ok(!('c' in table));
    assert.deepEqual({ ...table }, { a: '가', b: '나' });
  });
  test('⭐ 읽을 때마다 pick 을 다시 부른다(모듈을 읽을 때 굳지 않는다)', () => {
    let lang = 'ko';
    const table = liveTable(() => (lang === 'ko' ? { x: '메시지' } : { x: 'Message' }));
    assert.equal(table.x, '메시지');
    lang = 'en';
    assert.equal(table.x, 'Message');
  });
  test('지금 사전에서 고른다', () => {
    const table = liveTable((d) => d);
    assert.deepEqual(Object.keys(table), Object.keys(t()));
  });
});

describe('rich — 자리표에 요소', () => {
  const html = (n: unknown) => renderToStaticMarkup(createElement('p', null, n as never));
  test('순서 · 여러 자리 · 앞뒤 글', () => {
    assert.equal(
      html(rich('총 {n}개 · {m}분', { n: createElement('b', null, 3), m: 7 })),
      '<p>총 <b>3</b>개 · 7분</p>',
    );
    assert.equal(
      html(rich('{a}{b}', { a: 'x', b: createElement('i', null, 'y') })),
      '<p>x<i>y</i></p>',
    );
  });
  test('자리 순서가 다른 언어', () => {
    assert.equal(
      html(rich('{m} min · {n} total', { n: createElement('b', null, 3), m: 7 })),
      '<p>7 min · <b>3</b> total</p>',
    );
  });
  test('모르는 자리표는 글자 그대로 · 사전 글은 HTML 로 읽지 않는다', () => {
    assert.equal(html(rich('a {x} b', {})), '<p>a {x} b</p>');
    assert.equal(html(rich('<b>{n}</b>', { n: 1 })), '<p>&lt;b&gt;1&lt;/b&gt;</p>');
  });
});

describe('한국어 사전(키의 정본)', () => {
  /** 사전의 끝 값 — [경로, 값] */
  function leaves(o: unknown, at = ''): [string, unknown][] {
    if (typeof o === 'string' || typeof o === 'function') return [[at, o]];
    assert.ok(o && typeof o === 'object' && !Array.isArray(o), `${at}: 글 · 함수 · 칸 묶음만`);
    return Object.entries(o).flatMap(([k, v]) => leaves(v, at ? `${at}.${k}` : k));
  }
  test('값 = 글 · 함수 · 칸 묶음 · 빈 글 없음', () => {
    for (const [at, v] of leaves(ko))
      if (typeof v === 'string') assert.ok(v.trim().length > 0, `${at}: 빈 글`);
  });
  test('t() = 한국어 사전(기본)', () => {
    assert.equal(t(), ko);
  });
});
