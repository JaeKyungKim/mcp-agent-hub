// 서버 글 tr 태그 · 영어 표(src/i18n · 다국어 2단계 · 리포트 #2374 · docs/claude/i18n.md "2단계"):
//   ① 규칙의 판별력 — 고장 난 견본(빠짐 · 남음 · 겹침 · 빈 값 · 자리표 · 인자 수 · 인자 버림 · 던짐 · 한글 · NFKC · 원문의 자리표 꼴)을 규칙마다 잡는다
//   ② 실제 표 — src 의 tr 키 집합 = 영어 표의 키 집합 · 규칙 위반 0(scripts/i18n-msgs.ts check 와 같은 판정)
//   ③ ⛔ 모듈 맨 위(함수 밖)에서 tr 금지 — 그때 언어로 굳는다(src 를 훑는다 · inKo(() => tr…) 는 된다)
//   ④ ⭐ 한국어 = 태그 없는 템플릿과 바이트까지 같다(수 · 글 · null · undefined · 객체 · 배열 · 특수 글자) · 영어 = 표의 틀을 채운다 · 없으면 한국어
//   ⑤ 언어 = withLang 안이면 그 언어(비동기 이어짐까지) · 아니면 허브 언어 · inHubLang · inKo
//   ⑥ 실행 중 키(msgKey) = 시험이 src 에서 만든 키(같은 규칙)
// 돌연변이 = npm run mutate -- i18n-p2-base
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { currentLang, fillMsg, inHubLang, inKo, msgKey, setMsgsForTest, tr, withLang } from '../src/i18n';
import { EN_AREAS, EN_MSGS } from '../src/i18n/en';
import { setHubLangForTest } from '../src/i18n/lang';
import { checkMsgs, scanSrcStats, scanText, topLevelTr, SRC, type RuleId, type TrSite } from './_i18n-msgs';

test('① 규칙의 판별력 — 고장 난 견본을 규칙마다 잡는다(규칙이 고장 나 0 을 찾고 초록이 되지 않게)', () => {
  const sites: TrSite[] = [
    { key: '안녕', slots: 0, at: 'a.ts:1' },
    { key: '{0}개 남음', slots: 1, at: 'a.ts:2' },
    { key: '{0} → {1}', slots: 2, at: 'a.ts:3' },
  ];
  const good = {
    a: { 안녕: 'Hello', '{0}개 남음': (n: string | number) => `${n} left` },
    b: { '{0} → {1}': '{1} <- {0}' },
  };
  assert.deepEqual(checkMsgs(sites, good), [], '고장 없는 견본은 통과(자리 순서는 바뀌어도 된다)');
  const cases: [RuleId, TrSite[], Record<string, Record<string, unknown>>][] = [
    ['missing', sites, { a: { 안녕: 'Hello' }, b: good.b }],
    ['extra', sites, { ...good, c: { 없는원문: 'x' } }],
    ['dup', sites, { ...good, c: { 안녕: 'Hi' } }],
    ['empty', sites, { ...good, a: { ...good.a, 안녕: '  ' } }],
    ['slot', sites, { ...good, b: { '{0} → {1}': '{0} only' } }],
    ['slot', sites, { ...good, b: { '{0} → {1}': '{0} {1} {2}' } }],
    ['arity', sites, { ...good, a: { ...good.a, '{0}개 남음': () => 'left' } }],
    ['arg', sites, { ...good, a: { ...good.a, '{0}개 남음': (_n: string | number) => 'some left' } }],
    ['throws', sites, { ...good, a: { ...good.a, '{0}개 남음': (n: string | number) => { throw new Error(String(n)); } } }],
    ['hangul', sites, { ...good, a: { ...good.a, 안녕: 'Hello 안녕' } }],
    ['nfkc', sites, { ...good, a: { ...good.a, 안녕: 'Hello…' } }],
    ['nfkc', sites, { ...good, a: { ...good.a, 안녕: '① Hello' } }],
    ['keyslot', [...sites, { key: '값 {0}', slots: 0, at: 'b.ts:9' }], { ...good, c: { '값 {0}': 'value {0}' } }],
  ];
  for (const [rule, s, areas] of cases) {
    const found = checkMsgs(s, areas as never).map((f) => f.rule);
    assert.ok(found.includes(rule), `${rule} 을 못 잡았다 — ${JSON.stringify(found)}`);
  }
});

test('② 실제 표 — src 의 tr 키 집합 = 영어 표의 키 집합 · 규칙 위반 0', () => {
  const { sites, files } = scanSrcStats();
  assert.ok(files >= 100, `src 파일 ${files} — 실제로 훑었다`);
  const found = checkMsgs(sites, EN_AREAS);
  assert.deepEqual(
    found.map((f) => `${f.rule} ${JSON.stringify(f.key).slice(0, 120)} — ${f.what}`),
    [],
    '빠진 키 = npx tsx scripts/i18n-msgs.ts missing',
  );
});

function srcFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) srcFiles(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

test('③ ⛔ 모듈 맨 위에서 tr 을 부르지 않는다(부를 때마다 — 그때 언어로 굳지 않게 · inKo(() => tr…) 는 된다)', () => {
  const bad = 'const X = tr`앞`;\nconst Y = inKo(() => tr`뒤`);\nexport function f() { return tr`안`; }\n';
  assert.deepEqual(topLevelTr('x.ts', bad), [1], '견본 — 맨 위 한 곳만');
  const found: string[] = [];
  for (const f of srcFiles(SRC)) for (const line of topLevelTr(f, readFileSync(f, 'utf8'))) found.push(`${relative(SRC, f)}:${line}`);
  assert.deepEqual(found, []);
});

test('④ ⭐ 한국어 = 태그 없는 템플릿과 바이트까지 같다 · 영어 = 표의 틀 · 표에 없으면 한국어', () => {
  const restore = setHubLangForTest('ko');
  try {
    const values: unknown[] = [0, -1.5, 1e21, NaN, 'x', '', null, undefined, true, { a: 1 }, [1, 2], '{0}', '$&', '`', '\n', '한글', 12345678901234567890n];
    for (const v of values) {
      assert.equal(tr`앞 ${v} 뒤`, `앞 ${v} 뒤`, String(v));
      assert.equal(tr`${v}`, `${v}`, String(v));
      assert.equal(tr`${v}${v} 가운데 ${v}`, `${v}${v} 가운데 ${v}`, String(v));
    }
    assert.equal(tr`값 없음`, '값 없음');
  } finally {
    restore();
  }
  // 영어 — 표의 틀(자리 순서가 바뀌어도 · 같은 자리를 두 번 써도) · 함수(복수형) · 표에 없으면 한국어 그대로
  assert.equal(fillMsg('{1} <- {0} ({0})', ['a', 'b']), 'b <- a (a)');
  assert.equal(fillMsg((n) => `${n} ${Number(n) === 1 ? 'item' : 'items'}`, [1]), '1 item');
  assert.equal(fillMsg((n) => `${n} ${Number(n) === 1 ? 'item' : 'items'}`, [3]), '3 items');
  assert.equal(fillMsg('keep {9}', ['a']), 'keep {9}', '없는 자리는 그대로');
  const r2 = setHubLangForTest('en');
  const r3 = setMsgsForTest({
    '앞 {0} 뒤 {1}': '{1} then {0}',
    '{0}개 남음': (n) => `${n} ${Number(n) === 1 ? 'item' : 'items'} left`,
    '자리 없음': 'no slot',
  });
  try {
    assert.equal(tr`앞 ${'a'} 뒤 ${2}`, '2 then a');
    assert.equal(tr`${1}개 남음`, '1 item left');
    assert.equal(tr`${3}개 남음`, '3 items left');
    assert.equal(tr`자리 없음`, 'no slot');
    assert.equal(tr`표에 없는 원문 ${1}`, '표에 없는 원문 1', '빠지면 한국어(던지지 않는다)');
    assert.equal(tr`constructor`, 'constructor', '원형의 이름은 키가 아니다');
  } finally {
    r3();
    r2();
  }
  assert.equal(Object.getPrototypeOf(EN_MSGS), null, '진짜 표는 원형 없는 객체');
});

test('⑤ 언어 — withLang 안이면 그 언어(비동기 이어짐까지) · 아니면 허브 언어 · inHubLang · inKo', async () => {
  const restore = setHubLangForTest('ko');
  try {
    assert.equal(currentLang(), 'ko');
    await withLang('en', async () => {
      assert.equal(currentLang(), 'en');
      await new Promise((r) => setTimeout(r, 5));
      assert.equal(currentLang(), 'en', '비동기 이어짐에도');
      assert.equal(inHubLang(() => currentLang()), 'ko', '저장해 두는 글 = 허브 언어(요청한 사람의 언어가 아니라)');
      assert.equal(inKo(() => tr`<내 에이전트 ID>`), '<내 에이전트 ID>');
    });
    assert.equal(currentLang(), 'ko', '밖으로 새지 않는다');
  } finally {
    restore();
  }
  const r2 = setHubLangForTest('en');
  try {
    assert.equal(currentLang(), 'en');
    assert.equal(inKo(() => currentLang()), 'ko');
    assert.equal(withLang('ko', () => tr`<내 에이전트 ID>`), '<내 에이전트 ID>');
  } finally {
    r2();
  }
});

test('⑥ 실행 중 키(msgKey) = 시험이 src 에서 만든 키', () => {
  const src = 'const f = (a: string, b: number) => tr`앞 ${a} 가운데 \\n ${b} 뒤 \\u0041`;\nconst g = () => tr`자리 없음 \\` 따옴표`;\n';
  const sites = scanText('x.ts', src);
  let seen: string[] = [];
  const capture = (strings: TemplateStringsArray, ..._values: unknown[]): string => {
    seen.push(msgKey(strings));
    return '';
  };
  // 같은 꼴을 실행 중 태그로 — 고정 부분(cooked)이 같으면 키가 같다
  const a = 'x';
  const b = 1;
  void capture`앞 ${a} 가운데 \n ${b} 뒤 \u0041`;
  void capture`자리 없음 \` 따옴표`;
  assert.deepEqual(sites.map((s) => s.key), seen);
  assert.deepEqual(sites.map((s) => s.slots), [2, 0]);
  seen = [];
});
