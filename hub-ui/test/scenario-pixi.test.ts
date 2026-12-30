// The drawing engine of the Scenarios tab (src/components/scenarios/pixi.ts) — how it gets into the dashboard, and what of it may be used.
//   ① the version is the one that was measured (pictures a second with and without a graphics card · CSP violations · captures)
//   ② one file imports pixi.js and it is reached only by import() — the other tabs do not download it
//   ③ the CSP stays as it is: unsafe-eval comes first and has replaced the functions built from strings · no picture is read in a worker
//   ④ nothing reads a string as HTML: exactly these names are handed out · svg() throws · @pixi/layout and @pixi/react are not there
//   ⑤ 3D only from a graphics card, else 2D — never WebGPU · PixiJS's event, DOM and accessibility layers stay out
//   ⑥ a failed download is forgotten, and a replaced file raises the "new version" band
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbstractRenderer, DOMAdapter, extensions, GlShaderSystem, GraphicsContext, loadTextures, type Adapter } from 'pixi.js';

import * as pixi from '../src/components/scenarios/pixi';
import { once } from '../src/components/scenarios/loadPixi';
import { newBuildSeen, resetNewBuildForTest } from '../src/frame/newBuild';

/** Before raising this: measure again (pictures a second, CSP violations, captures — with a graphics card, with software 3D, with no 3D). */
const MEASURED = '8.24.0';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const sources = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${n}`;
    if (statSync(join(ROOT, p)).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
};
const SRC = sources('src');
const having = (re: RegExp) => SRC.filter((f) => re.test(read(f)));

test('① the version is pinned to the measured one — package.json without a range, and the lock', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version: string }> };
  assert.equal(pkg.dependencies['pixi.js'], MEASURED);
  assert.equal(lock.packages['node_modules/pixi.js'].version, MEASURED);
});

describe('② downloaded only when a game is opened', () => {
  test('pixi.js is imported by one file', () => {
    assert.ok(SRC.length > 100, `only ${SRC.length} files were read`);
    assert.deepEqual(having(/['"](?:pixi\.js|@pixi\/)/), ['src/components/scenarios/pixi.ts']);
  });

  test('that file is reached by import() alone, from one loader', () => {
    assert.deepEqual(having(/['"](?:\.\/|.*\/scenarios\/)pixi['"]/), ['src/components/scenarios/loadPixi.ts']);
    const uses = [...read('src/components/scenarios/loadPixi.ts').matchAll(/.*['"]\.\/pixi['"].*/g)].map((m) => m[0].trim());
    assert.deepEqual(uses, ["export const loadPixi = once(() => import('./pixi'));"]);
  });
});

describe('③ the CSP stays as it is', () => {
  test('unsafe-eval is the first import, and the check for new Function() is gone', () => {
    const imports = [...read('src/components/scenarios/pixi.ts').matchAll(/^import .*$/gm)].map((m) => m[0]);
    assert.equal(imports[0], "import 'pixi.js/unsafe-eval';");
    const body = (o: object, name: string) => String((o as Record<string, unknown>)[name]);
    assert.doesNotMatch(body(AbstractRenderer.prototype, '_unsafeEvalCheck'), /unsafeEvalSupported/);
    assert.match(body(GlShaderSystem.prototype, '_generateShaderSync'), /Polyfill/, 'shader settings are still built from strings');
  });

  test('pictures are read on the page, not in a worker made from a blob: address', () => {
    assert.equal(loadTextures.config?.preferWorkers, false);
  });
});

describe('④ nothing reads a string as HTML', () => {
  test('exactly these names are handed out', () => {
    assert.deepEqual(Object.keys(pixi).sort(), ['Container', 'Graphics', 'Rectangle', 'Sprite', 'Text', 'Texture', 'loadSheet', 'startRenderer']);
  });

  test('svg() throws before it reads the string', () => {
    const svg = '<svg><image href="x" onerror="alert(1)"/></svg>';
    assert.throws(() => new pixi.Graphics().svg(svg), /reads its string as HTML/);
    assert.throws(() => new GraphicsContext().svg(svg), /reads its string as HTML/);
  });

  test('@pixi/layout (WebAssembly) and @pixi/react are not installed', () => {
    const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, unknown> };
    assert.deepEqual(Object.keys(lock.packages).filter((p) => /node_modules\/(?:@pixi\/|yoga-)/.test(p)), []);
  });
});

test('⑤ 3D is asked of a graphics card only, then 2D · WebGPU is never asked · the event, DOM and accessibility layers stay out', async () => {
  const asked: unknown[] = [];
  const canvas = () => ({ style: {}, addEventListener() {}, getContext: (kind: string, o?: { failIfMajorPerformanceCaveat?: boolean }) => (asked.push([kind, o?.failIfMajorPerformanceCaveat]), null) });
  const added: string[] = [];
  const add = extensions.add.bind(extensions);
  extensions.add = (...e) => (added.push(...e.map((x) => (x as { name?: string }).name ?? '?')), add(...e));
  DOMAdapter.set({
    createCanvas: canvas,
    getWebGLRenderingContext: () => class {},
    getCanvasRenderingContext2D: () => class {},
    getNavigator: () => ({ userAgent: '', gpu: { requestAdapter: () => (asked.push('webgpu'), null) } }),
  } as unknown as Adapter);
  try {
    await assert.rejects(pixi.startRenderer({ width: 16, height: 16 })); // this canvas can draw nothing — what counts is what was asked of it
  } finally {
    extensions.add = add;
  }
  assert.deepEqual(asked[0], ['webgl', true], 'software 3D would be accepted');
  assert.ok(asked.some((a) => Array.isArray(a) && a[0] === '2d'), `2D was not tried: ${JSON.stringify(asked)}`);
  assert.ok(!asked.includes('webgpu'), 'a third way of drawing that nobody measured');
  assert.deepEqual(added.filter((n) => /Accessibility|Event|DOM/.test(n)), []);
});

test('⑥ one download for all · a failed one is forgotten · a replaced file raises the band', async () => {
  resetNewBuildForTest();
  let asked = 0;
  const load = once(async () => {
    asked += 1;
    if (asked === 1) throw new TypeError('Failed to fetch dynamically imported module: https://192.0.2.1:5173/assets/pixi-abc.js');
    return 'engine';
  });
  await assert.rejects(load(), /Failed to fetch/);
  assert.equal(newBuildSeen(), 'game');
  assert.deepEqual(await Promise.all([load(), load()]), ['engine', 'engine']);
  assert.equal(asked, 2, 'the second try is shared');
  resetNewBuildForTest();
});
