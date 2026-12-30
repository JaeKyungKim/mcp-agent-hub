// An app being worked: by its demo, one order after another, or by a person. The engine says what a press, a typed letter and a second do
// (./engine), but it has no clock. This keeps whose turn it is and lets the time go by:
//   · a person works it: real time. What has gone by until a press goes by before the press, and one timer waits for what comes next by itself.
//   · its demo works it: only as long as an order "wait" says, as at the hub. In front of a press it rests, so that one can see what is pressed.
//   · nobody can see it, a window of the page is in front of it, or the demo is over: it stands still, and goes on from there.
import { APP_SECS, carryOut, dueIn, firstMoment, newApp, ORDER_SECS, orderOf, pass, tap, type, type AppDoc, type AppOrder, type AppState, type Spot } from './engine';
import { newSeed, Run, type Mode } from './run';

/** Milliseconds that only ever go on, and a call once so many of them have gone by — which gives back how to call it off */
export interface Clock {
  now: () => number;
  after: (ms: number, call: () => void) => () => void;
}
const REAL: Clock = {
  now: () => performance.now(),
  after: (ms, call) => {
    const id = setTimeout(call, ms);
    return () => clearTimeout(id);
  },
};

/** The engine counts in thousandths of a second */
const inMs = (secs: number): number => Math.round(secs * 1000);

export class AppRun extends Run {
  readonly doc: AppDoc;
  st: AppState;
  private readonly clock: Clock;
  private readonly seed: () => number;
  /** the page shows it, and can be seen itself */
  private watched = false;
  /** the reading of the clock until which the time has gone by · null = it stands still */
  private since: number | null = null;
  /** milliseconds until the order that is due is carried out: what is left of a wait, or of the rest in front of a press */
  private left = 0;
  private callOff: (() => void) | null = null;

  constructor(doc: AppDoc, mode: Mode, { clock = REAL, seed = newSeed }: { clock?: Clock; seed?: () => number } = {}) {
    super(doc.demo, mode);
    this.doc = doc;
    this.clock = clock;
    this.seed = seed;
    this.st = this.first();
    this.begin();
  }

  /** A demo starts exactly as it did at the hub, a person with luck of their own */
  private first(): AppState {
    return this.mode === 'demo' ? (firstMoment(this.doc) as AppState) : newApp(this.doc, this.seed());
  }

  /** The order that is due · null = nobody knows it · undefined = there is none, or a person works the app */
  private get due(): AppOrder | null | undefined {
    return this.mode === 'demo' && this.order !== undefined ? orderOf(this.order) : undefined;
  }

  /** What the demo is about to press or type into — shown before it does, so that a person can follow */
  get aim(): string | null {
    const o = this.due;
    return o && 'id' in o ? o.id : null;
  }
  /** … and where on it, when the order says so. What is outside means the edge: that is where it is pressed. */
  get aimAt(): Spot | null {
    const o = this.due;
    const on = (n: number) => Math.min(100, Math.max(0, n));
    return o?.verb === 'tap' && o.at ? [on(o.at[0]), on(o.at[1])] : null;
  }

  // ─── what can happen ─────────────────────────────

  /** The page shows the app, or does not any more: only while a person can see it the time goes by */
  watch(on: boolean): void {
    this.settle(() => {
      this.watched = on;
    });
  }
  override pause(on: boolean): void {
    this.settle(() => super.pause(on));
  }

  /** The order that is due, at once — of a wait all that is left of it */
  next(): void {
    this.settle(() => {
      if (!this.paused && this.due !== undefined) this.carryOn();
    });
  }

  /** A person presses or types: the demo is theirs from here on. `at` = where on a picture; without it in its middle */
  tap(id: string, at?: Spot): void {
    this.byHand(() => tap(this.doc, this.st, id, at));
  }
  type(id: string, text: string): void {
    this.byHand(() => type(this.doc, this.st, id, text));
  }
  private byHand(does: () => void): void {
    this.settle(() => {
      this.takeOver();
      does();
      this.changed();
    });
  }

  override setMode(mode: Mode): void {
    this.settle(() => {
      if (mode === 'demo') {
        this.mode = mode;
        return this.anew();
      }
      this.takeOver();
      this.changed();
    });
  }
  /** From here on a person decides, and chance does: a demo leaves nothing to it */
  private takeOver(): void {
    if (this.mode === 'play') return;
    this.mode = 'play';
    Object.assign(this.st, { demo: false, miss: 0, seed: this.seed() });
  }

  restart(): void {
    this.settle(() => this.anew());
  }
  private anew(): void {
    this.st = this.first();
    this.reset();
    this.begin();
    this.changed();
  }

  // ─── the time ─────────────────────────────

  /** Whatever happens to the app: first the time goes by that has gone by until now, then it happens, then the timer is set for what comes next */
  private settle(happens?: () => void): void {
    this.goBy();
    happens?.();
    this.callOff?.();
    this.callOff = null;
    if (!this.watched || this.paused) {
      this.since = null;
      return;
    }
    if (this.since === null) {
      this.since = this.clock.now();
      // whoever comes back has to see once more what is about to be pressed · of a wait only the rest is left
      if (this.due?.verb !== 'wait') this.left = inMs(APP_SECS);
    }
    const ms = this.until();
    if (ms !== null) this.callOff = this.clock.after(ms, () => this.settle());
  }

  /** Milliseconds until something happens by itself · null = nothing will */
  private until(): number | null {
    const next = dueIn(this.st);
    const soon = next === null ? null : inMs(next);
    if (this.mode === 'play') return soon;
    const o = this.due;
    if (o === undefined) return null;
    return o?.verb === 'wait' && soon !== null ? Math.min(soon, this.left) : this.left;
  }

  /** Lets the time go by that has gone by on the clock */
  private goBy(): void {
    if (this.since === null) return;
    const ms = Math.floor(this.clock.now() - this.since); // what is less than a thousandth of a second goes by the next time
    this.since += ms;
    if (this.mode === 'play') return this.letBy(ms);
    const o = this.due;
    if (o === undefined) return;
    const by = Math.min(ms, this.left);
    this.left -= by;
    // the app hears of it only when the demo waits, not when it rests
    if (o?.verb === 'wait') this.letBy(by);
    if (this.left === 0) this.carryOn();
  }

  private letBy(ms: number): void {
    const next = dueIn(this.st);
    pass(this.doc, this.st, ms / 1000);
    if (next !== null && inMs(next) <= ms) this.changed(); // something has come of it
  }

  private carryOn(): void {
    if (this.due?.verb === 'wait') {
      this.letBy(this.left);
      this.at += 1;
    } else {
      const r = carryOut(this.doc, this.st, this.order ?? '');
      if (r.ok) this.at += 1;
      else this.stuck = r.why;
    }
    this.begin();
    this.changed();
  }

  /** Makes ready for the order that is due now. A miss takes no time: it is carried out on the way to the next one. */
  private begin(): void {
    while (this.due?.verb === 'miss') {
      carryOut(this.doc, this.st, this.order ?? '');
      this.at += 1;
    }
    const o = this.due;
    // a wait this long stops the demo at the hub as well, before it has begun
    if (o?.verb === 'wait' && o.secs > ORDER_SECS) this.stuck = ['orderTooLong', ORDER_SECS];
    this.left = inMs(o?.verb === 'wait' ? o.secs : APP_SECS);
  }
}
