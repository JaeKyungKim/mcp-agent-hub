// 끝난 로그인 기록 정리(리포트 #2211 인증-4 = F2-5 · 결정 ⑧ · 묶음 L · 11-16) — 끝난 지 30일 지난 OAuth 토큰 · 대시보드 세션만 지운다.
//   ① 토큰: expires_at 30일 전 = 지움 · 29일 = 남김 · 가족이 30일 전에 끝났으면 토큰 끝이 미래여도 지움 · 살아 있는 가족의 토큰 = 남김
//   ② 세션: expires_at 30일 전 · 회수 30일 전 = 지움 · 29일 · 살아 있음 = 남김
//   ③ 가족 · 클라이언트 · 기록(auth_events)은 그대로 · 두 번째는 0 · 지운 것이 있을 때만 로그 한 줄
//   ④ 기동 배선 — index.ts listen 콜백이 startAuthRetention() 을 부른다(소스) · 하루 · unref
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { AUTH_RETENTION_DAYS, pruneEndedAuth } from '../src/auth/retention';
import { setLogSinksForTest } from '../src/util/log';

const NOW = new Date('2026-11-16T03:00:00.000Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();
const n = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const has = (table: string, col: string, v: string) => !!sqlite.prepare(`SELECT 1 FROM ${table} WHERE ${col} = ?`).get(v);

before(() => {
  sqlite.prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_r', 'owner', 'x', 'x', ?, ?)").run(ago(60), ago(60));
  sqlite.prepare("INSERT INTO oauth_clients (client_id, client_name, redirect_uris, kind, created_at) VALUES ('c_r', 'cc', '[]', 'cli', ?)").run(ago(60));
  const fam = sqlite.prepare("INSERT INTO oauth_families (id, user_id, client_id, started_at, absolute_at, ended_at) VALUES (?, 'u_r', 'c_r', ?, ?, ?)");
  fam.run('fam_live', ago(2), later(10), null);
  fam.run('fam_ended31', ago(45), later(5), ago(31));
  fam.run('fam_ended29', ago(45), later(5), ago(29));
  const tok = sqlite.prepare("INSERT INTO oauth_tokens (hash, family_id, kind, issued_at, expires_at) VALUES (?, ?, 'access', ?, ?)");
  tok.run('t_exp31', 'fam_live', ago(32), ago(31));
  tok.run('t_exp29', 'fam_live', ago(30), ago(29));
  tok.run('t_live', 'fam_live', ago(0), later(1));
  tok.run('t_famEnded31', 'fam_ended31', ago(40), later(5)); // 토큰 끝은 미래 — 가족이 31일 전에 끝났다
  tok.run('t_famEnded29', 'fam_ended29', ago(40), later(5));
  const ses = sqlite.prepare("INSERT INTO hub_sessions (id, user_id, created_at, last_used_at, expires_at, revoked_at) VALUES (?, 'u_r', ?, ?, ?, ?)");
  ses.run('s_exp31', ago(32), ago(31), ago(31), null);
  ses.run('s_rev31', ago(31), ago(31), later(1), ago(31)); // 끝은 미래로 적었지만 31일 전에 회수
  ses.run('s_exp29', ago(30), ago(29), ago(29), null);
  ses.run('s_live', ago(0), ago(0), later(1), null);
  sqlite.prepare("INSERT INTO auth_events (at, kind) VALUES (?, 'login')").run(ago(40));
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('끝난 로그인 기록 정리', () => {
  test('보관 기간 = 30일(결정 ⑧)', () => {
    assert.equal(AUTH_RETENTION_DAYS, 30);
  });

  test('⭐ ① ② ③ 끝난 지 30일 지난 것만 · 가족 · 클라이언트 · 기록은 그대로 · 로그 한 줄', () => {
    const lines: string[] = [];
    const restore = setLogSinksForTest({ out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) });
    try {
    const before = { fam: n('oauth_families'), cli: n('oauth_clients'), ev: n('auth_events') };
    const r = pruneEndedAuth(NOW);
    assert.deepEqual([r.tokens, r.sessions], [2, 2]);
    for (const t of ['t_exp31', 't_famEnded31']) assert.equal(has('oauth_tokens', 'hash', t), false, t);
    for (const t of ['t_exp29', 't_live', 't_famEnded29']) assert.equal(has('oauth_tokens', 'hash', t), true, t);
    for (const s of ['s_exp31', 's_rev31']) assert.equal(has('hub_sessions', 'id', s), false, s);
    for (const s of ['s_exp29', 's_live']) assert.equal(has('hub_sessions', 'id', s), true, s);
    assert.deepEqual({ fam: n('oauth_families'), cli: n('oauth_clients'), ev: n('auth_events') }, before);
    assert.equal(lines.filter((l) => /끝난 로그인 기록 정리: OAuth 토큰 2 · 대시보드 세션 2/.test(l)).length, 1, lines.join('\n'));
    lines.length = 0;
    assert.deepEqual([pruneEndedAuth(NOW).tokens, pruneEndedAuth(NOW).sessions], [0, 0]);
    assert.equal(lines.filter((l) => /끝난 로그인 기록 정리/.test(l)).length, 0, '지운 것이 없으면 줄도 없다');
    } finally {
      restore();
    }
  });

  test('④ 기동 배선 — listen 콜백에서 startAuthRetention() · 하루마다 · unref', () => {
    const idx = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    assert.match(idx, /\n {2}startAuthRetention\(\);\n/);
    const src = readFileSync(join(__dirname, '..', 'src', 'auth', 'retention.ts'), 'utf8');
    assert.match(src, /setInterval\(guardJob\('auth-retention', job, EV\.job\.failed\), AUTH_PRUNE_INTERVAL_MS\)\.unref\(\)/);
    assert.match(src, /behavior: 'immediate'/);
  });
});
