// The map of a scenario (../src/components/scenarios/mapView.ts): every scene stands once, a line goes from edge to edge without running behind a
// picture, and the words of a line cover neither a picture nor other words — to the right and downward. Pure (mutations scenario-map).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { links, tell, type AppDoc, type ScenarioDoc } from '../src/components/scenarios/engine';
import { drawMap, rounded, wide, type Box, type Point, type SceneMap } from '../src/components/scenarios/mapView';
import { TWELVE } from './scenario-kit';

const draw = (doc: ScenarioDoc, down: boolean, room = down ? 358 : 1160) => drawMap(doc, { down, room, ratio: 16 / 11, say: (by) => tell(by, 'ko') });
/** An app of screens that lead to each other as listed: "a>b" */
const net = (screens: string, ways: string, words = (to: string) => `go to ${to}`): AppDoc => ({
  kind: 'app',
  title: 'net',
  start: screens[0],
  screens: [...screens].map((id) => ({
    id,
    name: `Screen ${id}`,
    body: { col: ways.split(' ').filter((w) => w[0] === id).map((w, i) => ({ id: `${id}${i}`, button: words(w[2]), tap: [{ go: w[2] }] })) },
  })),
});
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Points of a path, close together, without the two ends that touch a picture */
function along(path: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < path.length; i++) {
    const [[ax, ay], [bx, by]] = [path[i - 1], path[i]];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2) || 1;
    for (let k = 0; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}
const inside = ([x, y]: Point, b: Box) => x > b.x + 0.5 && x < b.x + b.w - 0.5 && y > b.y + 0.5 && y < b.y + b.h - 0.5;
/** How far two paths run on top of each other, along the page */
function together(a: Point[], b: Point[]): number {
  let most = 0;
  for (let i = 1; i < a.length; i++)
    for (let k = 1; k < b.length; k++)
      for (const [u, v] of [[0, 1], [1, 0]]) {
        const [p, q, r, s] = [a[i - 1], a[i], b[k - 1], b[k]];
        // both along the same line of the page
        if (p[v] !== q[v] || r[v] !== s[v] || Math.abs(p[v] - r[v]) > 4) continue;
        most = Math.max(most, Math.min(Math.max(p[u], q[u]), Math.max(r[u], s[u])) - Math.max(Math.min(p[u], q[u]), Math.min(r[u], s[u])));
      }
  return most;
}
/** What is wrong with a map, in words */
function faults(m: SceneMap): string[] {
  const out: string[] = [];
  const box = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= m.width && b.y + b.h <= m.height;
  m.nodes.forEach((a, i) => m.nodes.slice(i + 1).forEach((b) => meet(a, b) && out.push(`${a.id} on ${b.id}`)));
  for (const n of m.nodes) if (!box(n)) out.push(`${n.id} outside`);
  m.lines.forEach((l, i) => {
    const name = `${l.from}>${l.to}`;
    if (!box(l.at)) out.push(`words of ${name} outside`);
    for (const n of m.nodes) if (meet(l.at, n)) out.push(`words of ${name} on ${n.id}`);
    m.lines.slice(i + 1).forEach((k) => {
      if (meet(l.at, k.at)) out.push(`words of ${name} on those of ${k.from}>${k.to}`);
      if (together(l.path, k.path) > 20) out.push(`${name} lies on ${k.from}>${k.to}`);
    });
    for (const n of m.nodes) if (along(l.path).some((p) => inside(p, n))) out.push(`${name} runs behind ${n.id}`);
    if (!along(l.path).some(([x, y]) => Math.abs(x - l.at.x - l.at.w / 2) < 4 && Math.abs(y - l.at.y - l.at.h / 2) < 4)) out.push(`words of ${name} off their line`);
  });
  return out;
}
const touches = ([x, y]: Point, b: Box) => x >= b.x - 0.5 && x <= b.x + b.w + 0.5 && y >= b.y - 0.5 && y <= b.y + b.h + 0.5;

describe('the map of a scenario', () => {
  test('the twelve scenarios: every scene once, every way once, each line from picture to picture — nothing on top of anything', () => {
    for (const { name, doc } of TWELVE)
      for (const down of [false, true]) {
        const m = draw(doc, down);
        assert.deepEqual(faults(m), [], `${name} ${down ? 'down' : 'right'}`);
        assert.deepEqual(m.nodes.map((n) => n.id), (doc.kind === 'game' ? doc.scenes : doc.screens).map((s) => s.id));
        assert.deepEqual(m.nodes.filter((n) => n.start).map((n) => n.id), [doc.kind === 'game' ? doc.start.scene : doc.start]);
        const of = (id: string) => m.nodes.find((n) => n.id === id)!;
        assert.deepEqual(m.lines.map((l) => [l.from, l.to, l.both, l.full]), links(doc).map((l) => [l.from, l.to, l.both, tell(l.by, 'ko')]));
        for (const l of m.lines) assert.ok(touches(l.path[0], of(l.from)) && touches(l.path.at(-1)!, of(l.to)), `${name}: ${l.from}>${l.to}`);
      }
  });

  test('any net of ways: lines that jump over columns, go back, stay in a column or cross rows find a way around', () => {
    const nets = ['a>b b>c c>a', 'a>b a>c b>c', 'a>b a>c a>d b>d c>d b>c', 'a>b b>c c>d d>a d>b', 'a>b a>c a>d d>b', 'a>b b>c c>d a>e e>d d>e', 'a>b a>c a>d a>e b>f c>f f>a e>f f>b', 'a>b b>c c>d d>e e>a e>b e>c'];
    for (const ways of nets) {
      const ids = [...new Set(ways.replace(/[> ]/g, ''))].sort().join('');
      for (const down of [false, true]) assert.deepEqual(faults(draw(net(ids, ways), down)), [], `${ways} ${down ? 'down' : 'right'}`);
    }
  });

  test('it goes to the right on a desk and down on a phone, starting at the same corner', () => {
    const { doc } = TWELVE.find((s) => s.name === 'our-game')!;
    const [right, down] = [draw(doc, false), draw(doc, true)];
    const [field, cave, beach] = [0, 1, 2].map((i) => right.nodes[i]);
    assert.ok(cave.x > field.x + field.w && cave.y === field.y && beach.x === cave.x && beach.y > cave.y);
    const [f2, c2, b2] = [0, 1, 2].map((i) => down.nodes[i]);
    assert.ok(c2.y > f2.y + f2.h && c2.x === f2.x && b2.y === c2.y && b2.x > c2.x);
    assert.ok(down.width <= 358 && down.height > down.width, `${down.width} x ${down.height}`);
  });

  test('the pictures shrink to fit the window, but never so far that they say nothing', () => {
    const { doc } = TWELVE.find((s) => s.name === 'our-game')!;
    const [small, mid, big] = [600, 1160, 4000].map((room) => draw(doc, false, room));
    assert.equal(small.nodes[0].w, 132);
    assert.ok(small.width > 600, 'what does not fit is scrolled');
    assert.ok(mid.width <= 1160 && mid.nodes[0].w > 132, `${mid.width} · ${mid.nodes[0].w}`);
    assert.equal(big.nodes[0].w, 190);
    assert.equal(big.nodes[0].h, Math.round(190 / (16 / 11)) + 48);
  });

  test('long words of a line are cut and kept whole beside it; a gap is as wide as the words in it', () => {
    const say = '아주 긴 단추의 글이 여기에 들어 있어서 선 위에 다 적을 수 없습니다';
    const m = draw(net('ab', 'a>b', () => say), false);
    assert.equal(m.lines[0].full, say);
    assert.ok([...m.lines[0].words].length <= 20 && m.lines[0].words.endsWith('…') && say.startsWith(m.lines[0].words.slice(0, -1)));
    assert.ok(m.nodes[1].x - m.nodes[0].x - m.nodes[0].w >= wide(m.lines[0].words));
    assert.ok(wide('열쇠') > wide('key'), 'Korean letters are wider');
  });

  test('one scene alone is a map too', () => {
    const m = draw(net('a', ''), false);
    assert.deepEqual([m.nodes.length, m.lines.length, faults(m)], [1, 0, []]);
  });

  test('corners are rounded, never by more than half of a side', () => {
    assert.equal(rounded([[0, 0], [40, 0]]), 'M0 0L40 0');
    assert.equal(rounded([[0, 0], [40, 0], [40, 40]]), 'M0 0L30 0Q40 0 40 10L40 40');
    assert.equal(rounded([[0, 0], [8, 0], [8, 40]]), 'M0 0L4 0Q8 0 8 10L8 40');
  });
});
