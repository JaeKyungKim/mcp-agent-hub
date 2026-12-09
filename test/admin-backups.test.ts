// 관리 탭 3단계 — 백업 정리 = 규칙 + 단추(11-21 · 기획 3판 #2721 09 절 D5 · src/admin/backups.ts · 라우트 src/api/routes/admin.ts) · 돌연변이 = npm run mutate -- admin-backups
// 지키는 것:
//   ① 판정(순수) — 최근 10개 + 마이그레이션 앞(`00NN-`) 모두 남김 · 나머지만 후보 · 최근 = 파일 시각 둘 중 늦은 쪽 · 같은 시각은 이름 차례 · 곁 파일은 판정 밖 · 후보는 오래된 것부터
//   ② 폴더 읽기 — `<DB 이름>.pre-*` 파일만(DB · WAL · 다른 이름 · 폴더 · 꼬리 없는 이름 빼고)
//   ③ 지우기 — 누르는 순간 다시 판정 · (요청 ∩ 지금 후보)만 · 미리 보기 뒤 새 백업이 생겨도 남길 것을 안 지운다 · 목록 밖은 안 지운다 · 경로 글로 못 빠져나간다 ·
//      남길 것이 된 것 = kept · 없어진 것 = gone · 실패 = failed(던지지 않음 · 나머지는 지운다)
//   ④ REST — 세션 · 관리 등급 · 지우기 = 사설망 소켓(lan_socket) + 6자리 다시(step_up) + CSRF · 본문 검사 400 · 응답에 DB 이름 · 경로 없음 · 로그 한 줄(수 · 크기) · 실패 = 경고 한 줄
//   ⑤ 자동 지우기 없음 — pruneBackups 를 부르는 곳은 라우트 하나
// ⛔ 가짜 백업은 시험 DB 의 임시 폴더(TEST_TMP_DIR)에만 만든다 — 그 밖이면 시작부터 멈춘다(개발 폴더의 진짜 hub.db.pre-* 를 건드리지 않게).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-backups-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { buildApiApp } from '../src/api/index';
import { BACKUP_KEEP_RECENT, backupPlan, backupsView, logPruneResult, pruneBackups, pruneLabelsOf, readBackups, recencyOf, type BackupEntry } from '../src/admin/backups';
import { hubDbPath } from '../src/util/data-dir';
import { REST_ACCESS } from '../src/auth/access';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, markStepUp, SESSION_COOKIE } from '../src/auth/web-session';
import { setLogSinksForTest } from '../src/util/log';

const DB = hubDbPath();
const DIR = path.dirname(DB);
const PRE = `${path.basename(DB)}.pre-`;
const ROOT = path.join(__dirname, '..');

// ⛔ 안전 걸쇠 — 시험 DB 는 임시 폴더여야 한다(setup-testdb 가 DB_PATH 를 그리로) · 개발 폴더 · 저장소 안이면 아무것도 안 하고 멈춘다
assert.equal(path.resolve(DIR), path.resolve(TEST_TMP_DIR), `시험 DB 폴더가 임시 폴더가 아니다: ${DIR}`);
assert.ok(path.resolve(DIR).startsWith(path.resolve(tmpdir())), `임시 폴더 밖: ${DIR}`);
assert.ok(!path.resolve(DIR).toLowerCase().startsWith(path.resolve(ROOT).toLowerCase()), '저장소 안');

const H = 3_600_000;
const T0 = Date.UTC(2026, 9, 1);
const E = (label: string, h: number, bytes = 100, birthH = 0): BackupEntry => ({ label, bytes, mtimeMs: T0 + h * H, birthtimeMs: birthH ? T0 + birthH * H : 0 });

/**
 * 임시 폴더에 가짜 백업 하나 — 시각은 시간(h) 단위 · 내용은 글자(진짜 DB 아님).
 * ⚠️ 시각은 **앞날**(지금 + 하루 + h) — 판정은 mtime · 만든 시각 중 늦은 쪽이고 만든 시각(지금)은 utimes 로 못 바꾼다 → mtime 을 그보다 늦게 둬야 차례가 mtime 을 따른다.
 */
const FT0 = Date.now() + 24 * H;
function fake(label: string, h: number, bytes = 10): string {
  const f = path.join(DIR, PRE + label);
  writeFileSync(f, 'x'.repeat(bytes));
  const t = new Date(FT0 + h * H);
  utimesSync(f, t, t);
  return f;
}
const fakeLabels = () => readdirSync(DIR).filter((n) => n.startsWith(PRE)).map((n) => n.slice(PRE.length)).sort();
function clearFakes() {
  for (const n of readdirSync(DIR)) if (n.startsWith(PRE)) rmSync(path.join(DIR, n), { recursive: true, force: true });
}

describe('① 판정(순수)', () => {
  test('⭐ 최근 10개 + 마이그레이션 앞(00NN-) 모두 남김 · 나머지만 후보(오래된 것부터)', () => {
    assert.equal(BACKUP_KEEP_RECENT, 10);
    // 커밋 꼬리 15개(0 ~ 14시) + 마이그레이션 둘(옛 것 · 최근 10 밖)
    const es = [...Array.from({ length: 15 }, (_, i) => E(`c${String(i).padStart(6, '0')}`, i)), E('0040-aaa1111', -5), E('0041-rehearsal-1107', -4)];
    const p = backupPlan(es);
    assert.deepEqual(
      p.kept.map((k) => [k.label, k.why]),
      [
        ...Array.from({ length: 10 }, (_, i) => [`c${String(14 - i).padStart(6, '0')}`, 'recent']),
        ['0041-rehearsal-1107', 'migration'],
        ['0040-aaa1111', 'migration'],
      ],
    );
    assert.deepEqual(p.targets.map((x) => x.label), ['c000000', 'c000001', 'c000002', 'c000003', 'c000004'], '오래된 것부터');
    assert.deepEqual([p.count, p.bytes, p.keptBytes, p.targetBytes], [17, 1700, 1200, 500]);
    assert.ok(p.targets.every((x) => x.kind === 'regular'));
  });

  test('⭐ 최근 10 안의 마이그레이션 앞 백업도 10 에 든다(최근 10 ∪ 마이그레이션 — 따로 10을 더 남기지 않는다)', () => {
    const es = [E('0047-abcdef0', 20), ...Array.from({ length: 12 }, (_, i) => E(`r${i}`, i))];
    const p = backupPlan(es);
    assert.equal(p.kept.filter((k) => k.why === 'recent').length, 10);
    assert.deepEqual(p.kept[0], { label: '0047-abcdef0', bytes: 100, at: new Date(T0 + 20 * H).toISOString(), kind: 'migration', why: 'recent' });
    assert.deepEqual(p.targets.map((x) => x.label), ['r0', 'r1', 'r2'], '마이그레이션 하나 + 최근 아홉을 남기고 나머지 셋');
  });

  test('마이그레이션 앞 꼴 = 4자리 번호 + "-" 만 · 커밋 꼬리(숫자로 시작해도) · 다시 띄우기 꼴은 아니다', () => {
    const es = [...Array.from({ length: 10 }, (_, i) => E(`new${i}`, 100 + i)), E('1234567', 1), E('0adeff6', 2), E('c82538f-r20261121-101010', 3), E('0045-2a8e025', 4), E('deploy', 5), E('123-x', 6)];
    const p = backupPlan(es);
    assert.deepEqual(p.targets.map((x) => x.label), ['1234567', '0adeff6', 'c82538f-r20261121-101010', 'deploy', '123-x']);
    assert.deepEqual(p.kept.filter((k) => k.why === 'migration').map((k) => k.label), ['0045-2a8e025']);
  });

  test('⭐ 최근 = 파일 시각 둘 중 늦은 쪽(mtime 이 옛 값이어도 만든 시각이 새것이면 남긴다)', () => {
    assert.equal(recencyOf({ mtimeMs: 5, birthtimeMs: 9 }), 9);
    assert.equal(recencyOf({ mtimeMs: 9, birthtimeMs: 5 }), 9);
    assert.equal(recencyOf({ mtimeMs: 9, birthtimeMs: 0 }), 9, '만든 시각을 모르는 파일 시스템(0)');
    // 옮겨 온 사본 — mtime 은 가장 옛 값(cp -p) · 만든 시각은 가장 새것
    const es = [...Array.from({ length: 10 }, (_, i) => E(`n${i}`, 10 + i)), E('copied', 0, 100, 50), E('old', 1)];
    const p = backupPlan(es);
    assert.equal(p.kept[0].label, 'copied');
    assert.equal(p.kept[0].at, new Date(T0 + 50 * H).toISOString(), '판정에 쓴 시각을 그대로 보인다');
    assert.deepEqual(p.targets.map((x) => x.label), ['old', 'n0'], '오래된 것부터');
  });

  test('같은 시각이면 이름 큰 쪽이 먼저(실행마다 같은 답)', () => {
    const es = Array.from({ length: 12 }, (_, i) => E(`s${String.fromCharCode(97 + i)}`, 1));
    const a = backupPlan(es);
    const b = backupPlan([...es].reverse());
    assert.deepEqual(a, b);
    assert.deepEqual(a.targets.map((x) => x.label), ['sa', 'sb']);
  });

  test('곁 파일(-wal · -shm · -journal)은 판정 밖 — 남김(companion) · 최근 10 을 먹지 않는다', () => {
    const es = [...Array.from({ length: 11 }, (_, i) => E(`k${String(i).padStart(2, '0')}`, i)), E('k10-wal', 99), E('k00-shm', 98), E('k05-journal', 97)];
    const p = backupPlan(es);
    assert.deepEqual(p.kept.filter((k) => k.why === 'companion').map((k) => k.label).sort(), ['k00-shm', 'k05-journal', 'k10-wal']);
    assert.equal(p.kept.filter((k) => k.why === 'recent').length, 10);
    assert.deepEqual(p.targets.map((x) => x.label), ['k00']);
  });

  test('10개 이하면 지울 것 없음 · 빈 목록', () => {
    assert.deepEqual(backupPlan(Array.from({ length: 10 }, (_, i) => E(`a${i}`, i))).targets, []);
    assert.deepEqual(backupPlan([]), { keepRecent: 10, kept: [], targets: [], count: 0, bytes: 0, keptBytes: 0, targetBytes: 0 });
  });
});

describe('② 폴더 읽기', () => {
  beforeEach(clearFakes);
  after(clearFakes);

  test('⭐ `<DB 이름>.pre-*` 파일만 — DB · WAL · 다른 이름 · 폴더 · 꼬리 없는 이름은 뺀다', () => {
    fake('0046-424939f', 1);
    fake('c82538f', 2, 33);
    writeFileSync(path.join(DIR, `${path.basename(DB)}.blast`), 'x');
    writeFileSync(path.join(DIR, PRE), 'x'); // 꼬리 없는 이름
    mkdirSync(path.join(DIR, `${PRE}dir`));
    const got = readBackups(DB)!.sort((a, b) => a.label.localeCompare(b.label));
    assert.deepEqual(got.map((e) => [e.label, e.bytes]), [['0046-424939f', 10], ['c82538f', 33]]);
    assert.equal(got[1].mtimeMs, FT0 + 2 * H);
    rmSync(path.join(DIR, `${path.basename(DB)}.blast`));
    rmSync(path.join(DIR, PRE));
  });

  test('폴더를 못 읽으면 null · 미리 보기는 빈 판정 + unreadable', () => {
    const nowhere = path.join(DIR, 'no-such-dir', 'hub.db');
    assert.equal(readBackups(nowhere), null);
    assert.deepEqual(backupsView({ dbPath: nowhere }), { ...backupPlan([]), unreadable: true });
  });
});

describe('③ 지우기 — 누르는 순간 다시 판정', () => {
  beforeEach(clearFakes);
  after(clearFakes);
  /** 0 ~ 13시 커밋 꼬리 14개 + 옛 마이그레이션 하나 → 후보 = 0 ~ 3시 넷 */
  function seed() {
    for (let i = 0; i < 14; i++) fake(`b${String(i).padStart(2, '0')}`, i);
    fake('0044-4a41278', -10);
  }

  test('⭐ 미리 보기의 후보를 지운다 · 남길 것 · 마이그레이션 앞은 그대로 · 결과 = 지운 뒤 다시 읽은 판정', () => {
    seed();
    const preview = backupsView({ dbPath: DB });
    assert.deepEqual(preview.targets.map((x) => x.label), ['b00', 'b01', 'b02', 'b03']);
    const r = pruneBackups(preview.targets.map((x) => x.label), { dbPath: DB });
    assert.deepEqual(r.deleted.map((d) => d.label), ['b00', 'b01', 'b02', 'b03']);
    assert.equal(r.deletedBytes, 40);
    assert.deepEqual([r.skipped, r.failed], [[], []]);
    assert.deepEqual(fakeLabels(), ['0044-4a41278', ...Array.from({ length: 10 }, (_, i) => `b${String(i + 4).padStart(2, '0')}`)]);
    assert.deepEqual(r.after.targets, []);
    assert.equal(r.after.count, 11);
  });

  test('⭐ 미리 보기 뒤 새 백업이 생기면 — 밀려난 옛 10번째는 요청에 없으니 남는다(미리 보기 목록 밖은 안 지운다)', () => {
    seed();
    const preview = backupsView({ dbPath: DB });
    fake('zz-new', 50); // 배포가 새 백업을 만들었다 → 지금 판정의 후보 = b00 ~ b04
    const r = pruneBackups(preview.targets.map((x) => x.label), { dbPath: DB });
    assert.deepEqual(r.deleted.map((d) => d.label), ['b00', 'b01', 'b02', 'b03']);
    assert.ok(fakeLabels().includes('b04'), '미리 보기 때 남길 것이던 b04 를 지웠다');
    assert.ok(fakeLabels().includes('zz-new'));
    assert.deepEqual(r.after.targets.map((x) => x.label), ['b04'], '다음 미리 보기에 새로 보인다');
  });

  test('⭐ 그사이 남길 것이 된 이름은 건너뛴다(kept) · 없어진 이름 = gone · 요청이 아는 체해도 남길 것은 안 지운다', () => {
    seed();
    const f = path.join(DIR, `${PRE}b01`);
    const t = new Date(FT0 + 99 * H);
    utimesSync(f, t, t); // 누가 b01 을 새로 썼다 → 최근 10 안
    rmSync(path.join(DIR, `${PRE}b02`));
    const r = pruneBackups(['b00', 'b01', 'b02', 'b13', '0044-4a41278'], { dbPath: DB });
    assert.deepEqual(r.deleted.map((d) => d.label), ['b00']);
    assert.deepEqual(
      [...r.skipped].sort((a, b) => a.label.localeCompare(b.label)),
      [
        { label: '0044-4a41278', why: 'kept' },
        { label: 'b01', why: 'kept' },
        { label: 'b02', why: 'gone' },
        { label: 'b13', why: 'kept' },
      ],
    );
    for (const k of ['b01', 'b13', '0044-4a41278']) assert.ok(fakeLabels().includes(k), k);
  });

  test('⭐ 경로 글로 못 빠져나간다 — 후보에 없는 이름(.. · 구분자 · DB 자체)은 닿지 않는다', () => {
    seed();
    const outside = path.join(path.dirname(DIR), `${path.basename(DIR)}-outside.txt`);
    writeFileSync(outside, 'keep');
    try {
      // `x/../../<이름>` = 앞머리(<DB 이름>.pre-x)를 '..' 로 지우고 폴더 밖으로 — 요청 글로 경로를 만들면 바깥 파일이 지워진다
      const o = path.basename(outside);
      const r = pruneBackups([`../${o}`, `..${path.sep}${o}`, `x/../../${o}`, `x\\..\\..\\${o}`, '', path.basename(DB), '../../x'], { dbPath: DB });
      assert.deepEqual(r.deleted, []);
      assert.ok(existsSync(outside));
      assert.ok(existsSync(DB), '시험 DB');
      assert.equal(fakeLabels().length, 15);
    } finally {
      rmSync(outside, { force: true });
    }
  });

  test('지우다 실패하면 failed(코드) · 던지지 않는다 · 나머지는 지운다 · 오래된 것부터 부른다', () => {
    seed();
    const calls: string[] = [];
    const r = pruneBackups(['b03', 'b00', 'b02', 'b01'], {
      dbPath: DB,
      unlink: (file) => {
        calls.push(path.basename(file).slice(PRE.length));
        if (file.endsWith('b01')) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        rmSync(file);
      },
    });
    assert.deepEqual(calls, ['b00', 'b01', 'b02', 'b03'], '요청 차례가 아니라 오래된 것부터');
    assert.deepEqual(r.failed, [{ label: 'b01', code: 'EBUSY' }]);
    assert.deepEqual(r.deleted.map((d) => d.label), ['b00', 'b02', 'b03']);
    assert.ok(fakeLabels().includes('b01'));
  });

  test('요청 본문 검사 — 글 배열(빈 것 · 글 아님 · 너무 많음 = null)', () => {
    assert.deepEqual(pruneLabelsOf({ labels: ['a', 'b'] }), ['a', 'b']);
    for (const bad of [null, {}, { labels: [] }, { labels: 'a' }, { labels: [1] }, { labels: [''] }, { labels: Array(1001).fill('a') }]) assert.equal(pruneLabelsOf(bad), null, JSON.stringify(bad)?.slice(0, 40));
  });
});

describe('④ REST', () => {
  let gated: FastifyInstance;
  let app: FastifyInstance;
  let token = '';
  let csrf = '';
  let sid = '';
  let uid = '';
  const lines: string[] = [];
  let restore: () => void = () => {};
  before(async () => {
    app = await buildApiApp();
    await app.ready();
    gated = await buildApiApp({ loginMode: 'session', hostPolicy: null });
    await gated.ready();
    const id = newUserId();
    uid = id;
    createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
    const s = createSession(id, '192.0.2.110', 'ua');
    [token, csrf, sid] = [s.token, s.csrf, s.id];
    restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  });
  after(async () => {
    restore();
    await app?.close();
    await gated?.close();
    clearFakes();
    rmSync(KEYS, { recursive: true, force: true });
  });
  beforeEach(() => {
    clearFakes();
    lines.length = 0;
  });
  const cookie = () => `${SESSION_COOKIE}=${token}`;

  test('⭐ 접근 표 — 미리 보기 = 세션 · 지우기 = LAN 소켓 + 세션 + 6자리 다시(step_up · 파일 지우기와 같은 꼴)', () => {
    assert.deepEqual([REST_ACCESS['GET /admin/backups'].grade, [...REST_ACCESS['GET /admin/backups'].today]], ['admin', ['session']]);
    assert.deepEqual([REST_ACCESS['POST /admin/backups/prune'].grade, [...REST_ACCESS['POST /admin/backups/prune'].today]], ['admin', ['lan_socket', 'session', 'step_up']]);
    assert.deepEqual([...REST_ACCESS['POST /admin/backups/prune'].today], [...REST_ACCESS['DELETE /files/:id'].today]);
  });

  test('⭐ LAN 밖 소켓이면 403 lan_only · 하나도 안 지운다 · X-Forwarded-For 로 사설망인 척해도 403 · 세션 · 6자리를 갖춰도 403', async () => {
    for (let i = 0; i < 12; i++) fake(`n${String(i).padStart(2, '0')}`, i);
    const payload = { labels: ['n00', 'n01'] };
    for (const headers of [{}, { 'x-forwarded-for': '192.168.0.9' }]) {
      const r = await app.inject({ method: 'POST', url: '/admin/backups/prune', remoteAddress: '203.0.113.7', headers, payload });
      assert.equal(r.statusCode, 403, JSON.stringify(headers));
      assert.equal(r.json().error, 'lan_only');
    }
    // 따로 세션(아래 "관문" 시험은 6자리 다시 전 상태의 세션을 쓴다)
    const own = createSession(uid, '203.0.113.7', 'ua');
    markStepUp(own.id);
    const full = await gated.inject({ method: 'POST', url: '/admin/backups/prune', remoteAddress: '203.0.113.7', headers: { cookie: `${SESSION_COOKIE}=${own.token}`, 'x-csrf-token': own.csrf }, payload });
    assert.equal(full.statusCode, 403);
    assert.equal(full.json().error, 'lan_only');
    assert.equal(fakeLabels().length, 12, 'LAN 밖에서 지웠다');
    const inside = await app.inject({ method: 'POST', url: '/admin/backups/prune', remoteAddress: '192.168.0.5', payload });
    assert.equal(inside.statusCode, 200);
    assert.deepEqual(fakeLabels().length, 10);
  });

  test('⭐ 관문 — 세션 없으면 401 · 쓰기 CSRF 없으면 403 · 6자리 다시 전 403 step_up_required · 그 뒤 지운다', async () => {
    for (let i = 0; i < 12; i++) fake(`g${String(i).padStart(2, '0')}`, i);
    const at = '192.168.1.110'; // 사설망 소켓(lan_socket) — 관문 셋(세션 · CSRF · 6자리)을 차례로 본다
    assert.equal((await gated.inject({ method: 'GET', url: '/admin/backups', remoteAddress: at })).statusCode, 401);
    const pv = await gated.inject({ method: 'GET', url: '/admin/backups', remoteAddress: at, headers: { cookie: cookie() } });
    assert.equal(pv.statusCode, 200);
    const labels = (pv.json() as { targets: { label: string }[] }).targets.map((x) => x.label);
    assert.deepEqual(labels, ['g00', 'g01']);
    const post = (headers: Record<string, string>) => gated.inject({ method: 'POST', url: '/admin/backups/prune', remoteAddress: at, headers, payload: { labels } });
    assert.equal((await post({})).statusCode, 401);
    assert.equal((await post({ cookie: cookie() })).json().error, 'csrf');
    const su = await post({ cookie: cookie(), 'x-csrf-token': csrf });
    assert.equal(su.statusCode, 403);
    assert.equal(su.json().error, 'step_up_required');
    assert.equal(fakeLabels().length, 12, '6자리 다시 전엔 하나도 안 지운다');
    markStepUp(sid);
    const ok = await post({ cookie: cookie(), 'x-csrf-token': csrf });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual((ok.json() as { deleted: { label: string }[] }).deleted.map((d) => d.label), ['g00', 'g01']);
    assert.equal(fakeLabels().length, 10);
  });

  test('본문 검사 — labels 가 없거나 빈 배열이면 400 · 아무것도 안 지운다', async () => {
    fake('x1', 1);
    for (const payload of [{}, { labels: [] }, { labels: 'x1' }]) {
      const r = await app.inject({ method: 'POST', url: '/admin/backups/prune', payload });
      assert.equal(r.statusCode, 400, JSON.stringify(payload));
      assert.equal(r.json().error, 'labels_required');
    }
    assert.deepEqual(fakeLabels(), ['x1']);
  });

  test('⭐ 응답에 DB 이름 · 경로가 없다 — 꼬리 · 크기 · 시각만', async () => {
    for (let i = 0; i < 11; i++) fake(`p${i}`, i);
    const bodies = [(await app.inject({ method: 'GET', url: '/admin/backups' })).body, (await app.inject({ method: 'POST', url: '/admin/backups/prune', payload: { labels: ['p0'] } })).body];
    const roots = [ROOT, DIR, tmpdir(), KEYS].flatMap((p) => [p, p.split(path.sep).join('/'), p.split(path.sep).join('\\\\')]);
    for (const b of bodies) {
      for (const r of roots) assert.ok(!b.includes(r), `경로가 실렸다: ${r}`);
      assert.ok(!b.includes(path.basename(DB)) && !/hub\.db/.test(b), 'DB 이름이 실렸다');
    }
    assert.match(bodies[0], /"label":"p0"/);
  });

  test('⭐ 로그 — 지운 수 · 크기 한 줄(주소 · ua) · 실패가 있으면 경고 한 줄(code=)', async () => {
    for (let i = 0; i < 12; i++) fake(`l${String(i).padStart(2, '0')}`, i, 1024 * 1024);
    const r = await app.inject({ method: 'POST', url: '/admin/backups/prune', payload: { labels: ['l00', 'l01', 'nope'] }, headers: { 'user-agent': 'Mozilla/5.0 test' } });
    assert.equal(r.statusCode, 200);
    const got = lines.filter((l) => l.includes('[Admin]'));
    assert.equal(got.length, 1, got.join('\n'));
    assert.match(got[0], /\[Admin\] 백업 정리 — 2개 지움\(2\.0MB\) · 건너뜀 1\(남길 것 · 이미 없음\) \(ip=[^,]+, ua=Mozilla\/5\.0 test\)/);
    assert.ok(!/code=/.test(got[0]), '정보 줄');
  });

  test('실패 — 정보 줄에 실패 수 + 경고 한 줄(못 지운 수 · 코드 · code=) · 실패가 없으면 경고 줄 없음', () => {
    for (let i = 0; i < 12; i++) fake(`w${String(i).padStart(2, '0')}`, i);
    const r = pruneBackups(['w00', 'w01'], {
      dbPath: DB,
      unlink: (file) => {
        if (file.endsWith('w00')) throw Object.assign(new Error('perm'), { code: 'EPERM' });
        rmSync(file);
      },
    });
    assert.deepEqual(r.failed, [{ label: 'w00', code: 'EPERM' }]);
    logPruneResult(r, 'ip=192.0.2.1, ua=t');
    const got = lines.filter((l) => l.includes('[Admin]'));
    assert.equal(got.length, 2, got.join('\n'));
    assert.match(got[0], /1개 지움\(0\.0MB\) · 실패 1 \(ip=192\.0\.2\.1, ua=t\)$/);
    assert.match(got[1], /\[Admin\] 백업 정리 중 1개를 못 지웠다\(EPERM\) — 파일은 그대로 · 다시 누르면 다시 판정한다 · code=admin\.backup_prune_failed$/);
    lines.length = 0;
    logPruneResult({ ...r, failed: [] }, 'w');
    assert.equal(lines.filter((l) => l.includes('[Admin]')).length, 1);
  });
});

describe('⑤ 자동 지우기 없음', () => {
  test('⭐ pruneBackups 를 부르는 곳은 라우트 하나 · 타이머 · 기동 · 배포 스크립트가 부르지 않는다', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, n.name);
        if (n.isDirectory()) walk(p);
        else if (/\.(ts|cjs|js|sh)$/.test(n.name) && /\bpruneBackups\(/.test(readFileSync(p, 'utf8'))) hits.push(path.relative(ROOT, p).split(path.sep).join('/'));
      }
    };
    walk(path.join(ROOT, 'src'));
    walk(path.join(ROOT, 'scripts'));
    assert.deepEqual(hits.sort(), ['src/admin/backups.ts', 'src/api/routes/admin.ts']);
    const route = readFileSync(path.join(ROOT, 'src/api/routes/admin.ts'), 'utf8');
    assert.match(route, /app\.post<[^>]*>\('\/admin\/backups\/prune'/);
    assert.ok(!/setInterval|setTimeout/.test(readFileSync(path.join(ROOT, 'src/admin/backups.ts'), 'utf8')));
  });
});

// ⑥ install package — `<data>/backups/hub.db.pre-<version>-<commit>` (scripts/package/install.cjs) was neither shown nor pruned (audit #3780 M6)
describe('⑥ install package backups/ subfolder', () => {
  const SUB = path.join(DIR, 'backups');
  const clearSub = () => rmSync(SUB, { recursive: true, force: true });
  beforeEach(() => {
    clearFakes();
    clearSub();
  });
  after(() => {
    clearFakes();
    clearSub();
  });
  function fakeSub(label: string, h: number, bytes = 10): string {
    mkdirSync(SUB, { recursive: true });
    const f = path.join(SUB, PRE + label);
    writeFileSync(f, 'x'.repeat(bytes));
    const t = new Date(FT0 + h * H);
    utimesSync(f, t, t);
    return f;
  }

  test('⭐ both places are read · a subfolder backup is labelled backups/<tail> · other files there are ignored', () => {
    fake('c82538f', 1);
    fakeSub('1.0.0-abc1234', 2, 20);
    writeFileSync(path.join(SUB, 'notes.txt'), 'x');
    const got = readBackups(DB)!.map((e) => [e.label, e.bytes]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    assert.deepEqual(got, [['backups/1.0.0-abc1234', 20], ['c82538f', 10]]);
    clearSub();
    assert.deepEqual(readBackups(DB)!.map((e) => e.label), ['c82538f'], 'no subfolder = the DB folder only');
  });

  test('⭐ prune — subfolder candidates are deleted there (oldest first · recent 10 kept) · request text never reaches the disk', () => {
    for (let i = 0; i < 12; i++) fakeSub(`1.0.${i}-abc1234`, i);
    const v = backupsView({ dbPath: DB });
    assert.deepEqual(v.targets.map((t) => t.label), ['backups/1.0.0-abc1234', 'backups/1.0.1-abc1234']);
    const r = pruneBackups([...v.targets.map((t) => t.label), 'backups/../' + path.basename(DB), '../backups/1.0.5-abc1234'], { dbPath: DB });
    assert.deepEqual(r.deleted.map((d) => d.label), ['backups/1.0.0-abc1234', 'backups/1.0.1-abc1234']);
    assert.deepEqual(r.skipped.map((x) => x.why), ['gone', 'gone'], 'names outside the scan are not touched');
    assert.equal(readdirSync(SUB).filter((n) => n.startsWith(PRE)).length, 10);
    assert.ok(existsSync(DB), 'the DB itself is untouched');
  });
});
