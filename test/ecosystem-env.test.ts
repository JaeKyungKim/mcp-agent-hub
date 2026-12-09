// README "Configuration" is the contract for .env: every variable in that table reaches the hub when .env sets it — in the
// source install (ecosystem.config.js) and in the install package (scripts/package/ecosystem.config.js). Before 12-09 the source
// ecosystem passed a fixed list and silently dropped HUB_TLS · HUB_TRUSTED_PROXIES · HUB_ALLOWED_HOSTS · MCP_BODY_LIMIT (audit #3780 M1).
//   ① the README table is read, not copied here (a new row without a pass-through turns this red)
//   ② source: hub app gets every row · dashboard app gets HUB_HOST · ports · HUB_DATA_DIR · HUB_TLS · HUB_ALLOWED_HOSTS
//   ③ source: a .env without those keys adds nothing (the deploy's settings hash stays the same) · HUB_TOKEN is not passed (the hub no longer reads it)
//   ④ package: hub app gets every row · dashboard app gets HUB_TLS · HUB_ALLOWED_HOSTS
// Each ecosystem is loaded in a child node (fresh require · not pm2, so the live-folder guard stays out of the way).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(__dirname, '..');
const T = mkdtempSync(join(tmpdir(), 'eco-env-'));
after(() => rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const fwd = (p: string) => p.replace(/\\/g, '/');

/** Variable names in README.md "## Configuration" (rows like | `A` · `B` | default | meaning |) */
function readmeVars(): string[] {
  const md = readFileSync(join(REPO, 'README.md'), 'utf8');
  const at = md.indexOf('\n## Configuration');
  assert.ok(at > 0, 'README has a Configuration section');
  const end = md.indexOf('\n## ', at + 5);
  const vars: string[] = [];
  for (const line of md.slice(at, end).split('\n')) {
    const cell = /^\|\s*(`[A-Z_]+`(?:\s*·\s*`[A-Z_]+`)*)\s*\|/.exec(line);
    if (cell) for (const m of cell[1].matchAll(/`([A-Z_]+)`/g)) vars.push(m[1]);
  }
  assert.ok(vars.length >= 8, `README table parsed (${vars.join(' ')})`);
  return vars;
}

type App = { name: string; env: Record<string, string> };
function load(dir: string): App[] {
  const r = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(require(process.argv[1]).apps))', join(dir, 'ecosystem.config.js')], {
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, HUB_INSTALL_NODE: '' },
  });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as App[];
}
const app = (apps: App[], name: string) => {
  const a = apps.find((x) => x.name === name);
  assert.ok(a, `app ${name}`);
  return a.env;
};
/** A value per variable that is valid for both ecosystems (paths absolute and outside the package folder) */
function valueOf(k: string, base: string): string {
  if (k === 'DB_PATH') return fwd(join(base, 'data', 'hub.db'));
  if (k === 'HUB_DATA_DIR') return fwd(join(base, 'data'));
  if (k.startsWith('PORT_')) return { PORT_MCP: '14000', PORT_API: '14001', PORT_UI: '15173' }[k] ?? '1';
  return { HUB_HOST: '0.0.0.0', HUB_TLS: 'off', HUB_LANG: 'en', HUB_TRUSTED_PROXIES: '192.0.2.10', HUB_ALLOWED_HOSTS: 'hub.lan', MCP_BODY_LIMIT: '32mb' }[k] ?? `v-${k}`;
}
const UI_WANTS = ['HUB_HOST', 'PORT_UI', 'PORT_API', 'HUB_DATA_DIR', 'HUB_TLS', 'HUB_ALLOWED_HOSTS'];

test('① ② source install — every README variable set in .env reaches the hub · the dashboard gets its share', () => {
  const vars = readmeVars();
  const dir = join(T, 'src');
  mkdirSync(dir);
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(dir, 'ecosystem.config.js'));
  writeFileSync(join(dir, '.env'), vars.map((k) => `${k}=${valueOf(k, T)}`).join('\n') + '\n');
  const apps = load(dir);
  const hub = app(apps, 'mcp-hub');
  // PORT_UI belongs to the dashboard app
  for (const k of vars.filter((v) => v !== 'PORT_UI')) assert.equal(hub[k], valueOf(k, T), `mcp-hub env ${k}`);
  const ui = app(apps, 'hub-ui');
  for (const k of UI_WANTS) assert.equal(ui[k], valueOf(k, T), `hub-ui env ${k}`);
});

test('③ source install — keys missing from .env add nothing · HUB_TOKEN is never passed', () => {
  const dir = join(T, 'src-min');
  mkdirSync(dir);
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(dir, 'ecosystem.config.js'));
  writeFileSync(join(dir, '.env'), 'HUB_HOST=0.0.0.0\nHUB_TOKEN=old-secret\n');
  const apps = load(dir);
  const hub = app(apps, 'mcp-hub');
  assert.deepEqual(Object.keys(hub).sort(), ['HUB_HOST', 'NODE_ENV', 'PORT_API', 'PORT_MCP'], JSON.stringify(Object.keys(hub)));
  assert.deepEqual(Object.keys(app(apps, 'hub-ui')).sort(), ['HUB_HOST', 'NODE_ENV', 'PORT_API', 'PORT_UI']);
});

test('④ install package — every README variable set in .env reaches the hub · the dashboard gets HUB_TLS and HUB_ALLOWED_HOSTS', () => {
  const vars = readmeVars();
  const dir = join(T, 'pkg');
  mkdirSync(dir);
  for (const f of ['ecosystem.config.js', 'start.cjs']) copyFileSync(join(REPO, 'scripts', 'package', f), join(dir, f));
  const own = { HUB_KEYS_DIR: fwd(join(T, 'keys')), LOG_DIR: fwd(join(T, 'logs')) };
  const lines = [...vars.map((k) => `${k}=${valueOf(k, T)}`), ...Object.entries(own).map(([k, v]) => `${k}=${v}`)];
  writeFileSync(join(dir, '.env'), lines.join('\n') + '\n');
  const apps = load(dir);
  const hub = app(apps, 'mcp-hub');
  for (const k of vars.filter((v) => v !== 'PORT_UI')) assert.equal(hub[k], valueOf(k, T), `package mcp-hub env ${k}`);
  const ui = app(apps, 'hub-ui');
  for (const k of UI_WANTS) assert.equal(ui[k], valueOf(k, T), `package hub-ui env ${k}`);
});
