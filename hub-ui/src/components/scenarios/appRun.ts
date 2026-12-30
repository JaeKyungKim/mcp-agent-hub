// An app being worked: by its demo, one order after another, or by a person. The engine says what a press and a typed letter do (./engine); this
// only keeps whose turn it is.
import { newApp, tap, type, type AppDoc, type AppState } from './engine';
import { Run, type Mode } from './run';

/** One order of a demo: "tap <id>" or "type <id> <text>" — read as the hub reads it when it plays the demo at saving */
export function orderOf(line: string): { verb: 'tap' | 'type'; id: string; text: string } | null {
  const m = /^\s*(tap|type)\s+(\S+)(?:\s(.*))?$/s.exec(line);
  return m && { verb: m[1] as 'tap' | 'type', id: m[2], text: m[3] ?? '' };
}

export class AppRun extends Run {
  readonly doc: AppDoc;
  st: AppState;

  constructor(doc: AppDoc, mode: Mode) {
    super(doc.demo, mode);
    this.doc = doc;
    this.st = newApp(doc);
  }

  /** What the demo is about to press or type into — shown before it does, so that a person can follow */
  get aim(): string | null {
    return this.mode === 'demo' && this.order !== undefined ? (orderOf(this.order)?.id ?? null) : null;
  }

  /** The next order of the demo */
  next(): void {
    const line = this.order;
    if (this.paused || this.mode !== 'demo' || line === undefined) return;
    const o = orderOf(line);
    const r = !o ? { ok: false as const, why: ['badOrder', line] as ['badOrder', string] } : o.verb === 'tap' ? tap(this.doc, this.st, o.id) : type(this.doc, this.st, o.id, o.text);
    if (r.ok) this.at += 1;
    else this.stuck = r.why;
    this.changed();
  }

  /** A person presses or types: the demo is theirs from here on */
  tap(id: string): void {
    this.mode = 'play';
    tap(this.doc, this.st, id);
    this.changed();
  }
  type(id: string, text: string): void {
    this.mode = 'play';
    type(this.doc, this.st, id, text);
    this.changed();
  }

  restart(): void {
    this.st = newApp(this.doc);
    this.reset();
    this.changed();
  }
}
