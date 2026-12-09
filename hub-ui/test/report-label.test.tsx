// 라벨 렌더러(B14) — 짧은 라벨 칸은 `코드` 와 **굵게** 두 가지만 읽고 나머지는 글자 그대로 둔다.
//
// 왜: 라벨 칸(절 제목 · subTitle · 카드 제목 · 표 머리 …)을 평문으로 그려 와서 에이전트가 넣은 백틱 · ** 가 글자 그대로
// 보였다(2026-10-20 라이브 최신본 478 중 48 리포트 137곳). 같은 칸을 <Md>(react-markdown 전체)로 바꾸면 "1. …" 47곳의
// 번호가 목록으로 먹히고 "Option<TwinEntity>" 가 HTML 로 지워진다 — 아래 ② 가 그 실제 글들이 그대로 남는지 본다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import Label from '../src/components/reports/Label';
import { labelParts, labelText } from '../src/components/reports/labelParts';

const html = (s: string, codeClassName?: string) =>
  renderToStaticMarkup(createElement(Label, codeClassName ? { codeClassName, children: s } : { children: s }));

describe('Label — 라벨 칸의 좁은 마크업', () => {
  test('① 백틱 → <code class="lbl-code"> · ** → <strong> · 굵게 안의 코드', () => {
    assert.equal(html('5개 모델 `--self-check` value'), '<span class="lbl">5개 모델 <code class="lbl-code">--self-check</code> value</span>');
    assert.equal(html('주소는 **단일 기준**으로'), '<span class="lbl">주소는 <strong>단일 기준</strong>으로</span>');
    assert.equal(html('**`cp hub.db` 금지** 이유'), '<span class="lbl"><strong><code class="lbl-code">cp hub.db</code> 금지</strong> 이유</span>');
    assert.equal(html('`a` · `b`'), '<span class="lbl"><code class="lbl-code">a</code> · <code class="lbl-code">b</code></span>');
    assert.equal(html('**a** 와 **b**'), '<span class="lbl"><strong>a</strong> 와 <strong>b</strong></span>');
  });

  test('② 라이브의 위험 꼴(전체 마크다운이면 먹히는 글)은 글자 그대로', () => {
    for (const s of [
      '1. touchAgent(ownerId)',
      '2. 워크스페이스 존재 확인',
      '+ 死 파라미터 정리',
      '- 목록 같은 줄',
      '>64KB 단편화 + Reliable 조각 복구',
      '> 99% 절감',
      '# 제목 같은 줄',
      '⛔ *"왜"* 는 안 나온다',
      '_밑줄_ 강조',
      '[링크](https://example.com)',
      '~~취소~~',
    ]) {
      assert.equal(labelText(s), s, s);
      assert.ok(!/<(strong|code|a|em|ol|ul|li|h\d|blockquote|del|p)\b/.test(html(s)), `요소가 생겼다: ${html(s)}`);
    }
    // 꺾쇠는 HTML 로 읽지 않고 글자로(JSX 가 이스케이프) — <Md> 는 skipHtml 로 지웠다
    assert.equal(html('selected: Option<TwinEntity>'), 'selected: Option&lt;TwinEntity&gt;');
    assert.equal(html('forced_nn_probe <tpw18 원본>'), 'forced_nn_probe &lt;tpw18 원본&gt;');
  });

  test('①-b 마크업이 없으면 글 그대로(감싸지 않는다 — 예전과 바이트까지 같다) · 있으면 span.lbl 하나', () => {
    for (const s of ['평범한 절 제목', '', '1. touchAgent(ownerId)', 'a ` b']) assert.equal(html(s), renderToStaticMarkup(createElement('div', null, s)).slice(5, -6), JSON.stringify(s));
    assert.equal((html('`a` b').match(/<span/g) ?? []).length, 1);
  });

  test('③ 짝이 없거나 비면 글자 그대로', () => {
    for (const s of ['a ` b', '**a', '** a **', '**a **', '****', '``', 'x ** y', '2 * 3 * 4']) {
      assert.deepEqual(labelParts(s), [{ kind: 'text', text: s }], s);
    }
    // ** 가 셋이면 앞 둘만 짝
    assert.equal(html('**a** b**'), '<span class="lbl"><strong>a</strong> b**</span>');
  });

  test('④ 코드 안의 ** 는 글자 · 코드가 굵게 경계를 넘으면 굵게가 아니다', () => {
    assert.equal(html('`a**b**c`'), '<span class="lbl"><code class="lbl-code">a**b**c</code></span>');
    assert.equal(html('**a `b** c`'), '<span class="lbl">**a <code class="lbl-code">b** c</code></span>');
  });

  test('⑤ 주입 — 요소는 strong · code 뿐이고 글은 이스케이프', () => {
    assert.equal(html('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
    assert.equal(html('`<img src=x onerror=alert(1)>`'), '<span class="lbl"><code class="lbl-code">&lt;img src=x onerror=alert(1)&gt;</code></span>');
    assert.equal(html('**<b>x</b>**'), '<span class="lbl"><strong>&lt;b&gt;x&lt;/b&gt;</strong></span>');
  });

  test('⑥ labelText = 표시자를 뺀 글(SVG · <title> 자리) · codeClassName 은 리포트 밖 화면용', () => {
    assert.equal(labelText('**`cp hub.db`** 백업은 `조용히` 낡는다'), 'cp hub.db 백업은 조용히 낡는다');
    assert.equal(html('`x`', 'font-mono'), '<span class="lbl"><code class="font-mono">x</code></span>');
  });
});
