// Downloads the drawing engine (./pixi) the first time a game is opened — a part of the build of its own, like mermaid in the reports.
import { noteChunkError } from '../../frame/newBuild';

/** One download shared by everyone who asks. A failed one is forgotten, so opening the game again tries again; when a newer dashboard has
 *  replaced the file, the "new version" band says so. */
export function once<T>(get: () => Promise<T>): () => Promise<T> {
  let load: Promise<T> | null = null;
  return () =>
    (load ??= get().catch((e: unknown) => {
      load = null;
      noteChunkError(e, 'game');
      throw e;
    }));
}

export const loadPixi = once(() => import('./pixi'));
/** What ./pixi hands out — other files take their types from here */
export type Pixi = Awaited<ReturnType<typeof loadPixi>>;
