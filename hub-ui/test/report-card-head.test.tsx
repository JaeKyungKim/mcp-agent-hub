// 리포트 카드 머리(2026-11-14 소유자 화면) — 번호(#id) · ★ · 상태 단추가 어떤 폭 · 언어에서도 겹치지 않는 꼴인가.
//
// 고치기 전: ★ · 상태 단추를 카드 오른쪽 위에 absolute(top-2 right-2)로 띄우고, 제목 줄(제목 + #id)엔 고정 여백 pr-12(48px)만
// 비워 뒀다. 단추 묶음의 폭은 상태 단추 글(ko '상태' · en 'Status')과 글꼴을 따라가서, 여백을 넘은 만큼 ★ 가 #id 의 끝을 덮었다
// (여백은 07-27 ✓ 아이콘 둘에 맞춘 값 → 10-15 ✓ 자리에 '상태' 글 단추 → 11-13 영어 사전 'Status' 로 더 넓어짐).
//
// jsdom 이 없어 폭을 잴 수 없으니 **겹칠 수 없는 꼴**을 본다(여러 폭 · ko/en 실제 재기 = 묶음 PLAN 의 브라우저 측정):
//   ① 제목 · #id · ★ · 상태는 한 가로 flex 줄의 흐름 안 — 카드까지의 조상(자기 포함)에 absolute · fixed · sticky · 자리 옮김
//      (top · right · bottom · left · inset · translate) · 음수 여백이 없다
//   ② 제목 칸만 줄어든다(min-w-0 · 긴 낱말은 줄을 바꾼다) · 번호 · 단추 칸은 안 줄어든다(shrink-0)
//   ③ 순서 = 제목 → #id → ★ → 상태(탭 순서 ★ → 상태) · ★ 의 aria-pressed · title · 글리프와 상태 단추의 title 그대로
//   ④ 누르기 그대로 — ★ · 상태 단추는 제 일만 하고 카드 열기로 번지지 않는다 · 카드 누르기 · Enter · Space = 열기
// 이 파일은 JSX 를 그려서 돌연변이 실행기 밖 — 빨강은 손으로 봤다(고치기 전 판: ★ · 상태가 있는 카드는 ① absolute 에서,
// 없는 카드는 ② min-w-0 에서 빨강).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  createElement,
  isValidElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang, t } from '../src/i18n';
import { ReportCard } from '../src/components/reports/ReportCardList';

type CardProps = ComponentProps<typeof ReportCard>;
type Meta = CardProps['r'];

// ── 작은 파서 — renderToStaticMarkup 의 결과(태그는 늘 닫히고 속성은 큰따옴표)만 읽는다 ───────────────────────────
interface El {
  tag: string;
  attrs: Record<string, string>;
  kids: El[];
  /** 이 요소 안의 글 전부(자식 포함 · 엔티티 풀림) */
  text: string;
  parent: El | null;
}
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
const ENTITY: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#x27': "'",
  '#39': "'",
};
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, k: string) => ENTITY[k]);

function parse(html: string): El {
  const root: El = { tag: '#root', attrs: {}, kids: [], text: '', parent: null };
  let cur = root;
  let seen = 0; // 읽은 글자 수 — 못 읽고 건너뛴 조각이 있으면 던진다(빈 나무로 초록이 되지 않게)
  const re =
    /<!--[\s\S]*?-->|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi;
  for (const m of html.matchAll(re)) {
    assert.equal(m.index, seen, `파서가 못 읽은 조각: ${html.slice(seen, seen + 60)}`);
    seen += m[0].length;
    if (m[1]) {
      assert.equal(cur.tag, m[1].toLowerCase(), `닫는 태그 짝 </${m[1]}>`);
      assert.ok(cur.parent, '여는 태그 없이 닫음');
      cur = cur.parent;
    } else if (m[2]) {
      const attrs: Record<string, string> = {};
      for (const a of (m[3] ?? '').matchAll(/([^\s=]+)(?:="([^"]*)")?/g))
        attrs[a[1]] = decode(a[2] ?? '');
      const el: El = { tag: m[2].toLowerCase(), attrs, kids: [], text: '', parent: cur };
      cur.kids.push(el);
      if (!m[4] && !VOID.has(el.tag)) cur = el;
    } else if (m[5]) {
      const s = decode(m[5]);
      for (let p: El | null = cur; p; p = p.parent) p.text += s;
    }
  }
  assert.equal(seen, html.length, '끝까지 읽지 못했다');
  assert.equal(cur, root, '닫히지 않은 태그');
  return root;
}

const all = (n: El): El[] => [n, ...n.kids.flatMap(all)];
const cls = (n: El) => (n.attrs.class ?? '').split(/\s+/).filter(Boolean);
const path = (n: El): El[] => (n.parent ? [...path(n.parent), n] : [n]);

/** n 부터 위로 stop 바로 아래까지(자기 포함) — stop 안이 아니면 던진다 */
function upTo(n: El, stop: El): El[] {
  const out: El[] = [];
  let p: El | null = n;
  for (; p && p !== stop; p = p.parent) out.push(p);
  assert.equal(p, stop, '카드 밖의 요소');
  return out;
}

/** 가장 가까운 공통 조상 */
function common(nodes: El[]): El {
  const ps = nodes.map(path);
  let i = 0;
  while (ps.every((p) => p[i] !== undefined && p[i] === ps[0][i])) i++;
  return ps[0][i - 1];
}

/** row 의 바로 아래 자식 중 n 을 품은 것 */
function itemOf(row: El, n: El): El {
  assert.notEqual(n, row);
  let p = n;
  while (p.parent && p.parent !== row) p = p.parent;
  assert.equal(p.parent, row, 'row 안이 아니다');
  return p;
}

/** 흐름에서 빠지거나(absolute · fixed · sticky) 자리를 옮기는(top · right · bottom · left · inset · translate) 꼴 · 음수 여백 */
const MOVED =
  /^(?:[\w-]+:)*(?:absolute|fixed|sticky|(?:top|right|bottom|left|inset|start|end)-.+|-?translate-.+|-m[trblxyse]?-.+|-space-[xy]-.+)$/;

// ── 자료 — 소유자 화면의 카드(#2402) 와 갈래 ─────────────────────────────────────────────────────────────────
const noop = () => {};
const BASE: Meta = {
  id: 2402,
  workspaceId: 'mcp_hub',
  agentId: 'mcp_hub-mcp-hub-a',
  template: 'design-report',
  name: 'hub-backlog',
  title: '허브 백로그 — 남은 일 전수 (2026-11-14 정리판 51)',
  createdAt: '2026-11-14T07:00:00.000Z',
  versions: 79,
  project: 'mcp-hub',
  favorite: 1,
};

function props(over: Partial<Meta> = {}, extra: Partial<CardProps> = {}): CardProps {
  const r = { ...BASE, ...over };
  return {
    r,
    fav: !!r.favorite,
    tone: undefined,
    onOpen: noop,
    onToggleFav: noop,
    onEditStatus: r.name ? noop : undefined, // 목록과 같다 — 상태 표를 받았고 name 이 있을 때만
    editor: null,
    edgeAfter: false,
    ...extra,
  };
}

interface Case {
  name: string;
  props: CardProps;
  /** 화면에 보일 제목 글(라벨 표시자를 뺀 것) */
  shown: string;
  star: boolean;
  status: boolean;
}

const LONG =
  '`register_feature_guide_repo_with_a_very_long_identifier_name` 이 Windows 경로에서 저장소를 못 찾는다 — 재현 · 원인 · 고친 것';

const CASES: Case[] = [
  {
    name: '소유자 화면(★ 켬 · 상태 단추 · v79)',
    props: props(),
    shown: BASE.title,
    star: true,
    status: true,
  },
  { name: '★ 끔(☆)', props: props({ favorite: 0 }), shown: BASE.title, star: true, status: true },
  {
    name: '상태 배지 셋(결정 대기 · 멈춤? · 다시 볼 날 지남)',
    props: props({
      status: 'awaiting_decision',
      statusLabel: '결정 대기',
      stalled: true,
      reviewOverdue: true,
      statusReviewAt: '2026-11-01',
    }),
    shown: BASE.title,
    star: true,
    status: true,
  },
  {
    name: '숨김(종료) — ★ 없음 · 상태 단추만',
    props: props({ hidden: true, status: 'closed', statusLabel: '종료' }),
    shown: BASE.title,
    star: false,
    status: true,
  },
  {
    name: '이름 없음 — ★ · 상태 단추 없음',
    props: props({ name: null, favorite: 0 }),
    shown: BASE.title,
    star: false,
    status: false,
  },
  {
    name: '상태 표를 아직 못 받음 — ★ 만',
    props: props({}, { onEditStatus: undefined }),
    shown: BASE.title,
    star: true,
    status: false,
  },
  {
    name: '긴 제목(띄어쓰기 없는 코드 이름)',
    props: props({ title: LONG }),
    shown: LONG.replace(/`/g, ''),
    star: true,
    status: true,
  },
  {
    name: '큰 번호(#1234567)',
    props: props({ id: 1234567 }),
    shown: BASE.title,
    star: true,
    status: true,
  },
];

function checkHead(c: Case) {
  const L = t().reports.cards;
  const html = renderToStaticMarkup(createElement(ReportCard, c.props));
  const card = all(parse(html)).find((n) => n.attrs.role === 'button');
  assert.ok(card, `${c.name}: 카드(role=button)가 없다`);
  const inCard = all(card).filter((n) => n !== card);
  const title = inCard.find((n) => n.text === c.shown); // 가장 바깥 칸(먼저 나온다)
  const num = inCard.filter((n) => n.text === `#${c.props.r.id}`).at(-1); // 가장 안쪽 칸
  const star = inCard.find((n) => n.tag === 'button' && 'aria-pressed' in n.attrs);
  const status = inCard.find((n) => n.tag === 'button' && n.text === L.statusButton);
  assert.ok(title, `${c.name}: 제목 칸이 없다`);
  assert.ok(num, `${c.name}: 번호 칸이 없다`);
  assert.equal(!!star, c.star, `${c.name}: ★ 단추 ${c.star ? '있어야' : '없어야'} 한다`);
  assert.equal(!!status, c.status, `${c.name}: 상태 단추 ${c.status ? '있어야' : '없어야'} 한다`);
  const parts = [title, num, star, status].filter((n): n is El => !!n);

  // ① 흐름 안 — 카드까지의 조상(자기 포함)에 띄우기 · 자리 옮기기 · 음수 여백이 없다
  for (const n of parts)
    for (const p of upTo(n, card)) {
      const bad = cls(p).filter((k) => MOVED.test(k));
      assert.deepEqual(
        bad,
        [],
        `${c.name}: "${n.text}" 의 조상 <${p.tag} class="${p.attrs.class ?? ''}"> 가 흐름 밖 · 자리 옮김 — 번호와 겹칠 수 있다`,
      );
    }
  //    넷이 한 가로 flex 줄에 — 가장 가까운 공통 조상
  const row = common(parts);
  assert.ok(
    cls(row).includes('flex') && !cls(row).includes('flex-col'),
    `${c.name}: 제목 · 번호 · 단추의 공통 조상이 가로 flex 줄이 아니다 — <${row.tag} class="${row.attrs.class ?? ''}">`,
  );

  // ② 제목 칸만 줄어든다 · 번호 · 단추 칸은 안 줄어든다
  const titleItem = itemOf(row, title);
  assert.ok(
    cls(titleItem).includes('min-w-0'),
    `${c.name}: 제목 칸이 줄어들지 못한다(min-w-0 없음)`,
  );
  assert.ok(
    cls(titleItem).includes('break-words'),
    `${c.name}: 제목의 긴 낱말이 줄을 못 바꾼다(break-words 없음)`,
  );
  for (const n of [num, star, status]) {
    if (!n) continue;
    const item = itemOf(row, n);
    assert.notEqual(item, titleItem, `${c.name}: "${n.text}" 가 제목 칸 안에 있다`);
    assert.ok(
      cls(item).some((k) => k === 'shrink-0' || k === 'flex-shrink-0'),
      `${c.name}: "${n.text}" 칸이 줄어든다(shrink-0 없음)`,
    );
  }

  // ③ 순서(탭 순서 ★ → 상태) · 읽기 이름 그대로
  const order = all(card);
  const idx = parts.map((n) => order.indexOf(n));
  assert.deepEqual(
    idx,
    [...idx].sort((a, b) => a - b),
    `${c.name}: 순서 = 제목 → #id → ★ → 상태`,
  );
  if (star) {
    assert.equal(star.attrs['aria-pressed'], String(c.props.fav));
    assert.equal(star.attrs.title, c.props.fav ? L.unfav : L.pinFav);
    assert.equal(star.text, c.props.fav ? '★' : '☆');
  }
  if (status) assert.equal(status.attrs.title, L.editStatusTitle);
}

for (const lang of ['ko', 'en'] as const) {
  describe(`카드 머리 ${lang} — 번호 · ★ · 상태가 겹칠 수 없는 꼴`, () => {
    before(async () => {
      await setLang(lang);
    });
    after(async () => {
      await setLang('ko');
    });

    test('사전이 그 언어다(상태 단추 글)', () => {
      assert.equal(t().reports.cards.statusButton, lang === 'ko' ? '상태' : 'Status');
    });
    for (const c of CASES) test(c.name, () => checkHead(c));
  });
}

describe('④ 누르기 그대로 — 단추는 제 일만 · 카드 열기로 번지지 않는다', () => {
  type Handlers = {
    onClick?: (e: unknown) => void;
    onKeyDown?: (e: unknown) => void;
    role?: string;
    'aria-pressed'?: boolean;
    children?: ReactNode;
  };
  const propsOf = (e: ReactElement) => e.props as Handlers;
  /** 그린 결과가 아니라 요소 나무 — 손잡이(onClick · onKeyDown)를 직접 부른다(ReportCard 는 훅이 없다) */
  function hostEls(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
    if (Array.isArray(node)) for (const k of node) hostEls(k as ReactNode, out);
    else if (isValidElement(node)) {
      out.push(node);
      hostEls(propsOf(node).children, out);
    }
    return out;
  }

  test('★ = onToggleFav 한 번 · 상태 = onEditStatus 한 번 · 둘 다 번지지 않음 · 카드 누르기 · Enter · Space = 열기', () => {
    const calls: string[] = [];
    const els = hostEls(
      ReportCard(
        props(
          {},
          {
            onOpen: () => calls.push('open'),
            onToggleFav: () => calls.push('fav'),
            onEditStatus: () => calls.push('status'),
          },
        ),
      ),
    );
    const star = els.find((e) => e.type === 'button' && propsOf(e)['aria-pressed'] !== undefined);
    const status = els.find(
      (e) => e.type === 'button' && propsOf(e).children === t().reports.cards.statusButton,
    );
    const card = els.find((e) => propsOf(e).role === 'button');
    assert.ok(star && status && card, '★ · 상태 단추 · 카드');
    let stopped = 0;
    let prevented = 0;
    const ev = (key = '') => ({
      key,
      stopPropagation: () => stopped++,
      preventDefault: () => prevented++,
    });
    propsOf(star).onClick?.(ev());
    propsOf(status).onClick?.(ev());
    assert.deepEqual(calls, ['fav', 'status']);
    assert.equal(stopped, 2, '단추 누르기가 카드(열기)로 번지지 않는다');
    propsOf(card).onClick?.(ev());
    propsOf(card).onKeyDown?.(ev('Enter'));
    propsOf(card).onKeyDown?.(ev(' '));
    propsOf(card).onKeyDown?.(ev('a'));
    assert.deepEqual(calls, ['fav', 'status', 'open', 'open', 'open']);
    assert.equal(prevented, 2, 'Enter · Space 만 기본 동작을 막는다');
  });
});
