// 기동 뒤 안 돌아온 에이전트 로그(src/mcp/boot-return.ts · hub-backlog #1431 §04 로그 보강 2) — 계약을 고정한다:
//   ① "내려가기 전 활동" = 지워지지 않았고 last_seen 이 [내려간 때 − 24h, 내려간 때] — 내려간 때 = 기동 전 last_seen 최댓값
//      (10-23 실례: 밤새 9시간 부재 · 아침 배포가 "내려간 때"를 끌어와도 전날 저녁의 맥 · 우분투가 남는다)
//   ② 돌아옴 = 기동 뒤 호출자 칸에 그 ID(메모리) 또는 last_seen ≥ 기동(DB) — 돌아온 쪽 · 기동 뒤 지워진 쪽은 빠진다
//   ③ 짧은 재기동(내려간 때 → 기동 10분 미만)은 "목록 생략" 한 줄 · 비면 "모두 돌아옴" 한 줄 · 많으면 이어지는 줄 + "외 N" ·
//      줄마다 허브 현지 시각 + "내려가기 N 전" · 기동 뒤 붙은 세션은 주소 · 판으로 한 줄 · 접두사는 [Return]([Boot] 와 안 섞인다)
//   ④ 타이머는 unref(프로세스 종료를 막지 않는다) · 읽기 실패는 허브를 내리지 않는다 · index.ts 가 세 자리에 건다
// ⏰ 시각은 허브 현지 시각으로 찍힌다 — 시간대를 고정해 UTC 로 찍으면 빨개지게 한다(허브 PC = 서울).
process.env.TZ = 'Asia/Seoul';

import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  BOOT_RETURN_LOOKBACK_MS,
  BOOT_RETURN_MIN_GAP_MS,
  bootReturnMemory,
  decideReturn,
  formatBootReturn,
  formatBootSessions,
  isShortRestart,
  noteBootCaller,
  noteBootSession,
  pickBeforeDown,
  startBootReturnReport,
  type AgentRow,
  type Candidate,
} from '../src/mcp/boot-return';
import { ALIVE_KEY, markAlive, readAliveAt, startAliveMark } from '../src/mcp/alive-mark';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);
const M = 60 * 1000;
const H = 60 * M;
const row = (id: string, lastSeen: string | null, status = 'offline', laptop: string | null = null): AgentRow => ({ id, laptop, status, lastSeen });
const T = (iso: string) => Date.parse(iso);
const ids = (cs: readonly Candidate[]) => cs.map((c) => c.id);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

// 10-23 라이브 DB(읽기 전용으로 확인)의 마지막 활동 — 허브는 10-22 19:44 KST(10:44Z)에 꺼졌고 04:45 KST(19:45Z)에 떴다.
const NIGHT: AgentRow[] = [
  row('team_a-ros2_ubuntu-ubuntu_22', '2026-10-22T10:40:19.926Z', 'online', 'ubuntu_22'),
  row('team_a-proj_x-mac', '2026-10-22T10:34:02.285Z', 'online', 'mac'),
  row('team-c-team-c-poc-pm2-project-manager', '2026-10-22T09:40:52.261Z', 'online', 'pm2'),
  row('team_a-team-d-server-win32', '2026-10-22T07:37:15.825Z', 'offline', 'win32'),
  row('old-agent', '2026-10-21T09:00:00.000Z', 'offline', 'a'), // 내려간 때보다 25시간 넘게 앞
  row('gone-agent', '2026-10-22T10:41:00.000Z', 'deleted', 'mac'), // 지워졌다 — 내려간 때도 못 끈다
  row('never', null),
];
const NIGHT_BOOT = T('2026-10-22T19:45:00Z');

test('① 밤새 부재 — 내려간 때 = 기동 전 마지막 활동 · 24시간 창 · 지워진 · 창 밖 · 빈 칸은 빠진다 · 최근 순', () => {
  const { downAt, candidates } = pickBeforeDown(NIGHT, NIGHT_BOOT);
  assert.equal(downAt, T('2026-10-22T10:40:19.926Z'), '지워진 에이전트의 더 늦은 last_seen 이 내려간 때가 되면 안 된다');
  assert.deepEqual(ids(candidates), [
    'team_a-ros2_ubuntu-ubuntu_22',
    'team_a-proj_x-mac',
    'team-c-team-c-poc-pm2-project-manager',
    'team_a-team-d-server-win32',
  ]);
});

test('① 24시간 창의 경계 — 내려간 때에서 꼭 24시간 앞은 들고 1ms 더 앞은 빠진다', () => {
  const down = T('2026-10-22T10:00:00.000Z');
  const at = (ms: number) => new Date(ms).toISOString();
  const rows = [row('down', at(down)), row('edge', at(down - 24 * H)), row('past', at(down - 24 * H - 1))];
  assert.deepEqual(ids(pickBeforeDown(rows, down + 9 * H).candidates), ['down', 'edge']);
});

test('① 아침 배포가 내려간 때를 끌어와도(05:47 기동 · 먼저 돌아온 쪽이 05:00 에 활동) 전날 저녁 쪽이 남는다 — 1시간 창이면 빠진다', () => {
  const rows = [...NIGHT, row('mcp_hub-mcp-hub-a', '2026-10-22T20:00:00.000Z', 'online', 'a')];
  const boot = T('2026-10-22T20:47:00Z');
  const day = pickBeforeDown(rows, boot);
  assert.equal(day.downAt, T('2026-10-22T20:00:00Z'));
  assert.ok(ids(day.candidates).includes('team_a-ros2_ubuntu-ubuntu_22'));
  assert.ok(ids(day.candidates).includes('team_a-proj_x-mac'));
  assert.deepEqual(ids(pickBeforeDown(rows, boot, H).candidates), ['mcp_hub-mcp-hub-a'], '24시간의 근거 — 1시간이면 맥 · 우분투가 사라진다');
  assert.equal(BOOT_RETURN_LOOKBACK_MS, 24 * H);
});

test('① 주말 부재(금 19:40 → 월 04:45 · 57시간) — 창은 기동이 아니라 내려간 때에 붙는다', () => {
  const { downAt, candidates } = pickBeforeDown(NIGHT, T('2026-10-25T19:45:00Z'));
  assert.equal(downAt, T('2026-10-22T10:40:19.926Z'));
  assert.equal(candidates.length, 4, '기동 시각에서 24시간을 재면 아무도 안 남는다');
});

test('① 기동 뒤 값은 "내려가기 전"이 아니다 · 아무도 없으면 내려간 때 null', () => {
  const boot = T('2026-10-23T00:00:00Z');
  assert.deepEqual(pickBeforeDown([row('x', '2026-10-23T00:00:00.000Z'), row('y', '2026-10-23T01:00:00Z')], boot), { downAt: null, downFrom: null, candidates: [] });
  // 옛 꼴(SQLite CURRENT_TIMESTAMP · Z 없음 · UTC)도 읽는다
  assert.deepEqual(ids(pickBeforeDown([row('z', '2026-10-22 23:00:00')], boot).candidates), ['z']);
});

test('② 돌아옴 = 호출자 ID(메모리) 또는 last_seen ≥ 기동 · 기동 뒤 지워진 쪽 · 표에서 사라진 쪽은 분모에서도 빠진다', () => {
  const { candidates } = pickBeforeDown(NIGHT, NIGHT_BOOT);
  const now = [
    row('team_a-ros2_ubuntu-ubuntu_22', '2026-10-22T10:40:19.926Z', 'offline'), // 안 돌아옴
    row('team_a-proj_x-mac', '2026-10-22T10:34:02.285Z', 'offline'), // 호출자로 돌아옴
    row('team-c-team-c-poc-pm2-project-manager', '2026-10-22T19:50:00.000Z', 'online'), // last_seen 으로 돌아옴
    row('team_a-team-d-server-win32', '2026-10-22T07:37:15.825Z', 'deleted'), // 기동 뒤 지워졌다
  ];
  const r = decideReturn(candidates, now, new Set(['team_a-proj_x-mac']), NIGHT_BOOT);
  assert.deepEqual(ids(r.unreturned), ['team_a-ros2_ubuntu-ubuntu_22']);
  assert.equal(r.total, 3);
  // 경계: last_seen 이 정확히 기동 시각이면 돌아온 것이다
  const edge = decideReturn([{ id: 'e', laptop: null, lastSeenMs: NIGHT_BOOT - 1 }], [row('e', new Date(NIGHT_BOOT).toISOString())], new Set(), NIGHT_BOOT);
  assert.deepEqual(edge, { unreturned: [], total: 1 });
});

test('③ 줄 — 허브 현지 시각 · 내려가기 N 전 · laptop 없으면 생략 · 접두사 [Return]', () => {
  const { downAt, candidates } = pickBeforeDown(NIGHT, NIGHT_BOOT);
  const unreturned = [candidates[0], candidates[1], { id: 'nolap', laptop: null, lastSeenMs: downAt! - 3 * H }];
  const lines = formatBootReturn({ unreturned, total: 4, downAt, bootAt: NIGHT_BOOT }, 10 * M);
  assert.deepEqual(lines, [
    '[Return] 기동 뒤 10m0s — 안 돌아온 에이전트 3/4 (내려간 때 10-22 19:40 → 기동 9h4m · 그 전 24h0m): ' +
      'team_a-ros2_ubuntu-ubuntu_22(laptop=ubuntu_22, last=10-22 19:40 · 내려가기 0s 전), ' +
      'team_a-proj_x-mac(laptop=mac, last=10-22 19:34 · 내려가기 6m17s 전), ' +
      'nolap(last=10-22 16:40 · 내려가기 3h0m 전)',
  ]);
});

test('③ 비면 "모두 돌아옴" 한 줄 · 후보가 없으면 그 까닭', () => {
  const downAt = T('2026-10-22T10:40:00Z');
  assert.deepEqual(formatBootReturn({ unreturned: [], total: 5, downAt, bootAt: NIGHT_BOOT }, 10 * M), [
    '[Return] 기동 뒤 10m0s — 모두 돌아옴 (5/5 · 내려간 때 10-22 19:40 → 기동 9h5m · 그 전 24h0m)',
  ]);
  assert.deepEqual(formatBootReturn({ unreturned: [], total: 0, downAt: null, bootAt: NIGHT_BOOT }, 10 * M), [
    '[Return] 기동 뒤 10m0s — 모두 돌아옴 (내려가기 전 24h0m 안에 활동한 에이전트 없음)',
  ]);
});

test('③ 짧은 재기동(내려간 때 → 기동 10분 미만)은 목록 대신 한 줄 · 10분이면 목록', () => {
  assert.equal(BOOT_RETURN_MIN_GAP_MS, 10 * M);
  const boot = T('2026-10-23T06:00:00Z');
  const c = (gap: number) => [{ id: 'busy', laptop: 'a', lastSeenMs: boot - gap }];
  const short = formatBootReturn({ unreturned: c(6000), total: 13, downAt: boot - 6000, bootAt: boot }, 10 * M);
  assert.deepEqual(short, ['[Return] 기동 뒤 10m0s — 짧은 재기동(내려간 때 10-23 14:59 → 기동 6s < 10m0s) — 목록 생략']);
  assert.equal(isShortRestart(boot - (10 * M - 1), boot), true);
  assert.equal(isShortRestart(boot - 10 * M, boot), false);
  assert.equal(isShortRestart(null, boot), false);
  const long = formatBootReturn({ unreturned: c(10 * M), total: 13, downAt: boot - 10 * M, bootAt: boot }, 10 * M);
  assert.match(long[0], /^\[Return\] 기동 뒤 10m0s — 안 돌아온 에이전트 1\/13 \(내려간 때 10-23 14:50 → 기동 10m0s · 그 전 24h0m\): busy\(/);
});

test('③ 많으면 줄을 잇고 상한을 넘는 몫은 "외 N"', () => {
  const many = Array.from({ length: 23 }, (_, i) => ({ id: `a${i}`, laptop: null, lastSeenMs: T('2026-10-22T10:00:00Z') - i }));
  const lines = formatBootReturn({ unreturned: many, total: 30, downAt: many[0].lastSeenMs, bootAt: NIGHT_BOOT }, 10 * M, { perLine: 10, maxLines: 2 });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /안 돌아온 에이전트 23\/30 .*: a0\(.*a9\(/);
  assert.match(lines[1], /^\[Return\] 안 돌아온 에이전트 \(계속 11~20\/23\): a10\(.*a19\(last=[^)]+\) … 외 3$/);
  assert.ok(!lines.join('\n').includes('a20('));
});

test('③ 기동 뒤 붙은 세션 — 주소별 수 · 판(같은 판은 ×N) · 없으면 0', () => {
  assert.equal(formatBootSessions(new Map()), '[Return] 기동 뒤 붙은 세션 0');
  const m = new Map([
    ['192.0.2.115', { n: 1, clients: new Map([['ua=undici', 1]]) }],
    ['192.0.2.210', { n: 3, clients: new Map([['claude-code 2.1.299', 2], ['mcp-remote-fallback-test 0.0.0', 1]]) }],
  ]);
  assert.equal(
    formatBootSessions(m),
    '[Return] 기동 뒤 붙은 세션 4 — 192.0.2.210 ×3(claude-code 2.1.299 ×2, mcp-remote-fallback-test 0.0.0) · 192.0.2.115 ×1(ua=undici)',
  );
});

test('④ 끝까지(밤새 부재) — 진짜 agents 표 · 시계 주입: 안 돌아온 쪽만 실리고 돌아온 · 지워진 쪽은 빠진다', async () => {
  for (const laptop of ['mac', 'ubuntu', 'back', 'rereg', 'gone', 'later', 'old']) await call('register_agent', { workspace: 'br', project: 'p', laptop });
  const real = Date.now();
  const down = real - 9 * H; // 밤새 9시간 꺼져 있었다
  const set = (id: string, ms: number, status = 'offline') =>
    sqlite.prepare('UPDATE agents SET last_seen = ?, status = ? WHERE id = ?').run(new Date(ms).toISOString(), status, id);
  set('br-p-ubuntu', down);
  set('br-p-mac', down - 6 * M);
  set('br-p-back', down - H);
  set('br-p-rereg', down - 2 * H);
  set('br-p-later', down - 3 * H);
  set('br-p-gone', down + M, 'deleted');
  set('br-p-old', down - 25 * H);

  let clock = real;
  const lines: string[] = [];
  noteBootCaller('br-p-mac'); // 시작 전 것은 안 센다(아직 기동 전)
  const timer = startBootReturnReport({ delayMs: 30, now: () => clock, log: (l) => lines.push(l) });
  assert.ok(timer);
  noteBootCaller('br-p-back'); // (a) 호출자 칸으로 돌아옴
  noteBootCaller(undefined);
  await call('register_agent', { workspace: 'br', project: 'p', laptop: 'rereg' }); // (b) last_seen ≥ 기동
  sqlite.prepare("UPDATE agents SET status = 'deleted' WHERE id = 'br-p-later'").run(); // 기동 뒤 지워졌다
  noteBootSession('192.0.2.210', { name: 'claude-code', version: '2.1.299', ua: 'claude-code/2.1.299' });
  noteBootSession('192.0.2.210', { name: 'claude-code', version: '2.1.299' });
  noteBootSession('192.0.2.115', { ua: 'undici' });
  clock += 10 * M;
  await wait(120);

  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /^\[Return\] 기동 뒤 10m0s — 안 돌아온 에이전트 2\/4 \(내려간 때 \d\d-\d\d \d\d:\d\d → 기동 9h0m · 그 전 24h0m\): /);
  assert.match(lines[0], /: br-p-ubuntu\(laptop=ubuntu, last=[^)]+ · 내려가기 0s 전\), br-p-mac\(laptop=mac, last=[^)]+ · 내려가기 6m0s 전\)$/);
  for (const out of ['br-p-back', 'br-p-rereg', 'br-p-gone', 'br-p-later', 'br-p-old']) assert.ok(!lines[0].includes(out), `${out} 가 실렸다`);
  assert.equal(lines[1], '[Return] 기동 뒤 붙은 세션 3 — 192.0.2.210 ×2(claude-code 2.1.299 ×2) · 192.0.2.115 ×1(ua=undici)');

  // 보고 뒤엔 비우고 멈춘다 — 프로세스가 사는 동안 맵이 자라지 않는다
  assert.deepEqual(bootReturnMemory(), { collecting: false, callers: 0, ips: 0 });
  noteBootCaller('br-p-ubuntu');
  noteBootSession('192.0.2.210', { name: 'claude-code' });
  assert.deepEqual(bootReturnMemory(), { collecting: false, callers: 0, ips: 0 });
});

test('④ 끝까지(짧은 재기동 — 낮 배포) — 생략 한 줄만 · 세션 줄도 없다', async () => {
  // 바로 앞 시험의 register_agent 가 몇 ms 전에 last_seen 을 썼다 = 내려간 때 → 기동 사이가 10분보다 훨씬 짧다
  const lines: string[] = [];
  startBootReturnReport({ delayMs: 10, log: (l) => lines.push(l) });
  noteBootSession('192.0.2.210', { name: 'claude-code', version: '2.1.299' });
  await wait(80);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /^\[Return\] 기동 뒤 \S+ — 짧은 재기동\(내려간 때 \d\d-\d\d \d\d:\d\d → 기동 \S+ < 10m0s\) — 목록 생략$/);
});

test('④ 모두 돌아오면 한 줄 + 세션 줄', async () => {
  const lines: string[] = [];
  startBootReturnReport({ delayMs: 10, minGapMs: 0, log: (l) => lines.push(l) });
  for (const r of sqlite.prepare("SELECT id FROM agents WHERE status != 'deleted'").all() as { id: string }[]) noteBootCaller(r.id);
  await wait(80);
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /^\[Return\] 기동 뒤 \S+ — 모두 돌아옴 \((\d+)\/\1 · /);
  assert.equal(lines[1], '[Return] 기동 뒤 붙은 세션 0');
});

test('④ 타이머는 unref — 이 보고가 프로세스 종료를 막지 않는다', () => {
  const t = startBootReturnReport({ delayMs: 60 * 60 * 1000, readAgents: () => [], log: () => {} });
  assert.ok(t);
  assert.equal(t.hasRef(), false);
  clearTimeout(t);
});

test('④ 다시 시작하면 지난 노트를 버린다 — 끝나지 않은 앞 보고의 호출자가 "돌아옴"으로 새지 않는다', async () => {
  const first = startBootReturnReport({ delayMs: 60 * 60 * 1000, log: () => {} });
  noteBootCaller('br-p-ubuntu');
  assert.equal(bootReturnMemory().callers, 1);
  clearTimeout(first!);
  const lines: string[] = [];
  startBootReturnReport({ delayMs: 10, minGapMs: 0, log: (l) => lines.push(l) });
  assert.deepEqual(bootReturnMemory(), { collecting: true, callers: 0, ips: 0 });
  await wait(80);
  assert.match(lines[0], /안 돌아온 에이전트 .*br-p-ubuntu\(/);
});

test('④ 읽기 실패는 허브를 내리지 않는다 — 기동 때는 건너뛰고(null) · 보고 때는 오류 줄만', async () => {
  const errs: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => void errs.push(a.join(' '));
  try {
    assert.equal(startBootReturnReport({ delayMs: 10, readAgents: () => { throw new Error('no such table: agents'); } }), null);
    let n = 0;
    const lines: string[] = [];
    startBootReturnReport({
      delayMs: 10,
      readAgents: () => {
        if (n++ > 0) throw new Error('disk I/O error');
        return [];
      },
      log: (l) => lines.push(l),
    });
    await wait(80);
    assert.deepEqual(lines, []);
  } finally {
    console.error = orig;
  }
  // 줄 둘(error · stderr · code=) — 그 아래 스택이 한 번씩 붙는다(src/util/log.ts · 10-28)
  const tagged = errs.filter((l) => l.startsWith('[Return]'));
  assert.equal(tagged.length, 2, errs.join('\n'));
  assert.match(tagged[0], /^\[Return\] 안 돌아온 에이전트 보고를 건너뛴다: no such table: agents · code=return\.skipped$/);
  assert.match(tagged[1], /^\[Return\] 안 돌아온 에이전트 보고 실패: disk I\/O error · code=return\.failed$/);
  assert.ok(errs.some((l) => l.startsWith('Error: no such table')), '스택이 붙는다');
});

test('④ index.ts 가 세 자리에 건다 — 호출자 · 새 세션 · listen 콜백(env HUB_BOOT_RETURN_MS)', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
  // 생존 신호 줄(머신 잠금)은 세션 신원의 것만 넘긴다(리포트 #2211 머신-3) — 돌아옴은 호출자 칸 그대로
  assert.match(src, /noteSessionRequest\(sessionId, acceptedCallerOf\(sessionId, msg\)\);\s*noteBootCaller\(callerOf\(msg\)\);/); // 묶음 원소마다(#2211 뼈대-9 · rpcMessages)
  assert.match(src, /log\(EV\.mcp\.sessionInitialized, \{ sid, ip, client \}\);\n\s*noteBootSession\(ip, clientPeek\);/);
  assert.match(src, /const onMcpListening = \(\) => \{[\s\S]*startBootReturnReport\(\{ delayMs: Number\(process\.env\.HUB_BOOT_RETURN_MS\) \|\| undefined, aliveAt: readAliveAt\(\) \}\);[\s\S]*\n\};/);
});

// ── ⑤ 살아 있음 기록(src/mcp/alive-mark.ts · 10-29) — "내려간 때"를 마지막 활동 대신 프로세스가 살아 있던 때로 ──────────────
// 10-29 10:34 실례: 허브는 조용히 떠 있었다(마지막 활동 09:43) → 배포 부재 약 6초인데 "기동 51m" · 짧은 재기동을 못 가려 목록 11/12.

test('⑤ 조용히 떠 있다 배포 — 살아 있음 기록이 마지막 활동보다 늦으면 그것이 내려간 때 · 짧은 재기동으로 가린다 · 줄에 밝힌다', () => {
  const boot = T('2026-10-29T01:34:20Z'); // 10:34:20 KST
  const rows = [row('quiet', '2026-10-29T00:43:00Z', 'online', 'win')]; // 마지막 활동 09:43 KST
  const alive = T('2026-10-29T01:30:24Z'); // 10:30:24 KST — 마지막 5분 기록
  const p = pickBeforeDown(rows, boot, BOOT_RETURN_LOOKBACK_MS, alive);
  assert.equal(p.downAt, alive);
  assert.equal(p.downFrom, 'alive');
  assert.deepEqual(ids(p.candidates), ['quiet']);
  assert.equal(isShortRestart(p.downAt, boot), true);
  const lines = formatBootReturn({ unreturned: p.candidates, total: 1, downAt: p.downAt, downFrom: p.downFrom, bootAt: boot }, 10 * M);
  assert.deepEqual(lines, ['[Return] 기동 뒤 10m0s — 짧은 재기동(내려간 때 10-29 10:30(살아 있음 기록) → 기동 3m56s < 10m0s) — 목록 생략']);
  // 기록이 없으면 예전 그대로(마지막 활동 · 51분 · 목록)
  const old = pickBeforeDown(rows, boot);
  assert.equal(old.downFrom, 'activity');
  assert.equal(isShortRestart(old.downAt, boot), false);
});

test('⑤ 밤새 꺼졌다 아침 기동 — 살아 있음 기록이 창을 끈다(내려간 때 − 24시간) · 활동이 기록보다 늦으면 활동', () => {
  const alive = T('2026-10-22T10:44:30Z'); // 19:44:30 KST — 꺼지기 직전 기록
  const p = pickBeforeDown(NIGHT, NIGHT_BOOT, BOOT_RETURN_LOOKBACK_MS, alive);
  assert.equal(p.downAt, alive);
  assert.deepEqual(ids(p.candidates), ['team_a-ros2_ubuntu-ubuntu_22', 'team_a-proj_x-mac', 'team-c-team-c-poc-pm2-project-manager', 'team_a-team-d-server-win32']);
  // 마지막 기록 뒤에도 몇 분 더 살아 활동했으면(기록은 5분 단위) 활동이 더 늦다 → 활동
  const late = pickBeforeDown(NIGHT, NIGHT_BOOT, BOOT_RETURN_LOOKBACK_MS, T('2026-10-22T10:39:00Z'));
  assert.equal(late.downFrom, 'activity');
  assert.equal(late.downAt, T('2026-10-22T10:40:19.926Z'));
  // 기동 뒤 · 이상한 값은 버린다
  assert.equal(pickBeforeDown(NIGHT, NIGHT_BOOT, BOOT_RETURN_LOOKBACK_MS, NIGHT_BOOT + 1).downFrom, 'activity');
  assert.equal(pickBeforeDown(NIGHT, NIGHT_BOOT, BOOT_RETURN_LOOKBACK_MS, NaN).downFrom, 'activity');
});

test('⑤ 기록을 읽고 쓴다 — hub_state 한 줄 · 없으면 null · 타이머는 unref · 바로 한 번 쓴다', () => {
  sqlite.prepare('DELETE FROM hub_state WHERE key = ?').run(ALIVE_KEY);
  assert.equal(readAliveAt(), null);
  markAlive(T('2026-10-29T01:30:24.000Z'));
  assert.equal(readAliveAt(), T('2026-10-29T01:30:24.000Z'));
  const row2 = sqlite.prepare('SELECT value, updated_at FROM hub_state WHERE key = ?').get(ALIVE_KEY) as { value: string; updated_at: string };
  assert.deepEqual(row2, { value: '2026-10-29T01:30:24.000Z', updated_at: '2026-10-29T01:30:24.000Z' });
  const before = Date.now();
  const timer = startAliveMark(60 * 60 * 1000);
  try {
    assert.equal(timer.hasRef(), false, 'unref 가 아니다');
    const at = readAliveAt() as number;
    assert.ok(at >= before - 5 && at <= Date.now() + 5, '기동 때 바로 한 번 쓰지 않았다');
  } finally {
    clearInterval(timer);
  }
});

test('⑤ index.ts — 지난 기록을 **먼저 읽어** 보고에 넘긴 뒤 이번 기록을 시작한다(먼저 쓰면 지난 값이 지워진다)', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
  const readAt = src.indexOf('aliveAt: readAliveAt()');
  const startAt = src.indexOf('startAliveMark();');
  assert.ok(readAt > 0 && startAt > 0, '두 자리가 다 있어야 한다');
  assert.ok(readAt < startAt, '기록을 시작한 뒤에 읽으면 지난 프로세스의 값이 아니다');
});
