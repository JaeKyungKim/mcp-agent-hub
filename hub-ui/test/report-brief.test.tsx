// The "brief" look of a report and the four blocks that came with it: labels of a day line never touch, what the picture leaves out
// is there as text, color is never the only sign, both grounds are readable, and reports in the older looks stay as they were.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { BlockNode, type Block } from '../src/components/reports/blocks';
import { ReportBody, buildStandaloneHtml, type ReportData, type ReportTheme } from '../src/components/reports/ReportView';
import { REPORT_CSS } from '../src/components/reports/reportCss';
import { loadScheme, saveScheme } from '../src/components/reports/reportScheme';
import SchemeButton from '../src/components/reports/SchemeButton';
import { BRIEF_BLOCKS_CSS, BRIEF_THEME_CSS } from '../src/components/reports/briefCss';
import {
  COMPACT_PLOT,
  WIDE_BLOCK,
  WIDE_PLOT,
  hoursOf,
  minutesOf,
  planDay,
  textPx,
  type DayLane,
  type PlannedLane,
  type PointSpot,
} from '../src/components/reports/dayline';
import { setLang } from '../src/i18n';
import { THEMES } from '../../src/reports/schema';

const html = (block: Block): string => renderToStaticMarkup(createElement(BlockNode, { block }));
const plain = (s: string): string => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const clock = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

type Box = [number, number];
/** Where the browser puts a label — the numbers of briefCss.ts */
function labelBox(x: number, label: string, key: boolean, spot: PointSpot, plot: number): Box {
  const w = textPx(label, 13, key);
  const at = (x / 100) * plot;
  if (spot.side === 'rt') return [at + 6, at + 6 + w];
  if (spot.side === 'lf') return [at - 6 - w, at - 6];
  if (spot.align === 's') return [at - 4, at - 4 + w];
  if (spot.align === 'e') return [at + 12 - w, at + 12];
  return [at - w / 2, at + w / 2];
}
const overlap = (a: Box, b: Box): boolean => a[0] < b[1] - 0.01 && a[1] > b[0] + 0.01;

function checkLane(lane: PlannedLane, which: 'wide' | 'compact', plot: number): number {
  const drawn = lane.points.flatMap((p) => {
    const spot = p[which];
    return spot && p.label !== undefined ? [{ p, spot, box: labelBox(p.x, p.label, p.key, spot, plot) }] : [];
  });
  for (const a of drawn) {
    assert.ok(a.box[0] >= -5.1 && a.box[1] <= plot + 13.1, `${which} ${plot}: "${a.p.label}" leaves the plot`);
    for (const b of drawn) if (a !== b && a.spot.side === b.spot.side) assert.ok(!overlap(a.box, b.box), `${which} ${plot}: "${a.p.label}" and "${b.p.label}" touch`);
    if (a.spot.side === 'rt' || a.spot.side === 'lf')
      for (const q of lane.points) if (q !== a.p) assert.ok(!((q.x / 100) * plot > a.box[0] && (q.x / 100) * plot < a.box[1]), `${which} ${plot}: "${a.p.label}" covers a tick`);
  }
  return drawn.length;
}

describe('day line — places', () => {
  test('the hours are whole hours around the events, three at least, and never past midnight', () => {
    const at = (...times: string[]): DayLane[] => [{ name: 'l', points: times.map((t) => ({ at: t, text: 'x' })) }];
    assert.deepEqual(hoursOf(at('09:12', '17:20')), { start: 9, end: 18, step: 1 });
    assert.deepEqual(hoursOf(at('13:10')), { start: 13, end: 16, step: 1 });
    assert.deepEqual(hoursOf(at('23:40')), { start: 21, end: 24, step: 1 });
    assert.deepEqual(hoursOf(at('00:00', '24:00')), { start: 0, end: 24, step: 3 });
    assert.deepEqual(hoursOf([{ name: 'l', spans: [{ from: '08:30', to: '12:00', label: 'x' }] }]), { start: 8, end: 12, step: 1 });
    assert.equal(minutesOf('9:05'), 545);
  });

  test('labels never touch each other, on crowded days and at every width', () => {
    let seed = 7;
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const words = ['#1', '#1204', '문구 정함', '되돌리기로 함', 'staging', '아주 긴 이름의 결정 하나', '끝'];
    const drawn = { wide: 0, compact: 0 };
    for (let day = 0; day < 300; day++) {
      const lanes: DayLane[] = Array.from({ length: 1 + rnd(3) }, (_, i) => ({
        name: `l${i}`,
        kind: rnd(2) ? 'tick' : 'dot',
        points: Array.from({ length: 1 + rnd(24) }, () => ({ at: clock(rnd(1441)), text: 'event', label: words[rnd(words.length)], kind: rnd(4) ? 'plain' : 'key' })),
      }));
      for (const lane of planDay(lanes).lanes) {
        for (const plot of [WIDE_PLOT, 700, 960]) drawn.wide += checkLane(lane, 'wide', plot);
        for (const plot of [COMPACT_PLOT, 256, 480]) drawn.compact += checkLane(lane, 'compact', plot);
      }
    }
    assert.ok(drawn.wide > 3000 && drawn.compact > 500, `too few labels were drawn to say anything: ${JSON.stringify(drawn)}`);
  });

  test('the event that divided the day gets its words first', () => {
    const points = ['10:00', '10:02', '10:04', '10:06', '10:08'].map((at, i) => ({ at, text: `event ${i}`, label: `label ${i}`, ...(i === 4 ? { kind: 'key' } : {}) }));
    const [lane] = planDay([{ name: 'l', points }]).lanes;
    assert.ok(lane.points[4].wide, 'the key event is drawn');
    assert.ok(lane.points.some((p) => !p.wide), 'some of the others are not — the case is real');
    assert.ok(lane.points.filter((p) => !p.key).every((p) => !p.compact), 'a narrow column names only key events');
    assert.ok(lane.points[4].compact);
  });

  test('a key event without a label shows its text when that is short', () => {
    const [lane] = planDay([{ name: 'l', kind: 'tick', points: [{ at: '10:00', text: '문구 정함', kind: 'key' }, { at: '12:00', text: '그 밖의 일' }, { at: '14:00', text: '아주 길어서 그림 위에 다 적을 수 없는 결정 하나의 설명', kind: 'key' }] }]).lanes;
    assert.deepEqual(lane.points.map((p) => p.label), ['문구 정함', undefined, undefined]);
  });

  test('ticks keep their words beside them while they fit, in two rows when not — each picture on its own', () => {
    const one = planDay([{ name: 'l', kind: 'tick', points: [{ at: '09:10', text: 'a' }, { at: '11:40', text: '오류 문구 정함', kind: 'key' }, { at: '14:20', text: 'b' }, { at: '17:50', text: 'c' }] }]).lanes[0];
    assert.equal(one.points[1].wide?.side, 'rt');
    assert.equal(one.tall, false);
    assert.equal(one.compactTall, true, 'the next tick is too near on a phone');
    assert.ok(one.points[1].compact, 'so the words go above it instead of being left out');
  });

  test('spans that overlap get rows of their own, and a short one has its words beside it', () => {
    const [lane] = planDay([{ name: 'l', spans: [{ from: '09:00', to: '12:00', label: '결제 문구' }, { from: '10:30', to: '10:50', label: '긴급 고침 하나' }, { from: '13:00', to: '18:00', label: '환불 화면' }] }]).lanes;
    assert.deepEqual(lane.spanRows.map((r) => r.map((s) => s.span.label)), [['결제 문구', '환불 화면'], ['긴급 고침 하나']]);
    assert.equal(lane.spanRows[0][0].wide, 'in');
    assert.equal(lane.spanRows[1][0].wide, 'rt');
    const both = planDay([{ name: 'l', spans: [{ from: '09:00', to: '12:00', label: 'a' }, { from: '11:00', to: '14:00', label: 'b' }] }]).lanes[0];
    assert.equal(both.spanRows.length, 2, 'two long ones, each with room for its own words');
  });

  test('the two pictures switch at the width the places were made for', () => {
    assert.ok(BRIEF_BLOCKS_CSS.includes(`@container rb (width >= ${WIDE_BLOCK}px)`));
    assert.ok(BRIEF_BLOCKS_CSS.includes(`@container rb (width < ${WIDE_BLOCK}px)`));
    // lane names 104 + gap 8 + the room after the plot 14
    assert.ok(WIDE_BLOCK - 126 >= WIDE_PLOT);
  });
});

describe('the four blocks — what they say', () => {
  test('an event the picture has no room for is still there as text', () => {
    const points = Array.from({ length: 12 }, (_, i) => ({ at: `10:${String(i * 2).padStart(2, '0')}`, text: `지어낸 일 ${i}번`, label: `#${i + 100}` }));
    const out = html({ type: 'dayline', title: '붐비는 시각', lanes: [{ name: '변경', points }] });
    assert.ok((out.match(/<b aria-hidden="true">/g) ?? []).length < 12, 'the case is real: not every label is drawn');
    for (const p of points) assert.ok(out.includes(`<span class="sr">${p.at} · ${p.label} · ${p.text}</span>`), p.label);
  });

  test('asks — who decides, who does it, and when only if it is known', async () => {
    const out = html({ type: 'asks', items: [{ question: '언제 배포할까요?', who: '사용자', when: '이번 주 안' }, { question: '시험용 카드 받기', who: '운영', kind: 'do' }] });
    assert.match(plain(out), /1 언제 배포할까요\? 정하는 쪽 사용자 언제 이번 주 안 2 시험용 카드 받기 맡은 쪽 운영$/);
    await setLang('en');
    try {
      assert.match(plain(html({ type: 'asks', items: [{ question: 'Ship it?', who: 'user', when: 'Friday' }] })), /Decides user When Friday$/);
    } finally {
      await setLang('ko');
    }
  });

  test('track — a step says its state by its mark and in words, not by color', () => {
    const out = html({ type: 'track', title: '셋 중 하나를 마쳤습니다.', steps: [{ name: '설계', kind: 'done' }, { name: '구현', kind: 'now' }, { name: '배포' }] });
    const items = out.match(/<li[\s\S]*?<\/li>/g) ?? [];
    assert.deepEqual(items.map(plain), ['✓ 끝남: 설계', '2 지금: 구현', '3 다음: 배포']);
    assert.deepEqual(items.map((i) => i.includes('aria-current="step"')), [false, true, false]);
  });

  test('tally — every verdict has a pattern of its own, and a zero is named but not drawn', () => {
    const item = (kind: string, count: number) => ({ label: kind, count, kind });
    const out = html({ type: 'tally', title: 't', items: [item('pass', 40), item('partial', 6), item('fail', 3), item('unseen', 3), item('na', 0)] });
    const bar = out.match(/<div class="tally-bar"[\s\S]*?<\/div>/)?.[0] ?? '';
    assert.deepEqual([...bar.matchAll(/class="(k-\w+)" style="flex-grow:(\d+)"/g)].map((m) => [m[1], m[2]]), [['k-pass', '40'], ['k-partial', '6'], ['k-fail', '3'], ['k-unseen', '3']]);
    assert.match(plain(out), /pass 40 partial 6 fail 3 unseen 3 na 0$/);
    const looks = ['pass', 'partial', 'fail', 'unseen', 'na'].map((k) => {
      const rule = BRIEF_BLOCKS_CSS.match(new RegExp(`\\.report-root \\.k-${k}\\s*\\{([^}]*)\\}`))?.[1];
      assert.ok(rule, k);
      return rule.replace(/var\(--[\w-]+\)/g, 'COLOR').replace(/\s+/g, ' ').trim();
    });
    assert.equal(new Set(looks).size, looks.length, `without color two verdicts look the same: ${looks.join(' | ')}`);
  });

  test('tally — the words stand under their part of the bar only when each fits there', () => {
    const under = (...counts: number[]): boolean => html({ type: 'tally', title: 't', items: counts.map((count) => ({ label: '통과', count, kind: 'pass' })) }).includes('class="tally under"');
    assert.equal(under(2, 1, 2), true);
    assert.equal(under(90, 2), false);
    assert.equal(under(3, 0), false);
  });
});

describe('the look', () => {
  const report = (theme?: ReportTheme, blocks: Block[] = []): ReportData => ({ id: 1, workspaceId: 'w', agentId: null, template: 't', name: 'n', createdAt: null, title: 't', meta: theme ? { theme } : null, blocks });
  const rootOf = (props: Parameters<typeof ReportBody>[0]): string => renderToStaticMarkup(createElement(ReportBody, props)).match(/^<div class="([^"]*)"/)?.[1] ?? '';

  test('a brief report opens dark and can be shown light — the older looks take no notice', () => {
    assert.equal(rootOf({ report: report('brief') }), 'report-root brief brief-dark');
    assert.equal(rootOf({ report: report('brief'), scheme: 'light' }), 'report-root brief brief-light');
    for (const scheme of ['dark', 'light'] as const) {
      assert.equal(rootOf({ report: report(), scheme }), 'report-root');
      assert.equal(rootOf({ report: report('dark'), scheme }), 'report-root');
      assert.equal(rootOf({ report: report('paper'), scheme }), 'report-root paper');
    }
  });

  test('the button to turn it light is there only for the look that has both grounds', () => {
    const button = (theme: ReportTheme | undefined, scheme: 'dark' | 'light'): string =>
      renderToStaticMarkup(createElement(SchemeButton, { theme, scheme, onChange: () => {} }));
    for (const theme of [undefined, 'dark', 'paper'] as const) assert.equal(button(theme, 'dark') + button(theme, 'light'), '', String(theme));
    assert.match(button('brief', 'dark'), />밝게 보기</);
    assert.match(button('brief', 'light'), />어둡게 보기</);
  });

  test('the choice is remembered — dark until there is one, and without storage', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    assert.equal(loadScheme(store), 'dark');
    saveScheme('light', store);
    assert.equal(loadScheme(store), 'light');
    saveScheme('dark', store);
    assert.equal(loadScheme(store), 'dark');
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    assert.doesNotThrow(() => saveScheme('light', blocked));
    assert.equal(loadScheme(blocked), 'dark');
    assert.equal(loadScheme(null), 'dark');
  });

  test('a downloaded file has the ground of its look behind the report', () => {
    const grounds = THEMES.map((theme) => buildStandaloneHtml('t', '<div></div>', theme).match(/min-height:100%;([^}]*)\}/)?.[1]);
    assert.ok(grounds.every((g) => g?.includes('background:')), String(grounds));
    assert.equal(new Set(grounds).size, THEMES.length, String(grounds));
  });

  test('a downloaded file is dark or light as the computer that opens it, whatever the dashboard showed', () => {
    const file = (theme: ReportTheme, scheme: 'dark' | 'light', navFolded = false): string => {
      const root = renderToStaticMarkup(createElement(ReportBody, { report: report(theme), scheme, navFolded }));
      return buildStandaloneHtml('t', root, theme);
    };
    const dark = file('brief', 'dark');
    assert.match(dark, /<div class="report-root brief">/);
    assert.equal(file('brief', 'light'), dark);
    assert.match(file('brief', 'light', true), /<div class="report-root brief nav-folded">/);
    assert.match(dark, /html,body\{[^}]*color-scheme:light dark;background:light-dark\(/);
    for (const theme of ['dark', 'paper'] as const) assert.doesNotMatch(file(theme, 'light').match(/html,body\{[^}]*\}/)?.[0] ?? '', /light-dark|color-scheme/);
  });

  test('the conclusion is large only when the subtitle opens with it', () => {
    const hero = (subtitle?: string): string => html({ type: 'hero', title: '일일 보고', ...(subtitle ? { subtitle } : {}) });
    assert.match(hero('**모두 넣었습니다.** 내일 시험합니다.'), /^<div class="hero has-lead">.*<p class="hero-sub"><strong>모두 넣었습니다\.<\/strong> 내일/);
    for (const s of ['내일 **시험**합니다.', '** 짝이 아닌 별', undefined]) assert.match(hero(s), /^<div class="hero">/, String(s));
  });

  /** Every selector of a stylesheet, with its rule body */
  const rules = (css: string): { selector: string; body: string }[] =>
    [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) =>
      m[1].split(/,(?![^(]*\))/).map((selector) => ({ selector: selector.trim(), body: m[2] })),
    );
  const classesOf = (selector: string): string[] => [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);

  test('nothing of it reaches a report in an older look', () => {
    const before = REPORT_CSS.slice(0, REPORT_CSS.indexOf(BRIEF_BLOCKS_CSS));
    const old = new Set(rules(before).flatMap((r) => classesOf(r.selector)));
    old.delete('report-root');
    assert.ok(old.size > 60, 'the older rules were not read');
    const theme = rules(BRIEF_THEME_CSS);
    assert.ok(theme.length > 150);
    assert.deepEqual(theme.filter((r) => !r.selector.startsWith('.report-root.brief')).map((r) => r.selector), []);
    for (const { selector, body } of rules(BRIEF_BLOCKS_CSS)) {
      assert.ok(selector.startsWith('.report-root'), selector);
      if (selector === '.report-root' || selector === '.report-root.paper')
        assert.ok(body.split(';').every((d) => !d.trim() || d.trim().startsWith('--')), `${selector} sets more than variables`);
      else assert.deepEqual(classesOf(selector).filter((c) => old.has(c)), [], `${selector} restyles an older block`);
    }
  });

  test('text is readable on both grounds (contrast 4.5 or more)', () => {
    const colors = new Map([...BRIEF_THEME_CSS.matchAll(/--([\w-]+):\s*light-dark\((#\w{6}), (#\w{6})\)/g)].map((m) => [m[1], [m[2], m[3]] as const]));
    const light = (hex: string): number => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a: string, b: string): number => {
      const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const pairs: [text: string, ground: string][] = [
      ...['white', 'text', 'text2', 'muted', 'accent', 'good', 'warn', 'danger', 'purple'].map((c): [string, string] => [c, 'bg']),
      ...['good', 'warn', 'danger', 'accent'].map((c): [string, string] => [c, `${c}-soft`]),
      ...['good', 'warn', 'danger', 'accent', 'surface2'].flatMap((g): [string, string][] => ['text', 'text2'].map((c) => [c, g === 'surface2' ? g : `${g}-soft`])),
      // the number in a step's circle, the mark in a notice
      ['bg', 'good'],
      ['bg', 'warn'],
      ['bg', 'muted'],
    ];
    const low: string[] = [];
    for (const [text, ground] of pairs)
      for (const i of [0, 1] as const) {
        const [a, b] = [colors.get(text)?.[i], colors.get(ground)?.[i]];
        assert.ok(a && b, `${text} on ${ground} is not in the theme`);
        if (ratio(a, b) < 4.5) low.push(`${text} on ${ground} (${i ? 'dark' : 'light'}) ${ratio(a, b).toFixed(2)}`);
      }
    assert.deepEqual(low, []);
  });

  test('a picture is never wider than its column, whatever width it asks for', () => {
    const picture = (maxWidth?: number): string =>
      renderToStaticMarkup(createElement(ReportBody, { report: { ...report('brief'), blocks: [{ type: 'image', ref: 'a', alt: 'A', maxWidth }] }, images: new Map([['a', 'data:image/png;base64,AA==']]) }));
    assert.match(picture(720), /style="max-width:min\(100%, 720px\)"/);
    assert.doesNotMatch(picture(), /style=/);
    assert.match(REPORT_CSS, /\.report-root \.report-image-img \{[^}]*max-width: 100%/);
  });

  test('a commit number is not broken into two lines in a narrow column, a long path may be', () => {
    const cell = html({ type: 'table', columns: ['a', 'b'], rows: [['`394dec4`', '`hub-ui/src/components/reports/blocks.tsx`'], [{ code: 'fd4a479' }, 'x']] });
    for (const commit of ['394dec4', 'fd4a479']) assert.ok(cell.includes(`<code data-short="">${commit}</code>`), commit);
    assert.match(cell, /<code>hub-ui\/src/);
    assert.match(rules(BRIEF_THEME_CSS).find((r) => r.selector === '.report-root.brief code[data-short]')?.body ?? '', /white-space: nowrap/);
    // The number of a section stays whole in the side menu when its title takes two lines ("06" had become "0" over "6")
    assert.match(rules(BRIEF_THEME_CSS).find((r) => r.selector === '.report-root.brief nav a .nav-num')?.body ?? '', /flex: none/);
  });

  test('on paper a heading stays with what follows, a block is kept whole, and folded details are printed', () => {
    const print = rules(BRIEF_THEME_CSS.slice(BRIEF_THEME_CSS.lastIndexOf('@media print {') + '@media print {'.length));
    const having = (declaration: RegExp): string => print.filter((r) => declaration.test(r.body)).map((r) => r.selector).join(' ');
    for (const c of ['section-header', 'section-desc', 'sub-title']) assert.ok(classesOf(having(/break-after: avoid/)).includes(c), c);
    for (const c of ['card', 'report-image', 'chart-block', 'spotlight', 'conclusion']) assert.ok(classesOf(having(/break-inside: avoid/)).includes(c), c);
    assert.match(having(/content-visibility: visible/), /details\.disclosure::details-content/);
    assert.match(having(/color-scheme: light/), /brief-dark/);
  });

  test('on a phone a table row names its columns, and a chart carries its tones for the light ground', () => {
    const table = html({ type: 'table', columns: ['한 일', '**결과**'], rows: [['문구', '넣음', '남는 칸']] });
    assert.match(table, /<td data-col="한 일">.*<td data-col="결과">.*<td>/);
    assert.ok(BRIEF_THEME_CSS.includes('content: attr(data-col)'));
    const chart = html({ type: 'chart', kind: 'bar', series: [{ name: 'a', data: [1], tone: 'red' }, { name: 'b', data: [2] }] });
    assert.match(chart, /class="chart-bar"[^>]*fill="#ff6b8a"[^>]*data-tone="red"/);
    for (const tone of ['teal', 'green', 'yellow', 'red', 'purple', 'muted']) assert.ok(BRIEF_THEME_CSS.includes(`[data-tone=${tone}]`), tone);
  });
});
