// A game being played: turns the clock and what is held down into steps of the engine, sixty a second. In a demo the engine's pilot does the
// pressing, in the very same steps as when the hub played it at saving, so that a demo that came through there comes through here.
import { countdowns, HZ, newGame, pilot, step, type GameDoc, type GameState, type Input, type Memory } from './engine';
import { newSeed, Run, type Mode } from './run';
import { usesOf } from './uses';

/** act = swing the blade, turn a page of speech */
export type Key = 'up' | 'down' | 'left' | 'right' | 'act';

/** The seed the hub plays its rehearsal with */
const SEED = 7;
/** Letters of speech that appear in a second */
const LETTERS = 38;
/** After a pause the game goes on where it was; it does not catch up. Seconds. */
const MOST_AT_ONCE = 0.1;
/** A step may come this much early. Pictures arrive about sixty times a second, not exactly: without it every small delay would leave one of
 *  them without a step and the next with two, which looks like stumbling. Seconds. */
const EARLY = 0.002;
/** The last picture stands this long after the end, then nothing moves any more. Seconds. */
const END = 2;

export class GameRun extends Run {
  readonly doc: GameDoc;
  st: GameState;
  private calm: boolean;
  private memory: Memory = {};
  /** what a person's game begins with, a new one every time */
  private readonly seed: () => number;
  private readonly held = new Set<Key>();
  /** `act` was pressed and nothing has answered to it yet */
  private fresh = false;
  /** the page of speech whose letters a press has brought out at once */
  private whole: GameState['say'] = null;
  /** what has been pressed to be used: the next step takes it */
  private readonly wanted: string[] = [];
  private rest = 0;
  private shown = '';

  constructor(doc: GameDoc, mode: Mode, calm = false, seed = newSeed) {
    super(doc.demo, mode);
    this.doc = doc;
    this.calm = calm;
    this.seed = seed;
    this.st = this.first();
  }

  /** The demo is the one the hub played: nothing in it is left to chance. A person never gets the same game twice. */
  private first(): GameState {
    return this.mode === 'demo' ? newGame(this.doc, SEED, true) : newGame(this.doc, this.seed());
  }

  /** From here on it is a person's game: what is left to chance may go wrong */
  private takeOver(): void {
    if (this.mode === 'play') return;
    this.mode = 'play';
    this.st.demo = false;
    this.st.miss = 0;
    this.st.seed = this.seed();
    this.changed();
  }
  override setMode(mode: Mode): void {
    if (mode === 'play') this.takeOver();
    else super.setMode(mode);
  }

  /** Less motion: speech appears whole, not letter by letter */
  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  /** A person presses: the demo is theirs from here on */
  press(key: Key): void {
    this.takeOver();
    if (key === 'act' && !this.held.has(key)) this.fresh = true;
    this.held.add(key);
  }
  release(key: Key): void {
    this.held.delete(key);
  }
  /** A person presses the button of something in `use`, or its key. While it cannot be used — it rests, something is missing, somebody speaks, the
   *  scene changes — nothing comes of that, not later either, and a demo goes on. */
  use(id: string): void {
    if (this.paused || !usesOf(this.doc, this.st).some((u) => u.id === id && u.ready)) return;
    this.takeOver();
    this.wanted.push(id);
  }
  /** The keys of a window that lost the focus never come up */
  releaseAll(): void {
    this.held.clear();
    this.fresh = false;
    this.wanted.length = 0;
  }

  restart(): void {
    this.st = this.first();
    this.memory = {};
    this.releaseAll();
    this.rest = 0;
    this.reset();
    this.changed();
  }

  override get demoOver(): boolean {
    return this.st.over !== null || super.demoOver;
  }

  /** How many letters of the speech are out */
  get spoken(): number {
    const { say } = this.st;
    if (!say) return 0;
    return this.calm || this.whole === say ? say.text.length : Math.min(say.text.length, Math.floor(say.t * LETTERS));
  }

  /** Nothing moves any more: the story has been told, or the demo is over while something is still put off. The hub looked no further than the last
   *  order, and a time limit is not to run out on somebody who only reads that the demo is over. It goes on for the person who takes over. */
  private get still(): boolean {
    const { over, say, move, waits } = this.st;
    return over ? over.t > END : this.mode === 'demo' && this.demoOver && !say && !move && Boolean(waits?.length);
  }

  /** Plays on by this much of the clock. True when there is something new to draw. */
  advance(secs: number): boolean {
    if (this.paused || this.still) return false;
    this.rest += Math.min(secs, MOST_AT_ONCE);
    let stepped = false;
    while (this.rest >= 1 / HZ - EARLY) {
      const input = this.mode === 'demo' ? this.piloted() : this.pressed();
      if (this.still) {
        // the pilot has just found that no order is left, or that one cannot be carried out
        this.tellNews();
        break;
      }
      step(this.doc, this.st, input);
      this.rest -= 1 / HZ;
      stepped = true;
    }
    if (stepped) this.tellNews();
    return stepped;
  }

  private piloted(): Input {
    if (this.st.over) return {}; // whatever orders are left, the story is told
    for (;;) {
      // with no order left, speech that is still open is read to its end
      const order = this.order;
      const next = pilot(this.doc, this.st, order ?? 'wait 0', this.memory);
      if ('stuck' in next) {
        this.stuck = next.stuck;
        return {};
      }
      if (!('done' in next)) return next;
      if (order === undefined) return {};
      // as at saving: finishing an order takes no time, the next one starts within the same step
      this.at += 1;
      this.memory = {};
    }
  }

  private pressed(): Input {
    const down = (k: Key) => this.held.has(k);
    const { say } = this.st;
    let ok = false;
    // one press turns one page: the first brings out the rest of the letters, the next one closes it
    if (say && this.fresh) {
      if (this.spoken < say.text.length) {
        this.whole = say;
        this.fresh = false;
      } else if (say.t > 0.25) {
        ok = true;
        this.fresh = false;
        this.held.delete('act');
      }
    }
    const hit = !say && (this.fresh || down('act'));
    if (hit) this.fresh = false;
    return { dx: Number(down('right')) - Number(down('left')), dy: Number(down('down')) - Number(down('up')), hit, ok, use: this.wanted.shift() };
  }

  /** The panel beside the game and the buttons under it show a few things only; the page is told when one of them has changed, not sixty times a
   *  second. Seconds that are left count as whole ones. */
  private tellNews(): void {
    const { st } = this;
    const last = st.log.at(-1);
    const seen = JSON.stringify([st.has, last?.note, usesOf(this.doc, st), countdowns(st)]);
    const now = [st.scene, st.hero.hp, st.hero.max, seen, st.foes.length, last?.t, st.log.length, this.at, this.stuck?.[0], st.say?.text, st.say?.by, st.over?.win].join('|');
    if (now === this.shown) return;
    this.shown = now;
    this.changed();
  }
}
