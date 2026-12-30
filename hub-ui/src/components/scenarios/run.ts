// A scenario being played: by its demo or by a person. Knows nothing of the page. The screen listens (useRun) and is drawn again when something
// it shows has changed. ./gameRun and ./appRun add what a game and an app do.
import { useSyncExternalStore } from 'react';
import type { Note } from './engine';

/** demo = the orders the agent wrote down are carried out one after another · play = a person does it */
export type Mode = 'demo' | 'play';

/** What is left to chance begins with another number whenever a person plays. The only place that makes one: a test puts its own there. */
export const newSeed = (): number => 1 + Math.floor(Math.random() * 0x7ffffffe);

export abstract class Run {
  mode: Mode;
  /** the order of the demo that is being carried out, counted from 0 */
  at = 0;
  /** why the demo cannot go on */
  stuck: Note | null = null;
  /** stands still for as long as a window of the page is in front of it */
  paused = false;
  private readonly orders: readonly string[];
  private readonly listeners = new Set<() => void>();
  private changes = 0;

  constructor(orders: readonly string[] | undefined, mode: Mode) {
    this.orders = orders ?? [];
    this.mode = this.orders.length ? mode : 'play';
  }

  /** The order that is due — undefined when none is left */
  protected get order(): string | undefined {
    return this.stuck ? undefined : this.orders[this.at];
  }
  get demoOver(): boolean {
    return this.order === undefined;
  }

  /** Back to the first moment, in the same mode */
  abstract restart(): void;

  /** The demo always runs from the beginning; a person takes over wherever it stands. */
  setMode(mode: Mode): void {
    this.mode = mode;
    if (mode === 'demo') this.restart();
    else this.changed();
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    this.changed();
  }

  protected reset(): void {
    this.at = 0;
    this.stuck = null;
  }

  protected changed(): void {
    this.changes += 1;
    for (const f of this.listeners) f();
  }
  readonly subscribe = (f: () => void): (() => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  readonly count = (): number => this.changes;
}

/** Draws the component again whenever the run has changed. Gives the number of changes so far. */
export const useRun = (run: Run): number => useSyncExternalStore(run.subscribe, run.count, run.count);
