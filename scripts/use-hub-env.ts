// Source installs: the hub gets its settings from pm2 — ecosystem.config.js reads .env and hands them to the "mcp-hub" app.
// Tools that open the hub's database, key folder or certificate folder (scripts/auth-reset.ts · scripts/make-hub-tls.ts) used to
// read only the shell, so with DB_PATH · HUB_DATA_DIR · PORT_API in .env they worked on a different DB or folder and still
// reported success (audit #3780 M2). Import this module FIRST (for its side effect): it copies the env pm2 would give the hub
// over process.env, with relative paths resolved against the app's folder — the same answer scripts/hub-env.cjs gives
// init.sh and the deploy.
// The shell still wins when it says so explicitly: if it sets any location variable, no location comes from .env (a test or a
// person pointing the tool at a temporary DB must never be pulled back to the real one), and any other key the shell sets is
// kept. Differences are reported on one stderr line.
// Install package: no-op — install.cjs gives the bundled tools their env.
// HUB_ENV_SHELL_ONLY=1: no-op too — the shell alone decides. test/_env.ts sets it so tools started by tests never pick up the
// checkout's own .env (a developer's HUB_LANG · PORT_API · DB_PATH would leak into them).
import { createRequire } from 'node:module';
import path from 'node:path';
import { IN_PACKAGE } from '../src/util/package-mode';

/** Variables that name a place on disk — resolved to absolute paths · all-or-nothing against the shell */
export const LOCATION_KEYS = ['DB_PATH', 'HUB_DATA_DIR', 'HUB_KEYS_DIR', 'HUB_TLS_DIR', 'HUB_FILES_DIR', 'LOG_DIR', 'FEATURE_GUIDE_CLONES_DIR'];

/** The env pm2 gives the "mcp-hub" app of this ecosystem file (empty values and NODE_ENV left out) · null = unreadable */
export function hubEnvOverlay(ecosystem: string): Record<string, string> | null {
  let conf: { apps?: Array<{ name?: string; cwd?: string; env?: Record<string, unknown> }> };
  try {
    conf = createRequire(__filename)(ecosystem);
  } catch {
    return null;
  }
  const hub = conf?.apps?.find((a) => a?.name === 'mcp-hub');
  if (!hub) return null;
  const cwd = path.resolve(path.dirname(ecosystem), hub.cwd ?? '.');
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(hub.env ?? {})) {
    const s = v === undefined || v === null ? '' : String(v).trim();
    if (k === 'NODE_ENV' || s === '') continue;
    out[k] = LOCATION_KEYS.includes(k) ? path.resolve(cwd, s) : s;
  }
  return out;
}

/** What to copy into the shell env, and which keys the shell keeps although .env says otherwise */
export function planHubEnv(overlay: Record<string, string>, shell: NodeJS.ProcessEnv): { set: Record<string, string>; kept: string[] } {
  const has = (k: string) => String(shell[k] ?? '').trim() !== '';
  const shellPlaces = LOCATION_KEYS.some(has);
  const set: Record<string, string> = {};
  const kept: string[] = [];
  for (const [k, v] of Object.entries(overlay)) {
    const shellOwns = LOCATION_KEYS.includes(k) ? shellPlaces : has(k);
    if (!shellOwns) set[k] = v;
    else if (String(shell[k] ?? '') !== v) kept.push(k);
  }
  return { set, kept };
}

/** Apply to process.env (or `target`) · returns the plan · prints one line when the shell kept a different value */
export function applyHubEnv(root = path.resolve(__dirname, '..'), target: NodeJS.ProcessEnv = process.env) {
  const overlay = hubEnvOverlay(path.join(root, 'ecosystem.config.js'));
  if (!overlay) return null;
  const plan = planHubEnv(overlay, target);
  Object.assign(target, plan.set);
  if (plan.kept.length)
    process.stderr.write(`참고: 셸이 준 값을 씁니다(.env 와 다름 — pm2 허브는 .env 값으로 뜹니다): ${plan.kept.join(' · ')}\n`);
  return plan;
}

if (!IN_PACKAGE && process.env.HUB_ENV_SHELL_ONLY !== '1') applyHubEnv();
