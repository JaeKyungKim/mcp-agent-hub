// The drawings of the scenario on the screen, made once for every place that shows them.
import { useEffect, useState } from 'react';
import type { LookObject } from './engine';
import { loadLooks, type Looks } from './looks';

const made = new WeakMap<readonly LookObject[], Promise<Looks>>();

/** null until they are ready · `sheetUrl` = the address of an uploaded picture (a function that stays the same) */
export function useLooks(objects: readonly LookObject[] | null, sheetUrl: (image: string) => string): Looks | null {
  const [ready, setReady] = useState<{ of: readonly LookObject[]; looks: Looks } | null>(null);
  useEffect(() => {
    if (!objects) return;
    let alive = true;
    let wait = made.get(objects);
    if (!wait) made.set(objects, (wait = loadLooks(objects, sheetUrl)));
    void wait.then((looks) => {
      if (alive) setReady({ of: objects, looks });
    });
    return () => {
      alive = false;
    };
  }, [objects, sheetUrl]);
  return ready && ready.of === objects ? ready.looks : null;
}
