// Steps inside steps. What comes later (wait) and what goes one way or the other (chance) has steps of its own, in a game and in an app alike.
// Whoever looks for something in the steps of a document goes through here, so that nothing inside is forgotten.

/** This much can be put off at once */
export const MOST_WAITS = 40;

type Holder<S> = { do?: (S | undefined)[]; else?: (S | undefined)[] };

/** Every step with those inside it, in the order they are written. A step that could not be read is left out. */
export function everyStep<S extends object>(steps: readonly (S | undefined)[] | undefined): S[] {
  const all: S[] = [];
  const walk = (some: readonly (S | undefined)[] | undefined): void => {
    for (const s of some ?? []) {
      if (!s) continue;
      all.push(s);
      walk((s as Holder<S>).do);
      walk((s as Holder<S>).else);
    }
  };
  walk(steps);
  return all;
}

/** The same with the place of each: "rules[0].do[1].else[0]" */
export function eachStep<S extends object>(steps: readonly (S | undefined)[] | undefined, at: string, look: (step: S, at: string) => void): void {
  steps?.forEach((s, i) => {
    if (!s) return;
    const here = `${at}[${i}]`;
    look(s, here);
    eachStep((s as Holder<S>).do, `${here}.do`, look);
    eachStep((s as Holder<S>).else, `${here}.else`, look);
  });
}
