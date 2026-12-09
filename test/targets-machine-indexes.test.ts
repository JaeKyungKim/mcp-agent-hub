// drizzle/0043 색인 넷과 그것을 타는 질의 — 3차 코드 점검 리포트 #2211 묶음 D(02 절 중-11 · 03 절 메시지 하 · 머신 잠금 하 첫 줄).
// 계약을 고정한다:
//   ① 마이그레이션 — 시험 DB 에 넷이 그 칸 · 그 방향(ended_at DESC)으로 있다 · 0042 까지 깐 DB 에 0043 을 두 번 깔아도 무해(맨 exec 둘 ·
//      scripts/apply-sql.ts 둘 — 원장 한 줄 · 둘째는 건너뜀) · 색인만 더한다(표 · 트리거 그대로) · schema.ts 가 넷을 이름으로 가리킨다
//      (색인은 SQL 에만 — 저장소 관례 · 코드만 읽는 사람이 모르면 안 된다)
//   ② 계획 — read_messages(last_n · before_id · 0) · inbox · /agents 받은 쪽 MAX · 머신 상세(규칙 이력 · 끝난 잠금 · 구성원 · 오늘 수) ·
//      잃음 알림의 뒤 잠금이 정한 색인으로 찾고 임시 B-tree 로 정렬하지 않는다(회귀하면 빨강) · 미읽 길은 옛 색인 그대로(새 색인이 뺏지 않는다)
//   ③ 같은 답 — 옛 질의(2cd8339 코드를 그대로 옮긴 빌더)와 지금 코드가 같은 행 · 같은 순서 · 같은 응답 바이트. 색인 있는 DB(지금) ·
//      색인을 뺀 사본(옛 DB) 둘에서 = DB 먼저(옛 코드 + 새 색인)도 코드 먼저(새 코드 + 옛 색인)도 같다. 동률(같은 ended_at)은 계획을
//      바꿔도(NOT INDEXED · 옛 색인 강제) 같은 순서 — 정렬이 순서를 밝혔다는 뜻.
//   ④ 머신 상세가 membersOf 를 한 번만 묻는다 · ⑤ 같은 (to_agent_id, message_id) 두 줄은 앱이 만들지 않는다(last_n 정렬이 message_id
//      하나로 정해지는 전제 — 이것이 깨지면 여기서 먼저 빨개진다)
// 라이브 사본 실측(옛 · 새 코드 × 색인 있음 · 없음 × 1배 · 10배 응답 바이트 대조)은 drizzle/0043 머리와 커밋 메시지.
import './setup-testdb';
import { MIGRATIONS, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { and, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';

import { db, sqlite } from '../src/db';
import { machineClaims, machineEvents, messageTargets, messages } from '../src/db/schema';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { ok } from '../src/tools/_response';
import { readInbox } from '../src/messaging/inbox';
import { lastMessageByAgent } from '../src/messaging/last-message';
import { joinMachine, machineDetail, setClockForTest, sweepMachines } from '../src/machines/store';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { localIso, normalizeTs } from '../src/util/local-time';
import { makeToolHarness, type ToolResult } from './helpers';

const REPO = join(__dirname, '..');
const M43 = '0043_message_targets_machine_indexes';
const SQL_FILE = join(REPO, 'drizzle', `${M43}.sql`);
const NEW_INDEXES = {
  idx_message_targets_to_agent_message: {
    table: 'message_targets',
    cols: [
      ['to_agent_id', 0],
      ['message_id', 0],
    ],
  },
  idx_machine_events_machine_kind: {
    table: 'machine_events',
    cols: [
      ['machine_id', 0],
      ['kind', 0],
      ['id', 0],
    ],
  },
  idx_machine_claims_machine_ended: {
    table: 'machine_claims',
    cols: [
      ['machine_id', 0],
      ['ended_at', 1],
      ['status', 0],
    ],
  },
  idx_machine_claims_machine_agent_granted: {
    table: 'machine_claims',
    cols: [
      ['machine_id', 0],
      ['agent_id', 0],
      ['granted_at', 0],
    ],
  },
} as const;

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerSendMessage,
  registerSendDirectMessage,
  registerReadMessages,
]);
const readText = async (args: Record<string, unknown>) =>
  (await (handlers.read_messages as unknown as (a: unknown) => Promise<ToolResult>)(args))
    .content[0].text;

// ── 메시지 쪽 사람들 ──
const WS = 'idx43';
const X = `${WS}-p-x`; // 보내는 쪽
const Y = `${WS}-p-y`; // 받는 쪽(본 대상)
const Z = `${WS}-p-z`;
const W = 'idx43b-q-w'; // 다른 워크스페이스 — DM
// ── 머신 쪽 사람들 ──
const MW = 'idx43m';
const A = `${MW}-p-a`;
const B = `${MW}-p-b`;
const C = `${MW}-p-c`;
const D = `${MW}-p-d`; // 구성원이 아니다(예전에 잡았다 떠났다)

const MIN = 60_000;
const T = Date.parse('2026-11-12T03:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const fp = (s: string) =>
  createHash('sha256')
    .update(FINGERPRINT_PREFIX + s, 'utf8')
    .digest('hex');

/** 옛 DB = 지금 시험 DB 를 VACUUM INTO 로 뜬 사본에서 0043 색인 넷을 뺀 것(같은 행 · 옛 색인만). */
let oldDb: Database.Database;
const machineId = (name: string) =>
  (sqlite.prepare('SELECT id FROM machines WHERE name = ?').get(name) as { id: string }).id;

// ─── 옛 질의(2cd8339 그대로) — 빌더는 SQL 을 만들기만 하고, 어느 연결에서 돌릴지는 시험이 고른다 ───
type Built = { toSQL(): { sql: string; params: unknown[] } };
const rows = (conn: Database.Database, q: Built): unknown[][] => {
  const { sql: text, params } = q.toSQL();
  return conn
    .prepare(text)
    .raw(true)
    .all(...params) as unknown[][];
};
const rowsOf = (conn: Database.Database, text: string, params: unknown[]): unknown[][] =>
  conn
    .prepare(text)
    .raw(true)
    .all(...params) as unknown[][];

const OLD = {
  lastN(agent: string, lastN: number, beforeId?: number) {
    let q = db
      .select({
        targetId: messageTargets.id,
        messageId: messageTargets.messageId,
        status: messageTargets.status,
        content: messages.content,
        type: messages.type,
        fromAgentId: messages.fromAgentId,
        fromSystem: messages.fromSystem,
        fromWorkspace: messages.workspaceId,
        isDirect: messages.isDirect,
        refMsgId: messages.refMsgId,
        createdAt: messages.createdAt,
      })
      .from(messageTargets)
      .innerJoin(messages, eq(messageTargets.messageId, messages.id))
      .where(
        and(
          eq(messageTargets.toAgentId, agent),
          beforeId !== undefined ? lt(messages.id, beforeId) : undefined,
        ),
      )
      .orderBy(desc(messages.id))
      .$dynamic();
    if (lastN > 0) q = q.limit(lastN);
    return q;
  },
  inbox: (agent: string) =>
    db
      .select({
        pending: sql<number>`COUNT(CASE WHEN ${messageTargets.status} = 'pending' THEN 1 END)`,
        latest: sql<number | null>`MAX(${messageTargets.messageId})`,
      })
      .from(messageTargets)
      .where(and(eq(messageTargets.toAgentId, agent), isNotNull(messageTargets.messageId))),
  recentEnded: (mid: string) =>
    db
      .select()
      .from(machineClaims)
      .where(
        and(
          eq(machineClaims.machineId, mid),
          inArray(machineClaims.status, ['released', 'yielded', 'expired', 'forced']),
        ),
      )
      .orderBy(desc(machineClaims.endedAt))
      .limit(20),
  rulesHistory: (mid: string) =>
    db
      .select()
      .from(machineEvents)
      .where(
        and(
          eq(machineEvents.machineId, mid),
          inArray(machineEvents.kind, ['created', 'rules_changed']),
        ),
      )
      .orderBy(desc(machineEvents.id))
      .limit(20),
  later: (mid: string, claimId: string, endedAt: string) =>
    db
      .select()
      .from(machineClaims)
      .where(
        and(
          eq(machineClaims.machineId, mid),
          ne(machineClaims.id, claimId),
          or(gte(machineClaims.requestedAt, endedAt), gte(machineClaims.grantedAt, endedAt)),
        ),
      ),
};

/** read_messages(last_n) 의 응답 글 — 옛 질의의 행을 핸들러와 같은 칸 순서 · 같은 ok() 로(src/tools/read-messages.ts Mode A). */
function historyText(r: unknown[][]): string {
  const s = (v: unknown) => v as string | null;
  return ok({
    mode: 'history',
    count: r.length,
    marked_read: 0,
    messages: r.map((x) => ({
      msg_id: x[1],
      from: s(x[5]) ?? s(x[6]),
      from_workspace: x[7],
      is_direct: x[8] === 1,
      content: x[3],
      type: x[4],
      ref_msg_id: x[9],
      status: x[2],
      created_at: normalizeTs(s(x[10])),
      created_at_local: localIso(s(x[10])),
    })),
  }).content[0].text;
}

// ─── 계측 — 요청 동안 준비된 SQL(test/inbox.test.ts 와 같은 방식) · 실행 계획 ───
async function recorded<T>(fn: () => T | Promise<T>): Promise<{ result: T; sql: string[] }> {
  const seen: string[] = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (
    this: unknown,
    source: string,
  ) {
    seen.push(source);
    return original.call(sqlite, source);
  } as unknown as typeof sqlite.prepare;
  try {
    return { result: await fn(), sql: seen };
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
}
function planOf(conn: Database.Database, source: string): string[] {
  const n = (source.match(/\?/g) ?? []).length;
  return (
    conn.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array(n).fill(null)) as { detail: string }[]
  ).map((p) => p.detail);
}
/** 기록된 문장 중 `re` 에 맞는 것 하나(같은 글은 하나로) — 없거나 여럿이면 실패. */
function only(seen: string[], re: RegExp, what: string): string {
  const hits = [...new Set(seen.filter((s) => re.test(s)))];
  assert.equal(
    hits.length,
    1,
    `${what} 문장이 ${hits.length}개 — ${hits.join(' ‖ ') || '(기록 없음 — 계측이 안 듣나)'}`,
  );
  return hits[0];
}
const noTempSort = (plan: string[], what: string) =>
  assert.ok(
    !plan.some((d) => /TEMP B-TREE/.test(d)),
    `${what}: 임시 B-tree 로 정렬한다 — ${plan.join(' | ')}`,
  );
const usesIndex = (plan: string[], re: RegExp, what: string) =>
  assert.ok(
    plan.some((d) => re.test(d)),
    `${what}: 정한 색인으로 안 찾는다 — ${plan.join(' | ')}`,
  );

// ─── 픽스처 ───
let msgIds: number[] = []; // Y 가 받은 메시지 번호(오름)
let rid = 0;
function claim(
  mid: string,
  agentId: string,
  status: string,
  o: { requested: number; granted?: number | null; ended?: number | null },
): string {
  const id = `mc_t43_${String(++rid).padStart(4, '0')}`;
  sqlite
    .prepare(
      `INSERT INTO machine_claims (id, machine_id, agent_id, workspace_id, mode, note, status, lease_minutes, requested_at,
         granted_at, expires_at, expected_end_at, expected_minutes, last_seen_at, ended_at, end_reason, group_id)
       VALUES (?, ?, ?, ?, 'exclusive', NULL, ?, 10, ?, ?, ?, NULL, NULL, ?, ?, ?, NULL)`,
    )
    .run(
      id,
      mid,
      agentId,
      MW,
      status,
      iso(o.requested),
      o.granted == null ? null : iso(o.granted),
      o.granted == null ? null : iso(o.granted + 10 * MIN),
      iso(o.requested),
      o.ended == null ? null : iso(o.ended),
      o.ended == null ? null : status,
    );
  return id;
}
function event(mid: string, kind: string, at: number): void {
  const rules = kind === 'rules_changed';
  sqlite
    .prepare(
      `INSERT INTO machine_events (machine_id, kind, agent_id, claim_id, reason, before, after, ip, ua, at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, NULL, NULL, ?)`,
    )
    .run(
      mid,
      kind,
      A,
      rules ? '시험' : null,
      rules ? '{"modes":["exclusive","shared"]}' : null,
      rules ? '{"modes":["exclusive","shared","gpu"]}' : null,
      iso(at),
    );
}
let lostClaim = ''; // 잃음 알림 후보(만료 · 24시간 안)

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  for (const [ws, p, l] of [
    [WS, 'p', 'x'],
    [WS, 'p', 'y'],
    [WS, 'p', 'z'],
    ['idx43b', 'q', 'w'],
    [MW, 'p', 'a'],
    [MW, 'p', 'b'],
    [MW, 'p', 'c'],
    [MW, 'p', 'd'],
  ]) {
    const r = await call('register_agent', { workspace: ws, project: p, laptop: l });
    assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
  }
  // 메시지 — 읽은 것 · 미읽 · 둘에게 · 다른 사람에게만 · DM · 허브 알림 · message_id 없는 줄이 섞이게
  const send = async (targets: string[], content: string) => {
    const r = await call('send_message', {
      from_agent_id: X,
      targets,
      content,
      type: 'notify',
      workspace: WS,
    });
    assert.ok(r.msg_id, `셋업 실패: ${JSON.stringify(r)}`);
    return r.msg_id as number;
  };
  for (let i = 0; i < 8; i++) msgIds.push(await send([Y], `읽을 것 ${i} ${'가'.repeat(i * 50)}`));
  const got = await call('read_messages', { agent_id: Y });
  assert.equal(got.count, 8, '셋업: 미읽 8건이 읽음이 돼야');
  for (let i = 0; i < 4; i++) {
    msgIds.push(await send([Y, Z], `둘에게 ${i}`));
    await send([Z], `Z 에게만 ${i}`);
    msgIds.push(await send([Y], `미읽 ${i}`));
  }
  for (let i = 0; i < 2; i++) {
    const r = await call('send_direct_message', {
      from_agent_id: W,
      targets: [Y],
      content: `DM ${i}`,
      type: 'question',
    });
    assert.ok(r.msg_id, `셋업 실패: ${JSON.stringify(r)}`);
    msgIds.push(r.msg_id);
  }
  const hub = sqlite
    .prepare(
      `INSERT INTO messages (from_agent_id, workspace_id, content, type, is_direct, created_at, from_system)
       VALUES (NULL, NULL, '허브 알림', 'notify', 1, ?, 'hub:machines')`,
    )
    .run(iso(T)).lastInsertRowid as number;
  sqlite
    .prepare(
      "INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, 'pending')",
    )
    .run(hub, Y);
  msgIds.push(hub);
  sqlite
    .prepare(
      "INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (NULL, ?, 'pending')",
    )
    .run(Y);
  msgIds = msgIds.sort((a, b) => a - b);

  // 머신 — 구성원 A · B · C(잡은 적 없음) · D 는 비구성원(예전 잠금만)
  for (const [name, who] of [
    ['m43', [A, B, C]],
    ['m43h', [A]],
    ['m43l', [A]],
  ] as const) {
    for (const [i, agentId] of who.entries()) {
      const r = joinMachine({
        agentId,
        fingerprint: fp(`${name}-uuid`),
        ...(i === 0 ? { name } : {}),
      });
      assert.ok(r.ok, `셋업 실패: ${JSON.stringify(r)}`);
    }
  }
  const m43 = machineId('m43');
  // 끝난 잠금 30 — 셋씩 같은 ended_at(동률) · 넣는 순서(rowid)와 status 순서가 어긋나게 · LIMIT 20 이 동률 묶음 가운데를 자른다
  const triple = [
    ['released', A],
    ['yielded', D],
    ['expired', B],
  ] as const;
  for (let g = 0; g < 10; g++) {
    const ended = T - (g + 1) * 10 * MIN;
    for (const [k, [status, who]] of triple.entries()) {
      const s = g % 3 === 2 && k === 0 ? 'forced' : status;
      claim(m43, who, s, {
        requested: ended - 20 * MIN,
        granted: s === 'yielded' ? null : ended - 15 * MIN,
        ended,
      });
    }
  }
  claim(m43, C, 'yielded', { requested: T - 300 * MIN, granted: null, ended: T - 299 * MIN }); // C = 잡힌 적 없음
  // 규칙 이력 — m43: created + rules_changed 3 + 다른 사건 사이사이 · m43h: rules_changed 25(LIMIT 20 을 넘는다)
  for (let i = 0; i < 40; i++)
    event(m43, i % 13 === 5 ? 'rules_changed' : 'joined', T - (40 - i) * MIN);
  const m43h = machineId('m43h');
  for (let i = 0; i < 60; i++)
    event(m43h, i % 2 === 0 && i < 50 ? 'rules_changed' : 'left', T - (60 - i) * MIN);
  // 잃음 알림 후보 — m43l: A 의 만료(1시간 전) 뒤에 다른 잠금들(넣는 순서 ≠ status 순서 ≠ 새 색인 순서)
  const m43l = machineId('m43l');
  lostClaim = claim(m43l, A, 'expired', {
    requested: T - 121 * MIN,
    granted: T - 120 * MIN,
    ended: T - 60 * MIN,
  });
  claim(m43l, B, 'released', {
    requested: T - 55 * MIN,
    granted: T - 55 * MIN,
    ended: T - 50 * MIN,
  });
  claim(m43l, D, 'expired', {
    requested: T - 54 * MIN,
    granted: T - 54 * MIN,
    ended: T - 40 * MIN,
  });
  claim(m43l, D, 'released', {
    requested: T - 53 * MIN,
    granted: T - 53 * MIN,
    ended: T - 45 * MIN,
  });
  claim(m43l, B, 'forced', { requested: T - 52 * MIN, granted: T - 52 * MIN, ended: T - 30 * MIN });
  claim(m43l, B, 'yielded', { requested: T - 51 * MIN, granted: null, ended: T - 51 * MIN });

  // 옛 DB — 같은 행 · 0043 색인 없음
  const oldPath = join(TEST_TMP_DIR, 'old-indexes.db');
  sqlite.exec(`VACUUM INTO '${oldPath.replace(/'/g, "''")}'`);
  oldDb = new Database(oldPath);
  for (const name of Object.keys(NEW_INDEXES)) oldDb.exec(`DROP INDEX ${name}`);
});

after(() => {
  setClockForTest(null);
  try {
    oldDb?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

// ─── ① 마이그레이션 ───
describe('① drizzle/0043 — 색인만 · 멱등', () => {
  const xinfo = (conn: Database.Database, name: string) =>
    (
      conn
        .prepare('SELECT name, desc FROM pragma_index_xinfo(?) WHERE key = 1 ORDER BY seqno')
        .all(name) as {
        name: string;
        desc: number;
      }[]
    ).map((r) => [r.name, r.desc]);
  const indexList = (conn: Database.Database) =>
    conn
      .prepare(
        "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
      )
      .all();
  const upTo0042 = (file: string) => {
    const d = new Database(join(TEST_TMP_DIR, file));
    for (const name of MIGRATIONS.slice(0, MIGRATIONS.indexOf(M43)))
      d.exec(readFileSync(join(REPO, 'drizzle', `${name}.sql`), 'utf8'));
    return d;
  };

  test('시험 DB 에 넷이 그 표 · 그 칸 · 그 방향(ended_at DESC)으로 있다', () => {
    assert.ok(MIGRATIONS.includes(M43), 'setup-testdb 의 MIGRATIONS 에 0043 이 없다');
    for (const [name, want] of Object.entries(NEW_INDEXES)) {
      const row = sqlite
        .prepare("SELECT tbl_name FROM sqlite_master WHERE type = 'index' AND name = ?")
        .get(name) as { tbl_name: string } | undefined;
      assert.equal(row?.tbl_name, want.table, `${name} 이 ${want.table} 에 없다`);
      assert.deepEqual(xinfo(sqlite, name), want.cols, `${name} 의 칸 · 방향`);
    }
  });

  test('0042 까지 깐 DB 에 0043 을 두 번 — 둘째도 무해 · 색인만 늘고 표 · 트리거는 그대로', () => {
    const d = upTo0042('upto0042-exec.db');
    try {
      const before0043 = d
        .prepare("SELECT type, name, sql FROM sqlite_master WHERE type <> 'index' ORDER BY name")
        .all();
      const idxBefore = indexList(d);
      const text = readFileSync(SQL_FILE, 'utf8');
      d.exec(text);
      const idxOnce = indexList(d);
      d.exec(text); // IF NOT EXISTS — 다시 깔아도 같다
      assert.deepEqual(indexList(d), idxOnce, '두 번째 적용이 무언가를 바꿨다');
      assert.deepEqual(
        d
          .prepare("SELECT type, name, sql FROM sqlite_master WHERE type <> 'index' ORDER BY name")
          .all(),
        before0043,
        '0043 이 표 · 트리거 · 뷰를 바꿨다 — 색인만 더해야 한다',
      );
      const added = (idxOnce as { name: string }[])
        .map((r) => r.name)
        .filter((n) => !(idxBefore as { name: string }[]).some((r) => r.name === n));
      assert.deepEqual(added.sort(), Object.keys(NEW_INDEXES).sort());
      for (const [name, want] of Object.entries(NEW_INDEXES))
        assert.deepEqual(xinfo(d, name), want.cols, name);
    } finally {
      d.close();
    }
  });

  test('파일은 CREATE INDEX IF NOT EXISTS 넷뿐이다(DROP · ALTER · 쓰기 없음)', () => {
    const stmts = readFileSync(SQL_FILE, 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(--|$)/.test(l))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    assert.equal(stmts.length, 4, stmts.join(' ‖ '));
    for (const s of stmts)
      assert.match(s, /^CREATE INDEX IF NOT EXISTS `idx_[a-z_]+` ON `[a-z_]+` \(/);
  });

  test('scripts/apply-sql.ts 로 두 번 — 첫째는 깔고 원장에 한 줄 · 둘째는 건너뛴다', () => {
    upTo0042('upto0042-apply.db').close();
    const dbPath = join(TEST_TMP_DIR, 'upto0042-apply.db');
    const env: NodeJS.ProcessEnv = { ...process.env, DB_PATH: dbPath };
    delete env.NODE_TEST_CONTEXT;
    const run = () =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/apply-sql.ts', `drizzle/${M43}.sql`],
        {
          cwd: REPO,
          env,
          encoding: 'utf8',
          timeout: 60_000,
        },
      );
    const first = run();
    assert.equal(first.status, 0, `첫 적용 실패: ${first.stderr}`);
    assert.match(first.stdout, new RegExp(`applied drizzle/${M43}\\.sql`));
    const second = run();
    assert.equal(second.status, 0, `두 번째 실패: ${second.stderr}`);
    assert.match(second.stdout, new RegExp(`${M43} already applied at .* skipping`));
    const d = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      assert.deepEqual(
        d.prepare('SELECT name FROM _migrations WHERE name = ?').all(M43),
        [{ name: M43 }],
        '원장에 한 줄이어야',
      );
      for (const [name, want] of Object.entries(NEW_INDEXES))
        assert.deepEqual(xinfo(d, name), want.cols, name);
    } finally {
      d.close();
    }
  });

  test('schema.ts 가 0043 색인을 이름으로 가리킨다(색인은 SQL 에만 — 관례)', () => {
    const names = [
      ...readFileSync(SQL_FILE, 'utf8').matchAll(/CREATE INDEX IF NOT EXISTS `([a-z_]+)`/g),
    ].map((m) => m[1]);
    assert.deepEqual(
      names.sort(),
      Object.keys(NEW_INDEXES).sort(),
      'SQL 파일의 색인 목록을 못 읽었다',
    );
    const schema = readFileSync(join(REPO, 'src', 'db', 'schema.ts'), 'utf8');
    const missing = names.filter((n) => !schema.includes(n));
    assert.deepEqual(
      missing,
      [],
      'schema.ts 가 이 색인을 모른다 — 표 옆 주석에 이름 · 칸을 적는다',
    );
  });
});

// ─── ② 계획 · ③ 같은 답 — 메시지 ───
describe('read_messages(last_n) — (to_agent_id, message_id) 를 거꾸로 · 옛 질의와 같은 응답', () => {
  const CASES: { last_n: number; before_id?: () => number }[] = [
    { last_n: 1 },
    { last_n: 5 },
    { last_n: 50 },
    { last_n: 0 },
    { last_n: 3, before_id: () => msgIds[10] },
    { last_n: 0, before_id: () => msgIds[10] },
    { last_n: 4, before_id: () => msgIds[0] }, // 그보다 오래된 것 없음
    { last_n: 2, before_id: () => msgIds[msgIds.length - 1] + 100 },
  ];

  test('② 계획 — 색인 하나로 찾고 정렬하지 않는다(before_id 는 message_id 범위)', async () => {
    for (const c of CASES) {
      const args = {
        agent_id: Y,
        last_n: c.last_n,
        ...(c.before_id ? { before_id: c.before_id() } : {}),
      };
      const rec = await recorded(() => readText(args));
      const stmt = only(
        rec.sql,
        /inner join "messages"/i,
        `read_messages ${JSON.stringify(args)} 의 조회`,
      );
      const plan = planOf(sqlite, stmt);
      usesIndex(
        plan,
        c.before_id
          ? /^SEARCH message_targets USING (COVERING )?INDEX idx_message_targets_to_agent_message \(to_agent_id=\? AND message_id<\?\)/
          : /^SEARCH message_targets USING (COVERING )?INDEX idx_message_targets_to_agent_message \(to_agent_id=\?\)/,
        JSON.stringify(args),
      );
      noTempSort(plan, JSON.stringify(args));
    }
  });

  test('② 미읽(기본) 길은 옛 색인 (to_agent_id, status) 그대로 — 새 색인이 뺏지 않는다', async () => {
    const rec = await recorded(() => readText({ agent_id: X })); // X 는 받은 게 없다 — 읽음 처리할 것 없이 문장만
    const stmt = only(rec.sql, /inner join "messages".*"status" = \?/i, '미읽 조회');
    usesIndex(
      planOf(sqlite, stmt),
      /^SEARCH message_targets USING INDEX idx_message_targets_to_agent_status \(to_agent_id=\? AND status=\?\)/,
      '미읽',
    );
  });

  test('③ 응답 바이트 = 옛 질의(옛 DB) · 옛 질의(새 DB = DB 먼저) · 새 질의(옛 DB = 코드 먼저) 행도 같다', async () => {
    for (const c of CASES) {
      const beforeId = c.before_id?.();
      const args = {
        agent_id: Y,
        last_n: c.last_n,
        ...(beforeId !== undefined ? { before_id: beforeId } : {}),
      };
      const oldRows = rows(oldDb, OLD.lastN(Y, c.last_n, beforeId));
      const rec = await recorded(() => readText(args));
      assert.equal(
        rec.result,
        historyText(oldRows),
        `응답이 옛 질의와 다르다: ${JSON.stringify(args)}`,
      );
      assert.deepEqual(
        rows(sqlite, OLD.lastN(Y, c.last_n, beforeId)),
        oldRows,
        `DB 먼저(옛 질의 · 새 색인): ${JSON.stringify(args)}`,
      );
      const stmt = only(rec.sql, /inner join "messages"/i, '조회');
      const params = [
        Y,
        ...(beforeId !== undefined ? [beforeId] : []),
        ...(c.last_n > 0 ? [c.last_n] : []),
      ];
      assert.deepEqual(
        rowsOf(oldDb, stmt, params),
        oldRows,
        `코드 먼저(새 질의 · 옛 색인): ${JSON.stringify(args)}`,
      );
    }
    // 공허하지 않게 — 읽은 것 · 미읽 · DM · 허브 알림이 다 실린 경우가 있다
    const all = JSON.parse(await readText({ agent_id: Y, last_n: 0 })) as {
      messages: { status: string; is_direct: boolean; from: string }[];
    };
    assert.equal(all.messages.length, msgIds.length, 'message_id 없는 줄은 빠지고 나머지는 다');
    assert.ok(
      all.messages.some((m) => m.status === 'read') &&
        all.messages.some((m) => m.status === 'pending'),
    );
    assert.ok(
      all.messages.some((m) => m.is_direct && m.from === W) &&
        all.messages.some((m) => m.from === 'hub:machines'),
    );
  });
});

describe('inbox · /agents 받은 쪽 MAX', () => {
  test('② inbox — 한 문장 · pending 은 (to_agent_id, status) · latest 는 (to_agent_id, message_id) 끝', async () => {
    const rec = await recorded(() => readInbox(Y));
    const stmt = only(rec.sql, /from "message_targets"/i, 'inbox');
    const plan = planOf(sqlite, stmt);
    usesIndex(
      plan,
      /^SEARCH message_targets USING INDEX idx_message_targets_to_agent_status \(to_agent_id=\? AND status=\?\)/,
      'inbox pending',
    );
    usesIndex(
      plan,
      /^SEARCH message_targets USING COVERING INDEX idx_message_targets_to_agent_message \(to_agent_id=\?\)/,
      'inbox latest',
    );
    assert.ok(
      !plan.some((d) => /^SCAN message_targets/.test(d)),
      `inbox 가 표를 훑는다: ${plan.join(' | ')}`,
    );
  });

  test('③ inbox 값 = 옛 질의(옛 DB · 새 DB) — message_id 없는 줄은 안 센다 · 받은 것 없음 = 0 · null · 없는 ID = null', () => {
    for (const who of [Y, Z, X, W]) {
      const o = rows(oldDb, OLD.inbox(who))[0] as [number, number | null];
      assert.deepEqual(rows(sqlite, OLD.inbox(who))[0], o, `DB 먼저: ${who}`);
      assert.deepEqual(
        readInbox(who),
        { agentId: who, pending: o[0] ?? 0, latestMsgId: o[1] ?? null },
        who,
      );
    }
    const y = readInbox(Y)!;
    assert.ok(
      y.pending >= 2 && y.latestMsgId === msgIds[msgIds.length - 1],
      `공허한 비교: ${JSON.stringify(y)}`,
    );
    assert.equal(readInbox('idx43-no-such-agent'), null);
  });

  test('② /agents 받은 쪽 MAX 가 새 색인 끝 한 번(덮는 색인)', async () => {
    const rec = await recorded(() => lastMessageByAgent([X, Y, Z, W]));
    assert.equal(rec.result.get(Y)?.id, msgIds[msgIds.length - 1]);
    const stmt = only(rec.sql, /max\([^)]*"message_id"\)/i, '받은 쪽 MAX');
    usesIndex(
      planOf(sqlite, stmt),
      /^SEARCH message_targets USING COVERING INDEX idx_message_targets_to_agent_message \(to_agent_id=\?\)/,
      '받은 쪽 MAX',
    );
  });
});

// ─── ② 계획 · ③ 같은 답 · ④ 한 번 — 머신 상세 ───
describe('머신 상세 — 그 머신의 사건 · 잠금 수에 비례하지 않는다', () => {
  test('② 규칙 이력 · 끝난 잠금 · 구성원 · 오늘 수가 0043 색인으로 · 정렬 없음 · 표를 안 훑는다 · ④ membersOf 한 번', async () => {
    const rec = await recorded(() => machineDetail('m43'));
    assert.ok(rec.result, '셋업: m43 이 없다');
    const kinds = [
      ...new Set(rec.sql.filter((s) => /from "machine_events" where .*"kind" = \?/i.test(s))),
    ];
    assert.equal(
      kinds.length,
      1,
      `규칙 이력 문장(kind 마다 같은 글)이 하나가 아니다: ${kinds.join(' ‖ ')}`,
    );
    assert.equal(
      rec.sql.filter((s) => s === kinds[0]).length,
      2,
      '규칙 이력은 kind 마다 한 번(created · rules_changed)',
    );
    const kindPlan = planOf(sqlite, kinds[0]);
    usesIndex(
      kindPlan,
      /^SEARCH machine_events USING INDEX idx_machine_events_machine_kind \(machine_id=\? AND kind=\?\)/,
      '규칙 이력',
    );
    noTempSort(kindPlan, '규칙 이력');

    const ended = only(
      rec.sql,
      /from "machine_claims" where .*"status" in \(\?, \?, \?, \?\)/i,
      '끝난 잠금',
    );
    const endedPlan = planOf(sqlite, ended);
    usesIndex(
      endedPlan,
      /^SEARCH machine_claims USING INDEX idx_machine_claims_machine_ended \(machine_id=\?\)/,
      '끝난 잠금',
    );
    noTempSort(endedPlan, '끝난 잠금');

    const groupBy = rec.sql.filter((s) => /group by ("machine_claims"\.)?"agent_id"/i.test(s));
    assert.equal(
      groupBy.length,
      1,
      `membersOf 를 ${groupBy.length}번 물었다 — 상세는 한 번(memberList 를 요약에도)`,
    );
    const gPlan = planOf(sqlite, groupBy[0]);
    usesIndex(
      gPlan,
      /^SEARCH machine_claims USING COVERING INDEX idx_machine_claims_machine_agent_granted \(machine_id=\?\)/,
      '구성원 마지막 잡은 시각',
    );
    noTempSort(gPlan, '구성원 마지막 잡은 시각');

    const today = only(
      rec.sql,
      /count\(\*\).*from "machine_claims".*"granted_at" >= /i,
      '오늘 잡힌 수',
    );
    usesIndex(
      planOf(sqlite, today),
      /USING COVERING INDEX idx_machine_claims_machine_agent_granted/,
      '오늘 잡힌 수',
    );

    for (const s of rec.sql.filter((x) => /"machine_(events|claims)"/.test(x))) {
      const plan = planOf(sqlite, s);
      assert.ok(
        !plan.some((d) => /^SCAN machine_(events|claims)\b/.test(d)),
        `표를 훑는다: ${s}\n  → ${plan.join(' | ')}`,
      );
    }
  });

  test('③ 규칙 이력 = 옛 IN 질의(옛 DB · 새 DB) — 두 kind 가 섞인 머신 · LIMIT 20 을 넘는 머신', () => {
    for (const name of ['m43', 'm43h']) {
      const mid = machineId(name);
      const oldIds = rows(oldDb, OLD.rulesHistory(mid)).map((r) => r[0]);
      assert.deepEqual(
        rows(sqlite, OLD.rulesHistory(mid)).map((r) => r[0]),
        oldIds,
        `DB 먼저: ${name}`,
      );
      const d = machineDetail(name)!;
      assert.deepEqual(
        d.rulesHistory.map((e) => e.id),
        oldIds,
        name,
      );
      if (name === 'm43')
        assert.deepEqual([...new Set(d.rulesHistory.map((e) => e.kind))].sort(), [
          'created',
          'rules_changed',
        ]);
      else assert.equal(d.rulesHistory.length, 20, 'm43h 는 LIMIT 20 에 닿아야 공허하지 않다');
    }
  });

  test('③ 끝난 잠금(동률 포함) = 옛 질의(옛 DB) · 계획을 바꿔도(NOT INDEXED · 옛 색인 강제 · 옛 DB) 같은 순서', async () => {
    const mid = machineId('m43');
    const oldIds = rows(oldDb, OLD.recentEnded(mid)).map((r) => r[0]);
    // 공허하지 않게 — 20 안에 동률 묶음이 있고 status 순서가 넣은 순서와 어긋난다
    const endedAt = rows(oldDb, OLD.recentEnded(mid)).map((r) => r[14]);
    assert.ok(new Set(endedAt).size < endedAt.length, '픽스처에 동률이 없다');
    assert.deepEqual(
      rows(sqlite, OLD.recentEnded(mid)).map((r) => r[0]),
      oldIds,
      'DB 먼저(옛 질의 · 새 색인)',
    );
    const rec = await recorded(() => machineDetail('m43'));
    assert.deepEqual(
      rec.result!.recentEnded.map((e) => e.claimId),
      oldIds,
    );
    const stmt = only(
      rec.sql,
      /from "machine_claims" where .*"status" in \(\?, \?, \?, \?\)/i,
      '끝난 잠금',
    );
    const params = [mid, 'released', 'yielded', 'expired', 'forced', 20];
    const notIndexed = stmt.replace('from "machine_claims"', 'from "machine_claims" NOT INDEXED');
    const oldIndex = stmt.replace(
      'from "machine_claims"',
      'from "machine_claims" INDEXED BY idx_machine_claims_machine_status',
    );
    assert.ok(notIndexed !== stmt && oldIndex !== stmt, `계획을 바꿔 끼우지 못했다: ${stmt}`);
    for (const [what, conn, text] of [
      ['그대로', sqlite, stmt],
      ['NOT INDEXED', sqlite, notIndexed],
      ['옛 색인 강제', sqlite, oldIndex],
      ['코드 먼저(옛 DB)', oldDb, stmt],
    ] as const)
      assert.deepEqual(
        rowsOf(conn, text, params).map((r) => r[0]),
        oldIds,
        what,
      );
  });

  test('② ③ 잃음 알림의 뒤 잠금 — 옛 색인 (machine_id, status) 그대로 · 순서 = 옛 질의(옛 DB) · DB 먼저는 같은 줄(순서 무관)', async () => {
    const rec = await recorded(() => sweepMachines());
    const stmt = only(rec.sql, /from "machine_claims" where .*"id" <> \?/i, '뒤 잠금');
    const plan = planOf(sqlite, stmt);
    usesIndex(
      plan,
      /^SEARCH machine_claims USING INDEX idx_machine_claims_machine_status \(machine_id=\?\)/,
      '뒤 잠금',
    );
    noTempSort(plan, '뒤 잠금');
    const c = sqlite
      .prepare('SELECT machine_id, ended_at FROM machine_claims WHERE id = ?')
      .get(lostClaim) as {
      machine_id: string;
      ended_at: string;
    };
    const params = [c.machine_id, lostClaim, c.ended_at, c.ended_at];
    const oldIds = rows(oldDb, OLD.later(c.machine_id, lostClaim, c.ended_at)).map((r) => r[0]);
    assert.ok(oldIds.length >= 4, `공허한 비교: ${oldIds.join(',')}`);
    assert.deepEqual(
      rowsOf(sqlite, stmt, params).map((r) => r[0]),
      oldIds,
      '새 질의 · 새 DB',
    );
    assert.deepEqual(
      rowsOf(oldDb, stmt, params).map((r) => r[0]),
      oldIds,
      '새 질의 · 옛 DB(코드 먼저)',
    );
    // 옛 질의(순서 없음)는 새 DB 에서 다른 색인을 골라 순서가 바뀔 수 있다 — 줄은 같다(drizzle/0043 머리 · 잃음 알림은 grantedAt 으로 다시 정렬)
    assert.deepEqual(
      rows(sqlite, OLD.later(c.machine_id, lostClaim, c.ended_at))
        .map((r) => r[0])
        .sort(),
      [...oldIds].sort(),
      'DB 먼저(옛 질의 · 새 색인): 줄이 같아야',
    );
  });

  test('③ 구성원 · 오늘 수 — 값이 옛 DB 와 같다(같은 질의 · 다른 색인)', () => {
    const d = machineDetail('m43')!;
    assert.deepEqual(
      d.memberList.map((m) => [m.agentId, m.lastClaimAt]),
      [A, B, C].map((a) => [
        a,
        (
          oldDb
            .prepare(
              'SELECT max(granted_at) m FROM machine_claims WHERE machine_id = ? AND agent_id = ?',
            )
            .get(machineId('m43'), a) as {
            m: string | null;
          }
        ).m,
      ]),
    );
    assert.equal(
      d.memberList.find((m) => m.agentId === C)?.lastClaimAt,
      null,
      'C 는 잡힌 적이 없다',
    );
    assert.equal(d.members, 3);
    const since = new Date(T);
    since.setHours(0, 0, 0, 0);
    const want = (
      oldDb
        .prepare('SELECT count(*) n FROM machine_claims WHERE machine_id = ? AND granted_at >= ?')
        .get(machineId('m43'), since.toISOString()) as { n: number }
    ).n;
    assert.ok(want > 0, '공허한 비교 — 오늘 잡힌 것이 픽스처에 없다');
    assert.equal(d.todayClaims, want);
  });
});

// ─── ⑤ 전제 ───
test('⑤ 같은 (to_agent_id, message_id) 두 줄은 앱이 만들지 않는다 — 격리 배달도 DM 도 하나로(11-16 #2211 메시지-5 — 옛 격리 배달은 거절)', async () => {
  const dup = await call('send_message', {
    from_agent_id: X,
    targets: [Y, Y],
    content: '둘',
    type: 'notify',
    workspace: WS,
  });
  assert.equal(dup.error, undefined, JSON.stringify(dup));
  assert.equal(dup.target_count, 1, '겹친 ID 는 한 번(DM 과 같은 규칙)');
  const dm = await call('send_direct_message', {
    from_agent_id: W,
    targets: [Y, Y],
    content: 'DM 둘',
    type: 'notify',
  });
  assert.ok(dm.msg_id, JSON.stringify(dm));
  assert.equal(
    (
      sqlite
        .prepare('SELECT count(*) n FROM message_targets WHERE message_id = ? AND to_agent_id = ?')
        .get(dm.msg_id, Y) as {
        n: number;
      }
    ).n,
    1,
  );
  assert.equal(
    (
      sqlite
        .prepare(
          'SELECT count(*) n FROM (SELECT to_agent_id, message_id FROM message_targets WHERE message_id IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1)',
        )
        .get() as { n: number }
    ).n,
    0,
  );
});
