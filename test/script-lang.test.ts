// Language of commands on the hub PC (audit #3780 M3 · Q2) — src/i18n/script-lang.ts · scripts/auth-reset.ts.
//   ① the order: --lang › HUB_SCRIPT_LANG › HUB_LANG › locale (LC_ALL · LC_MESSAGES · LANG — ko* = Korean, else English) · bad --lang = null
//   ② --lang / --lang= taken out of the arguments, the rest in order
//   ③ auth-reset prints in the chosen language — usage and --list end to end · every Korean line is a T pair (static)
import './setup-testdb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pickScriptLang, takeLangArg } from '../src/i18n/script-lang';
import { TEST_DB_PATH } from './setup-testdb';

const REPO = resolve(__dirname, '..');
const HANGUL = /[가-힣]/;

test('① --lang › HUB_SCRIPT_LANG › HUB_LANG › locale · English when nothing says · a bad --lang = null', () => {
  assert.equal(pickScriptLang(undefined, {}), 'en');
  assert.equal(pickScriptLang(undefined, { LANG: 'ko_KR.UTF-8' }), 'ko');
  assert.equal(pickScriptLang(undefined, { LANG: 'en_US.UTF-8', LC_ALL: 'ko_KR.UTF-8' }), 'ko', 'LC_ALL first');
  assert.equal(pickScriptLang(undefined, { LC_MESSAGES: 'C', LANG: 'ko_KR.UTF-8' }), 'en', 'the first locale variable that is set decides');
  assert.equal(pickScriptLang(undefined, { HUB_LANG: 'ko', LANG: 'en_US.UTF-8' }), 'ko', 'the hub language beats the locale');
  assert.equal(pickScriptLang(undefined, { HUB_LANG: 'xx', LANG: 'ko_KR.UTF-8' }), 'ko', 'an unknown HUB_LANG is skipped');
  assert.equal(pickScriptLang(undefined, { HUB_SCRIPT_LANG: 'EN', HUB_LANG: 'ko' }), 'en');
  assert.equal(pickScriptLang('ko', { HUB_SCRIPT_LANG: 'en' }), 'ko');
  assert.equal(pickScriptLang('xx', {}), null);
  assert.equal(pickScriptLang('', { HUB_SCRIPT_LANG: 'ko' }), null, '--lang with no value is an error, not "not given"');
});

test('② --lang / --lang= come out of the arguments · the rest keeps its order', () => {
  assert.deepEqual(takeLangArg(['--list']), { lang: undefined, rest: ['--list'] });
  assert.deepEqual(takeLangArg(['--lang', 'en', 'alice', '--all']), { lang: 'en', rest: ['alice', '--all'] });
  assert.deepEqual(takeLangArg(['alice', '--lang=ko']), { lang: 'ko', rest: ['alice'] });
  assert.deepEqual(takeLangArg(['--lang']), { lang: '', rest: [] });
});

test('③ auth-reset prints in the chosen language — usage · --list · every Korean line is a T pair', () => {
  const run = (args: string[], env: Record<string, string>) => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', join(REPO, 'scripts', 'auth-reset.ts'), ...args], {
      cwd: REPO,
      env: { ...process.env, DB_PATH: TEST_DB_PATH, HUB_SCRIPT_LANG: '', HUB_LANG: '', LC_ALL: '', LC_MESSAGES: '', LANG: '', ...env },
      encoding: 'utf8',
      windowsHide: true,
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const enUsage = run(['--help'], { HUB_SCRIPT_LANG: 'en' });
  assert.equal(enUsage.status, 2, enUsage.out);
  assert.match(enUsage.out, /^Usage: npx tsx scripts\/auth-reset\.ts --list \| <ID> \[--all\] \[--lang ko\|en\]/);
  assert.doesNotMatch(enUsage.out, HANGUL);
  const koUsage = run(['--help', '--lang', 'ko'], { HUB_SCRIPT_LANG: 'en' });
  assert.match(koUsage.out, /^사용법: npx tsx scripts\/auth-reset\.ts --list/, '--lang beats HUB_SCRIPT_LANG');
  assert.equal(run(['--list', '--lang', 'xx'], {}).status, 2, 'a bad --lang is a usage error');
  const list = run(['--list'], { LANG: 'en_US.UTF-8' });
  assert.equal(list.status, 0, list.out);
  assert.match(list.out, /No accounts — create the first one in the hub PC's browser at https:\/\/127\.0\.0\.1:\d+\/setup/);
  assert.doesNotMatch(list.out, HANGUL);
  assert.match(run(['--list'], { HUB_LANG: 'ko' }).out, /계정 없음 — 허브 PC 브라우저에서/, 'the hub language (.env) when nothing else says');

  const lines = readFileSync(join(REPO, 'scripts', 'auth-reset.ts'), 'utf8').split('\n');
  const bad = lines
    .map((line, i) => ({ line, i, code: line.replace(/\s\/\/\s.*$/, ''), prev: lines[i - 1] ?? '' })) // a trailing comment aside
    .filter(({ line, code, prev }) => !/^\s*\/\//.test(line) && HANGUL.test(code) && !/\bT\(/.test(code) && !/\bT\($/.test(prev.trim()))
    .map(({ line, i }) => `${i + 1}: ${line.trim().slice(0, 100)}`);
  assert.deepEqual(bad, [], 'Korean output without an English pair');
});

test('④ README — the English client commands ask for English (?lang=en) · both READMEs explain --lang', () => {
  const en = readFileSync(join(REPO, 'README.md'), 'utf8');
  const ko = readFileSync(join(REPO, 'README.ko.md'), 'utf8');
  for (const f of ['setup-hub-tls.sh', 'setup-hub-tls.ps1']) assert.ok(en.includes(`/scripts/${f}?lang=en"`), `README.md: ${f} without ?lang=en`);
  assert.match(en, /`--lang en` or `--lang ko`, otherwise `HUB_SCRIPT_LANG`, then `HUB_LANG` in `\.env`, then\s+your locale/);
  assert.match(ko, /`--lang ko` 또는 `--lang en`, 없으면 `HUB_SCRIPT_LANG`, 그다음 `\.env`의 `HUB_LANG`, 그다음\s+로캘/);
});
