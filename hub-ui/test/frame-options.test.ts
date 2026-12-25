// 화면 틀의 결정 ① ② · 색 토큰 · 배선(../src/frame/frameOptions.ts · ../src/index.css · 소유자 결정 11-14 · docs/claude/frame.md)
// — 돌연변이 = npm run mutate -- dashboard-frame
// 지키는 것: ① 배너 노출 셋(그날 처음 · 늘 · 접기) · Flow 탭만 · 그날 처음 = 시계 · 저장소를 넣어 그날 처음 / 같은 날 다시 / 다음 날 · 자정 ·
//   Flow 에 있는 동안은 그대로 · 떠나면 방문 끝 · 그렸을 때만 그날을 적는다 · 저장소가 막혀도 던지지 않고 보인다
//   ② 결정 = 그날 처음 · AA(상수 한 줄 · 주소 값으로 안 바뀐다) · <html data-contrast> ③ 대비 4곳 — 토큰 한 곳 · 제안 값 = AA(글 4.5 · 윤곽 3)이고
//   기획의 "수정 후" 수 · 원본 값 = 기획 실측(1.96 · 3.27 · 3.07 · 4.31) · 원본이 덮는 것은 그 넷(+ 꺼진 줄 흐림)뿐 ④ 화면에 색 값을 박지 않는다 ·
//   채운 단추는 공지 하나 ⑤ 배선 — main.tsx 가 그리기 전에 · 위 막대 반응형(960 · 720) · 배너 장식 aria-hidden · 배너 안 단추 0 · 쌓는 순서
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import {
  BANNER_COLLAPSED_KEY,
  BANNER_DAY_KEY,
  BANNER_TABS,
  bannerShown,
  FRAME_OPTIONS,
  firstOfDayVisit,
  initFrameOptions,
  localDay,
  markBannerShown,
  readFlag,
  readItem,
  resetBannerVisit,
  writeFlag,
  writeItem,
} from '../src/frame/frameOptions';
import { TABS, type Tab } from '../src/nav/menu';
import { NOTICE_ACTION, NOTICE_OUTLINE } from '../src/frame/frameStyle';
import {
  CHUNK_ERROR_PATTERNS,
  ENTRY_CHECK_MS,
  entryOf,
  installNewBuildWatch,
  isChunkLoadError,
  makeEntryCheck,
  markNewBuild,
  newBuildSeen,
  noteChunkError,
  onNewBuild,
  onPreloadError,
  resetNewBuildForTest,
} from '../src/frame/newBuild';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** 가짜 저장소 — 막힌 저장소는 읽기 · 쓰기 모두 던진다 */
function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}
const blocked = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

/** 이 PC 의 로컬 시각 — 로컬 생성자로 만든다(시험 기계의 시간대와 무관하게 같은 날짜) */
const at = (y: number, mo: number, d: number, h: number, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime();

describe('① 배너 노출(결정 ① = 그날 처음)', () => {
  const on = (
    mode: 'always' | 'first' | 'collapse',
    o: { tab?: Tab; firstOfDay?: boolean; collapsed?: boolean } = {},
  ) =>
    bannerShown({
      mode,
      tab: o.tab ?? 'flow',
      firstOfDay: o.firstOfDay ?? true,
      collapsed: o.collapsed ?? false,
    });
  test('⭐ 그날 처음 — 이번에 연 것이 그날 처음일 때만 보인다', () => {
    assert.equal(on('first'), true);
    assert.equal(on('first', { firstOfDay: false }), false);
    assert.equal(
      on('first', { collapsed: true }),
      true,
      '접기 상태는 그날 처음 안에서 쓰지 않는다',
    );
  });
  test('⭐ 늘 — Flow 에선 그날 처음 · 접기와 무관하게 보인다', () => {
    assert.equal(on('always', { firstOfDay: false, collapsed: true }), true);
  });
  test('⭐ 접기 — 접어 두었으면 안 보인다', () => {
    assert.equal(on('collapse'), true);
    assert.equal(on('collapse', { collapsed: true }), false);
    assert.equal(
      on('collapse', { firstOfDay: false }),
      true,
      '그날 처음은 접기 안에서 쓰지 않는다',
    );
  });
  test('⭐ 배너는 Flow 탭만(바꾸면 BANNER_TABS 한 줄)', () => {
    assert.deepEqual([...BANNER_TABS], ['flow']);
    for (const tab of TABS.filter((t) => t !== 'flow'))
      for (const mode of ['always', 'first', 'collapse'] as const)
        assert.equal(on(mode, { tab }), false, `${mode} · ${tab}`);
  });
});

describe('① 그날 처음 — 시계 · 저장소를 넣어 본다', () => {
  test('⭐ 로컬 날짜 — 이 PC 의 자정에 바뀐다', () => {
    assert.equal(localDay(at(2026, 11, 14, 0, 0)), '2026-11-14');
    assert.equal(localDay(at(2026, 11, 13, 23, 59)), '2026-11-13');
    assert.equal(localDay(at(2026, 1, 5, 9)), '2026-01-05');
  });
  test('⭐ 그날 처음 → 보인다 · 같은 날 다시 → 안 보인다 · 다음 날 → 다시 보인다', () => {
    resetBannerVisit();
    const s = memStore();
    // 그날 처음
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 14, 9)), true);
    markBannerShown(s, at(2026, 11, 14, 9)); // 그렸다(훅의 효과)
    assert.equal(s.m.get(BANNER_DAY_KEY), '2026-11-14');
    assert.equal(
      firstOfDayVisit('flow', s, at(2026, 11, 14, 9, 5)),
      true,
      'Flow 에 있는 동안은 그대로(언어를 바꿔 다시 그려도)',
    );
    // 같은 날 다시 — 다른 탭에 갔다 돌아옴 · 새로 열기
    assert.equal(firstOfDayVisit('reports', s, at(2026, 11, 14, 10)), false);
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 14, 10, 1)), false);
    resetBannerVisit();
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 14, 23, 59)), false);
    // 다음 날 — 자정을 넘겨 탭을 오가도 · 새로 열어도
    assert.equal(firstOfDayVisit('explorer', s, at(2026, 11, 15, 0, 1)), false);
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 15, 0, 1)), true);
    resetBannerVisit();
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 16, 8)), true);
    resetBannerVisit();
  });
  test('⭐ 그리지 않은 방문은 세지 않는다 — 판정만으로는 그날을 적지 않는다', () => {
    resetBannerVisit();
    const s = memStore();
    assert.equal(firstOfDayVisit('flow', s, at(2026, 11, 14, 9)), true);
    assert.equal(s.m.size, 0);
    resetBannerVisit();
  });
  test('⭐ 사생활 창 · 막힌 저장소 · 저장소 없음 — 던지지 않고 보인다(열 때마다)', () => {
    for (const store of [blocked, null]) {
      resetBannerVisit();
      assert.equal(firstOfDayVisit('flow', store, at(2026, 11, 14, 9)), true);
      assert.doesNotThrow(() => markBannerShown(store, at(2026, 11, 14, 9)));
      resetBannerVisit();
      assert.equal(
        firstOfDayVisit('flow', store, at(2026, 11, 14, 10)),
        true,
        '못 적었으니 다시 열어도 보인다',
      );
    }
    resetBannerVisit();
  });
  test('⭐ 값 · 깃발(접기) 읽기 · 쓰기 — 1 만 켜짐 · 막혀도 던지지 않는다', () => {
    const s = memStore();
    assert.equal(readItem(BANNER_DAY_KEY, s), null);
    writeItem(BANNER_DAY_KEY, '2026-11-14', s);
    assert.equal(readItem(BANNER_DAY_KEY, s), '2026-11-14');
    assert.equal(readFlag(BANNER_COLLAPSED_KEY, s), false);
    writeFlag(BANNER_COLLAPSED_KEY, true, s);
    assert.equal(s.m.get(BANNER_COLLAPSED_KEY), '1');
    assert.equal(readFlag(BANNER_COLLAPSED_KEY, s), true);
    writeFlag(BANNER_COLLAPSED_KEY, false, s);
    assert.equal(readFlag(BANNER_COLLAPSED_KEY, s), false);
    assert.doesNotThrow(() => writeItem(BANNER_DAY_KEY, '2026-11-14', blocked));
    assert.equal(readItem(BANNER_DAY_KEY, blocked), null, '못 읽으면 없는 것처럼');
    assert.equal(readFlag(BANNER_COLLAPSED_KEY, null), false);
  });
  test('⭐ 훅 — 그릴 때마다 판정(Flow 를 떠나는 것도 안다) · 그렸을 때만 그날을 적는다 · 접기는 그 방식에서만 읽고 누를 때 적는다', () => {
    const hook = read('../src/frame/useBrandBanner.ts');
    assert.match(hook, /const firstOfDay = mode === 'first' && firstOfDayVisit\(tab\);/);
    assert.match(
      hook,
      /useEffect\(\(\) => \{\n\s+if \(shown && mode === 'first'\) markBannerShown\(\);\n\s+\}, \[shown, mode\]\);/,
    );
    assert.match(
      hook,
      /useState\(\s*\(\) => mode === 'collapse' && readFlag\(BANNER_COLLAPSED_KEY\),?\s*\)/,
    );
    assert.match(hook, /writeFlag\(BANNER_COLLAPSED_KEY, next\);\n\s+setCollapsed\(next\);/);
  });
});

describe('② 결정 — 상수 한 줄', () => {
  test('⭐ 소유자 결정(11-14) = 그날 처음 · AA 수정', () => {
    assert.deepEqual(FRAME_OPTIONS, { banner: 'first', contrast: 'aa' });
  });
  test('⭐ initFrameOptions — <html data-contrast> = 결정 값 · 주소 값(?contrast · ?banner)으로는 안 바뀐다', () => {
    const g = globalThis as unknown as { location?: unknown; document?: unknown };
    const [loc, doc] = [g.location, g.document];
    const el = { dataset: {} as Record<string, string> };
    g.location = { search: '?contrast=original&banner=always' };
    g.document = { documentElement: el };
    try {
      assert.deepEqual(initFrameOptions(), FRAME_OPTIONS);
      assert.equal(el.dataset.contrast, 'aa');
    } finally {
      g.location = loc;
      g.document = doc;
    }
    assert.doesNotMatch(
      read('../src/frame/frameOptions.ts'),
      /location|URLSearchParams/,
      '검토용 주소 칸은 걷었다',
    );
  });
});

// ── 대비(WCAG 2.1 상대 휘도) — 값은 index.css 를 읽는다 ─────────────────────────
type RGB = [number, number, number];
function hex(h: string): RGB {
  const s = h.replace('#', '');
  const f = s.length === 3 ? [...s].map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as RGB;
}
/** oklch → sRGB(0 ~ 255 · 범위 밖은 자른다) — 원본 쪽 값이 Tailwind 색(var 의 대체값)이라 */
function oklch(L: number, C: number, hDeg: number): RGB {
  const h = (hDeg * Math.PI) / 180;
  const [a, b] = [C * Math.cos(h), C * Math.sin(h)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((x) => {
    const c = Math.min(1, Math.max(0, x));
    return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  }) as RGB;
}
function color(v: string): RGB {
  const o = /oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)/.exec(v);
  if (o) return oklch(Number(o[1]) / 100, Number(o[2]), Number(o[3]));
  const h = /#[0-9a-f]{3,6}\b/i.exec(v);
  if (h) return hex(h[0]);
  throw new Error(`못 읽는 색: ${v}`);
}
const lum = (c: RGB) => {
  const [r, g, b] = c.map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (fg: RGB, bg: RGB) => {
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};
/** 투명도 — 줄 전체를 흐린 원본(opacity)을 그 아래 면 위에 섞는다 */
const over = (c: RGB, alpha: number, bg: RGB): RGB =>
  c.map((x, i) => alpha * x + (1 - alpha) * bg[i]) as RGB;

const css = read('../src/index.css');
function block(sel: RegExp): Map<string, string> {
  const m = sel.exec(css);
  assert.ok(m, `index.css 에 ${sel} 가 없다`);
  const body = css.slice(m.index + m[0].length, css.indexOf('}', m.index));
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
}
const THEME = block(/@theme \{/);
const ORIGINAL = block(/:root\[data-contrast='original'\] \{/);
const tok = (name: string, from: Map<string, string> = THEME) => {
  const v = from.get(`--color-${name}`);
  assert.ok(v, `--color-${name} 가 없다`);
  return color(v);
};
/** 에이전트 목록 칸의 바탕(MainPage aside = bg-gray-900) */
const GRAY_900 = oklch(0.21, 0.034, 264.665);
const near = (got: number, want: number, tol: number, what: string) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: ${got.toFixed(2)}:1 (기획 ${want}:1)`);

describe('③ 대비 4곳(결정 ②) — 토큰 한 곳', () => {
  test('빈손 금지 — 토큰을 실제로 읽었다', () => {
    assert.ok(THEME.size >= 20, `@theme ${THEME.size}`);
    assert.equal(ratio([255, 255, 255], [0, 0, 0]).toFixed(1), '21.0');
  });
  test('⭐ 원본이 덮는 것은 그 넷(+ 꺼진 줄의 흐림)뿐 · 덮는 색은 모두 기본(제안) 값이 있다', () => {
    assert.deepEqual([...ORIGINAL.keys()].sort(), [
      '--agent-dim-opacity',
      '--color-agent-dim',
      '--color-agent-role-dim',
      '--color-chip-dim',
      '--color-chip-dim-text',
      '--color-control-line',
      '--color-on-action',
    ]);
    for (const k of ORIGINAL.keys())
      if (k.startsWith('--color-')) assert.ok(THEME.has(k), `${k} 의 제안 값이 @theme 에 없다`);
    assert.match(css, /:root \{\n\s+--agent-dim-opacity: 1;\n\}/, '제안 = 흐리지 않는다');
    assert.equal(ORIGINAL.get('--agent-dim-opacity'), '0.6', '원본 = 옛 opacity-60');
  });
  test('⭐ 제안 값 = AA(글 4.5 · 컨트롤 윤곽 3)이고 기획의 "수정 후" 수', () => {
    const base = tok('frame-base');
    near(ratio(tok('control-line'), base), 4.17, 0.02, '컨트롤 윤곽');
    near(ratio(tok('on-action'), tok('action')), 6.14, 0.02, '공지 단추 글자');
    near(ratio(tok('agent-role-dim'), tok('frame-surface')), 6.16, 0.02, '에이전트 역할');
    near(ratio(tok('chip-dim-text'), tok('chip-dim')), 5.04, 0.02, '안 읽음 칩');
    assert.ok(ratio(tok('control-line'), base) >= 3);
    assert.ok(ratio(tok('on-action'), tok('action')) >= 4.5);
    assert.ok(ratio(tok('agent-role-dim'), GRAY_900) >= 4.5, '실제 바탕(gray-900)에서도');
    assert.ok(ratio(tok('chip-dim-text'), tok('chip-dim')) >= 4.5);
    assert.ok(ratio(tok('agent-dim'), GRAY_900) >= 4.5, '꺼진 이름(흐림 대신 색)');
    // 기획 접근성 표의 제안 값 그대로(대비만 맞는 다른 색으로 흘러가지 않게)
    assert.deepEqual(
      ['control-line', 'on-action', 'agent-role-dim', 'chip-dim-text'].map((n) =>
        THEME.get(`--color-${n}`),
      ),
      ['#6b7281', '#040711', '#a78bd6', '#9ba1ad'],
    );
  });
  test('⭐ 원본 값 = 기획 실측(1.96 · 3.27 · 3.07 · 4.31) — 지금 화면과 같은 색(꺼진 줄은 60% 로 섞어 잰다)', () => {
    const base = tok('frame-base');
    // 기획 접근성 표의 "현재" 값 그대로(윤곽 · 공지 단추 글자) — 나머지 둘은 Tailwind 색을 60% 로 흐린 결과라 대비로 잰다
    assert.equal(ORIGINAL.get('--color-control-line'), '#384151');
    assert.equal(ORIGINAL.get('--color-on-action'), '#ffffff');
    near(ratio(tok('control-line', ORIGINAL), base), 1.96, 0.02, '컨트롤 윤곽(원본)');
    near(ratio(tok('on-action', ORIGINAL), tok('action')), 3.27, 0.02, '공지 단추 글자(원본)');
    const dim = Number(ORIGINAL.get('--agent-dim-opacity'));
    near(
      ratio(over(tok('agent-role-dim', ORIGINAL), dim, GRAY_900), GRAY_900),
      3.07,
      0.1,
      '에이전트 역할(원본)',
    );
    near(
      ratio(
        over(tok('chip-dim-text', ORIGINAL), dim, GRAY_900),
        over(tok('chip-dim', ORIGINAL), dim, GRAY_900),
      ),
      4.31,
      0.05,
      '안 읽음 칩(원본)',
    );
  });
  test('틀의 글자 · 포커스 링 — 공지 글 · 보조 글 · 컨트롤 글 4.5 · 포커스 링 3', () => {
    assert.ok(ratio(tok('notice-text'), tok('notice-bg')) >= 4.5);
    assert.ok(ratio(tok('frame-muted'), tok('frame-base')) >= 4.5);
    assert.ok(ratio(tok('frame-secondary'), tok('frame-raised')) >= 4.5);
    assert.ok(ratio(tok('frame-primary'), tok('frame-raised')) >= 4.5);
    for (const bg of ['frame-base', 'frame-raised', 'notice-bg'])
      assert.ok(ratio(tok('accent'), tok(bg)) >= 3, `포커스 링 · ${bg}`);
  });
});

/** 주석을 뺀 소스 — 기획 번호(#2196) 같은 글이 색으로 잡히지 않게 */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
const SRC = new URL('../src/', import.meta.url);
const srcFiles = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => /\.(ts|tsx)$/.test(f));

describe('④ 화면에 색 값을 박지 않는다 · 채운 단추는 공지 하나', () => {
  const FRAME = [
    'frame/frameOptions.ts',
    'frame/frameStyle.ts',
    'frame/statusView.ts',
    'frame/StatusBar.tsx',
    'frame/BrandBanner.tsx',
    'frame/useBrandBanner.ts',
    'nav/TopBar.tsx',
    'nav/LangToggle.tsx',
    'auth/AuthWaitingBand.tsx',
    'auth/SetupBanner.tsx',
    'frame/NewBuildBand.tsx',
    'frame/newBuild.ts',
  ];
  test('⭐ 틀 · 띠 · 상단 컨트롤에 색 값(#… · rgb · oklch · [#…]) 0 — 이름(토큰)만', () => {
    for (const f of FRAME) {
      const c = code(`../src/${f}`);
      assert.doesNotMatch(c, /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b|\brgba?\(|oklch\(/, f);
    }
  });
  test('⭐ 꺼진 에이전트 줄 = 토큰(흐림 · 이름 · 역할 · 안 읽음 칩) — 원본/제안이 한 곳에서 바뀐다', () => {
    const list = read('../src/components/AgentList.tsx');
    assert.match(list, /isOnline \? '' : 'opacity-\(--agent-dim-opacity\)'/);
    assert.match(list, /isOnline \? 'text-gray-200' : 'text-agent-dim'/);
    assert.match(list, /isOnline \? 'text-purple-400' : 'text-agent-role-dim'/);
    assert.match(
      list,
      /isOnline \? 'bg-gray-700 text-gray-200' : 'bg-chip-dim text-chip-dim-text'/,
    );
    assert.doesNotMatch(list, /'opacity-60'/, '옛 흐림을 박지 않는다');
  });
  test('⭐ 색을 채운 단추(bg-action)는 공지 단추 한 꼴 · 쓰는 곳 = 공지 줄 둘(같이 뜨지 않는다 — 계정 0개면 승인 대기 띠가 없다)', () => {
    assert.match(NOTICE_ACTION, /\bbg-action\b/);
    assert.match(NOTICE_ACTION, /\btext-on-action\b/);
    const users = srcFiles.filter((f) => /\bbg-action\b/.test(code(`../src/${f}`)));
    assert.deepEqual(users, ['frame/frameStyle.ts']);
    const notice = srcFiles
      .filter((f) => /\bNOTICE_ACTION\b/.test(code(`../src/${f}`)) && f !== 'frame/frameStyle.ts')
      .sort();
    assert.deepEqual(notice, ['auth/AuthWaitingBand.tsx', 'auth/SetupBanner.tsx']);
  });
});

describe('⑤ 배선', () => {
  test('⭐ main.tsx — 그리기 전에 결정 값을 읽고 <html data-contrast> 를 단다(로그인 화면도 같은 색)', () => {
    const main = read('../src/main.tsx');
    const at = main.indexOf('\ninitFrameOptions()');
    assert.ok(at > 0, 'initFrameOptions() 를 안 부른다');
    assert.ok(at < main.indexOf('void initLang().then('), '그린 뒤에 부른다');
  });
  test('⭐ 위 막대 반응형 — 960px 이하 = 세션 시간 · 단축키 힌트 · Workspace 글자 숨김 · 720px 이하 = 계정 숨김', () => {
    const bar = read('../src/nav/TopBar.tsx');
    assert.match(
      bar,
      /\{session && <span className="hidden over960:inline-flex">\{session\}<\/span>\}/,
    );
    assert.match(bar, /<kbd className="hidden over960:inline [^"]*">Ctrl K<\/kbd>/);
    assert.match(
      bar,
      /\{account && <div className="hidden over720:flex[^"]*">\{account\}<\/div>\}/,
    );
    // the workspace picker (kanban plan v4 M10 — it replaced the select)
    const picker = read('../src/nav/WorkspacePicker.tsx');
    assert.match(picker, /<span className="hidden over960:inline [^"]*">\{L\.label\}<\/span>/);
    assert.match(
      picker,
      /aria-haspopup="listbox"\n\s+aria-expanded=\{open\}\n\s+aria-label=\{L\.open\(current\)\}/,
      '글자를 숨겨도 고르기 단추의 이름은 남는다',
    );
  });
  test('⭐ 위 막대 — 높이 44px · 브랜드 · 화면 이름만 흰색 · 화면 이름 = 유일한 h1 · 접기 단추는 브랜드 바로 뒤', () => {
    const bar = read('../src/nav/TopBar.tsx');
    assert.match(bar, /<header className="flex items-center gap-3 h-11 /);
    assert.equal(bar.split('<h1').length - 1, 1);
    assert.match(
      bar,
      /<h1 className="[^"]*text-frame-strong[^"]*">\{navItem\(tab\)\.label\}<\/h1>/,
    );
    assert.match(
      bar,
      /className=\{`hidden md:inline text-\[15px\] leading-5 font-bold text-frame-strong /,
      '브랜드 15px 굵게 · 흰색',
    );
    // 그 밖의 흰색은 호버 · 지금 화면(찾기)뿐 — 쉬고 있는 컨트롤 글은 frame-secondary
    const resting = code('../src/nav/TopBar.tsx').replace(
      /hover:text-frame-strong|'text-frame-strong bg-frame-raised'/g,
      '',
    );
    assert.equal(resting.match(/text-frame-strong/g)?.length, 2, '브랜드 · 화면 이름 둘만');
    assert.match(bar, /MCP Agent Hub\n\s+<\/a>\n\s+\{bannerToggle\}/);
  });
  test('⭐ 배너 — 그림은 장식(aria-hidden · focusable=false · 720px 이하 숨김) · 배너 안에 단추 · 링크 0', () => {
    const src = read('../src/frame/BrandBanner.tsx');
    const art = src.slice(
      src.indexOf('export function BannerArt'),
      src.indexOf('export function BrandBanner'),
    );
    assert.match(
      art,
      /<svg\n\s+viewBox="0 0 352 96"[\s\S]*?aria-hidden="true"\n\s+focusable="false"[\s\S]*?className="hidden over720:block /,
    );
    const banner = src.slice(
      src.indexOf('export function BrandBanner'),
      src.indexOf('export function BannerToggle'),
    );
    assert.doesNotMatch(banner, /<button|<a |onClick|tabIndex/, '배너 안에 누르는 것');
    assert.match(banner, /<BannerArt \/>/);
  });
  test('⭐ 쌓는 순서 — 위 막대 → 허브 공지(계정 안내 · 승인 대기) → 배너 → 본문 → 상태 바 → (폰) 메뉴 막대', () => {
    const app = read('../src/App.tsx');
    const at = (s: string) => {
      const i = app.indexOf(s);
      assert.ok(i > 0, `${s} 가 없다`);
      return i;
    };
    const order = [
      '<TopBar',
      '<NewBuildBand />',
      '<SetupBanner />',
      '<AuthWaitingBandView',
      '{banner.shown && <BrandBanner />}',
      '<NavRail ',
      '<StatusBar',
      '<MobileBar ',
    ].map(at);
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
    );
    assert.match(
      app,
      /bannerToggle=\{banner\.collapsible \? <BannerToggle collapsed=\{banner\.collapsed\} onToggle=\{banner\.toggle\} \/> : undefined\}/,
    );
  });
});

// 11-14 리포트 #2211 묶음 I 아홉째(소유자 "묶음 I 에 더해") — 대시보드를 새로 빌드하면 조각 이름이 바뀌어(100 중 76) 옛 탭의 동적 import 가
// index.html(200 text/html)을 받고 실패했다 · Mermaid 는 그것을 그림 글 오류처럼 원문으로 내려앉혔다(리포트 #2403). 돌연변이 = audit3-i-newbuild
describe('⑥ 대시보드 새 판 — 조각 불러오기 실패 · 띠 · 진입 견주기(../src/frame/newBuild.ts)', () => {
  const CHUNK_ERRORS: unknown[] = [
    new TypeError('Failed to fetch dynamically imported module: https://10.0.0.5:5173/assets/mermaid.core-DkX9a1.js'),
    new TypeError('error loading dynamically imported module: https://10.0.0.5:5173/assets/en-B1a2c3.js'),
    new TypeError('Importing a module script failed.'),
    new TypeError(
      'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html". Strict MIME type checking is enforced for module scripts per HTML spec.',
    ),
    new TypeError('Expected a JavaScript module script but the server responded with a MIME type of "text/html".'),
    new TypeError("'text/html' is not a valid JavaScript MIME type."),
    new Error('Unable to preload CSS for /assets/highlighter-Cc3d4e.css'),
    { message: 'Failed to fetch dynamically imported module: https://h/assets/x.js' },
    'error loading dynamically imported module: https://h/assets/x.js',
  ];
  const BUILT = (entry: string) =>
    `<!doctype html><html lang="ko"><head><meta charset="UTF-8" /><script type="module" crossorigin src="${entry}"></script>` +
    '<link rel="modulepreload" crossorigin href="/assets/vendor-A1b2.js"><link rel="stylesheet" crossorigin href="/assets/index-B2c3.css"></head>' +
    '<body><div id="root"></div></body></html>';
  const OLD = '/assets/index-Dq3x8a.js';
  const NEW = '/assets/index-Kp7y2b.js';

  test('⭐ 조각 불러오기 실패의 꼴 — Chrome · Firefox · Safari · 모듈 MIME 검사 · vite 미리 싣기(CSS) · 다른 창의 오류 · 글', () => {
    for (const e of CHUNK_ERRORS) assert.equal(isChunkLoadError(e), true, String((e as { message?: string }).message ?? e));
    // 꼴마다 적어도 한 보기가 맞는다(아무도 안 맞는 죽은 꼴 없음)
    for (const p of CHUNK_ERROR_PATTERNS) assert.ok(CHUNK_ERRORS.some((e) => p.test(String((e as { message?: string }).message ?? e))), String(p));
  });
  test('⭐ 아닌 오류는 안 잡는다 — 그림 글 오류 · 그림 종류 모름 · REST 망 오류 · fetch 실패 · 다른 TypeError · JSON 에 HTML · 빈 값', () => {
    const not: unknown[] = [
      new Error("Parse error on line 2:\n...graph TD; A-->\n---------------^\nExpecting 'AMP', got 'EOF'"),
      new Error('No diagram type detected matching given configuration for text: hello'),
      new Error('Network Error'),
      new TypeError('Failed to fetch'),
      new TypeError("Cannot read properties of undefined (reading 'render')"),
      new SyntaxError("Unexpected token '<', \"<!doctype \"... is not valid JSON"),
      null,
      undefined,
      42,
      {},
      { message: 42 },
      '',
    ];
    for (const e of not) assert.equal(isChunkLoadError(e), false, String((e as { message?: string })?.message ?? e));
  });
  test('새 판은 처음 한 번만 알린다 · 본 것은 남는다(새로 고칠 때까지) · 듣기를 풀면 안 부른다', () => {
    resetNewBuildForTest();
    let n = 0;
    const off = onNewBuild(() => n++);
    assert.equal(newBuildSeen(), null);
    markNewBuild('mermaid');
    markNewBuild('dict');
    assert.equal(n, 1, '두 번째는 알리지 않는다');
    assert.equal(newBuildSeen(), 'mermaid', '처음 본 곳');
    off();
    resetNewBuildForTest();
    markNewBuild('entry');
    assert.equal(n, 1, '푼 듣기는 안 부른다');
    resetNewBuildForTest();
  });
  test('⭐ noteChunkError — 조각 실패면 알리고 true · 아니면 그대로 false(부른 쪽이 제 자리의 글을 고른다)', () => {
    resetNewBuildForTest();
    assert.equal(noteChunkError(new Error('Parse error on line 1'), 'mermaid'), false);
    assert.equal(newBuildSeen(), null, '그림 글 오류는 새 판이 아니다');
    assert.equal(noteChunkError(CHUNK_ERRORS[0], 'mermaid'), true);
    assert.equal(newBuildSeen(), 'mermaid');
    resetNewBuildForTest();
  });
  test('⭐ vite:preloadError — payload 가 조각 실패면 새 판 · 막지 않는다(부른 쪽 catch 도 돈다) · 다른 오류면 그대로', () => {
    resetNewBuildForTest();
    const quiet = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: new Error('Parse error') });
    onPreloadError(quiet);
    assert.equal(newBuildSeen(), null);
    const ev = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: CHUNK_ERRORS[0] });
    onPreloadError(ev);
    assert.equal(newBuildSeen(), 'preload');
    assert.equal(ev.defaultPrevented, false, '막으면 부른 쪽(머메이드 등)이 오류를 못 받아 제 자리의 글을 못 고른다');
    resetNewBuildForTest();
  });
  test('⭐ 진입 스크립트 — 빌드한 index.html · 이 탭의 DOM 꼴(crossorigin="") · 개발 서버 · 모르는 꼴 = null', () => {
    assert.equal(entryOf(BUILT(OLD)), OLD);
    assert.equal(entryOf(`<script type="module" crossorigin="" src="${OLD}"></script>`), OLD, 'DOM 의 outerHTML');
    assert.equal(entryOf(`<script crossorigin src="${NEW}" type="module"></script>`), NEW, '속성 차례가 달라도');
    assert.equal(entryOf('<script type="module" src="/@vite/client"></script><script type="module" src="/src/main.tsx"></script>'), null, '개발 서버');
    assert.equal(entryOf('<script src="/assets/legacy-x.js"></script>'), null, 'module 이 아니다');
    assert.equal(entryOf(''), null);
    assert.equal(entryOf('<html><body>Upgrade Required — https://…</body></html>'), null, '평문 안내 · 다른 쪽');
  });
  test('⭐ 탭이 다시 보일 때 견주기 — 다르면 새 판 · 같으면 · 못 받으면 · 꼴을 모르면 그대로 · 60초에 한 번까지 · 진입이 없으면(개발 서버) 안 묻는다 · 본 뒤엔 안 묻는다', async () => {
    resetNewBuildForTest();
    let clock = 0;
    let calls = 0;
    let html = BUILT(OLD);
    const check = makeEntryCheck({ current: OLD, now: () => clock, fetchIndex: async () => (calls++, html) });
    await check();
    assert.equal(calls, 1);
    assert.equal(newBuildSeen(), null, '같은 진입 = 그대로');
    clock = ENTRY_CHECK_MS - 1;
    await check();
    assert.equal(calls, 1, '60초 안엔 다시 안 묻는다');
    clock = ENTRY_CHECK_MS + 1;
    html = BUILT(NEW);
    await check();
    assert.equal(calls, 2);
    assert.equal(newBuildSeen(), 'entry', '진입이 바뀌었다 = 새 판');
    clock = 10 * ENTRY_CHECK_MS;
    await check();
    assert.equal(calls, 2, '본 뒤엔 안 묻는다');
    resetNewBuildForTest();
    await makeEntryCheck({ current: OLD, fetchIndex: async () => Promise.reject(new Error('offline')) })();
    await makeEntryCheck({ current: OLD, fetchIndex: async () => '' })();
    await makeEntryCheck({ current: OLD, fetchIndex: async () => '<html>Bad Gateway</html>' })();
    assert.equal(newBuildSeen(), null, '못 받거나 꼴을 모르면 아무것도 안 한다');
    let devCalls = 0;
    await makeEntryCheck({ current: null, fetchIndex: async () => (devCalls++, BUILT(NEW)) })();
    assert.equal(devCalls, 0, '진입이 없으면(개발 서버) 묻지 않는다');
    assert.equal(newBuildSeen(), null);
  });
  for (const by of ['visible', 'tick'] as const) test(`installNewBuildWatch — 미리 싣기 실패를 듣고 · ${by === 'tick' ? '계속 보이는 동안 때마다' : '보이면'} 지금 index.html 의 진입을 견주고 · 풀면 멈춘다`, async () => {
    resetNewBuildForTest();
    const on = new Map<string, EventListener>();
    const target = () => ({
      addEventListener: (t: string, f: EventListener) => void on.set(t, f),
      removeEventListener: (t: string) => void on.delete(t),
    });
    let tick: (() => void) | null = null;
    let every = 0;
    const win = Object.assign(target(), {
      setInterval: (f: () => void, ms: number) => ((tick = f), (every = ms), 7),
      clearInterval: (id: number) => void (id === 7 && (tick = null)),
    }) as unknown as Window;
    const doc = Object.assign(target(), {
      visibilityState: 'hidden',
      querySelector: () => ({ outerHTML: `<script type="module" crossorigin="" src="${OLD}"></script>` }),
    }) as unknown as Document;
    const asked: string[] = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string) => {
      asked.push(u);
      return { ok: true, text: async () => BUILT(NEW) };
    }) as unknown as typeof fetch;
    try {
      const stop = installNewBuildWatch({ win, doc });
      assert.ok(on.has('vite:preloadError') && on.has('visibilitychange'));
      tick!();
      assert.deepEqual(asked, [], '안 보이는 탭은 묻지 않는다');
      (doc as { visibilityState: string }).visibilityState = 'visible';
      if (by === 'tick') tick!(); // 창을 계속 띄워 둔 탭 — "다시 보임"이 없다
      else on.get('visibilitychange')!(new Event('visibilitychange'));
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(asked, ['/'], '지금 index.html 하나');
      assert.equal(newBuildSeen(), 'entry');
      stop();
      assert.equal(on.size, 0, '풀면 듣기를 뗀다');
      assert.equal(tick, null, '풀면 때마다 묻기도 멈춘다');
      assert.ok(every > 0 && every <= ENTRY_CHECK_MS / 2, '같은 간격이면 방금 물은 뒤의 울림이 60초에 조금 모자라 건너뛴다');
    } finally {
      globalThis.fetch = prevFetch;
      resetNewBuildForTest();
    }
  });
  test('⭐ 배선 — main.tsx 가 그리기 전에(사전보다 먼저) · 띠 = 위 막대 아래(App) · 로그인 화면 · 머메이드 · 코드 색 · 사전 조각의 catch 가 같은 판정', () => {
    const main = read('../src/main.tsx');
    assert.match(main, /\ninstallNewBuildWatch\(\)\n/);
    assert.ok(main.indexOf('\ninstallNewBuildWatch()') < main.indexOf('void initLang()'), '영어 사전 조각 실패도 알게 사전보다 먼저');
    assert.match(read('../src/auth/AuthGate.tsx'), /<div className="absolute inset-x-0 bottom-0">\s*<NewBuildBand \/>/);
    const blocks = read('../src/components/reports/blocks.tsx');
    assert.match(blocks, /const kind = noteChunkError\(e, 'mermaid'\) \? 'load' : 'parse';/, '머메이드 — 불러오기 실패 ↔ 그림 글 오류');
    assert.match(blocks, /<MermaidFallback kind=\{failed\} source=\{b\.content\} \/>/);
    assert.match(blocks, /highlighterLoad = null; \/\/[^\n]*\n\s+noteChunkError\(e, 'highlight'\);/, '코드 색 강조기');
    assert.match(read('../src/i18n/index.ts'), /\} catch \(e\) \{\n[^\n]*\n\s+noteChunkError\(e, 'dict'\);\n\s+return false;/, '사전 조각');
  });
  test('⭐ 띠 단추는 윤곽(채운 단추는 공지 단추 하나 — 승인 대기 띠와 같이 뜰 수 있다) · 자동으로 새로 고치지 않는다 · 판정 파일은 아무것도 안 싣는다', () => {
    const band = code('../src/frame/NewBuildBand.tsx');
    assert.match(band, /className=\{`ml-auto \$\{NOTICE_OUTLINE\}`\}/);
    assert.ok(!/NOTICE_ACTION/.test(band), '주석 밖에서 채운 단추를 쓰지 않는다');
    assert.doesNotMatch(NOTICE_OUTLINE, /\bbg-action\b/);
    const watch = code('../src/frame/newBuild.ts');
    assert.ok(!/location\.reload/.test(watch), '자동으로 새로 고치면 읽거나 쓰는 중인 것을 잃는다 — 단추로만');
    assert.ok(!/^import /m.test(watch), 'i18n 이 이 파일을 부른다 — 돌림 import 가 없게 아무것도 안 싣는다');
    assert.ok(!/preventDefault\(\)/.test(watch), 'vite:preloadError 를 막지 않는다');
  });
});
