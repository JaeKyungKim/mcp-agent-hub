// The pictures of a game that the hub draws by itself (src/scenarios/still.ts · shown.ts).
//   ① point for point what PixiJS draws of the same scene on the page
//   ② several scenes in one picture: as many as there is room for, each at its place
//   ③ after a change, only the scenes that look different
//   ④ what nobody has drawn is a box · half-transparent points · a PNG without colour
//
// How the pictures of ① were taken (test/fixtures/scenario-stills.json): a page with the dashboard's gameStage.ts, looks.ts and pixi.ts, opened in
// a headless Chrome under the dashboard's CSP. For every scene `stage.draw(peek(doc, scene), 0)` with less motion switched on, then
// `renderer.extract.pixels` of the scene alone, without the bar above it. The moments are from the demos of the samples: something flies, a door
// has been opened, a rule has changed how the hero looks, and nothing blinks. When the page draws something else on purpose, take them again.
import './setup-testdb';
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { processImage, storeImage } from '../src/api/routes/images';
import { peek, type GameDoc, type GameState, type LookObject, type ScenarioDoc } from '../src/scenarios/engine';
import { show } from '../src/scenarios/shown';
import { gridFor, MOST_SIDE } from '../src/scenarios/still';
import { oddRoom, room, sample, SAMPLES, words } from './scenario-kit';

const TAKEN: { scenes: Record<string, Record<string, string>>; moments: { game: string; looks: string; state: GameState }[] } = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'scenario-stills.json'), 'utf8'),
);

/** Puts a PNG into the image store and answers its number */
async function upload(png: Buffer): Promise<string> {
  const r = await processImage(png);
  assert.ok(r.ok);
  assert.equal(storeImage(r.img, {}).full, undefined);
  return r.img.id;
}
interface Points {
  w: number;
  h: number;
  rgb: Buffer;
}
async function points(png: Buffer | undefined): Promise<Points> {
  assert.ok(png, 'there is no picture');
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 3);
  return { w: info.width, h: info.height, rgb: data };
}
/** Size and points, the way the fixture has them */
const sum = ({ w, h, rgb }: Points): string => `${w}x${h} ${createHash('sha256').update(rgb).digest('hex').slice(0, 24)}`;
const at = ({ w, rgb }: Points, x: number, y: number): number[] => [...rgb.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
/** A part of a picture */
function part(p: Points, x: number, y: number, w: number, h: number): Buffer {
  return Buffer.concat(Array.from({ length: h }, (_, j) => p.rgb.subarray(((y + j) * p.w + x) * 3, ((y + j) * p.w + x + w) * 3)));
}

const games = new Map<string, { doc: GameDoc; objects: LookObject[] }>();
before(async () => {
  const tiles = await upload(readFileSync(join(__dirname, '..', 'src', 'scenarios', 'samples', 'tiles.png')));
  for (const n of SAMPLES) {
    const { scenario, objects } = sample(n);
    if (scenario.kind === 'game') games.set(n, { doc: scenario, objects: objects.map((o) => (o.how === 'sheet' ? { ...o, image: tiles } : o)) });
  }
  const { scenario, objects } = oddRoom();
  games.set('odd-room', { doc: scenario, objects });
  const night = words('night-meadow');
  games.set('night-meadow', { doc: night.scenario as GameDoc, objects: night.objects });
});

describe('① the same points as PixiJS', () => {
  for (const [name, scenes] of Object.entries(TAKEN.scenes))
    test(name, async () => {
      const { doc, objects } = games.get(name)!;
      assert.deepEqual(Object.keys(scenes), doc.scenes.map((s) => s.id));
      for (const id of Object.keys(scenes)) {
        const { names, left, png } = await show({ doc, objects }, { only: id });
        assert.deepEqual([names, left], [[id], []]);
        assert.equal(sum(await points(png)), scenes[id], `${name}: ${id} does not look like on the page`);
      }
    });
  test('there is one of every game among the samples', () => assert.deepEqual([...games.keys()].sort(), Object.keys(TAKEN.scenes).sort()));

  test('moments in the middle of a game: enemies between two cells, something in the air, an opened door, a hero who looks different', async () => {
    assert.ok(TAKEN.moments.some((m) => m.state.shots.length) && TAKEN.moments.some((m) => Object.keys(m.state.opened).length) && TAKEN.moments.some((m) => m.state.hero.look));
    for (const { game, looks, state } of TAKEN.moments) {
      const { names, png } = await show(games.get(game)!, { only: '', stopped: state });
      assert.deepEqual([names, sum(await points(png))], [[`${state.scene}(시연이 멈춘 순간)`], looks], `${game}: ${state.scene}`);
    }
  });
});

describe('② several in one picture', () => {
  test('they stand where the names say, twice as large as they were drawn', async () => {
    const { doc, objects } = games.get('our-game')!;
    const all = await show({ doc, objects });
    const p = await points(all.png);
    assert.deepEqual([p.w, p.h, all.left], [1030, 1426, []]);
    assert.deepEqual(all.names, ['field · cave', 'beach · lake', 'hall · bats', 'lair · vault']);
    for (const [i, row] of all.names.entries())
      for (const [j, id] of row.split(' · ').entries()) {
        // by itself it has 3 points for each of a drawing, here 2: the middle one of the three is in both
        const one = await points((await show({ doc, objects }, { only: id })).png);
        assert.deepEqual([one.w, one.h], [768, 528]);
        const small = part(p, j * 518, i * 358, 512, 352);
        const [cols, rows] = doc.size;
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) assert.deepEqual([...small.subarray((y * 32 * 512 + x * 32) * 3, (y * 32 * 512 + x * 32) * 3 + 3)], at(one, x * 48, y * 48), `${id}: cell ${x}, ${y}`);
      }
    assert.deepEqual([at(p, 514, 10), at(p, 100, 354)], [[128, 128, 128], [128, 128, 128]], 'there is no line between them');
  });

  test('no side is longer than what a model sees in full, and as many scenes as possible are in it', () => {
    for (const size of [[8, 6], [10, 7], [16, 11], [24, 16], [24, 6], [8, 16]] as [number, number][])
      for (const n of [1, 2, 3, 4, 5, 7, 8, 12, 13, 24, 60]) {
        const g = gridFor(size, n);
        const [w, h] = [g.across * (size[0] * g.cell + 6) - 6, g.down * (size[1] * g.cell + 6) - 6];
        assert.ok(w <= MOST_SIDE && h <= MOST_SIDE, `${size} × ${n}: ${w} × ${h}`);
        assert.equal(g.cell, n === 1 ? 16 * Math.round(48 / size[0]) : 32, `${size} × ${n}`);
        const more = Math.min(MOST_SIDE - w, MOST_SIDE - h);
        assert.ok(g.across * g.down >= n || more < Math.max(size[0], size[1]) * 32 + 6, `${size} × ${n}: there was room for more`);
        assert.ok((g.across - 1) * g.down < n || g.across === 1, `${size} × ${n}: a column stands empty`);
      }
    assert.deepEqual([2, 4, 8, 12].map((n) => gridFor([16, 11], n)).map((g) => [g.across, g.down]), [[1, 2], [2, 2], [2, 4], [3, 4]]);
  });

  test('scenes there is no room for are named', async () => {
    const big = room([], {}, { size: [24, 16], start: { scene: 's0', at: [2, 2] } });
    const map = ['#'.repeat(24), ...Array<string>(14).fill(`#${'.'.repeat(22)}#`), '#'.repeat(24)];
    big.scenes = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, map }));
    const { names, left } = await show({ doc: big, objects: [] });
    assert.deepEqual([names, left], [['s0 · s1', 's2 · s3', 's4 · s5'], ['s6', 's7', 's8']]);
  });
});

describe('③ only what looks different', () => {
  const change = (doc: GameDoc, f: (d: GameDoc) => void): GameDoc => {
    const d = structuredClone(doc);
    f(d);
    return d;
  };
  test('one cell, one thing, one drawing — and nothing when nobody could see it', async () => {
    const { doc, objects } = games.get('our-game')!;
    const before = { doc, objects };
    const seen = async (now: ScenarioDoc, o = objects) => (await show({ doc: now, objects: o }, { before })).names;
    assert.deepEqual(await seen(doc), []);
    assert.deepEqual(await seen(change(doc, (d) => (d.scenes[1].rules = []))), [], 'a rule is not to be seen');
    assert.deepEqual(await seen(change(doc, (d) => (d.scenes[0].map[4] = d.scenes[0].map[4].replace('.', ',')))), ['field']);
    assert.deepEqual(await seen(change(doc, (d) => (d.scenes[2].things![0].at = [5, 4]))), ['beach']);
    const redrawn = objects.map((o) => (o.name === 'dragon' && o.how === 'pixels' ? { ...o, palette: Object.fromEntries(Object.keys(o.palette).map((k) => [k, '#ff0000'])) } : o));
    assert.deepEqual(await seen(doc, redrawn), ['lair']);
    assert.deepEqual(await seen(change(doc, (d) => d.scenes.push({ ...d.scenes[7], id: 'attic' }))), ['attic'], 'a new scene');
  });

  test('the moment a demo stopped at comes first', async () => {
    const { doc, objects } = games.get('opus-library')!;
    const stopped = peek(doc, doc.scenes[1].id);
    stopped.hero.x += 1;
    const { names, png } = await show({ doc, objects }, { before: { doc, objects }, stopped });
    assert.deepEqual(names, [`${doc.scenes[1].id}(시연이 멈춘 순간)`]);
    const [now, then] = [await points(png), await points((await show({ doc, objects }, { only: doc.scenes[1].id })).png)];
    assert.ok(!now.rgb.equals(then.rgb), 'it shows the scene, not the moment');
  });
});

describe('④ what is not an ordinary drawing', () => {
  const FLOOR: LookObject = { name: 'floor', how: 'pixels', palette: { a: '#0a141e' }, poses: { idle: [Array<string>(16).fill('a'.repeat(16))] } };
  test('nobody has drawn it: a dark box with an amber line, as large as it will be', async () => {
    const doc = room([], { things: [{ cast: 'lamp', at: [7, 3] }, { cast: 'crab', at: [2, 2] }] }, {});
    doc.cast.crab.size = 2;
    const p = await points((await show({ doc, objects: [FLOOR] })).png);
    assert.equal(p.w, 800);
    const [amber, dark, floor] = [[245, 158, 11], [32, 41, 55], [10, 20, 30]];
    // the lamp: cell 7, 3 — one point of floor, one of amber, then dark. A point of a drawing is 5 × 5 here.
    assert.deepEqual([0, 5, 10].map((d) => at(p, 7 * 80 + d, 3 * 80 + 40)), [floor, amber, dark]);
    assert.deepEqual([0, 5, 10, 80, 150, 155].map((d) => at(p, 2 * 80 + d, 2 * 80 + 60)), [floor, amber, dark, dark, amber, floor]);
  });

  test('half-transparent points of a PNG let the ground through; one without colours is grey', async () => {
    const [w, h] = [32, 16];
    const rgba = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set(i % w < 16 ? [200, 100, 50, 128] : [200, 100, 50, 0], i * 4);
    const glass = await upload(await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
    const grey = await upload(await sharp(Buffer.alloc(16 * 16, 90), { raw: { width: 16, height: 16, channels: 1 } }).png().toBuffer());
    const sheet = (name: string, image: string, col = 0): LookObject => ({ name, how: 'sheet', image, cell: [16, 16], poses: { idle: [[col, 0]] } });
    const doc = room([], { things: [{ cast: 'lamp', at: [7, 3] }, { cast: 'coin', at: [2, 2] }, { cast: 'crab', at: [6, 1] }] }, {});
    const p = await points((await show({ doc, objects: [FLOOR, sheet('lamp_off', glass), sheet('coin', glass, 1), sheet('crab', grey)] })).png);
    assert.deepEqual([at(p, 7 * 80 + 40, 3 * 80 + 40), at(p, 2 * 80 + 40, 2 * 80 + 40), at(p, 6 * 80 + 40, 80 + 40)], [[105, 60, 40], [10, 20, 30], [90, 90, 90]]);
  });
});
