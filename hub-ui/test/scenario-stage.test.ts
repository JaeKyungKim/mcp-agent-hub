// What a game looks like (../src/components/scenarios/gameStage.ts · placing.ts · looks.ts) with a stand-in for PixiJS that only remembers what it
// was told to draw — the real one is looked at in the browser. Mutations scenario-game.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { newGame, peek, step, type GameDoc, type GameState } from '../src/components/scenarios/engine';
import { BAR, carriedInBar, cellFor, GameStage, stageSize, type StageOptions } from '../src/components/scenarios/gameStage';
import type { Pixi } from '../src/components/scenarios/loadPixi';
import { withBoxes, wrap, type Frame, type Look } from '../src/components/scenarios/looks';
import { placed, spread } from '../src/components/scenarios/placing';
import { GAMES } from './scenario-kit';

// ── a PixiJS that draws nothing ──
class Point {
  x = 0;
  y = 0;
  set(x: number, y = x) {
    this.x = x;
    this.y = y;
  }
}
class Box {
  children: Box[] = [];
  position = new Point();
  scale = new Point();
  anchor = new Point();
  visible = true;
  alpha = 1;
  rotation = 0;
  tint = 0xffffff;
  gone = false;
  set y(v: number) {
    this.position.y = v;
  }
  addChild<T extends Box>(...c: T[]): T {
    this.children.push(...c);
    return c[0];
  }
  removeChildren(): Box[] {
    return this.children.splice(0);
  }
  destroy(): void {
    this.gone = true;
    for (const c of this.children) c.destroy();
  }
}
class Shape extends Box {
  shapes: unknown[][] = [];
  private put(...a: unknown[]): this {
    this.shapes.push(a);
    return this;
  }
  clear = () => ((this.shapes = []), this);
  rect = (...a: unknown[]) => this.put('rect', ...a);
  roundRect = (...a: unknown[]) => this.put('box', ...a);
  circle = (...a: unknown[]) => this.put('circle', ...a);
  poly = (...a: unknown[]) => this.put('poly', ...a);
  fill = (...a: unknown[]) => this.put('fill', ...a);
  stroke = (...a: unknown[]) => this.put('stroke', ...a);
}
class Picture extends Box {
  texture: { of: string } | undefined;
  constructor(texture?: { of: string }) {
    super();
    this.texture = texture;
  }
}
class Words extends Box {
  text: string;
  style: Record<string, unknown>;
  constructor(o: { text: string; style: Record<string, unknown> }) {
    super();
    this.text = o.text;
    this.style = { ...o.style };
  }
}
const textures: { of: string; gone: boolean; source: Record<string, unknown> }[] = [];
const PIXI = {
  Container: Box,
  Graphics: Shape,
  Sprite: Picture,
  Text: Words,
  Texture: {
    from: (f: { of: string }) => {
      const t = { of: f.of, gone: false, source: {}, destroy: () => (t.gone = true) };
      textures.push(t);
      return t;
    },
  },
} as unknown as Pixi;

/** Drawings that are only their name */
const frame = (of: string, size = 16): Frame => ({ of, width: size, height: size }) as unknown as Frame;
const looksOf = (names: string[], sizes: Record<string, number> = {}) =>
  withBoxes(new Map(names.map((n): [string, Look] => [n, { fps: 2, poses: { idle: [frame(n, sizes[n]), frame(`${n}'`, sizes[n])] } }])), (words, size) => frame(`[${words}]`, 48 * size));

const ink = { base: 1, surface: 2, line: 3, strong: 4, muted: 5, mark: 6, good: 7, heart: 8 };
const options = (over: Partial<StageOptions> = {}): StageOptions => ({ ui: 1, calm: false, font: 'f', measure: (s, size) => s.length * size * 0.6, words: { won: 'WON', lost: 'LOST', again: 'AGAIN', times: (n) => `×${n}`, secs: (n) => `${n}s` }, ink, ...over });
const all = (b: Box): Box[] => [b, ...b.children.flatMap(all)];
const words = (b: Box) => all(b).flatMap((x) => (x instanceof Words ? [x.text] : []));

const doc: GameDoc = {
  kind: 'game',
  title: 'The title',
  size: [10, 7],
  tiles: { '.': 'floor', '#': 'wall', L: 'shut', D: 'open' },
  solid: '#L',
  names: { sword: 'Wooden sword', key: 'Key' },
  cast: { hero: { look: 'hero', needs: 'sword', blade: 'blade', hearts: 3 }, crab: { look: 'crab', role: 'enemy', move: 'still' }, dragon: { look: 'dragon', role: 'enemy', size: 2 }, elder: { look: 'elder', solid: true }, key: { look: 'key' } },
  has: { sword: true, key: 0 },
  start: { scene: 'a', at: [4, 3] },
  scenes: [
    { id: 'a', name: 'Scene A', map: ['####L#####', ...Array(5).fill('#.........'), '##########'], sides: { east: 'b' }, things: [{ cast: 'elder', id: 'elder', at: [2, 2] }] },
    { id: 'b', name: 'Scene B', map: ['##########', ...Array(5).fill('..........'), '##########'], things: [{ cast: 'crab', at: [5, 3] }] },
  ],
};
const stageOf = (d = doc, o: Partial<StageOptions> = {}, names = ['floor', 'wall', 'shut', 'open', 'hero', 'blade', 'elder', 'key']) => new GameStage(PIXI, d, looksOf(names), options(o));
const layers = (s: GameStage) => {
  const [world, dark, clocks, bar, box, end] = (s.root as unknown as Box).children;
  const [here, next, actors, puffs] = world.children;
  return { world, dark, clocks, bar, box, end, here, next, actors: actors.children as Picture[], puffs: puffs as Shape };
};
const tile = (layer: Box, x: number, y: number) => (layer.children[y * 10 + x] as Picture).texture?.of;

describe('size', () => {
  test('every map the hub accepts comes out about as wide, in whole multiples of the drawings', () => {
    for (let cols = 8; cols <= 24; cols++) {
      const cell = cellFor(cols);
      assert.equal(cell % 16, 0);
      assert.ok(cell * cols >= 600 && cell * cols <= 920, `${cols} cells: ${cell * cols}`);
    }
    assert.deepEqual(stageSize({ ...doc, size: [16, 11] }), { width: 768, height: 528 + BAR });
  });

  test('a small drawing keeps its size, a large one fills its cells', () => {
    assert.deepEqual([spread(8, 1, 16), spread(16, 1, 16), spread(32, 2, 16), spread(32, 1, 16), spread(48, 1, 16)], [1, 1, 1, 0.5, 16 / 48]);
  });
});

describe('the scene', () => {
  test('every cell shows the object of its letter, and an opened door another one', () => {
    const s = stageOf();
    const st = newGame(doc);
    s.draw(st, 0);
    const { here } = layers(s);
    assert.equal(here.children.length, 70);
    assert.deepEqual([tile(here, 0, 0), tile(here, 4, 0), tile(here, 1, 1)], ['wall', 'shut', 'floor']);
    st.opened.a = { '4,0': 'D' };
    s.draw(st, 0);
    assert.equal(tile(here, 4, 0), 'open');
  });

  test('walking off a side: the next scene slides in beside it; with less motion it stands until the scene has changed', () => {
    for (const calm of [false, true]) {
      const s = stageOf(doc, { calm });
      const st = newGame(doc);
      st.move = { to: 'b', at: [0, 3], t: 0.35, secs: 0.7, how: 'slide', dir: 'right' };
      s.draw(st, 0);
      const { world, next } = layers(s);
      assert.equal(next.visible, !calm);
      assert.equal(world.position.x, calm ? 0 : -s.width / 2);
      if (!calm) assert.deepEqual([next.position.x, tile(next, 0, 1)], [s.width, 'floor']);
      s.draw({ ...st, scene: 'b', move: null }, 0);
      assert.deepEqual([next.visible, world.position.x], [false, 0]);
    }
  });

  test('through a door: dark, then light again — with less motion neither', () => {
    for (const calm of [false, true]) {
      const s = stageOf(doc, { calm });
      const { dark } = layers(s);
      const st = newGame(doc);
      const at = (t: number, move: GameState['move'] = null) => (s.draw({ ...st, t, move }, 0), dark.alpha);
      assert.equal(at(0), 0);
      const half = at(1, { to: 'b', at: [0, 3], t: 0.225, secs: 0.45, how: 'fade' });
      assert.equal(half, calm ? 0 : 0.5);
      const after = at(1.05);
      assert.ok(calm ? after === 0 : after > 0.7 && after < 1);
      assert.equal(at(2), 0);
      assert.equal(at(0), 0, 'a game that is started over is light');
    }
  });

  test('who is there, from back to front — nobody has drawn the crab, so a box with its name stands there', () => {
    const s = stageOf();
    const st = peek(doc, 'b');
    s.draw(st, 0);
    assert.deepEqual(
      layers(s).actors.map((x) => x.texture?.of),
      ['[crab]', 'hero'],
    );
    s.draw(newGame(doc), 0);
    assert.deepEqual(
      layers(s).actors.filter((x) => x.visible).map((x) => x.texture?.of),
      ['elder', 'hero'],
    );
  });

  test('sprites and textures are used again: a minute of play leaves no more of them than a second', () => {
    const { doc: long } = GAMES.find((g) => g.name === 'our-game')!;
    const s = new GameStage(PIXI, long, looksOf([]), options());
    const st = newGame(long);
    const play = (secs: number) => {
      for (let i = 0; i < secs * 60; i++) s.draw(step(long, st, { dx: i % 120 < 60 ? 1 : -1, ok: i % 30 === 0 }), 0);
      return layers(s).actors.length;
    };
    const first = play(1);
    const made = textures.length;
    assert.equal(play(60), first);
    assert.equal(textures.length, made);
  });

  test('a strike is a ring that spreads as far as it reaches and fades; with less motion it is there at once, faint, and does not move', () => {
    const ring = (t: number, calm = false) => {
      const s = stageOf(doc, { calm });
      s.draw({ ...newGame(doc), fx: [{ kind: 'strike', x: 4.5, y: 3.5, r: 2.5, t }] }, 0);
      const { shapes } = layers(s).puffs;
      const [circle, stroke] = shapes.slice(-2);
      return shapes.length ? { x: circle[1], y: circle[2], cells: Number(circle[3]) / cellFor(10), alpha: (stroke[1] as { alpha: number }).alpha, color: (stroke[1] as { color: number }).color } : null;
    };
    const all = [0, 0.1, 0.2, 0.3, 0.34].map((t) => ring(t)!);
    assert.deepEqual([all[0].x, all[0].y, all[0].color], [4.5 * 80, 3.5 * 80, ink.strong]);
    assert.ok(all.every((r, i) => i === 0 || (r.cells > all[i - 1].cells && r.alpha < all[i - 1].alpha)), JSON.stringify(all));
    assert.ok(all[0].cells < 0.5 && all[4].cells > 2.49 && all[4].cells <= 2.5 && all[4].alpha < 0.05);
    assert.equal(ring(0.36), null);
    const calm = [0, 0.1, 0.3].map((t) => ring(t, true)!);
    assert.deepEqual(calm.map((r) => r.cells), [2.5, 2.5, 2.5]);
    assert.ok(calm.every((r) => r.alpha === calm[0].alpha && r.alpha < 0.5));
    assert.equal(ring(0.36, true), null);
  });

  test('everything is taken down with it', () => {
    textures.length = 0;
    const s = stageOf();
    s.draw(newGame(doc), 0);
    assert.ok(textures.length >= 4 && textures.every((t) => !t.gone && t.source.scaleMode === 'nearest'));
    s.destroy();
    assert.ok(textures.every((t) => t.gone) && (s.root as unknown as Box).gone);
  });
});

describe('placing', () => {
  const at = (over: Partial<GameState['hero']>, calm = false, t = 0.3) => {
    const st = newGame(doc);
    return placed(doc, { ...st, t, hero: { ...st.hero, ...over } }, calm);
  };
  test('the blade is in front of the hero, only behind when it is swung upward', () => {
    assert.deepEqual(at({ dir: 'down', swing: 0.2 }).map((p) => p.look), ['elder', 'hero', 'blade']);
    assert.deepEqual(at({ dir: 'up', swing: 0.2 }).map((p) => p.look), ['elder', 'blade', 'hero']);
    assert.deepEqual(at({ dir: 'up' }).map((p) => p.look), ['elder', 'hero']);
    const [, hero, blade] = at({ dir: 'right', swing: 0.2 });
    assert.ok(blade.x > hero.x + 0.8 && blade.turn === Math.PI / 2);
  });

  test('the hero looks the way a rule has changed it, until the next change — in the box of a speech too', () => {
    const changed = { look: 'hero_bell' };
    assert.deepEqual([at({}), at(changed), at({ ...changed, dir: 'up', swing: 0.2 })].map((all) => all.at(-1)?.look), ['hero', 'hero_bell', 'hero_bell']);
    const s = stageOf(doc, {}, ['floor', 'hero', 'hero_bell', 'elder']);
    const st = newGame(doc);
    const face = (by: string, look?: string) => {
      s.draw({ ...st, hero: { ...st.hero, look }, say: { text: 'Hm', by, t: 0 } }, 2);
      return (layers(s).box.children[1] as Picture).texture?.of;
    };
    assert.deepEqual([face('hero'), face('hero', 'hero_bell'), face('elder', 'hero_bell')], ['hero', 'hero_bell', 'elder']);
  });

  test('after a hit the hero blinks; with less motion it is only paler', () => {
    const alphas = (calm: boolean) => new Set([1, 0.95, 0.9, 0.85, 0.8].map((safe) => at({ safe }, calm).at(-1)?.alpha));
    assert.deepEqual([...alphas(false)].sort(), [0.35, 1]);
    assert.deepEqual([...alphas(true)], [0.6]);
  });

  test('with less motion nothing bobs and no drawing changes by itself', () => {
    const b = peek(doc, 'b');
    const y = (calm: boolean, t: number) => placed({ ...doc, cast: { ...doc.cast, crab: { ...doc.cast.crab, size: 2 } } }, { ...b, t }, calm)[0];
    assert.notEqual(y(false, 0.2).y, y(false, 0.4).y);
    assert.deepEqual(y(true, 0.2), y(true, 0.4));
  });
});

describe('the bar', () => {
  test('hearts only where something can hurt; a half one; more than ten become a number', () => {
    const hearts = (d: GameDoc, over: Partial<GameState['hero']>) => {
      const s = stageOf(d);
      const st = newGame(d);
      s.draw({ ...st, hero: { ...st.hero, ...over } }, 0);
      const { bar } = layers(s);
      return { shapes: bar.children.filter((x) => x instanceof Shape && x.shapes.some((a) => a[0] === 'fill' && a[1] === ink.heart)).length, words: words(bar) };
    };
    assert.equal(hearts(doc, { hp: 2.5 }).shapes, 3);
    assert.equal(hearts(doc, { hp: 2 }).shapes, 2);
    const many = hearts(doc, { hp: 11, max: 12 });
    assert.ok(many.words.includes('11 / 12') && many.shapes === 1);
    const calmDoc: GameDoc = { ...doc, cast: { hero: doc.cast.hero, elder: doc.cast.elder, key: doc.cast.key }, scenes: [doc.scenes[0]] };
    assert.equal(hearts(calmDoc, {}).shapes, 0);
  });

  test('what is carried: the blade by its drawing, counted things with their number, things nobody drew by name — three at most', () => {
    const looks = looksOf(['blade', 'key']);
    assert.deepEqual(carriedInBar(doc, looks), [
      { key: 'sword', look: 'blade', counted: false },
      { key: 'key', look: 'key', counted: true },
    ]);
    const more = { ...doc, has: { sword: true, met_elder: false, key: 0, shells: 0, coins: 0 } };
    assert.deepEqual(carriedInBar(more, looksOf([])).map((c) => [c.key, c.look]), [['sword', null], ['key', null], ['shells', null]], 'a mere fact of the story has no place in the bar');
    const s = stageOf(doc, {}, ['floor']);
    s.draw(newGame(doc), 0);
    assert.ok(words(layers(s).bar).includes('×0'));
    assert.ok(words(layers(s).bar).some((w) => w.replace('\n', ' ').startsWith('Wooden')));
  });

  test('the longest count there is stays inside its box', () => {
    for (const many of ['×9999', '×99.9만', '×9999만', '×999.9K']) {
      const s = stageOf(doc, { measure: (x, size) => [...x].reduce((w, c) => w + (c === '만' ? 1 : c === '.' ? 0.25 : 0.57) * size, 0), words: { ...options().words, times: () => many } });
      s.draw(newGame(doc), 0);
      const count = all(layers(s).bar).find((x): x is Words => x instanceof Words && x.text === many)!;
      const wide = [...many].reduce((w, c) => w + (c === '만' ? 1 : c === '.' ? 0.25 : 0.57) * Number(count.style.fontSize), 0);
      assert.ok(wide <= 50.01 && Number(count.style.fontSize) >= 11, `${many}: ${wide} wide in letters of ${count.style.fontSize}`);
    }
  });

  test('a long name of a scene is cut before it reaches the things that are carried', () => {
    const s = stageOf({ ...doc, scenes: [{ ...doc.scenes[0], name: 'A scene with a name that goes on and on for sixty letters or so' }] });
    s.draw(newGame(doc), 0);
    const name = words(layers(s).bar).find((x) => x.startsWith('A scene')) ?? '';
    const slot = all(layers(s).bar).flatMap((x) => (x instanceof Shape ? x.shapes : [])).find((a) => a[0] === 'box');
    assert.ok(name.endsWith('…'));
    assert.ok(20 + name.length * 21 * 0.6 < Number(slot?.[1]), `${name.length} letters, the first box at ${slot?.[1]}`);
  });
});

describe('time that runs out', () => {
  const waits = (...all: [show: string | undefined, left: number][]): GameState => ({ ...newGame(doc), waits: all.map(([show, left]) => ({ scene: 'a', left, secs: 60, ...(show === undefined ? {} : { show }), do: [] })) });
  const pills = (s: GameStage) =>
    layers(s).clocks.children.flatMap((x, i, list) => (x instanceof Shape ? [{ box: x.shapes[0].slice(1, 5).map(Number), color: (x.shapes[1][1] as { color: number }).color, said: (list[i + 1] as Words).text, size: Number((list[i + 1] as Words).style.fontSize) }] : []));

  test('its words and the seconds, right below the bar; another colour for the last ten; without `show` nobody hears of it', () => {
    const s = stageOf();
    s.draw(waits(['Until dawn', 12], [undefined, 3], ['Tea', 9.5]), 0);
    assert.deepEqual(pills(s).map((p) => [p.said, p.color]), [['Until dawn 12s', ink.base], ['Tea 10s', ink.mark]]);
    const [first, second] = pills(s).map((p) => p.box);
    assert.ok(first[1] > BAR && first[1] <= BAR + 12 && first[1] + first[3] < BAR + cellFor(10), 'below the bar, within the first row of the scene');
    assert.ok(second[0] > first[0] + first[2] && second[1] === first[1], 'side by side');
    s.draw(newGame(doc), 0);
    assert.deepEqual(pills(s), []);
  });

  test('it is drawn anew when a second has gone by, not in every picture', () => {
    const s = stageOf();
    s.draw(waits(['Until dawn', 12]), 0);
    const [before] = layers(s).clocks.children;
    s.draw(waits(['Until dawn', 11.5]), 0);
    assert.equal(layers(s).clocks.children[0], before);
    s.draw(waits(['Until dawn', 10.9]), 0);
    assert.ok(before.gone && pills(s)[0].said === 'Until dawn 11s');
  });

  test('three at most: those that are over first, in the order they were started — and none once the story is over', () => {
    const s = stageOf();
    const st = waits(['a', 50], ['b', 9], ['c', 40], ['d', 20], ['e', 30]);
    s.draw(st, 0);
    assert.deepEqual(pills(s).map((p) => p.said), ['b 9s', 'd 20s', 'e 30s']);
    s.draw(waits(['a', 5], ['b', 5], ['c', 5], ['d', 5]), 0);
    assert.equal(pills(s).length, 3);
    s.draw({ ...st, over: { win: false, text: '', t: 0 } }, 0);
    assert.deepEqual(pills(s), []);
  });

  test('on a phone as large as the other words, and still inside the picture: too long is cut, too many go into the next line', () => {
    const s = stageOf(doc, { ui: 1.7 });
    s.draw(waits(['Until dawn', 100], ['Until the light in the storehouse goes out and it is dark', 90], ['Tea', 80]), 0);
    const all = pills(s);
    assert.equal(all[0].size, 16 * 1.7);
    assert.match(all[1].said, /^Until the .*… 90s$/);
    for (const { box, said } of all) assert.ok(box[0] >= 0 && box[0] + box[2] <= s.width, `${said}: ${box}`);
    assert.ok(all[1].box[1] > all[0].box[1] + all[0].box[3] && all[2].box[1] > all[1].box[1], 'each in a line of its own');
  });
});

describe('speech and end', () => {
  const say = (text: string, by?: string): GameState => ({ ...newGame(doc), say: { text, by, t: 0 } });

  test('as many letters as have been spoken; the sign to go on when all are out', () => {
    const s = stageOf();
    const st = say('Take this sword.', 'elder');
    s.draw(st, 4);
    const { box } = layers(s);
    const more = box.children.at(-1)!;
    assert.deepEqual([words(box), more.visible], [['Take'], false]);
    s.draw(st, 16);
    assert.deepEqual([words(box), more.visible], [['Take this sword.'], true]);
    assert.equal((box.children[1] as Picture).texture?.of, 'elder', 'who speaks');
    s.draw({ ...st, say: null }, 0);
    assert.equal(box.children.length, 0);
  });

  test('the longest speech the hub takes stays inside the picture, on a phone too', () => {
    for (const d of [doc, { ...doc, size: [24, 6] as [number, number], scenes: doc.scenes.map((x) => ({ ...x, map: Array(6).fill('.'.repeat(24)) })) }])
      for (const ui of [1, 2.1]) {
        const s = stageOf(d, { ui });
        s.draw({ ...say('가나다 '.repeat(50).trim(), 'elder'), scene: d.scenes[0].id }, 200);
        const [, , y, , h] = (layers(s).box.children[0] as Shape).shapes[0].map(Number);
        assert.ok(y >= BAR && y + h <= s.height, `${d.size} × ${ui}: ${y} + ${h} of ${s.height}`);
      }
  });

  test('the end of a story that is lost in its own words', () => {
    const s = stageOf();
    s.draw({ ...newGame(doc), over: { win: false, text: 'The sun is up', t: 1 } }, 0);
    assert.deepEqual(words(layers(s).end), ['The sun is up', 'AGAIN']);
  });

  test('the longest end stays between the bar and the middle and is not cut, on a phone too', () => {
    const long = 'The sun is up. '.repeat(13).trim();
    for (const d of [doc, { ...doc, size: [24, 6] as [number, number], scenes: doc.scenes.map((x) => ({ ...x, map: Array(6).fill('.'.repeat(24)) })) }])
      for (const ui of [1, 2.1])
        for (const win of [true, false]) {
          const s = stageOf(d, { ui });
          s.draw({ ...newGame(doc), scene: d.scenes[0].id, over: { win, text: long, t: 1 } }, 0);
          const title = all(layers(s).end).find((x): x is Words => x instanceof Words)!;
          assert.equal(title.text.replaceAll('\n', ' '), long);
          const high = title.text.split('\n').length * Number(title.style.lineHeight);
          assert.ok(title.position.y - high >= BAR || Number(title.style.fontSize) <= 14, `${d.size} × ${ui}: ${title.position.y} - ${high}`);
        }
  });

  test('the end: its own words after a win, ours after a fall', () => {
    const s = stageOf();
    s.draw({ ...newGame(doc), over: { win: true, text: 'The lamp is lit', t: 1 } }, 0);
    assert.deepEqual(words(layers(s).end), ['The lamp is lit', 'WON']);
    s.draw({ ...newGame(doc), over: { win: false, text: '', t: 1 } }, 0);
    assert.deepEqual(words(layers(s).end), ['LOST', 'AGAIN']);
    s.draw(newGame(doc), 0);
    assert.equal(layers(s).end.children.length, 0);
  });

  test('lines are filled with whole words; one longer than a line is broken', () => {
    const fits = (n: number) => (s: string) => s.trimEnd().length <= n;
    assert.deepEqual(wrap('take this wooden sword', fits(10)), ['take this', 'wooden', 'sword']);
    assert.deepEqual(wrap('abcdefghijkl mn', fits(5)), ['abcde', 'fghij', 'kl mn']);
    assert.deepEqual(wrap('gate_shut', fits(5)), ['gate_', 'shut']);
    assert.deepEqual(wrap('', fits(5)), []);
  });
});

test('a drawing: the pose, else the resting one, else any; its frames by the clock', () => {
  const looks = withBoxes(
    new Map<string, Look>([
      ['hero', { fps: 4, poses: { idle: [frame('idle')], left: [frame('l0'), frame('l1')] } }],
      ['odd', { fps: 4, poses: { spin: [frame('spin')] } }],
    ]),
    (w, size) => frame(`[${w}] ${size}`),
  );
  const of = (f: Frame) => (f as unknown as { of: string }).of;
  assert.equal(of(looks.frame('hero', { pose: 'left', t: 0.3 })), 'l1');
  assert.equal(of(looks.frame('hero', { pose: 'left', t: 0.3, still: true })), 'l0');
  assert.equal(of(looks.frame('hero', { pose: 'up' })), 'idle');
  assert.equal(of(looks.frame('hero', { pose: 'constructor' })), 'idle');
  assert.equal(of(looks.frame('odd', {})), 'spin');
  assert.equal(of(looks.frame('nobody', { box: { words: 'Nobody', size: 2 } })), '[Nobody] 2');
  assert.equal(looks.frame('nobody', { box: { words: 'Nobody', size: 2 } }), looks.frame('other', { box: { words: 'Nobody', size: 2 } }), 'one box for one name');
});
