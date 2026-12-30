// The dashboard plays scenarios by the hub's own rules (src/components/scenarios/engine.ts is a door into ../src/scenarios/engine, not a copy).
//   ① through the door stands the very same code
//   ② nothing else of the dashboard reaches into the server's folder — it is not made for the browser
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as door from '../src/components/scenarios/engine';
import * as hub from '../../src/scenarios/engine';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

test('① the dashboard has the engine of the hub itself: every name, and the same functions behind them', () => {
  // Node adds these two when a CommonJS file is imported (the hub's package is one) — they are not names of the engine
  const names = (m: object) => Object.keys(m).filter((k) => k !== 'default' && k !== 'module.exports').sort();
  assert.ok(names(hub).length > 20);
  assert.deepEqual(names(door), names(hub));
  for (const k of names(hub) as (keyof typeof hub)[]) assert.equal(door[k], hub[k], k);
});

test('② one file reaches out of the dashboard for code, and only for the engine', () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n)) files.push(p);
    }
  };
  walk(SRC);
  assert.ok(files.length > 100);
  const out: string[] = [];
  for (const f of files)
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const to = relative(SRC, resolve(dirname(f), m[1])).replace(/\\/g, '/');
      if (to.startsWith('..') && !to.endsWith('.json')) out.push(`${relative(SRC, f).replace(/\\/g, '/')} → ${to}`);
    }
  assert.deepEqual(out, ['components/scenarios/engine.ts → ../../src/scenarios/engine']);
});
