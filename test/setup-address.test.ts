// One address name for the hub PC's own browser (audit #3780 A-7): the sign-in cookie belongs to the name in the address
// bar, so the first-account page and the dashboard must be printed with the same name everywhere. The install package
// chose 127.0.0.1 (and explains the cookie); the hub's SETUP_URL (dashboard banner · /auth/me), init.sh, the dev launcher
// and the READMEs said localhost — signing up through one and opening the other looked signed out.
// SSH-tunnel hints (another PC · its own local port) are not hub-PC addresses and stay as they are.
import './setup-testdb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SETUP_URL } from '../src/auth/setup';

const REPO = resolve(__dirname, '..');
const FILES = [
  'init.sh',
  'scripts/dev.cjs',
  'scripts/package/install.cjs',
  'scripts/package/install-hub.sh',
  'scripts/package/install-hub.ps1',
  'README.md',
  'README.ko.md',
];
/** a hub-PC REST (setup) or dashboard address written with localhost — literal default ports or the port variables of these files */
const LOCALHOST_HUB = /(?:https?|\$\{?scheme\}?):\/\/localhost:(?:4001|5173|\$\{?(?:api|API|portApi|P_API|PORT_API|ui|UI|portUi|P_UI|PORT_UI)\}?)(?![\w])/g;

test('⭐ SETUP_URL and every printed hub-PC setup / dashboard address use 127.0.0.1', () => {
  assert.match(SETUP_URL, /^https:\/\/127\.0\.0\.1:\d+\/setup$/);
  const found: string[] = [];
  for (const f of FILES) {
    const text = readFileSync(join(REPO, f), 'utf8');
    for (const m of text.matchAll(LOCALHOST_HUB)) found.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(found, []);
});

test('the check itself bites — it finds the old forms', () => {
  const old = 'https://localhost:4001/setup · $scheme://localhost:$P_UI · https://localhost:${portApi}/setup';
  assert.equal([...old.matchAll(LOCALHOST_HUB)].length, 3);
  assert.equal([...'ssh -L 14001:127.0.0.1:4001 → https://localhost:14001/setup · https://localhost:${lp}/setup'.matchAll(LOCALHOST_HUB)].length, 0);
});
