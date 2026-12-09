// 리포트 code 블록 구문 강조(2026-10-29 · 소유자 "진행 (lowlight 승인)") — 규칙 = src/components/reports/codeHighlight.ts 머리.
//   ① 무엇을 강조하나 — 아는 언어 · 크기 상한 안만 · 표의 문법이 강조기에 다 실려 있다
//   ② 강조 결과 — 색 조각(hljs-*)이 생기고 **글자는 원문 그대로**(이으면 같다) · 모든 문법이 던지지 않는다
//   ③ 안전 — code 블록의 글이 태그로 살아나지 않는다(React 노드 · span + 허용 class 만)
//   ④ 싣기 전(서버 렌더 = effect 없음) · 모르는 언어 · 큰 블록 = 예전 마크업 그대로(바이트까지)
//   ⑤ 강조기는 import() 로만 — 처음 화면 묶음에 lowlight · highlight.js 가 안 실린다(소스 게이트)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { BlockNode } from '../src/components/reports/blocks';
import { HIGHLIGHT_LANGS, HIGHLIGHT_MAX_CHARS, highlightLang } from '../src/components/reports/codeHighlight';
import { LOADED_LANGS, highlightToReact } from '../src/components/reports/highlighter';

const unescape = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
const render = (lang: string, code: string) => {
  const nodes = highlightToReact(lang, code);
  assert.ok(nodes, `${lang} 강조 결과가 없다`);
  return renderToStaticMarkup(createElement('code', null, nodes));
};

describe('① 무엇을 강조하나', () => {
  test('아는 언어(대소문자 · 앞뒤 칸 무시) · 모르는 언어 · text · 없음 · 크기 상한', () => {
    assert.equal(highlightLang('bash', 'echo'), 'bash');
    assert.equal(highlightLang(' TS ', 'let a'), 'typescript');
    assert.equal(highlightLang('jsonc', '{}'), 'json');
    assert.equal(highlightLang('text', 'x'), null);
    assert.equal(highlightLang('brainfuck', '+'), null);
    assert.equal(highlightLang(undefined, 'x'), null);
    assert.equal(highlightLang('', 'x'), null);
    assert.equal(highlightLang('bash', 'x'.repeat(HIGHLIGHT_MAX_CHARS)), 'bash');
    assert.equal(highlightLang('bash', 'x'.repeat(HIGHLIGHT_MAX_CHARS + 1)), null);
  });

  test('⭐ 표의 문법은 강조기에 다 실려 있다(표만 늘리고 문법을 안 실으면 조용히 강조가 안 된다)', () => {
    const missing = [...new Set(Object.values(HIGHLIGHT_LANGS))].filter((l) => !LOADED_LANGS.includes(l));
    assert.deepEqual(missing, []);
  });
});

describe('② 강조 결과', () => {
  test('⭐ bash — 색 조각이 생기고 글자는 원문 그대로', () => {
    const code = 'echo "hi" $HOME # note\nnpm run check';
    const html = render('bash', code);
    assert.match(html, /<span class="hljs-built_in">echo<\/span>/);
    assert.match(html, /class="hljs-string"/);
    assert.match(html, /class="hljs-comment"># note<\/span>/);
    assert.equal(unescape(html), code);
  });

  test('표의 모든 문법 — 던지지 않고 글자를 지킨다', () => {
    const code = 'fn main() { let x = "a<b>&\'c"; } // 끝\n-- 한글 · 이모지 🙂\n';
    for (const lang of new Set(Object.values(HIGHLIGHT_LANGS))) {
      assert.equal(unescape(render(lang, code)), code, lang);
    }
  });

  test('모르는 문법 이름은 null(부르는 쪽은 예전 그대로)', () => {
    assert.equal(highlightToReact('brainfuck', '+'), null);
  });
});

describe('③ 안전 — 글이 태그로 살아나지 않는다', () => {
  test('⭐ xml 문법으로 태그 모양 글을 강조해도 실제 태그 · 속성은 하나도 안 생긴다', () => {
    const code = '</code></pre><script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">x</a>';
    const html = render('xml', code);
    assert.doesNotMatch(html, /<script|<img|<a |onerror=|href=/);
    assert.match(html, /&lt;<span class="hljs-name">script<\/span>&gt;/); // 태그 모양은 색 조각 안의 글자로만
    // 나온 태그는 code 와 span 뿐 · span 의 속성은 class 뿐
    for (const m of html.matchAll(/<(\/?)([a-z]+)([^>]*)>/g)) {
      assert.ok(m[2] === 'code' || m[2] === 'span', `태그 ${m[2]}`);
      assert.ok(m[3] === '' || /^ class="[A-Za-z0-9_ -]+"$/.test(m[3]), `속성 ${m[3]}`);
    }
    assert.equal(unescape(html), code);
  });
});

describe('④ 예전 마크업 그대로', () => {
  const blockHtml = (lang: string | undefined, content: string) =>
    renderToStaticMarkup(createElement(BlockNode, { block: { type: 'code', lang, content } }));

  test('⭐ 서버 렌더(effect 없음 = 강조기를 싣기 전)는 언어가 있어도 예전 바이트 그대로', () => {
    assert.equal(
      blockHtml('bash', 'echo "hi" <b>'),
      '<div class="sub-section"><div class="code-wrap"><span class="code-lang">bash</span><pre class="code-block"><code>echo &quot;hi&quot; &lt;b&gt;</code></pre></div></div>',
    );
    assert.equal(
      blockHtml(undefined, 'plain'),
      '<div class="sub-section"><div class="code-wrap"><pre class="code-block"><code>plain</code></pre></div></div>',
    );
  });
});

describe('⑤ 강조기는 import() 로만', () => {
  test('⭐ src 에서 lowlight · highlight.js 를 싣는 곳은 highlighter.ts 하나 · 그것도 blocks.tsx 가 import() 로만', () => {
    const SRC = fileURLToPath(new URL('../src', import.meta.url));
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(n)) files.push(p);
      }
    };
    walk(SRC);
    const importers = files.filter((p) => /from '(lowlight|highlight\.js[^']*)'/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(
      importers.map((p) => p.slice(SRC.length + 1).replace(/\\/g, '/')),
      ['components/reports/highlighter.ts'],
    );
    const staticHl = files.filter((p) => /from '\.\/highlighter'|from '\.\.?\/.*highlighter'/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(staticHl, [], 'highlighter 를 정적으로 싣으면 처음 화면 묶음에 들어간다');
    assert.match(readFileSync(join(SRC, 'components', 'reports', 'blocks.tsx'), 'utf8'), /import\('\.\/highlighter'\)/);
  });
});
