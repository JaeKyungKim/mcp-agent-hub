// scripts/use-hub-env.ts — source-install tools see the settings pm2 gives the hub (.env via ecosystem.config.js), not only the
// shell (audit #3780 M2: auth-reset opened another DB and printed ✅ · make-hub-tls --renew-server fixed another folder · init.sh ④
// put the shell's port into the revocation-list address).
//   ① overlay = the "mcp-hub" app env of a real ecosystem copy · relative places resolved against that folder · NODE_ENV left out
//   ② the shell wins when explicit — any location in the shell = no location from .env · other keys one by one · differences listed
//   ③ end to end: a tool started from that folder opens the DB .env names · with a temporary DB_PATH in the shell it stays there
//   ④ wiring — first import of auth-reset.ts and make-hub-tls.ts · init.sh ④ gives make-hub-tls the pm2 port (P_API)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hubEnvOverlay, planHubEnv } from '../scripts/use-hub-env';

const REPO = resolve(__dirname, '..');
const T = mkdtempSync(join(tmpdir(), 'use-hub-env-'));
after(() => rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

function folder(name: string, dotEnv: string | null): string {
  const dir = join(T, name);
  mkdirSync(dir);
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(dir, 'ecosystem.config.js'));
  if (dotEnv !== null) writeFileSync(join(dir, '.env'), dotEnv);
  return dir;
}

test('① overlay = the hub app env of the ecosystem · relative places resolved against its folder · NODE_ENV left out', () => {
  const dir = folder('a', 'DB_PATH=data/x.db\nHUB_DATA_DIR=data\nPORT_API=14001\nHUB_HOST=0.0.0.0\n');
  const o = hubEnvOverlay(join(dir, 'ecosystem.config.js'));
  assert.ok(o);
  assert.equal(o.DB_PATH, join(dir, 'data', 'x.db'));
  assert.equal(o.HUB_DATA_DIR, join(dir, 'data'));
  assert.equal(o.PORT_API, '14001');
  assert.equal(o.HUB_HOST, '0.0.0.0');
  assert.equal(o.NODE_ENV, undefined);
  const bare = hubEnvOverlay(join(folder('b', null), 'ecosystem.config.js'));
  assert.deepEqual(Object.keys(bare ?? {}).sort(), ['HUB_HOST', 'PORT_API', 'PORT_MCP'], 'no .env = the hub defaults only');
  assert.equal(hubEnvOverlay(join(T, 'missing', 'ecosystem.config.js')), null);
});

test('② the shell wins when explicit — one location in the shell blocks every .env location · other keys one by one', () => {
  const o = { DB_PATH: '/env/hub.db', HUB_DATA_DIR: '/env', PORT_API: '14001', HUB_HOST: '0.0.0.0' };
  assert.deepEqual(planHubEnv(o, {}), { set: o, kept: [] });
  const p = planHubEnv(o, { DB_PATH: '/tmp/test.db' });
  assert.deepEqual(p.set, { PORT_API: '14001', HUB_HOST: '0.0.0.0' }, 'HUB_DATA_DIR is not taken from .env either');
  assert.deepEqual(p.kept, ['DB_PATH', 'HUB_DATA_DIR'], 'every skipped .env place is reported');
  assert.deepEqual(planHubEnv(o, { HUB_KEYS_DIR: '/tmp/keys' }).set, { PORT_API: '14001', HUB_HOST: '0.0.0.0' });
  const q = planHubEnv(o, { PORT_API: '5001', DB_PATH: '  ' });
  assert.deepEqual(q.set, { DB_PATH: '/env/hub.db', HUB_DATA_DIR: '/env', HUB_HOST: '0.0.0.0' }, 'a blank shell value is not explicit');
  assert.deepEqual(q.kept, ['PORT_API']);
  assert.deepEqual(planHubEnv(o, { PORT_API: '14001' }).kept, [], 'same value = nothing to report');
});

test('③ end to end — the DB a tool opens follows .env · a temporary DB_PATH in the shell is kept', () => {
  const dir = folder('c', 'HUB_DATA_DIR=hubdata\n');
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(join(REPO, 'scripts', 'use-hub-env.ts'), join(dir, 'scripts', 'use-hub-env.ts'));
  mkdirSync(join(dir, 'src', 'util'), { recursive: true });
  for (const f of ['package-mode.ts', 'data-dir.ts']) copyFileSync(join(REPO, 'src', 'util', f), join(dir, 'src', 'util', f));
  const probe = join(dir, 'scripts', 'probe.ts');
  writeFileSync(probe, "import './use-hub-env';\nimport { hubDbPath } from '../src/util/data-dir';\nconsole.log(hubDbPath());\n");
  const run = (env: NodeJS.ProcessEnv) => {
    const clean = { ...process.env };
    for (const k of ['DB_PATH', 'HUB_DATA_DIR', 'HUB_KEYS_DIR', 'HUB_TLS_DIR', 'PORT_API', 'NODE_TEST_CONTEXT', 'HUB_ENV_SHELL_ONLY']) delete clean[k];
    const r = spawnSync(process.execPath, ['--import', 'tsx', probe], { cwd: REPO, env: { ...clean, ...env }, encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout.trim(), err: r.stderr };
  };
  assert.equal(run({}).out, join(dir, 'hubdata', 'hub.db'), 'the DB the pm2 hub opens');
  const tmpDb = join(T, 'tmp.db');
  const kept = run({ DB_PATH: tmpDb });
  assert.equal(kept.out, tmpDb);
  assert.match(kept.err, /HUB_DATA_DIR/, 'the shell kept its own place — reported');
  const shellOnly = run({ HUB_ENV_SHELL_ONLY: '1' });
  assert.notEqual(shellOnly.out, join(dir, 'hubdata', 'hub.db'), 'HUB_ENV_SHELL_ONLY=1 = .env is not read');
  assert.equal(shellOnly.err, '');
});

test('④ wiring — first import of both tools · init.sh ④ passes the pm2 REST port to make-hub-tls', () => {
  for (const f of ['scripts/auth-reset.ts', 'scripts/make-hub-tls.ts']) {
    const firstImport = /^import .*$/m.exec(readFileSync(join(REPO, f), 'utf8'))?.[0] ?? '';
    assert.match(firstImport, /^import '\.\/use-hub-env';/, `${f}: use-hub-env must be the first import`);
  }
  const init = readFileSync(join(REPO, 'init.sh'), 'utf8');
  assert.match(init, /scripts\/make-hub-tls\.ts \$tls_args --crl-port "\$P_API"/);
});
