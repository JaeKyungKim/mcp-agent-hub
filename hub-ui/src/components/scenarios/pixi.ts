// The drawing engine of the Scenarios tab, for games only — the one file that imports pixi.js. ./loadPixi.ts downloads it with import()
// when a game is opened, so no other tab carries it.
//
// What this file settles, so that the code that draws does not have to (test/scenario-pixi.test.ts · mutations scenario-pixi):
//   · The dashboard's CSP stays as it is. PixiJS builds functions from strings, which the CSP refuses. `pixi.js/unsafe-eval` replaces them
//     with ordinary code (the name reads like the opposite) and has to be loaded before a renderer starts. PixiJS also reads pictures in a
//     worker made from a blob: address, which the CSP refuses as well → preferWorkers off.
//   · What an agent wrote is never read as HTML. HTMLText and Graphics.svg() put a string into the page with innerHTML → HTMLText is not
//     handed out and svg() throws. @pixi/layout (WebAssembly, so a different CSP) and @pixi/react are not installed.
//   · Other files use only the names exported here. A new name is added on purpose, here and in the test.
import 'pixi.js/unsafe-eval';
import { Assets, autoDetectRenderer, Container, Graphics, GraphicsContext, loadTextures, Rectangle, Sprite, Text, Texture, type Renderer } from 'pixi.js';

export { Container, Graphics, Rectangle, Sprite, Text, Texture };
export type { Renderer };

if (loadTextures.config) loadTextures.config.preferWorkers = false;

const noSvg = (): never => {
  throw new Error('svg() reads its string as HTML — draw the shape with the other Graphics calls');
};
for (const c of [Graphics, GraphicsContext]) Object.defineProperty(c.prototype, 'svg', { value: noSvg });

/**
 * A renderer with a canvas of its own. Two ways only: 3D when a graphics card does it, otherwise 2D. 3D that the processor has to work out
 * is left aside (failIfMajorPerformanceCaveat): it takes several times the processor time of 2D and never draws faster.
 * The page has its own keys, buttons and text for screen readers, so PixiJS's event, DOM and accessibility layers are not loaded.
 */
export function startRenderer(o: { width: number; height: number; background?: string; resolution?: number }): Promise<Renderer> {
  return autoDetectRenderer({ ...o, preference: ['webgl', 'canvas'], failIfMajorPerformanceCaveat: true, skipExtensionImports: true, autoDensity: true, antialias: false });
}

/** A PNG as a texture whose points stay square when it is enlarged. The parser is named: an address of the hub's image store has no
 *  extension to tell it by, and nothing is ever parsed as SVG. */
export async function loadSheet(url: string): Promise<Texture> {
  const t = await Assets.load<Texture>({ src: url, parser: 'texture' });
  t.source.scaleMode = 'nearest';
  return t;
}
