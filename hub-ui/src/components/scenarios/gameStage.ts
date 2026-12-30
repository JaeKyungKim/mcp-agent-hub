// Draws a moment of a game with PixiJS: the scene, whoever is in it, the bar with the hearts, the time that runs out, the speech and the end.
// Nothing here decides anything — the engine has done that, and placing.ts says where everything stands. The drawings come from looks.ts.
//
// The picture is always about 768 points wide, whatever the size of the map, so that the bar and the speech have the same room in every game.
// On a phone the page shows it at half that width: `ui` makes the letters larger by as much, so that they can still be read.
import { countdowns, tileIn, type GameDoc, type GameState } from './engine';
import type { Pixi } from './loadPixi';
import { POINTS, wrap, type Frame, type Looks } from './looks';
import { moved, placed, spread, STEP } from './placing';

type Made<K extends 'Container' | 'Graphics' | 'Sprite' | 'Text' | 'Texture'> = InstanceType<Pixi[K]>;

/** Height of the bar above the scene */
export const BAR = 96;
/** Points across one cell: a whole multiple of the drawings, and about 768 points for a whole map */
export const cellFor = (cols: number): number => POINTS * Math.min(6, Math.max(2, Math.round(768 / POINTS / cols)));
export const stageSize = (doc: GameDoc): { width: number; height: number } => ({ width: doc.size[0] * cellFor(doc.size[0]), height: doc.size[1] * cellFor(doc.size[0]) + BAR });

/** Hearts drawn one by one; more of them than this become a number */
const MOST_HEARTS = 10;
/** Things carried that the bar has room for — the panel beside the game lists all of them */
const MOST_CARRIED = 3;
const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
/** Countdowns there is room for — again the panel lists all of them — and the seconds from which on one of them has another colour */
const MOST_COUNTDOWNS = 3;
const HURRY = 10;
/** Seconds from black to the next scene */
const LIGHT = 0.25;
/** Seconds in which the ring of a strike spreads */
const RING = 0.35;

/** The colours of the bar and the boxes */
export interface Ink {
  base: number;
  surface: number;
  line: number;
  strong: number;
  muted: number;
  mark: number;
  good: number;
  heart: number;
}
export interface StageOptions {
  /** letters larger by this much */
  ui: number;
  /** less motion: no sliding, no fading, nothing bobs or blinks */
  calm: boolean;
  font: string;
  /** width of a text in points */
  measure: (text: string, size: number, bold: boolean) => number;
  /** `times` = how many of something, short: "×3" · "×20만" · `secs` = seconds that are left */
  words: { won: string; lost: string; again: string; times: (n: number) => string; secs: (n: number) => string };
  ink: Ink;
}

/** The things of the bar: what the blade needs, what is counted, and what has a drawing */
export function carriedInBar(doc: GameDoc, looks: Looks): { key: string; look: string | null; counted: boolean }[] {
  const { hero } = doc.cast;
  return Object.entries(doc.has ?? {})
    .map(([key, first]) => {
      const look = key === hero.needs ? (hero.blade ?? key) : (doc.cast[key]?.look ?? key);
      return { key, look: looks.get(look) ? look : null, counted: typeof first === 'number' };
    })
    .filter((x) => x.look !== null || x.counted || x.key === hero.needs)
    .slice(0, MOST_CARRIED);
}

export class GameStage {
  readonly root: Made<'Container'>;
  readonly width: number;
  readonly height: number;
  private readonly pixi: Pixi;
  private readonly doc: GameDoc;
  private readonly looks: Looks;
  private readonly o: StageOptions;
  private readonly cell: number;
  private readonly textures = new Map<Frame, Made<'Texture'>>();

  private readonly world: Made<'Container'>;
  private readonly here: TileLayer;
  private readonly next: TileLayer;
  private readonly actors: Made<'Container'>;
  private readonly puffs: Made<'Graphics'>;
  private readonly dark: Made<'Graphics'>;
  private readonly clocks: Made<'Container'>;
  private readonly bar: Made<'Container'>;
  private readonly box: Made<'Container'>;
  private readonly end: Made<'Container'>;
  private barKey = '';
  private clockKey = '[]';
  private speech: { say: GameState['say']; text: Made<'Text'>; lines: string; more: Made<'Graphics'> } | null = null;
  private endKey = '';
  /** when the last fade had gone all the way to black */
  private darkAt = -1;

  constructor(pixi: Pixi, doc: GameDoc, looks: Looks, options: StageOptions) {
    this.pixi = pixi;
    this.doc = doc;
    this.looks = looks;
    this.o = options;
    this.cell = cellFor(doc.size[0]);
    ({ width: this.width, height: this.height } = stageSize(doc));
    const box = () => new pixi.Container();
    this.root = box();
    this.world = box();
    this.world.y = BAR;
    const texture = (f: Frame) => this.textureOf(f);
    this.here = new TileLayer(pixi, doc, looks, this.cell, texture);
    this.next = new TileLayer(pixi, doc, looks, this.cell, texture);
    this.actors = box();
    this.puffs = new pixi.Graphics();
    this.world.addChild(this.here.box, this.next.box, this.actors, this.puffs);
    this.dark = new pixi.Graphics().rect(0, 0, this.width, this.height - BAR).fill(0x000000);
    this.dark.y = BAR;
    this.clocks = box();
    this.bar = box();
    this.box = box();
    this.end = box();
    this.root.addChild(this.world, this.dark, this.clocks, this.bar, this.box, this.end);
  }

  /** `spoken` = how many letters of the speech are out */
  draw(st: GameState, spoken: number): void {
    this.drawScene(st);
    this.drawActors(st);
    this.drawClocks(st);
    this.drawBar(st);
    this.drawSpeech(st, spoken);
    this.drawEnd(st);
  }

  destroy(): void {
    this.root.destroy({ children: true });
    for (const t of this.textures.values()) t.destroy(true);
    this.textures.clear();
  }

  private textureOf(f: Frame): Made<'Texture'> {
    let t = this.textures.get(f);
    if (!t) {
      // a texture of this stage alone — kept out of PixiJS's cache for the whole page, so that nothing is left when the game is closed
      t = this.pixi.Texture.from(f, true);
      t.source.scaleMode = 'nearest';
      this.textures.set(f, t);
    }
    return t;
  }

  private drawScene(st: GameState): void {
    const { calm } = this.o;
    const beat = calm ? 0 : Math.floor(st.t * 2);
    this.here.fill(st, st.scene, beat);
    const slide = !calm && st.move?.how === 'slide' && st.move.dir ? st.move : null;
    const [w, h] = [this.width, this.height - BAR];
    this.next.box.visible = slide !== null;
    if (slide?.dir) {
      const [ux, uy] = STEP[slide.dir];
      this.next.fill(st, slide.to, beat);
      this.next.box.position.set(ux * w, uy * h);
      this.world.position.set(-ux * w * moved(st), BAR - uy * h * moved(st));
    } else this.world.position.set(0, BAR);

    if (st.move?.how === 'fade' && !calm) {
      this.dark.alpha = moved(st);
      this.darkAt = st.t;
    } else this.dark.alpha = this.darkAt < 0 || st.t < this.darkAt ? 0 : Math.max(0, 1 - (st.t - this.darkAt) / LIGHT);
  }

  private drawActors(st: GameState): void {
    const all = placed(this.doc, st, this.o.calm);
    all.forEach((p, i) => {
      const f = this.looks.frame(p.look, { pose: p.pose, t: p.t, still: p.still, box: { words: p.words, size: p.size } });
      const s = (this.actors.children[i] as Made<'Sprite'> | undefined) ?? this.actors.addChild(new this.pixi.Sprite());
      s.texture = this.textureOf(f);
      s.anchor.set(0.5);
      s.position.set(Math.round(p.x * this.cell), Math.round(p.y * this.cell));
      s.scale.set((spread(f.width, p.size, POINTS) * this.cell) / POINTS);
      s.rotation = p.turn ?? 0;
      s.alpha = p.alpha ?? 1;
      s.tint = p.hurt ? 0xff8080 : 0xffffff;
      s.visible = true;
    });
    for (const s of this.actors.children.slice(all.length)) s.visible = false;

    this.puffs.clear();
    const c = this.cell;
    const { calm, ink } = this.o;
    for (const f of st.fx)
      if (f.kind === 'puff' && f.t < 0.45) {
        const far = c * f.size * (0.2 + (calm ? 0.2 : f.t));
        for (let i = 0; i < 6; i++) this.puffs.circle(f.x * c + Math.cos((i / 3) * Math.PI) * far, f.y * c + Math.sin((i / 3) * Math.PI) * far, c * f.size * 0.16 * (1 - f.t * 2));
        this.puffs.fill({ color: ink.strong, alpha: 0.9 });
      } else if (f.kind === 'strike' && f.t < RING) {
        // as far as it reaches, quick at first · with less motion it is there at once, faint, and gone again
        const left = 1 - f.t / RING;
        const far = calm ? f.r : 0.4 + (f.r - 0.4) * (1 - left * left);
        // light on dark, so that it is seen on every ground
        for (const [width, color] of [[0.2, ink.base], [0.1, ink.strong]]) this.puffs.circle(f.x * c, f.y * c, far * c).stroke({ width: width * c, color, alpha: calm ? 0.4 : left });
      }
  }

  /** What runs out, right below the bar: its words and the seconds that are left. Of more than there is room for, those that are over first. */
  private drawClocks(st: GameState): void {
    const all = st.over ? [] : countdowns(st);
    const last = all.map((x) => x.secs).sort((a, b) => a - b)[MOST_COUNTDOWNS - 1] ?? Infinity;
    const shown = all.filter((x) => x.secs <= last).slice(0, MOST_COUNTDOWNS);
    const key = JSON.stringify(shown);
    if (key === this.clockKey) return;
    this.clockKey = key;
    for (const x of this.clocks.removeChildren()) x.destroy({ children: true });
    const { ink, ui, words, measure } = this.o;
    const size = 16 * ui;
    const pad = size * 0.8;
    const h = size * 1.75;
    const [left, right] = [16, this.width - 16];
    let [x, y] = [left, BAR + 10];
    for (const { text, secs } of shown) {
      const rest = ` ${words.secs(secs)}`;
      const said = this.cut(text, size, true, right - left - 2 * pad - measure(rest, size, true)) + rest;
      const w = measure(said, size, true) + 2 * pad;
      if (x > left && x + w > right) [x, y] = [left, y + h + 6];
      const hurry = secs <= HURRY;
      const line = this.text(said, x + pad, y + h / 2, size, hurry ? ink.base : ink.strong, true);
      line.anchor.set(0, 0.5);
      this.clocks.addChild(new this.pixi.Graphics().roundRect(x, y, w, h, h / 2).fill({ color: hurry ? ink.mark : ink.base, alpha: 0.92 }).stroke({ width: 2, color: hurry ? ink.mark : ink.line }), line);
      x += w + 8;
    }
  }

  private text(words: string, x: number, y: number, size: number, color: number, bold = false): Made<'Text'> {
    const t = new this.pixi.Text({ text: words, style: { fontFamily: this.o.font, fontSize: size, fill: color, fontWeight: bold ? '700' : '500' }, resolution: 2 });
    t.position.set(x, y);
    return t;
  }

  /** The words cut to a width, with "…" where something is missing */
  private cut(words: string, size: number, bold: boolean, width: number): string {
    const fits = (s: string) => this.o.measure(s, size, bold) <= width;
    if (fits(words)) return words;
    const letters = [...words];
    while (letters.length && !fits(`${letters.join('')}…`)) letters.pop();
    return letters.length ? `${letters.join('')}…` : '';
  }

  private drawBar(st: GameState): void {
    const key = `${st.scene}|${st.hero.hp}/${st.hero.max}|${JSON.stringify(st.has)}`;
    if (key === this.barKey) return;
    this.barKey = key;
    for (const x of this.bar.removeChildren()) x.destroy({ children: true });
    const { ink, ui } = this.o;
    const w = this.width;
    this.bar.addChild(new this.pixi.Graphics().rect(0, 0, w, BAR).fill(ink.base).rect(0, BAR - 3, w, 3).fill(ink.line));

    // from the right: hearts, what is carried — the name of the scene gets what is left
    let right = w - 20;
    if (Object.values(this.doc.cast).some((c) => c.role === 'enemy')) right = this.hearts(st, right) - 20;
    const carried = carriedInBar(this.doc, this.looks);
    const wide = carried.length * 72 - 12;
    const from = right - wide;
    // in the middle when there is room, as long as the name does not need it
    const name = this.doc.scenes.find((s) => s.id === st.scene)?.name ?? st.scene;
    const big = 21 * ui;
    const small = 15;
    // with larger letters the bar has room for one line — the title stands above the game anyway
    const titled = ui === 1;
    const named = Math.max(this.o.measure(name, big, true), titled ? this.o.measure(this.doc.title, small, false) : 0);
    const x0 = Math.min(from, Math.max((w - wide) / 2, 20 + named + 24));
    carried.forEach((c, i) => this.slot(st, c, x0 + i * 72));
    const room = (carried.length ? x0 : right) - 20 - 16;
    const line = this.text(this.cut(name, big, true, room), 20, titled ? 32 : BAR / 2, big, ink.strong, true);
    line.anchor.set(0, 0.5);
    this.bar.addChild(line);
    if (titled) this.bar.addChild(this.text(this.cut(this.doc.title, small, false, room), 20, 50, small, ink.muted));
  }

  /** One thing that is carried or not: its drawing, or its name while it has none, and how many */
  private slot(st: GameState, { key, look, counted }: ReturnType<typeof carriedInBar>[number], x: number): void {
    const { ink } = this.o;
    const n = st.has[key];
    const has = n === true || Number(n) > 0;
    this.bar.addChild(new this.pixi.Graphics().roundRect(x, 12, 60, 68, 8).fill(ink.surface).stroke({ width: 2, color: has ? ink.mark : ink.line }));
    if (look === null) {
      const size = 12;
      const lines = wrap(this.doc.names?.[key] ?? key, (s) => this.o.measure(s, size, true) <= 54).slice(0, counted ? 2 : 4);
      const t = this.text(lines.join('\n'), x + 30, counted ? 34 : 46, size, has ? ink.strong : ink.muted, true);
      t.style.align = 'center';
      t.style.lineHeight = 15;
      t.anchor.set(0.5);
      this.bar.addChild(t);
    } else {
      // not carried yet: faint, so that one sees what there is to find
      const f = this.looks.frame(look, { still: true });
      const s = new this.pixi.Sprite(this.textureOf(f));
      s.anchor.set(0.5);
      s.position.set(x + 30, counted ? 36 : 46);
      s.scale.set(Math.max(1, Math.floor(40 / Math.max(f.width, f.height))));
      s.alpha = has ? 1 : 0.25;
      this.bar.addChild(s);
    }
    if (counted) {
      const many = this.o.words.times(Number(n));
      // a large one is a little smaller, so that it stays inside its box
      const t = this.text(many, x + 56, 78, Math.min(14, (14 * 50) / this.o.measure(many, 14, true)), ink.strong, true);
      t.anchor.set(1);
      this.bar.addChild(t);
    }
  }

  /** Draws the hearts up to `right` and says where they begin */
  private hearts(st: GameState, right: number): number {
    const { hp, max } = st.hero;
    const { ink } = this.o;
    const one = (x: number, color: number, half: boolean) => {
      const g = new this.pixi.Graphics();
      HEART.forEach((row, y) =>
        [...row].forEach((on, i) => {
          if (on === '1' && !(half && i > 3)) g.rect(x + i * 4, 15 + y * 4, 4, 4);
        }),
      );
      this.bar.addChild(g.fill(color));
    };
    if (max > MOST_HEARTS) {
      const t = this.text(`${hp} / ${max}`, right, 12, 21, ink.strong, true);
      t.anchor.set(1, 0);
      this.bar.addChild(t);
      const x = right - this.o.measure(`${hp} / ${max}`, 21, true) - 38;
      one(x, ink.heart, false);
      return x;
    }
    const left = right - max * 34 + 6;
    for (let i = 0; i < max; i++) {
      one(left + i * 34, ink.line, false);
      if (hp - i > 0) one(left + i * 34, ink.heart, hp - i < 1);
    }
    return left;
  }

  private drawSpeech(st: GameState, spoken: number): void {
    const { say } = st;
    if (this.speech?.say !== say) {
      for (const x of this.box.removeChildren()) x.destroy({ children: true });
      this.speech = say ? this.openSpeech(say, st) : null;
    }
    if (!say || !this.speech) return;
    const { text, lines, more } = this.speech;
    const n = Math.ceil((spoken / say.text.length) * lines.length);
    if (text.text.length !== n) text.text = lines.slice(0, n);
    more.visible = spoken >= say.text.length;
  }

  private openSpeech(say: NonNullable<GameState['say']>, st: GameState): NonNullable<GameStage['speech']> {
    const { ink, ui, measure } = this.o;
    const w = this.width - 48;
    const pad = 22;
    const who = say.by ? this.doc.cast[say.by] : undefined;
    const left = pad + (who ? 84 : 0);
    // as large as it can be read well — smaller only for a speech that would cover the scene
    const most = this.height - BAR - 60;
    let size = 21 * ui;
    let lines: string[];
    for (;;) {
      lines = wrap(say.text, (s) => measure(s, size, false) <= w - left - pad);
      if (lines.length * size * 1.5 <= most || size <= 14) break;
      size -= 2;
    }
    const h = Math.max(108, lines.length * size * 1.5 + 2 * pad);
    const y = this.height - h - 24;
    this.box.addChild(new this.pixi.Graphics().roundRect(24, y, w, h, 10).fill({ color: ink.base, alpha: 0.94 }).stroke({ width: 3, color: ink.strong }));
    if (who && say.by) {
      const f = this.looks.frame((say.by === 'hero' && st.hero.look) || who.look, { still: true, box: { words: this.doc.names?.[say.by] ?? say.by, size: 1 } });
      const s = new this.pixi.Sprite(this.textureOf(f));
      s.anchor.set(0.5);
      s.position.set(24 + 54, y + h / 2);
      s.scale.set(64 / Math.max(f.width, f.height));
      this.box.addChild(s);
    }
    const text = this.text('', 24 + left, y + (h - lines.length * size * 1.5) / 2, size, ink.strong);
    text.style.lineHeight = size * 1.5;
    // all letters are out: a press goes on
    const x = 24 + w - 26;
    const more = new this.pixi.Graphics().poly([x, y + h - 22, x + 14, y + h - 22, x + 7, y + h - 12]).fill(ink.mark);
    this.box.addChild(text, more);
    return { say, text, lines: lines.join('\n'), more };
  }

  private drawEnd(st: GameState): void {
    const { over } = st;
    const key = over ? `${over.win} ${over.text}` : '';
    if (key !== this.endKey) {
      this.endKey = key;
      for (const x of this.end.removeChildren()) x.destroy({ children: true });
      if (over) {
        const { ink, ui, words, measure } = this.o;
        const [w, h] = [this.width, this.height - BAR];
        this.end.addChild(new this.pixi.Graphics().rect(0, BAR, w, h).fill({ color: ink.base, alpha: 0.8 }));
        // a story that is lost may have its own words for it
        const said = over.win ? over.text : over.text || words.lost;
        // as large as there is room for between the bar and the middle
        let size = 32 * ui;
        let lines: string[];
        for (;;) {
          lines = wrap(said, (s) => measure(s, size, true) <= w - 80);
          if (lines.length * size * 1.35 <= h / 2 - 8 || size <= 14) break;
          size -= 2;
        }
        const title = this.text(lines.join('\n'), w / 2, BAR + h / 2 - 8, size, over.win ? ink.mark : ink.strong, true);
        title.style.align = 'center';
        title.style.lineHeight = size * 1.35;
        title.anchor.set(0.5, 1);
        const small = this.text(over.win ? words.won : words.again, w / 2, BAR + h / 2 + 14, 18 * ui, ink.strong);
        small.anchor.set(0.5, 0);
        this.end.addChild(title, small);
      }
    }
    this.end.alpha = over ? (this.o.calm ? 1 : Math.min(1, over.t * 2)) : 0;
  }
}

/** The tiles of one scene: a sprite for each cell, kept and given another texture when the scene changes */
class TileLayer {
  readonly box: Made<'Container'>;
  private readonly tiles: Made<'Sprite'>[] = [];
  private key = '';
  private readonly doc: GameDoc;
  private readonly looks: Looks;
  private readonly texture: (f: Frame) => Made<'Texture'>;
  private readonly cell: number;

  constructor(pixi: Pixi, doc: GameDoc, looks: Looks, cell: number, texture: (f: Frame) => Made<'Texture'>) {
    this.doc = doc;
    this.looks = looks;
    this.texture = texture;
    this.cell = cell;
    this.box = new pixi.Container();
    const [cols, rows] = doc.size;
    for (let i = 0; i < cols * rows; i++) {
      const s = new pixi.Sprite();
      s.anchor.set(0.5);
      s.position.set(((i % cols) + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell);
      this.tiles.push(this.box.addChild(s));
    }
  }

  fill(st: GameState, scene: string, beat: number): void {
    const key = `${scene}|${beat}|${JSON.stringify(st.opened[scene] ?? 0)}`;
    if (key === this.key) return;
    this.key = key;
    const [cols] = this.doc.size;
    this.tiles.forEach((s, i) => {
      const look = this.doc.tiles[tileIn(this.doc, st, scene, i % cols, Math.floor(i / cols)) ?? ''];
      s.visible = look !== undefined;
      if (look === undefined) return;
      const f = this.looks.frame(look, { t: beat / 2, box: { words: look, size: 1 } });
      s.texture = this.texture(f);
      s.scale.set((spread(f.width, 1, POINTS) * this.cell) / POINTS);
    });
  }
}
