// 리포트 블록 렌더 스모크 — **모든 종류가 실제 내용을 그리는가.**
//
// 왜 이 테스트인가: FE 렌더러는 블록을 **검증하지 않고 신뢰한다.** 모양이 틀린 블록이 와도
// 예외를 던지지 않고 조용히 빈 껍데기를 그린다(이 파일을 만들 때 items 를 string[] 로 잘못 넣었더니
// 예외 없이 `<li></li><li></li>` 가 나왔다 — 실제 계약은 `{text, subItems?}[]` 였다).
// 그래서 "예외가 안 났다"로는 아무것도 보장되지 않는다. **내용이 실제로 나왔는가**를 본다.
//
// 픽스처를 새로 짓지 않는다 — 백엔드 카탈로그의 `samples`(= list_report_templates 가 에이전트에게
// 주는 예제)를 그대로 쓴다. 그 예제가 스키마를 통과한다는 것은 루트 스위트가 이미 단언하고 있고
// (test/report-block-parity.test.ts §2), 모든 종류를 덮는지는 아래 §0b 가 본다. 즉 **에이전트가 보고 따라
// 쓰는 바로 그 값**으로 화면을 그려 본다 — 픽스처가 낡으면 양쪽이 같이 빨개진다.
//
// ⚠️ react/react-dom 은 hub-ui/node_modules 에만 있어 이 스위트는 hub-ui 에서 돈다.
// ⚠️ JSX 변환 때문에 `--tsconfig tsconfig.app.json` 이 필수다(없으면 esbuild 가 classic 변환을 써서
//    `React is not defined` 로 전부 죽는다). package.json 의 test 스크립트가 그 플래그를 건다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { BlockNode, ImageDataContext, MermaidFallback, type Block } from '../src/components/reports/blocks';
import { REPORT_CSS } from '../src/components/reports/reportCss';
import { REPORT_CATALOG } from '../../src/reports/catalog';
import { ReportBody, type ReportData } from '../src/components/reports/ReportView';

const SAMPLES = REPORT_CATALOG.samples as ReadonlyArray<Block>;

/** 이미지 블록은 ref→data:URI 해석기를 컨텍스트로 받는다. 없으면 자리표시자만 그린다. */
const FAKE_IMAGE = 'data:image/png;base64,iVBORw0KGgo=';

function renderBlock(block: Block): string {
  return renderToStaticMarkup(
    createElement(ImageDataContext.Provider, { value: () => FAKE_IMAGE }, createElement(BlockNode, { block })),
  );
}

/**
 * 픽스처 안의 **사람이 읽을 문자열**만 재귀로 긁는다. 짧은 것(톤·enum·라벨)은 뺀다 —
 * 'bar' 'good' 같은 값은 클래스명에 우연히 섞여 들어가 단언을 무력화한다.
 */
function textLeaves(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (v.length >= 6 && !/^https?:/.test(v)) out.push(v);
  } else if (Array.isArray(v)) {
    for (const x of v) textLeaves(x, out);
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === 'type') continue; // 판별자는 내용이 아니다
      textLeaves(x, out);
    }
  }
  return out;
}

/**
 * 마크다운·태그·이스케이프를 지나도 남는 조각으로 비교한다.
 *
 * ⚠️ **태그를 반드시 지워야 한다.** 처음엔 마크다운 기호만 지웠다가 bullets·callout 이 빨개졌는데,
 * 코드가 아니라 이 함수가 틀린 것이었다: `**굵게**` 는 `<strong>굵게</strong>` 로 렌더되므로
 * 출력에서 태그를 안 지우면 원문이 태그로 쪼개져 절대 매칭되지 않는다.
 */
function normalize(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')                       // 태그 제거 — 마크다운이 만든 <strong>/<code> 포함
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'")
    .replace(/[*`_[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 텍스트가 출력에 안 나오는 것이 **정상인** 블록. 비워 두면 가짜 초록이 되므로 사유를 적는다.
 *
 * ⚠️ 예외는 "무시"가 아니다 — mermaid 도 §1(엘리먼트가 나온다)과 아래 §2b(컨테이너가 있다)로
 * 계속 감시한다. 항구적으로 봐주는 항목을 하나 만들면 게이트 전체가 그만큼 약해진다.
 */
const TEXT_NOT_IN_SSR: Record<string, string> = {
  // 다이어그램은 브라우저에서 mermaid 가 **비동기로** 그린다. SSR 시점엔 빈 컨테이너뿐이고,
  // 이건 설계상 그렇다(src/reports/schema.ts 의 chart 주석도 "unlike mermaid" 로 명시).
  mermaid: '브라우저 비동기 렌더 — SSR 시점엔 빈 컨테이너가 정상',
};

describe('§0 스위트 자체가 도는가 (조용히 0개 실행되는 것을 금지)', () => {
  test('test/ 의 모든 테스트 파일이 package.json 의 test 스크립트에 등록돼 있다', () => {
    // ⚠️ 이 스위트는 글롭이 아니라 **파일을 명시 나열**한다. 실측 결과:
    //      글롭이 아무것도 못 맞추면 → 0개 실행 · **exit 0**  (조용한 초록)
    //      명시한 파일이 없으면      → "Could not find ..." · **exit 1** (큰 실패)
    //    그래서 이름이 바뀌거나 파일이 사라지면 즉시 터진다. 대신 반대편 구멍이 생긴다 —
    //    새 테스트 파일을 만들고 스크립트에 안 넣으면 **영원히 안 돈다**. 이 테스트가 그것을 막는다.
    const dir = new URL('.', import.meta.url);
    const files = readdirSync(dir).filter((f) => /\.test\.tsx?$/.test(f)).sort();
    assert.ok(files.length > 0, 'test/ 에서 테스트 파일을 하나도 못 찾았다 — 이 가드 자체가 무력하다');

    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    const script = pkg.scripts?.['test'] ?? '';
    assert.ok(script.length > 0, 'package.json 에 test 스크립트가 없다');

    const unregistered = files.filter((f) => !script.includes(f));
    assert.deepEqual(unregistered, [],
      `test 스크립트에 없는 테스트 파일: ${unregistered.join(', ')} — 만들어 놓고 한 번도 안 돌고 있다. ` +
      'hub-ui/package.json 의 "test" 뒤에 파일명을 추가할 것.');
  });
});

describe('§0b 픽스처가 실재한다 (빈손으로 초록이 되는 것을 금지)', () => {
  test('카탈로그 samples 가 블록을 종류마다 덮는다', () => {
    const declared = new Set((REPORT_CATALOG.blocks as ReadonlyArray<{ type: string }>).map((b) => b.type));
    // Set<string> 으로 못박는다 — 추론에 맡기면 Set<Block['type']> 이라 string 으로 has() 를 못 부른다.
    const sampled = new Set<string>(SAMPLES.map((b) => b.type));
    assert.ok(declared.size >= 15, `선언된 블록이 ${declared.size}종뿐 — 카탈로그를 못 읽었다`);
    const missing = [...declared].filter((t) => !sampled.has(t)).sort();
    assert.deepEqual(missing, [], `샘플이 없는 블록: ${missing.join(', ')} — 그 블록은 렌더가 무검증이다`);
  });
});

describe('§1 모든 종류가 렌더된다 (예외 없음 + 빈 껍데기 아님)', () => {
  for (const block of SAMPLES) {
    test(`${block.type} — 예외 없이 그려진다`, () => {
      const html = renderBlock(block);
      assert.ok(html.length > 0, '빈 문자열이 나왔다');
      assert.ok(/<[a-z]/.test(html), `엘리먼트가 하나도 없다: ${html.slice(0, 120)}`);
    });
  }
});

describe('§2 ⭐ 내용이 실제로 화면에 나온다 (빈 껍데기를 잡는 축)', () => {
  for (const block of SAMPLES) {
    const excused = TEXT_NOT_IN_SSR[block.type];
    if (excused) {
      // 예외 블록도 놓지 않는다: 컨테이너가 사라지면 여기서 잡힌다.
      test(`${block.type} — 텍스트는 SSR 에 없지만 컨테이너는 그려진다 (${excused})`, () => {
        const html = renderBlock(block);
        assert.match(html, /<div[^>]*class="[^"]*"/, `컨테이너조차 없다: ${html.slice(0, 200)}`);
      });
      continue;
    }
    test(`${block.type} — 픽스처의 텍스트가 출력에 있다`, () => {
      const leaves = textLeaves(block);
      if (leaves.length === 0) return; // 긴 텍스트가 없는 블록은 이 축의 대상이 아니다
      const html = normalize(renderBlock(block));
      const found = leaves.filter((s) => html.includes(normalize(s)));
      assert.ok(
        found.length > 0,
        `픽스처 텍스트가 하나도 출력에 없다 — 예외 없이 빈 껍데기를 그렸다는 뜻이다.\n` +
          `  찾던 것(${leaves.length}개 중 앞 3): ${leaves.slice(0, 3).map((s) => JSON.stringify(s.slice(0, 40))).join(', ')}\n` +
          `  실제 출력: ${html.slice(0, 300)}`,
      );
    });
  }
});

describe('§3 SSR 계약 — 브라우저 전용 API 없이 그려진다', () => {
  test('전 블록 렌더 중 window/document 접근이 없다 (ReportBody 주석이 선언한 계약)', () => {
    // node 환경엔 window/document 자체가 없으므로, 접근하면 ReferenceError 로 위 테스트들이 죽는다.
    // 이 테스트는 그 전제를 명시적으로 못 박는다 — 누가 블록에 useLayoutEffect+window 를 넣으면
    // 여기가 먼저 빨개진다.
    assert.equal(typeof globalThis.window, 'undefined', 'window 가 있다 — 이 스위트는 SSR 환경이 아니다');
    assert.equal(typeof globalThis.document, 'undefined', 'document 가 있다 — 이 스위트는 SSR 환경이 아니다');
    for (const block of SAMPLES) renderBlock(block);
  });
});

describe('§4 좁은 칸의 한글 — 글자 사이에서 끊지 않는다', () => {
  // 2026-10-15·16 시범 리포트: 기본 줄바꿈이면 좁은 표 칸에서 "바이너/리" · "실/증" 처럼 단어 중간이
  // 끊기고 배지 "해당 낮음" 이 글자마다 줄을 바꿨다. 브라우저 배치는 이 스위트(SSR)로 못 재므로
  // 그 규칙이 CSS 에 남아 있는지를 본다 — 지우면 여기가 먼저 빨개진다.
  const ruleOf = (selector: string): string => {
    const i = REPORT_CSS.indexOf(selector);
    assert.ok(i >= 0, `CSS 에 ${selector} 가 없다`);
    return REPORT_CSS.slice(i, REPORT_CSS.indexOf('}', i));
  };
  test('표 칸(th·td)은 어절 단위로만 줄을 바꾼다', () => {
    const r = ruleOf('.report-root .data-table thead th,\n.report-root .data-table tbody td {');
    assert.match(r, /word-break:\s*keep-all/);
    // anywhere 는 칸의 최소 폭 계산을 바꿔 칸이 다시 좁아진다 — break-word 여야 한다
    assert.match(r, /overflow-wrap:\s*break-word/);
  });
  test('표 칸 배지와 단계 배지는 줄을 바꾸지 않는다', () => {
    assert.match(ruleOf('.report-root .card-badge {'), /white-space:\s*nowrap/);
    assert.match(ruleOf('.report-root .rail-badge {'), /white-space:\s*nowrap/);
  });
});

describe('§5 ⭐ 글 칸은 어디서든 백틱 · ** 를 글자 그대로 남기지 않는다 (B14)', () => {
  // 2026-10-20: 라벨 칸(절 제목 · subTitle · 표 머리 · 카드 제목 …)은 평문으로 그려 와서 라이브 최신본 478 중 48 리포트
  // 137곳에 백틱 · ** 가 글자 그대로 보였다 → 라벨은 <Label>(코드 · 굵게만) · 차트 SVG 는 labelText(표시자만 뺀 글).
  // 새 블록 · 새 칸을 평문으로 그리면 여기서 빨개지게 — 샘플의 **모든 글 칸**에 표시자를 넣어 그려 본다.
  // 빼는 칸(이유): 판별자 · 열거값 · 식별자(type · kind · tone · lang · axis · align · id · ref) · 이모지(icon) ·
  // 글자 그대로가 계약인 칸(code 블록 · mermaid 의 content · 표 칸의 code) · 속성으로만 가는 글(image alt) ·
  // 절 번호 num(01 · 02 — 라이브에 마크업 0).
  const SKIP = new Set(['type', 'kind', 'tone', 'lang', 'axis', 'align', 'id', 'ref', 'icon', 'content', 'code', 'alt', 'num']);
  const MARK = ' `Zq9` **Wq8**';
  let injected = 0;
  const inject = (v: unknown, key = ''): unknown => {
    if (typeof v === 'string') {
      if (SKIP.has(key)) return v;
      injected++;
      return v + MARK;
    }
    if (Array.isArray(v)) return v.map((x) => inject(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inject(x, k)]));
    return v;
  };
  for (const block of SAMPLES) {
    test(`${block.type} — 모든 글 칸이 표시자를 먹는다`, () => {
      injected = 0;
      const html = renderBlock(inject(block) as Block);
      assert.ok(injected > 0, '표시자를 하나도 못 넣었다 — 이 축이 비었다');
      assert.ok(!html.includes('`Zq9`'), `백틱이 글자 그대로 남은 칸이 있다: …${html.slice(Math.max(0, html.indexOf('`Zq9`') - 120), html.indexOf('`Zq9`') + 10)}`);
      assert.ok(!html.includes('**Wq8**'), `** 가 글자 그대로 남은 칸이 있다: …${html.slice(Math.max(0, html.indexOf('**Wq8**') - 120), html.indexOf('**Wq8**') + 10)}`);
      // 표시자를 먹으면서 글까지 지우면 안 된다 — 넣은 칸 수만큼은 나온다(aria-label 처럼 두 번 나오는 칸이 있어 이상)
      const seen = (html.match(/Zq9/g) ?? []).length;
      assert.ok(seen >= injected, `넣은 칸 ${injected} · 나온 글 ${seen} — 사라진 칸이 있다`);
    });
  }
});

describe('§6 리포트 머리 · 목차도 라벨로 (B14)', () => {
  // 사이드바 제목(h2) · 목차(nav a — flex 상자라 조각이 따로 놓이면 사이가 벌어진다 → span.lbl 하나) · plain 머리(h1)
  const report: ReportData = {
    id: 1, workspaceId: 'w', agentId: null, template: 't', name: 'n', createdAt: null,
    title: '**B14** 라벨 `Label`',
    meta: { tag: '태그' },
    blocks: [{ type: 'section', num: '01', title: '`cp hub.db` 백업 금지', blocks: [] }],
  };
  test('사이드바 제목 · 목차가 코드 · 굵게를 그린다', () => {
    const html = renderToStaticMarkup(createElement(ReportBody, { report }));
    assert.match(html, /<h2><span class="lbl"><strong>B14<\/strong> 라벨 <code class="lbl-code">Label<\/code><\/span><\/h2>/);
    assert.match(html, /<nav>.*<span class="nav-num">01<\/span><span class="lbl"><code class="lbl-code">cp hub.db<\/code> 백업 금지<\/span><\/a>/s);
    assert.ok(!/[`]|\*\*/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')), '표시자가 글자 그대로 남았다');
  });
  test('라벨의 코드 조각은 그 칸 크기를 따르고 subTitle 의 대문자 변환을 받지 않는다(CSS)', () => {
    const i = REPORT_CSS.indexOf('.report-root .lbl code {');
    assert.ok(i >= 0, 'CSS 에 .report-root .lbl code 가 없다 — subTitle 안의 코드가 대문자 · 고정 11.5px 가 된다');
    const r = REPORT_CSS.slice(i, REPORT_CSS.indexOf('}', i));
    assert.match(r, /text-transform:\s*none/);
    assert.match(r, /font-size:\s*[\d.]+em/);
  });
  test('plain 머리(h1)도 같다', () => {
    const html = renderToStaticMarkup(createElement(ReportBody, { report: { ...report, meta: { tag: '태그', layout: 'plain' } } }));
    assert.match(html, /<h1 class="plain-title"><span class="lbl"><strong>B14<\/strong> 라벨 <code class="lbl-code">Label<\/code><\/span><\/h1>/);
  });
});

// 11-14 리포트 #2211 묶음 I 아홉째 — 옛 Mermaid 는 조각을 못 불러와도(대시보드 새 판) 그림 글 오류와 똑같이 원문으로 내려앉았다(리포트 #2403 의 두 블록).
// 판정(조각 실패 ↔ 그 밖)은 frame/newBuild.ts isChunkLoadError — 시험 frame-options.test.ts ⑥ · 여기는 두 갈래의 그림.
describe('§7 ⭐ Mermaid 를 못 그렸을 때 — 불러오기 실패(새 판) ↔ 그림 글 오류', () => {
  const SOURCE = 'graph TD\n  A["<b>시작</b>"] --> B{결정}';
  test('불러오기 실패 = 안내 + [새로 고침] · 원문은 접어 둔다(글자 그대로)', () => {
    const html = renderToStaticMarkup(createElement(MermaidFallback, { kind: 'load', source: SOURCE, onReload: () => {} }));
    assert.match(html, /^<div class="info-box" role="status" data-mermaid-fail="load">/);
    assert.ok(html.includes('대시보드 새 판이 나와 그림을 불러오지 못했습니다 — 새로 고침하면 보입니다.'), html);
    assert.match(html, /<button type="button" class="reload-btn">새로 고침<\/button>/);
    assert.match(html, /<details class="mermaid-source"><summary>그림 글 보기<\/summary><pre class="code-block"><code>/);
    assert.ok(html.includes('A[&quot;&lt;b&gt;시작&lt;/b&gt;&quot;] --&gt; B{결정}'), '원문은 글자 그대로(마크업으로 안 살아난다)');
    assert.ok(!html.includes('그림 글 오류'), '그림 글이 틀린 것이 아니다');
  });
  test('그림 글 오류 = 원문 그대로 + "그림 글 오류" 표시(옛 화면처럼 펼친 채 · 단추 없음)', () => {
    const html = renderToStaticMarkup(createElement(MermaidFallback, { kind: 'parse', source: SOURCE }));
    assert.match(html, /^<div class="code-wrap" data-mermaid-fail="parse"><span class="code-lang">그림 글 오류<\/span><pre class="code-block"><code>/);
    assert.ok(html.includes('--&gt; B{결정}'));
    assert.ok(!html.includes('<details') && !html.includes('<button'), '접지도 · 새로 고침을 권하지도 않는다');
    assert.ok(!html.includes('새 판'));
  });
  test('CSS — 안내 줄 · 단추 · 접은 원문(리포트 테마 변수만)', () => {
    for (const sel of ['.report-root .mermaid-reload {', '.report-root .reload-btn {', '.report-root .mermaid-source summary {'])
      assert.ok(REPORT_CSS.includes(sel), `CSS 에 ${sel} 가 없다`);
  });
});
