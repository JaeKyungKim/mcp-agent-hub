// 사람 로그인 1단계 표(drizzle/0038) — auth_events 는 append-only 를 **DB 가** 강제한다(앱·sqlite3 셸·백필 어느 길로든).
// 트리거는 schema.ts 에 없고 SQL 에만 있어서, 코드만 읽고는 지켜지는지 알 수 없다 → 실제로 고치고 지워 본다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const now = () => new Date().toISOString();

describe('auth_events — append-only (트리거)', () => {
  test('UPDATE·DELETE 는 거부되고 행은 그대로다 · INSERT 는 된다', () => {
    const id = sqlite
      .prepare("INSERT INTO auth_events (at, kind, ip, detail) VALUES (?, 'login_fail', '192.168.0.9', 'bad_password')")
      .run(now()).lastInsertRowid;
    assert.throws(() => sqlite.prepare("UPDATE auth_events SET kind = 'login_ok' WHERE id = ?").run(id), /auth_event_immutable/);
    assert.throws(() => sqlite.prepare('DELETE FROM auth_events WHERE id = ?').run(id), /auth_event_delete_forbidden/);
    const row = sqlite.prepare('SELECT kind, detail FROM auth_events WHERE id = ?').get(id) as { kind: string; detail: string };
    assert.deepEqual(row, { kind: 'login_fail', detail: 'bad_password' });
  });
});

describe('hub_users · hub_sessions', () => {
  test('login 은 대소문자를 가리지 않고 유일하다', () => {
    const ins = sqlite.prepare(
      "INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES (?, ?, 'x', 'y', ?, ?)",
    );
    ins.run('u_a', 'Owner', now(), now());
    assert.throws(() => ins.run('u_b', 'owner', now(), now()), /UNIQUE/);
    const st = sqlite.prepare("SELECT state FROM hub_users WHERE login = 'OWNER'").get() as { state: string };
    assert.equal(st.state, 'active', '기본 상태 = active · 찾기도 대소문자 무관');
  });

  test('세션은 있는 사람만 가리킨다(외래 키) · 회수는 칸만 바꾼다', () => {
    const ins = sqlite.prepare(
      'INSERT INTO hub_sessions (id, user_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    );
    assert.throws(() => ins.run('s_none', 'u_nobody', now(), now(), now()), /FOREIGN KEY/);
    ins.run('s_ok', 'u_a', now(), now(), now());
    sqlite.prepare("UPDATE hub_sessions SET revoked_at = ?, revoke_reason = 'logout' WHERE id = 's_ok'").run(now());
    const r = sqlite.prepare("SELECT revoke_reason FROM hub_sessions WHERE id = 's_ok'").get() as { revoke_reason: string };
    assert.equal(r.revoke_reason, 'logout');
  });
});
