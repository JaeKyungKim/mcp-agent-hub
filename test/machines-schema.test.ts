// 머신 잠금 표(drizzle/0028) — machine_events 는 append-only 를 **DB 가** 강제한다(앱·sqlite3 셸·백필 어느 길로든).
// 트리거는 schema.ts 에 없고 SQL 에만 있어서, 코드만 읽고는 지켜지는지 알 수 없다 → 실제로 고치고 지워 본다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('machine_events — append-only (트리거)', () => {
  test('UPDATE·DELETE 는 거부되고 행은 그대로다 · INSERT 는 된다', async () => {
    const reg = await call('register_agent', { workspace: 'msch', project: 'p', laptop: 'a' });
    const agent = reg.agent_id as string;
    const now = new Date().toISOString();
    sqlite
      .prepare(
        "INSERT INTO machines (id, name, fingerprint, modes, conflicts, rules_version, created_by, created_at) VALUES ('m_t', 'mac', ?, '[\"exclusive\",\"shared\"]', '[]', 1, ?, ?)",
      )
      .run('a'.repeat(64), agent, now);
    const id = sqlite
      .prepare(
        "INSERT INTO machine_events (machine_id, kind, agent_id, at) VALUES ('m_t', 'created', ?, ?)",
      )
      .run(agent, now).lastInsertRowid;

    assert.throws(
      () => sqlite.prepare("UPDATE machine_events SET kind = 'joined' WHERE id = ?").run(id),
      /machine_event_immutable/,
    );
    assert.throws(
      () => sqlite.prepare('DELETE FROM machine_events WHERE id = ?').run(id),
      /machine_event_delete_forbidden/,
    );
    const row = sqlite.prepare('SELECT kind FROM machine_events WHERE id = ?').get(id) as {
      kind: string;
    };
    assert.equal(row.kind, 'created');
  });

  test('이름·지문은 유일하다(UNIQUE) — 같은 컴퓨터가 두 번 등록되지 않는 마지막 선', async () => {
    const reg = await call('register_agent', { workspace: 'msch', project: 'p', laptop: 'b' });
    const ins = sqlite.prepare(
      "INSERT INTO machines (id, name, fingerprint, modes, conflicts, rules_version, created_by, created_at) VALUES (?, ?, ?, '[]', '[]', 1, ?, ?)",
    );
    const now = new Date().toISOString();
    assert.throws(() => ins.run('m_dupfp', 'other', 'a'.repeat(64), reg.agent_id, now), /UNIQUE/);
    assert.throws(() => ins.run('m_dupname', 'mac', 'b'.repeat(64), reg.agent_id, now), /UNIQUE/);
  });
});
