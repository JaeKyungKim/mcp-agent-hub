// 허브 기동 기록(drizzle/0041 · src/mcp/hub-boots.ts · 기획 hub-main-page-plan #2196 §05).
//   ① 한 줄 — 기동 시각 · 커밋 · 커밋 안 된 변경(1 · 0 · 모름) · 기동 방식 · 판 · 지난 살아 있음(ms → ISO+Z · 없으면 NULL)
//   ② append-only — UPDATE · DELETE 를 DB 트리거가 거부한다(schema.ts 에 없고 SQL 에만)
//   ③ 기간 읽기 [from, to) · 끝 없음
//   ④ index.ts — 지난 살아 있음을 이번 기록(startAliveMark) **전에** 읽어 넘긴다 · 보고(startBootReturnReport) 뒤
//   ⑤ 표가 없어도(배포 창 — 새 코드 + 옛 DB) 허브는 뜬다 — noteHubBoot 는 던지지 않고 error 한 줄(code=hub.boot_record_failed)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { hubBootsBetween, noteHubBoot, recordHubBoot } from '../src/mcp/hub-boots';
import { setLogSinksForTest } from '../src/util/log';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const B = { startedAt: '2026-11-07T09:00:00.000Z', commit: 'abc1234', dirty: false, boot: 'bundle' as const, version: '1.2.3' };

test('① 한 줄 — 칸 그대로 · 지난 살아 있음은 ISO+Z · dirty 1/0/NULL', () => {
  const id = recordHubBoot(B, Date.parse('2026-11-07T08:55:00.000Z'));
  const id2 = recordHubBoot({ ...B, startedAt: '2026-11-07T10:00:00.000Z', commit: null, dirty: null, boot: 'tsx', version: null }, null);
  const id3 = recordHubBoot({ ...B, startedAt: '2026-11-07T11:00:00.000Z', dirty: true }, null);
  const rows = sqlite.prepare('SELECT * FROM hub_boots WHERE id IN (?, ?, ?) ORDER BY id').all(id, id2, id3) as Record<string, unknown>[];
  assert.deepEqual(rows[0], {
    id,
    started_at: '2026-11-07T09:00:00.000Z',
    build_commit: 'abc1234',
    build_dirty: 0,
    boot_kind: 'bundle',
    build_version: '1.2.3',
    prev_alive_at: '2026-11-07T08:55:00.000Z',
  });
  assert.equal(rows[1].build_commit, null);
  assert.equal(rows[1].build_dirty, null);
  assert.equal(rows[1].boot_kind, 'tsx');
  assert.equal(rows[1].prev_alive_at, null);
  assert.equal(rows[2].build_dirty, 1);
});

test('② append-only — UPDATE · DELETE 거부(트리거)', () => {
  const id = recordHubBoot(B, null);
  assert.throws(() => sqlite.prepare("UPDATE hub_boots SET build_commit = 'x' WHERE id = ?").run(id), /hub_boot_immutable/);
  assert.throws(() => sqlite.prepare('DELETE FROM hub_boots WHERE id = ?').run(id), /hub_boot_immutable/);
  const trig = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'hub_boots' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(trig, ['hub_boots_no_delete', 'hub_boots_no_update']);
});

test('③ 기간 [from, to) · 끝 없음 · 옛것부터', () => {
  const inDay = hubBootsBetween('2026-11-07T09:30:00.000Z', '2026-11-07T10:30:00.000Z');
  assert.deepEqual(inDay.map((r) => r.startedAt), ['2026-11-07T10:00:00.000Z']);
  const open = hubBootsBetween('2026-11-07T10:00:00.000Z', null).map((r) => r.startedAt);
  assert.deepEqual(open, ['2026-11-07T10:00:00.000Z', '2026-11-07T11:00:00.000Z']);
});

test('④ index.ts — 보고 뒤 · 살아 있음 기록 앞에서 지난 값을 읽어 넘긴다', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
  const report = src.indexOf('aliveAt: readAliveAt()');
  const boot = src.indexOf('noteHubBoot(BUILD, readAliveAt());');
  const mark = src.indexOf('startAliveMark();');
  assert.ok(report > 0 && boot > 0 && mark > 0, '세 자리가 다 있어야 한다');
  assert.ok(report < boot && boot < mark, '살아 있음 기록을 시작한 뒤에 읽으면 지난 프로세스의 값이 아니다');
});

test('⑤ 표가 없으면 던지지 않고 error 한 줄 · null', () => {
  const errs: string[] = [];
  const restore = setLogSinksForTest({ err: (l) => void errs.push(l) });
  try {
    sqlite.exec('DROP TABLE hub_boots'); // 트리거도 같이 사라진다 — 이 파일의 마지막 시험
    assert.equal(noteHubBoot(B, null), null);
  } finally {
    restore();
  }
  assert.ok(
    errs.some((l) => /^\[MCP Agent Hub\] 허브 기동 기록을 건너뛴다\(허브는 그대로 뜬다\): no such table: hub_boots · code=hub\.boot_record_failed$/.test(l)),
    errs.join('\n'),
  );
});
