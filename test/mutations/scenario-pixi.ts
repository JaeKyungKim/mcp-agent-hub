// The drawing engine of the Scenarios tab (hub-ui/src/components/scenarios/pixi.ts · loadPixi.ts) — hub-ui/test/scenario-pixi.test.ts
// Guards: the measured version stays pinned · only one file imports pixi.js and only import() reaches it · the CSP does not have to change ·
//   no string is read as HTML · 3D from a graphics card or 2D, nothing else · a failed download can be tried again and tells the band
// Run = npm run mutate -- scenario-pixi
import type { MutationBundle } from './types';

const P = 'hub-ui/src/components/scenarios/pixi.ts';
const L = 'hub-ui/src/components/scenarios/loadPixi.ts';

export default {
  about: 'PixiJS in the dashboard — pinned, downloaded only for a game, no change to the CSP, no string read as HTML',
  tests: ['hub-ui/test/scenario-pixi.test.ts'],
  mutations: [
    {
      id: 'PX1',
      name: 'the version is given as a range — an update arrives without being measured',
      edits: [{ file: 'hub-ui/package.json', from: '"pixi.js": "8.24.0"', to: '"pixi.js": "^8.24.0"' }],
      expect: [/^① /],
    },
    {
      id: 'PX2',
      name: 'a second file imports pixi.js on its own',
      edits: [{ file: L, from: "import { noteChunkError } from '../../frame/newBuild';", to: "import { noteChunkError } from '../../frame/newBuild';\nimport 'pixi.js';" }],
      expect: [/pixi\.js is imported by one file/],
    },
    {
      id: 'PX3',
      name: 'the loader imports the engine at once — every tab downloads it',
      edits: [
        { file: L, from: "import { noteChunkError } from '../../frame/newBuild';", to: "import { noteChunkError } from '../../frame/newBuild';\nimport * as engine from './pixi';" },
        { file: L, from: "once(() => import('./pixi'))", to: 'once(() => Promise.resolve(engine))' },
      ],
      expect: [/reached by import\(\) alone/],
    },
    {
      id: 'PX4',
      name: 'unsafe-eval is left out — PixiJS builds functions from strings and the CSP stops it',
      edits: [{ file: P, from: "import 'pixi.js/unsafe-eval';\n", to: '' }],
      expect: [/unsafe-eval is the first import/],
    },
    {
      id: 'PX5',
      name: 'pictures are read in a worker made from a blob: address, which the CSP refuses',
      edits: [{ file: P, from: 'loadTextures.config.preferWorkers = false', to: 'loadTextures.config.preferWorkers = true' }],
      expect: [/pictures are read on the page/],
    },
    {
      id: 'PX6',
      name: 'HTMLText is handed out — text an agent wrote becomes HTML',
      edits: [
        { file: P, from: 'GraphicsContext, loadTextures,', to: 'GraphicsContext, HTMLText, loadTextures,' },
        { file: P, from: 'export { Container, Graphics,', to: 'export { HTMLText, Container, Graphics,' },
      ],
      expect: [/exactly these names are handed out/],
    },
    {
      id: 'PX7',
      name: 'svg() keeps reading its string as HTML on one of the two classes',
      edits: [{ file: P, from: 'for (const c of [Graphics, GraphicsContext])', to: 'for (const c of [Graphics])' }],
      expect: [/svg\(\) throws before it reads the string/],
    },
    {
      id: 'PX8',
      name: 'software 3D is accepted — several times the processor time of 2D',
      edits: [{ file: P, from: 'failIfMajorPerformanceCaveat: true', to: 'failIfMajorPerformanceCaveat: false' }],
      expect: [/^⑤ /],
    },
    {
      id: 'PX9',
      name: 'PixiJS chooses by itself — WebGPU, which nobody measured, comes in',
      edits: [{ file: P, from: "preference: ['webgl', 'canvas'], ", to: '' }],
      expect: [/^⑤ /],
    },
    {
      id: 'PX10',
      name: 'the event, DOM and accessibility layers are loaded on top of the page',
      edits: [{ file: P, from: 'skipExtensionImports: true, ', to: '' }],
      expect: [/^⑤ /],
    },
    {
      id: 'PX11',
      name: 'a failed download is remembered — the game cannot be opened again without reloading the page',
      edits: [{ file: L, from: '      load = null;\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'PX12',
      name: 'a replaced file is not told to the "new version" band',
      edits: [{ file: L, from: "      noteChunkError(e, 'game');\n", to: '' }],
      expect: [/^⑥ /],
    },
  ],
} satisfies MutationBundle;
