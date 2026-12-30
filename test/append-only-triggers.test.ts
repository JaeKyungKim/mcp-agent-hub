// append-only 트리거 — 표마다 **어느 칸이든**(리포트 #2211 판별력 · 11-14 묶음 M · 돌연변이 audit3-m-triggers).
// 트리거는 schema.ts 에 없고 drizzle SQL 에만 있다(src/db/CLAUDE.md) — 코드만 읽으면 안 보이고, 표마다의 시험(reports · entries-archive ·
// machines-schema · report-status · auth-schema · auth-oauth-store · hub-boots)은 칸 하나 · 둘만 바꿔 봤다 → 트리거를 그 칸만 막게 좁혀도
// (`BEFORE UPDATE OF <그 칸>`) 초록이었다. 여기서 지키는 것:
//   ① 값을 바꾸는 UPDATE 는 **칸마다** 그 표의 트리거 오류로 거부되고(조용히 무시 RAISE(IGNORE) 가 아니다) 행은 그대로 —
//      엔트리만 status · acked_at · acked_by 가 열려 있다(0027) · 클라이언트 등록(0039)은 지우기만 막는다
//   ② DELETE(한 행 · 전부)도 그 오류로 거부되고 행은 그대로
//   ③ append-only 트리거(…_no_update · …_no_delete · …_immutable)가 걸린 표는 모두 이 목록에 있다 — 새 표가 생기면 여기에 더한다
// 왜(막나)는 그 기능의 시험이 본다. 이 파일은 DB 연결을 따로 열고 외래 키를 끈다(트리거만 본다 — 부모 행 없이 한 행씩).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import Database from 'better-sqlite3';

const db = new Database(process.env.DB_PATH!);
db.pragma('foreign_keys = OFF');
after(() => {
  db.close();
  try {
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const AT = '2026-11-14T00:00:00.000Z';
interface Spec {
  table: string;
  insert: string;
  /** UPDATE 거부 오류(없으면 UPDATE 는 막지 않는 표) */
  update: RegExp | null;
  remove: RegExp;
  /** 바꿔도 되는 칸 → 넣어 볼 값 */
  open?: Record<string, string>;
}
const SPECS: Spec[] = [
  {
    table: 'reports',
    insert: "INSERT INTO reports (workspace_id, agent_id, template, name, title, data) VALUES ('ao', 'ao-agent', 't', 'ao-n', 'ti', '{}')",
    update: /report_immutable/,
    remove: /report_delete_forbidden/,
  },
  {
    table: 'entries',
    insert: "INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary) VALUES ('ao', 'handoff', 'ao-agent', 'r', 's')",
    update: /entry_body_immutable/,
    remove: /entry_delete_forbidden/,
    open: { status: 'acked', acked_at: AT, acked_by: 'ao-agent' },
  },
  {
    table: 'machine_events',
    insert: `INSERT INTO machine_events (machine_id, kind, agent_id, at) VALUES ('m_ao', 'created', 'ao-agent', '${AT}')`,
    update: /machine_event_immutable/,
    remove: /machine_event_delete_forbidden/,
  },
  {
    table: 'kanban_card_events',
    insert: `INSERT INTO kanban_card_events (card_id, workspace_id, at, actor, via, action, from_lane, to_lane) VALUES (1, 'ao', '${AT}', 'ao-agent', 'mcp', 'claim', 'todo', 'doing')`,
    update: /kanban_card_event_immutable/,
    remove: /kanban_card_event_delete_forbidden/,
  },
  {
    table: 'kanban_board_events',
    insert: `INSERT INTO kanban_board_events (board_id, workspace_id, at, actor, via, action, agent) VALUES (1, 'ao', '${AT}', 'ao-agent', 'mcp', 'add', 'ao-agent')`,
    update: /kanban_board_event_immutable/,
    remove: /kanban_board_event_delete_forbidden/,
  },
  {
    table: 'scenario_versions',
    insert: `INSERT INTO scenario_versions (scenario_id, number, agent_id, created_at, title, places, objects, doc) VALUES (1, (SELECT COALESCE(MAX(number), 0) + 1 FROM scenario_versions), 'ao-agent', '${AT}', 'ti', 1, '{}', '{}')`,
    update: /scenario_version_immutable/,
    remove: /scenario_version_delete_forbidden/,
  },
  {
    table: 'scenario_objects',
    insert: `INSERT INTO scenario_objects (workspace_id, name, version, agent_id, created_at, data) VALUES ('ao', 'key', (SELECT COALESCE(MAX(version), 0) + 1 FROM scenario_objects), 'ao-agent', '${AT}', '{}')`,
    update: /scenario_object_immutable/,
    remove: /scenario_object_delete_forbidden/,
  },
  {
    table: 'report_status_events',
    insert: `INSERT INTO report_status_events (workspace_id, name, at, actor, via, report_id) VALUES ('ao', 'ao-n', '${AT}', 'ao-agent', 'mcp', 1)`,
    update: /report_status_event_immutable/,
    remove: /report_status_event_delete_forbidden/,
  },
  {
    table: 'auth_events',
    insert: `INSERT INTO auth_events (at, kind, ip, detail) VALUES ('${AT}', 'login_fail', '192.168.1.9', 'bad_password')`,
    update: /auth_event_immutable/,
    remove: /auth_event_delete_forbidden/,
  },
  {
    table: 'oauth_clients',
    insert: `INSERT INTO oauth_clients (client_id, redirect_uris, kind, created_at) VALUES ('ao-client', '[]', 'cli', '${AT}')`,
    update: null,
    remove: /oauth_client_delete_forbidden/,
    open: { client_name: 'ao', last_used_at: AT },
  },
  {
    // 3단계 ② D(drizzle/0046) — 30일 안 된 줄만 지우기를 막는다(지난 줄 정리는 test/agent-reads.test.ts) · 그래서 늘 지금 시각으로 넣는다
    table: 'agent_reads',
    insert: "INSERT INTO agent_reads (at, what, target, agent_id, ip) VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'get_report', 'id=1', 'ao-agent', '192.168.1.9')",
    update: /agent_read_immutable/,
    remove: /agent_read_recent_delete_forbidden/,
  },
  {
    table: 'hub_boots',
    insert: `INSERT INTO hub_boots (started_at, boot_kind) VALUES ('${AT}', 'tsx')`,
    update: /hub_boot_immutable/,
    remove: /hub_boot_immutable/,
  },
];

const rowOf = (table: string, rowid: number | bigint) => db.prepare(`SELECT * FROM "${table}" WHERE rowid = ?`).get(rowid);
const columnsOf = (table: string) => (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name);

for (const s of SPECS) {
  const what = s.update
    ? `어느 칸이든 값을 바꾸는 UPDATE 는 트리거 오류로 거부된다 · 행은 그대로${s.open ? ' · 열린 칸만 바뀐다' : ''}`
    : 'UPDATE 는 막지 않는다(지우기만 막는다)';
  test(`① ${s.table} — ${what}`, () => {
    const rowid = db.prepare(s.insert).run().lastInsertRowid;
    const cols = columnsOf(s.table);
    assert.ok(cols.length >= 5, `${s.table}: 칸이 ${cols.length}개뿐 — 표 이름이 낡았다`);
    const before = rowOf(s.table, rowid);
    let blocked = 0;
    for (const c of cols) {
      if (s.open && c in s.open) continue;
      // 늘 다른 값으로 — 정수는 정수로(INTEGER PRIMARY KEY 에 글을 넣으면 트리거 전에 SQLITE_MISMATCH 다) · NULL 은 값으로
      const change = () =>
        db
          .prepare(
            `UPDATE "${s.table}" SET "${c}" = CASE WHEN typeof("${c}") = 'integer' THEN "${c}" + 1000000 WHEN "${c}" IS NULL THEN 'ao-x' ELSE "${c}" || '-x' END WHERE rowid = ?`,
          )
          .run(rowid);
      if (s.update) {
        assert.throws(change, s.update, `${s.table}.${c} 를 바꿨다(트리거가 그 칸을 안 막는다)`);
        blocked++;
      }
    }
    if (s.update) {
      assert.deepEqual(rowOf(s.table, rowid), before, `${s.table}: 거부된 UPDATE 뒤 행이 달라졌다`);
      assert.ok(blocked >= 5, `${s.table}: 막은 칸이 ${blocked}개`);
    }
    for (const [c, v] of Object.entries(s.open ?? {})) {
      db.prepare(`UPDATE "${s.table}" SET "${c}" = ? WHERE rowid = ?`).run(v, rowid);
      assert.equal((rowOf(s.table, rowid) as Record<string, unknown>)[c], v, `${s.table}.${c} 는 바뀌어야 한다(열린 칸)`);
    }
  });

  test(`② ${s.table} — DELETE(한 행 · 전부)도 트리거 오류로 거부된다 · 행은 그대로`, () => {
    const rowid = db.prepare(s.insert.replace("'ao-client'", "'ao-client-2'")).run().lastInsertRowid;
    assert.throws(() => db.prepare(`DELETE FROM "${s.table}" WHERE rowid = ?`).run(rowid), s.remove);
    assert.throws(() => db.prepare(`DELETE FROM "${s.table}"`).run(), s.remove);
    assert.ok(rowOf(s.table, rowid), `${s.table}: 행이 사라졌다`);
  });
}

test('③ append-only 트리거가 걸린 표는 모두 이 목록에 있다(새 표 · 새 트리거가 생기면 SPECS 에 더한다)', () => {
  const rows = db
    .prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger' AND (name LIKE '%\\_no\\_update' ESCAPE '\\' OR name LIKE '%\\_no\\_delete' ESCAPE '\\' OR name LIKE '%\\_immutable' ESCAPE '\\')")
    .all() as { name: string; tbl_name: string }[];
  assert.ok(rows.length >= SPECS.length, `트리거를 ${rows.length}개만 찾았다 — 이름 꼴이 바뀌었나`);
  const listed = new Set(SPECS.map((s) => s.table));
  assert.deepEqual(rows.filter((r) => !listed.has(r.tbl_name)).map((r) => `${r.tbl_name}.${r.name}`), [], '이 시험이 안 보는 append-only 표');
  for (const s of SPECS) assert.ok(rows.some((r) => r.tbl_name === s.table), `${s.table}: append-only 트리거가 없다`);
});
