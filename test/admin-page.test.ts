// 관리 탭 1단계 — 서버(2026-11-18 · 기획 hub-admin-page-plan #2411 · docs/claude/admin.md). 돌연변이 = admin-ops · admin-storage · admin-history.
//   ① 운영 카드 — /health 와 같은 값(같은 함수) · .env 규칙(키만 · 값 0 · 배포가 멈추는 줄과 대조) · node_modules ↔ lock · 기동 · 판정
//   ①' 설치 꾸러미 갈래(11-28 · ADR-005 ③) — 꾸러미 .env 규칙(진짜 꾸러미 ecosystem.config.js 가 멈추는 칸과 대조 · 설치기 OURS) · 자리 규칙 ·
//      꾸러미 파일 ↔ 도장(sha256 · 고친 것 · 빠진 것 · 꾸러미에만 = 이름 없이) · 이 PC 와 맞나 · 판정 · 값 · 경로 0 · 실행 폴더 갈래는 그대로
//      (진짜로 묶은 꾸러미에서 띄운 /admin/ops 는 test/package-build.test.ts ③)
//   ② 저장 공간 — DB · 백업 · 파일 보관소(storageOf 그대로) · 그림 합계(imageStats 와 같은 값) · 고아 셈은 ?images=scan 일 때만 · 다시 쓰기 · 로그
//   ③ 허브 전체 히스토리 — 워크스페이스마다의 합 · 메시지 · 알림 한 번 · 본문 0 · messages 를 훑지 않음 · 워크스페이스 하나짜리 응답은 그대로
//   ④ 등급 · 갱신 · 값 새는 자리 — 세션 없으면 닫힘 · 본문 해시 ETag 만(감시 밖 재료가 바뀌면 200) · 응답에 경로 · 값 없음 · DB 쓰기 0
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-admin-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { restHealthBody } from '../src/api/routes/misc';
import { devOnly } from './_public-export';
import {
  ENV_RULES,
  opsModeOf,
  PACKAGE_ENV_RULES,
  PACKAGE_OWN_FILES,
  RUN_DIR,
  buildTone,
  depsView,
  envKeysOf,
  envView,
  opsView,
  packageBuildTone,
  packageFilesView,
  packageKit,
  tlsTone,
  worst,
  type HashCache,
  type HealthBody,
  type PackageStamp,
} from '../src/admin/ops';
import { nodeInfo, writeStamp } from '../scripts/build-package';
import { diskTone, fileGroup, imageScanOf, mergeGroups, pm2LogDirs, resetImageScanForTest, storageView, usageTone } from '../src/admin/storage';
import { filesConfig, storageOf } from '../src/files/store';
import { imageStats, imageTotals } from '../src/reports/image-stats';
import { HISTORY_SQL, historyView, hubHistoryView, type HistoryLine } from '../src/flow/history';
import { dayRange } from '../src/flow/day';
import { SESSION_COUNT_SQL } from '../src/messaging/session-counts';
import { TLS_EXPIRY_WARN_DAYS } from '../src/util/hub-tls';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { REST_ACCESS } from '../src/auth/access';

let app: FastifyInstance;
let gated: FastifyInstance;
let cookie = '';
const TMP = mkdtempSync(path.join(tmpdir(), 'mcphub-admin-'));
const ROOT = path.join(__dirname, '..');

const MARK = 'BODYMARK'; // 본문 · 리포트 데이터 · 컨텍스트 값에만 — 히스토리 응답에 나오면 빨강
const SECRET = 'S3CR3T-VALUE-xyz'; // .env 값 — 어느 응답에도 나오면 빨강
const D = (h: number, m = 0) => new Date(2026, 9, 1, h, m).toISOString(); // 2026-10-01 허브 현지
const D2 = (h: number, m = 0) => new Date(2026, 9, 2, h, m).toISOString();
const XA1 = 'xa-pa-a1';
const XA2 = 'xa-pa-a2';
const XB1 = 'xb-pb-b1';
const M: Record<string, number> = {};

const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
function msg(o: { from?: string; sys?: string; ws: string | null; to: string[]; type?: string; ref?: number; at: string; direct?: boolean }): number {
  const id = Number(
    run(
      'INSERT INTO messages (from_agent_id, workspace_id, content, type, ref_msg_id, is_direct, created_at, from_system) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      o.from ?? null,
      o.ws,
      `${MARK} 본문`,
      o.type ?? 'notify',
      o.ref ?? null,
      o.direct || o.sys ? 1 : 0,
      o.at,
      o.sys ?? null,
    ).lastInsertRowid,
  );
  for (const t of o.to) run("INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, 'pending')", id, t);
  return id;
}

function seed() {
  for (const w of ['xa', 'xb']) run('INSERT INTO workspaces (id, name) VALUES (?, ?)', w, w);
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('pa', 'xa', 'pa'), ('pb', 'xb', 'pb')");
  for (const [id, ws, p] of [
    [XA1, 'xa', 'pa'],
    [XA2, 'xa', 'pa'],
    [XB1, 'xb', 'pb'],
  ])
    run("INSERT INTO agents (id, project_id, workspace_id, status, registered_at) VALUES (?, ?, ?, 'online', ?)", id, p, ws, D(1));
  M.q = msg({ from: XA1, ws: 'xa', to: [XA2], type: 'question', at: D(9) });
  M.a = msg({ from: XA2, ws: 'xa', to: [XA1], type: 'answer', ref: M.q, at: D(9, 5) });
  M.dm = msg({ from: XB1, ws: 'xb', to: [XA1], direct: true, at: D(9, 10) }); // xb → xa DM
  M.dmReply = msg({ from: XA1, ws: 'xa', to: [XB1], direct: true, ref: M.dm, at: D(9, 20) });
  M.n1 = msg({ sys: 'hub:tools', ws: null, to: [XA1], at: D(10) }); // 도구 바뀜 알림 — 에이전트마다 한 통 · 같은 시각
  M.n2 = msg({ sys: 'hub:tools', ws: null, to: [XB1], at: D(10) });
  M.nBoth = msg({ sys: 'hub:auth', ws: null, to: [XA1, XB1], at: D(10, 30) }); // 알림 한 통이 두 워크스페이스 에이전트에게 — 두 워크스페이스 차례에서 다 보인다
  M.other = msg({ from: XA1, ws: 'xa', to: [XA2], at: D2(9) }); // 다음 날
  run("INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('xa', ?, 'design-report', 'plan-a', 'A 판', ?, ?)", XA1, JSON.stringify({ blocks: [{ type: 'callout', text: MARK }] }), D(11));
  run("INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('xb', ?, 'design-report', 'plan-b', 'B 판', ?, ?)", XB1, JSON.stringify({ blocks: [] }), D(11, 30));
  run("INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, created_at, acked_at, acked_by, status) VALUES ('xb', 'handoff', ?, 'default', ?, ?, ?, ?, 'acked')", XB1, MARK, D(12), D(13), XB1);
  run("INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES ('k1', 'xa', ?, ?)", MARK, D(14));
  run("INSERT INTO hub_boots (started_at, build_commit, build_dirty, boot_kind, build_version, prev_alive_at) VALUES (?, 'abc1234', 0, 'bundle', '1.0.0', ?)", D(7), D(6, 55));
}

before(async () => {
  seed();
  app = await buildApiApp();
  await app.ready();
  gated = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await gated.ready();
  const id = newUserId();
  createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  cookie = `${SESSION_COOKIE}=${createSession(id, '192.0.2.110', 'ua').token}`;
});
after(async () => {
  try {
    await app?.close();
    await gated?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
    rmSync(TMP, { recursive: true, force: true });
  } catch {
    /* Windows 파일 잠금 — 임시 폴더는 OS 가 치운다 */
  }
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });
const json = async <T>(url: string): Promise<T> => {
  const r = await get(url);
  assert.equal(r.statusCode, 200, `${url} → ${r.statusCode} ${r.body.slice(0, 200)}`);
  return r.json() as T;
};
const health = (o: Partial<HealthBody> = {}): HealthBody => ({ commit: 'abc1234', dirty: false, started_at: D(7), boot: 'bundle', tools: 73, tls: true, version: '1.0.0', ...o });

/** 임시 실행 폴더 — .env · package-lock · 숨은 lock */
function runDir(name: string, o: { env?: string | null; lock?: object | null; installed?: object | null; ui?: boolean } = {}): string {
  const d = path.join(TMP, name);
  mkdirSync(path.join(d, 'node_modules'), { recursive: true });
  if (o.env !== null && o.env !== undefined) writeFileSync(path.join(d, '.env'), o.env);
  if (o.lock !== null) writeFileSync(path.join(d, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: o.lock ?? {} }));
  if (o.installed !== null) writeFileSync(path.join(d, 'node_modules', '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: o.installed ?? {} }));
  return d;
}
const GOOD_ENV = `# 실행 폴더\nDB_PATH=D:/x/hub.db\nLOG_DIR=D:/x/logs\nFEATURE_GUIDE_REPOS={"mcp_hub":"D:/x"}\nHUB_HOST=0.0.0.0\n`;

// ── ① 운영 카드 ─────────────────────────────────────────────────────────────
describe('① 운영 카드', () => {
  test('⭐ /health 와 같은 값 — 같은 함수(restHealthBody) · 인증서 파일 자리는 옮기지 않는다', async () => {
    const h = await json<Record<string, unknown>>('/health');
    assert.deepEqual(h, JSON.parse(JSON.stringify(restHealthBody(h.port as number))), '/health 몸 = restHealthBody');
    const o = await json<{ build: Record<string, unknown>; toolCount: number; tls: { on: boolean; expiry: unknown } }>('/admin/ops');
    assert.equal(o.build.commit, h.commit);
    assert.equal(o.build.dirty, h.dirty);
    assert.equal(o.build.startedAt, h.started_at);
    assert.equal(o.build.boot, h.boot);
    assert.equal(o.build.version, h.version);
    assert.equal(o.toolCount, h.tools);
    assert.equal(o.tls.on, h.tls);
    const v = opsView({ mode: 'run', health: health({ tls_expiry: { what: 'server', file: 'D:/secret/dir/hub.pem', at: D(0), days_left: 12 } }) });
    assert.deepEqual(v.tls.expiry, { what: 'server', at: D(0), daysLeft: 12 });
    assert.ok(!JSON.stringify(v).includes('secret/dir'), '인증서 파일 자리가 실렸다');
  });

  test('⭐ .env 규칙 — 키가 있나만 · 값은 응답에 0 · 빈 값 = 없음 · # 줄 무시', () => {
    const keys = envKeysOf(path.join(runDir('env-ok', { env: `${GOOD_ENV}#HUB_TOKEN=${SECRET}\nHUB_TOKEN=\n` }), '.env'))!;
    const v = envView(keys);
    assert.equal(v.tone, 'ok', JSON.stringify(v));
    assert.deepEqual(v.rows.map((r) => [r.key, r.present, r.tone]), [
      ['DB_PATH', true, 'ok'],
      ['HUB_HOST', true, 'ok'],
      ['HUB_TOKEN', false, 'ok'],
      ['LOG_DIR', true, 'ok'],
      ['FEATURE_GUIDE_REPOS', true, 'ok'],
    ]);
    const bad = envView(envKeysOf(path.join(runDir('env-bad', { env: `DB_PATH=x\nHUB_TOKEN="${SECRET}"\n` }), '.env')));
    assert.equal(bad.tone, 'bad');
    const tone = Object.fromEntries(bad.rows.map((r) => [r.key, r.tone]));
    assert.deepEqual(tone, { DB_PATH: 'ok', HUB_HOST: 'bad', HUB_TOKEN: 'bad', LOG_DIR: 'warn', FEATURE_GUIDE_REPOS: 'warn' });
    assert.ok(!JSON.stringify(bad).includes(SECRET), '값이 실렸다');
    assert.ok(!JSON.stringify(bad).includes('="'), '값 조각이 실렸다');
  });

  test('.env 가 없으면 빨강(빈 DB) · 규칙 줄은 모름 · 프로세스 env 의 HUB_TOKEN 은 보지 않는다(3단계 ② B — 허브가 읽지 않는다)', () => {
    const none = envView(null);
    assert.equal(none.file, false);
    assert.equal(none.tone, 'bad');
    assert.ok(none.rows.every((r) => r.tone === 'unknown'));
    const prev = process.env.HUB_TOKEN;
    process.env.HUB_TOKEN = SECRET;
    try {
      const v = opsView({ mode: 'run', health: health(), runDir: runDir('env-ok3', { env: GOOD_ENV }) });
      assert.equal(v.env.tone, 'ok', '프로세스 env 의 값은 판정에 안 들어간다(파일 규칙만)');
      assert.ok(!('processHubToken' in v.env), '옛 칸 걷음');
      assert.ok(!JSON.stringify(v).includes(SECRET));
    } finally {
      if (prev === undefined) delete process.env.HUB_TOKEN;
      else process.env.HUB_TOKEN = prev;
    }
  });

  test('⭐ 빨강 규칙 = 배포가 멈추는 줄(scripts/deploy-live.sh)', () => {
    const deploy = readFileSync(path.join(ROOT, 'scripts/deploy-live.sh'), 'utf8');
    const STOP: Record<string, RegExp> = {
      DB_PATH: /grep -q '\^DB_PATH=' "\$LIVE\/\.env" \|\| \{ echo [^\n]*멈춘다/,
      HUB_HOST: /! grep -q '\^HUB_HOST=' "\$LIVE\/\.env"/,
      HUB_TOKEN: /if \[ "\$\(live_env HUB_TOKEN\)" != unset \]; then/,
    };
    const bad = ENV_RULES.filter((r) => r.miss === 'bad').map((r) => r.key);
    assert.deepEqual(bad.sort(), Object.keys(STOP).sort(), '빨강 규칙 = 배포가 멈추는 키');
    for (const [k, re] of Object.entries(STOP)) assert.match(deploy, re, `deploy-live.sh 가 ${k} 로 더는 멈추지 않는다 — 규칙 표를 맞춘다`);
    assert.deepEqual(ENV_RULES.filter((r) => r.want === 'absent').map((r) => r.key), ['HUB_TOKEN']);
  });

  // 루트 CLAUDE.local.md(이 PC 운영 규칙)는 개발 저장소에만 있다 — 공개 내보내기면 이 단언만 건너뛴다(까닭 = skip 글 · test/_public-export.ts ·
  // 개발 저장소에서 건너뛰지 않는다는 것은 test/public-export-skip.test.ts ③)
  test(
    '⭐ 노랑까지 = 루트 CLAUDE.local.md 의 실행 폴더 .env 목록',
    { skip: devOnly(ROOT, 'CLAUDE.local.md', '이 PC 운영 규칙 — 실행 폴더 .env 목록') },
    () => {
      const rootMd = readFileSync(path.join(ROOT, 'CLAUDE.local.md'), 'utf8');
      const has = rootMd.split('\n').find((l) => l.includes('실행 폴더 `.env` = '));
      const not = rootMd.split('\n').find((l) => l.includes('실행 폴더 `.env` 에 HUB_TOKEN 금지'));
      assert.ok(has && not, '루트 CLAUDE.local.md 의 실행 폴더 .env 줄 둘(있어야 할 것 · 없어야 할 것)');
      for (const r of ENV_RULES) assert.ok((r.want === 'present' ? has : not).includes(`${r.key}`), `${r.key} 가 루트 CLAUDE.local.md 실행 폴더 .env 규칙 줄에 없다`);
    },
  );

  test('⭐ node_modules ↔ package-lock — 같음 · 판 다름 · 빠짐(다른 OS optional 은 빼고) · 설치에만 = 노랑 · 설치 없음 = 빨강', () => {
    const lock = {
      '': { name: 'x' },
      'node_modules/a': { version: '1.0.0', integrity: 'sha512-a' },
      'node_modules/@s/b': { version: '2.0.0' },
      'node_modules/@esbuild/linux-x64': { version: '0.1.0', optional: true },
    };
    const same = { 'node_modules/a': { version: '1.0.0', integrity: 'sha512-a' }, 'node_modules/@s/b': { version: '2.0.0' } };
    assert.equal(depsView(runDir('deps-same', { lock, installed: same }), '.').state, 'match');
    const v = depsView(runDir('deps-ver', { lock, installed: { ...same, 'node_modules/a': { version: '1.0.1', integrity: 'sha512-z' } } }), '.');
    assert.deepEqual([v.state, v.mismatched, v.missing, v.tone, v.sample], ['mismatch', 1, 0, 'bad', ['a']]);
    const integ = depsView(runDir('deps-int', { lock, installed: { ...same, 'node_modules/a': { version: '1.0.0', integrity: 'sha512-other' } } }), '.');
    assert.equal(integ.state, 'mismatch', '같은 판이라도 integrity 가 다르면');
    const miss = depsView(runDir('deps-miss', { lock, installed: { 'node_modules/a': same['node_modules/a'] } }), '.');
    assert.deepEqual([miss.state, miss.missing, miss.sample], ['mismatch', 1, ['@s/b']]);
    const extra = depsView(runDir('deps-extra', { lock, installed: { ...same, 'node_modules/@xy/old': { version: '9.9.9' } } }), '.');
    assert.deepEqual([extra.state, extra.extra, extra.tone, extra.sample], ['drift', 1, 'warn', ['@xy/old']]);
    const noinst = depsView(runDir('deps-noinst', { lock, installed: null }), '.');
    const nolock = depsView(runDir('deps-nolock', { lock: null }), '.');
    assert.deepEqual([noinst.state, noinst.tone, nolock.state, nolock.tone], ['no_install', 'bad', 'no_lock', 'unknown']);
    const broken = runDir('deps-broken', { lock });
    writeFileSync(path.join(broken, 'node_modules', '.package-lock.json'), '{');
    assert.equal(depsView(broken, '.').state, 'error');
  });

  test('이 저장소의 진짜 설치 — 루트 · hub-ui 둘 다 읽힌다(npm ci 뒤)', () => {
    for (const d of ['.', 'hub-ui'] as const) assert.notEqual(depsView(RUN_DIR, d).state, 'no_lock', d);
    assert.equal(path.resolve(RUN_DIR), path.resolve(ROOT), 'RUN_DIR = 저장소 뿌리(실행 폴더)');
  });

  test('기동 — 새것부터 · 부재 = 기동 − 지난 살아 있음 · 지금 프로세스인가 · 표가 없으면 skipped(0 으로 위장하지 않음)', () => {
    const rows = [
      { id: 1, startedAt: D(1), buildCommit: 'aaa', buildDirty: 0, bootKind: 'tsx', buildVersion: null, prevAliveAt: null },
      { id: 2, startedAt: D(7), buildCommit: 'abc1234', buildDirty: 1, bootKind: 'bundle', buildVersion: '1.0.0', prevAliveAt: D(6, 55) },
    ];
    const v = opsView({ mode: 'run', health: health(), boots: () => rows, runDir: runDir('boots', { env: GOOD_ENV }) });
    assert.deepEqual(v.boots.recent.map((b) => [b.startedAt, b.downMs, b.dirty]), [
      [D(7), 5 * 60_000, true],
      [D(1), null, false],
    ]);
    assert.equal(v.boots.current, true);
    assert.equal(v.boots.inWindow, 2);
    assert.equal(opsView({ health: health({ started_at: D(8) }), boots: () => rows }).boots.current, false, '기동 기록을 못 쓴 프로세스');
    const gone = opsView({ health: health(), boots: () => { throw new Error('no such table: hub_boots'); } });
    assert.deepEqual([gone.boots.skipped, gone.boots.recent.length], [true, 0]);
    assert.throws(() => opsView({ health: health(), boots: () => { throw new Error('disk I/O error'); } }), /disk I\/O/, '다른 오류는 삼키지 않는다');
  });

  test('판정 — 실행 폴더 dirty = 빨강 · tsx = 노랑 · 모름 · 인증서 남은 날(기동 경고와 같은 문턱) · 가장 나쁜 것', () => {
    assert.deepEqual([buildTone('a', false, 'bundle'), buildTone('a', true, 'bundle'), buildTone('a', false, 'tsx'), buildTone(null, null, 'bundle')], ['ok', 'bad', 'warn', 'unknown']);
    assert.deepEqual(
      [tlsTone(true, TLS_EXPIRY_WARN_DAYS + 1), tlsTone(true, TLS_EXPIRY_WARN_DAYS), tlsTone(true, 0), tlsTone(false, null), tlsTone(true, null)],
      ['ok', 'warn', 'bad', 'warn', 'unknown'],
    );
    assert.deepEqual([worst(['ok', 'warn', 'unknown']), worst(['ok', 'unknown']), worst(['warn', 'bad', 'ok']), worst([])], ['warn', 'unknown', 'bad', 'ok']);
  });
});

// ── ①' 설치 꾸러미 갈래 ──────────────────────────────────────────────────────
describe("①' 운영 카드 — 설치 꾸러미 갈래", () => {
  const PKG_SRC = path.join(ROOT, 'scripts', 'package');
  const HERE = `${process.platform}-${process.arch}`;
  type Os = Parameters<typeof writeStamp>[1]['os'];
  /** 꾸러미 꼴 폴더 — 진짜 start.cjs · ecosystem.config.js · install.cjs + 작은 파일 몇 · 도장 = 진짜 빌드와 같은 함수(writeStamp) */
  function fakePackage(name: string, o: { os?: string; dirty?: boolean; noKit?: boolean } = {}): { dir: string; stamp: PackageStamp } {
    const dir = path.join(TMP, 'pkgs', name, 'mcphub-1.0.0-ddddddd-pkg');
    mkdirSync(path.join(dir, 'node_modules', 'better-sqlite3', 'build', 'Release'), { recursive: true });
    mkdirSync(path.join(dir, 'drizzle'), { recursive: true });
    for (const f of ['start.cjs', 'ecosystem.config.js', 'install.cjs']) copyFileSync(path.join(PKG_SRC, f), path.join(dir, f));
    writeFileSync(path.join(dir, 'hub.cjs'), '// hub\n');
    writeFileSync(path.join(dir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'), Buffer.alloc(64, 7));
    writeFileSync(path.join(dir, 'drizzle', '0001_a.sql'), 'select 1;\n');
    const stamp = writeStamp(dir, {
      name: 'mcphub',
      version: '1.0.0',
      commit: 'd'.repeat(40),
      commitDate: '2026-11-28T09:00:00+09:00',
      dirty: o.dirty ?? false,
      os: (o.os ?? HERE) as Os,
      node: nodeInfo(),
    }) as unknown as PackageStamp;
    if (o.noKit) unlinkSync(path.join(dir, 'start.cjs'));
    return { dir, stamp };
  }
  /** 꾸러미 밖 자리 셋 — 이름에 SECRET 을 넣어 값이 새면 바로 보이게 */
  const places = (name: string) => {
    const b = path.join(TMP, 'pkg-places', name);
    return { data: path.join(b, `data-${SECRET}`), keys: path.join(b, `keys-${SECRET}`), logs: path.join(b, `logs-${SECRET}`) };
  };
  /** 설치기(install.cjs envText)가 쓰는 칸 — drop 으로 빼고 add 로 손 칸을 더한다 */
  const pkgEnvText = (p: { data: string; keys: string; logs: string }, o: { drop?: string[]; add?: string } = {}) =>
    `${[
      ['HUB_DATA_DIR', p.data],
      ['HUB_KEYS_DIR', p.keys],
      ['LOG_DIR', p.logs],
      ['HUB_HOST', '127.0.0.1'],
      ['PORT_MCP', '4290'],
      ['PORT_API', '4291'],
      ['PORT_UI', '5293'],
    ]
      .filter(([k]) => !o.drop?.includes(k))
      .map(([k, v]) => `${k}=${v.split(path.sep).join('/')}`)
      .join('\n')}\n${o.add ?? ''}`;
  const pkgHealth = (o: Partial<HealthBody> = {}) => health({ boot: 'package', tls_expiry: { what: 'server', file: 'x', at: D(0), days_left: 300 }, ...o });
  const view = (dir: string, o: Partial<HealthBody> = {}) => opsView({ mode: 'package', health: pkgHealth(o), runDir: dir, boots: () => [] });
  /** 응답 글에 값 · 경로가 없다(\\ 로 바뀐 JSON 꼴까지) */
  const noLeak = (v: unknown, xs: string[]) => {
    const s = JSON.stringify(v);
    for (const x of [SECRET, ...xs]) for (const y of [x, x.split(path.sep).join('/'), JSON.stringify(x).slice(1, -1)]) assert.ok(!s.includes(y), `값 · 경로가 실렸다: ${y}`);
  };

  test('⭐ 꾸러미 .env 규칙 — 빨강 = 진짜 꾸러미 ecosystem.config.js 가 던지는 칸(pm2 가 아무 앱도 안 띄운다) · 그 밖 = 설치기 OURS · HUB_TOKEN 은 둘 다 없어야', () => {
    const { dir } = fakePackage('eco');
    const p = places('eco');
    const eco = path.join(dir, 'ecosystem.config.js');
    const loads = (text: string): boolean => {
      writeFileSync(path.join(dir, '.env'), text);
      delete require.cache[require.resolve(eco)];
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- 진짜 꾸러미 ecosystem 을 pm2 처럼 싣는다(던지나)
        require(eco);
        return true;
      } catch {
        return false;
      }
    };
    assert.equal(loads(pkgEnvText(p)), true, '시험 전제: 설치기가 쓰는 칸이 다 있으면 꾸러미 ecosystem 이 앱을 낸다');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 설치기가 쓰는 칸(OURS)의 정본
    const { OURS } = require(path.join(PKG_SRC, 'install.cjs')) as { OURS: string[] };
    const want = OURS.filter((k) => k !== 'HUB_LANG');
    assert.ok(want.length >= 5, `설치기 OURS 를 ${want.length}개만 읽었다`);
    assert.deepEqual(PACKAGE_ENV_RULES.filter((r) => r.want === 'present').map((r) => r.key).sort(), [...want].sort(), '있어야 할 칸 = 설치기가 늘 쓰는 칸(HUB_LANG 은 고를 때만)');
    for (const k of want) {
      const rule = PACKAGE_ENV_RULES.find((r) => r.key === k)!;
      assert.equal(loads(pkgEnvText(p, { drop: [k] })), rule.miss !== 'bad', `${k} 를 빼면 꾸러미 ecosystem 이 ${rule.miss === 'bad' ? '던지지 않는다 — 빨강이 아니다' : '던진다 — 빨강이어야'}`);
    }
    assert.equal(loads(pkgEnvText(p, { add: `HUB_TOKEN=${SECRET}\n` })), true, 'HUB_TOKEN 은 꾸러미를 멈추지 않는다(노랑)');
    assert.deepEqual(PACKAGE_ENV_RULES.filter((r) => r.want === 'absent').map((r) => [r.key, r.miss]), [['HUB_TOKEN', 'warn']]);
    assert.deepEqual(ENV_RULES.filter((r) => r.want === 'absent').map((r) => r.key), ['HUB_TOKEN'], 'HUB_TOKEN 은 실행 폴더에도 없어야');
    assert.ok(!PACKAGE_ENV_RULES.some((r) => r.key === 'DB_PATH' || r.key === 'FEATURE_GUIDE_REPOS'), '꾸러미엔 DB_PATH · FEATURE_GUIDE_REPOS 칸이 없다(자리 = HUB_DATA_DIR)');
  });

  test('⭐ 꾸러미 갈래 — 꾸러미 규칙 · 자리 맞음 · 도장 대조 같음(.env · 도장은 꾸러미에만 있어도 된다) · 이 PC 와 맞음 · 값 · 경로 0', () => {
    const { dir, stamp } = fakePackage('ok');
    const p = places('ok');
    writeFileSync(path.join(dir, '.env'), pkgEnvText(p));
    const v = view(dir);
    assert.equal(v.mode, 'package');
    assert.deepEqual(v.env.rows.map((r) => [r.key, r.tone]), PACKAGE_ENV_RULES.map((r) => [r.key, 'ok']));
    assert.deepEqual([v.env.file, v.env.places, v.env.tone], [true, 'ok', 'ok']);
    assert.deepEqual(v.deps, [{ dir: 'package', state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' }]);
    assert.deepEqual(v.package, { stamp: true, commitDate: stamp.commitDate, os: HERE, node: process.version, abi: process.versions.modules, machine: true });
    assert.deepEqual([v.build.boot, v.build.tone, v.tone], ['package', 'ok', 'ok']);
    noLeak(v, [dir, p.data, TMP]);
  });

  test('실행 폴더 갈래는 그대로 — 같은 폴더도 run 이면 ENV_RULES · lock 대조 · package = null · 기본 = opsModeOf(runDir)', () => {
    const { dir } = fakePackage('run');
    writeFileSync(path.join(dir, '.env'), pkgEnvText(places('run')));
    const r = opsView({ mode: 'run', health: health(), runDir: dir, boots: () => [] });
    assert.deepEqual([r.mode, r.package, r.env.places], ['run', null, null]);
    assert.deepEqual(r.env.rows.map((x) => x.key), ENV_RULES.map((x) => x.key));
    assert.equal(r.env.rows.find((x) => x.key === 'DB_PATH')!.tone, 'bad', '실행 폴더 규칙이면 꾸러미 .env 는 DB_PATH 가 없어 빨강(그래서 갈래가 있다)');
    assert.deepEqual(r.deps.map((d) => [d.dir, d.state]), [['.', 'no_lock'], ['hub-ui', 'no_lock']]);
    // a plain folder (no detached HEAD · no deploy bundle) = source install · IN_PACKAGE only when the package is built
    assert.equal(opsView({ health: health(), runDir: dir, boots: () => [] }).mode, 'source');
  });

  test('⭐ 꾸러미 파일 ↔ 도장 — 고친 것(같은 크기도) · 빠진 것 = 빨강(이름 = 도장의 것 · node_modules/ 뗌) · 꾸러미에만 = 노랑(이름 0) · 지난 값을 다시 써도 고친 것은 본다', () => {
    const { dir, stamp } = fakePackage('files');
    const cache: HashCache = new Map();
    const f = (s: PackageStamp | null = stamp) => packageFilesView(dir, s, cache);
    assert.equal(f().state, 'match');
    assert.equal(cache.size, Object.keys(stamp.files).length, '첫 번은 도장의 파일을 다 잰다');
    writeFileSync(path.join(dir, `notes-${SECRET}.txt`), 'x');
    mkdirSync(path.join(dir, 'extra-dir'), { recursive: true });
    writeFileSync(path.join(dir, 'extra-dir', 'a'), 'y');
    const drift = f();
    assert.deepEqual([drift.state, drift.extra, drift.missing, drift.mismatched, drift.tone, drift.sample], ['drift', 2, 0, 0, 'warn', []], '꾸러미에만 있는 파일 = 수만');
    noLeak(drift, [dir]);
    const later = (p: string, s: number) => utimesSync(p, new Date(Date.now() + s * 1000), new Date(Date.now() + s * 1000));
    const hub = path.join(dir, 'hub.cjs');
    writeFileSync(hub, '// huB\n'); // 같은 크기 · 내용만 다르다
    later(hub, 60);
    const same = f();
    assert.deepEqual([same.state, same.mismatched, same.tone, same.sample], ['mismatch', 1, 'bad', ['hub.cjs']], '크기가 같아도 sha256 으로 본다');
    writeFileSync(hub, '// hub\n'); // 되돌림 — 도장과 같다
    later(hub, 120);
    assert.equal(f().mismatched, 0, '되돌리면 다시 같다(지난 값에 묶이지 않는다)');
    writeFileSync(hub, '// hub — 고침\n');
    later(hub, 180);
    unlinkSync(path.join(dir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'));
    const gone = f();
    assert.deepEqual([gone.state, gone.missing, gone.mismatched, gone.sample], ['mismatch', 1, 1, ['hub.cjs', 'better-sqlite3/build/Release/better_sqlite3.node']]);
    assert.ok(!JSON.stringify(gone).includes('node_modules/'));
    assert.deepEqual(f(null), { dir: 'package', state: 'no_stamp', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'bad' });
    assert.deepEqual([...PACKAGE_OWN_FILES].sort(), ['.env', 'stamp.json']);
  });

  test('⭐ 꾸러미 판정 — 자리 규칙(start.cjs settingsProblem 그대로) · .env 없음 · HUB_TOKEN · 포트 = 노랑 · 자리 칸 없음 = 빨강 · 값 0', () => {
    const { dir } = fakePackage('judge');
    const p = places('judge');
    const put = (t: string) => writeFileSync(path.join(dir, '.env'), t);
    put(pkgEnvText({ ...p, keys: path.join(p.data, 'keys') }));
    let v = view(dir);
    assert.deepEqual([v.env.places, v.env.tone], ['bad', 'bad'], '키 자리가 자료 안');
    assert.ok(v.env.rows.every((r) => r.tone === 'ok'), '칸은 다 있다 — 어긋난 것은 자리');
    noLeak(v, [dir, p.data]);
    put(pkgEnvText({ ...p, data: path.join(dir, 'data') }));
    assert.equal(view(dir).env.places, 'bad', '자료가 꾸러미 안');
    put(pkgEnvText({ ...p, logs: 'logs' }).replace(/^HUB_DATA_DIR=.*$/m, 'HUB_DATA_DIR=data'));
    assert.equal(view(dir).env.places, 'bad', '상대 경로');
    put(pkgEnvText(p, { drop: ['PORT_UI'], add: `HUB_TOKEN=${SECRET}\n` }));
    v = view(dir);
    assert.deepEqual(Object.fromEntries(v.env.rows.filter((r) => r.tone !== 'ok').map((r) => [r.key, r.tone])), { HUB_TOKEN: 'warn', PORT_UI: 'warn' });
    assert.deepEqual([v.env.places, v.env.tone], ['ok', 'warn']);
    noLeak(v, [dir, p.data]);
    put(pkgEnvText(p, { drop: ['LOG_DIR'] }));
    assert.equal(view(dir).env.rows.find((r) => r.key === 'LOG_DIR')!.tone, 'bad');
    unlinkSync(path.join(dir, '.env'));
    v = view(dir);
    assert.deepEqual([v.env.file, v.env.places, v.env.tone], [false, 'unknown', 'bad']);
    assert.ok(v.env.rows.every((r) => r.tone === 'unknown'));
  });

  test('꾸러미 판정 — 이 PC 와 안 맞음 = 빨강 · 도장 없음 · 시작 파일 없음 = 빨강(모르는 칸은 null) · dirty = 노랑(개발 확인용) · 실행 폴더 buildTone 은 그대로', () => {
    const other = fakePackage('other-os', { os: process.platform === 'win32' ? 'linux-x64' : 'win32-x64' });
    writeFileSync(path.join(other.dir, '.env'), pkgEnvText(places('other-os')));
    const o = view(other.dir);
    assert.deepEqual([o.package?.machine, o.build.tone, o.deps[0].state], [false, 'bad', 'match']);
    unlinkSync(path.join(other.dir, 'stamp.json'));
    const ns = view(other.dir);
    assert.deepEqual(ns.package, { stamp: false, commitDate: null, os: null, node: null, abi: null, machine: null });
    assert.deepEqual([ns.deps[0].state, ns.deps[0].tone, ns.tone], ['no_stamp', 'bad', 'bad']);
    const nk = fakePackage('no-kit', { noKit: true });
    writeFileSync(path.join(nk.dir, '.env'), pkgEnvText(places('no-kit')));
    assert.equal(packageKit(nk.dir), null, '시험 전제: start.cjs 가 없는 꾸러미');
    const k = view(nk.dir);
    assert.deepEqual([k.package?.stamp, k.env.places, k.deps[0].state, k.tone], [false, 'unknown', 'no_stamp', 'bad']);
    assert.equal(view(fakePackage('dirty', { dirty: true }).dir, { dirty: true }).build.tone, 'warn');
    const P = { stamp: true, commitDate: null, os: HERE, node: 'v', abi: '1', machine: true };
    assert.deepEqual(
      [packageBuildTone('a', false, P), packageBuildTone('a', true, P), packageBuildTone(null, null, P), packageBuildTone('a', false, { ...P, machine: false }), packageBuildTone('a', false, { ...P, machine: null })],
      ['ok', 'warn', 'unknown', 'bad', 'ok'],
    );
    assert.equal(buildTone('a', false, 'bundle'), 'ok', '실행 폴더 판정 그대로');
    assert.equal(envView(new Map([['DB_PATH', true]])).places, null, '실행 폴더 = 자리 규칙 없음');
  });
});

// ── ② 저장 공간 ─────────────────────────────────────────────────────────────
describe('② 저장 공간', () => {
  const store = path.join(TMP, 'store');
  const dbPath = path.join(store, 'hub.db');
  before(() => {
    mkdirSync(path.join(store, 'logs'), { recursive: true });
    writeFileSync(dbPath, Buffer.alloc(4096));
    writeFileSync(`${dbPath}-wal`, Buffer.alloc(100));
    writeFileSync(`${dbPath}.pre-aaa1111`, Buffer.alloc(1000));
    writeFileSync(`${dbPath}.pre-0044-bbb2222`, Buffer.alloc(2000));
    writeFileSync(path.join(store, 'hub.db.bak'), Buffer.alloc(9)); // 백업 이름이 아니다
    utimesSync(`${dbPath}.pre-aaa1111`, new Date(D(1)), new Date(D(1)));
    utimesSync(`${dbPath}.pre-0044-bbb2222`, new Date(D(2)), new Date(D(2)));
    writeFileSync(path.join(store, 'logs', 'mcp-hub-out.log'), 'x'.repeat(30));
    writeFileSync(path.join(store, 'logs', 'hub-ui-error.log'), 'y'.repeat(12));
    // 파일 보관소 — 두 워크스페이스 · 지운 판 · 받는 중 판은 안 센다(storageOf 그대로)
    run("INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, status, created_at) VALUES ('f1', 'xa', 'a.bin', 'workspace', ?, ?, 'active', ?), ('f2', 'xb', 'b.bin', 'workspace', ?, ?, 'active', ?)", XA1, XA1, D(1), XB1, XB1, D(1));
    run(
      "INSERT INTO hub_file_versions (id, file_id, version, status, size, uploaded_by, created_at, completed_at) VALUES ('v1', 'f1', 1, 'ready', 700, ?, ?, ?), ('v2', 'f1', 2, 'ready', 300, ?, ?, ?), ('v3', 'f2', 1, 'ready', 50, ?, ?, ?), ('v4', 'f2', null, 'pending', 9999, ?, ?, null)",
      XA1, D(1), D(1), XA1, D(1), D(1), XB1, D(1), D(1), XB1, D(1),
    );
    // 리포트 그림 — 하나는 최신 판이 가리키고 하나는 아무도 안 가리킨다(고아)
    const img = (id: string, n: number) =>
      run("INSERT INTO report_images (id, sha256, workspace_id, agent_id, mime, width, height, byte_size, bytes, created_at) VALUES (?, ?, 'xa', ?, 'image/png', 1, 1, ?, ?, ?)", id, id, XA1, n, Buffer.alloc(n), D(1));
    img('img_aaaaaaaaaaaaaaaaaaaaaaaa', 40);
    img('img_bbbbbbbbbbbbbbbbbbbbbbbb', 60);
    run(
      "INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('xa', ?, 'design-report', 'pic', '그림', ?, ?)",
      XA1,
      JSON.stringify({ blocks: [{ type: 'image', ref: 'img_aaaaaaaaaaaaaaaaaaaaaaaa' }] }),
      D(15),
    );
    resetImageScanForTest();
  });
  const cfg = () => ({ ...filesConfig(), workspaceBytes: 1250, totalBytes: 100_000 });
  const view = (o: { scan?: boolean } = {}) => storageView({ sqlite, dbPath, filesCfg: cfg(), logDirs: [path.join(store, 'logs')], scanImages: o.scan });

  test('DB · WAL · 백업(`<DB 이름>.pre-*` 만) · 디스크 · 로그', () => {
    const v = view();
    assert.deepEqual(v.db, { bytes: 4096, walBytes: 100, shmBytes: null });
    assert.deepEqual(v.backups, { count: 2, bytes: 3000, oldestAt: new Date(D(1)).toISOString(), newestAt: new Date(D(2)).toISOString() });
    assert.ok(v.disk && v.disk.totalBytes > 0 && v.disk.freeBytes >= 0, JSON.stringify(v.disk));
    assert.equal(v.logs?.count, 2);
    assert.equal(v.logs?.bytes, 42);
    assert.equal(storageView({ sqlite, dbPath, logDirs: [] }).logs, null, 'pm2 밖 = 모른다');
    assert.equal(fileGroup(path.join(store, 'nope'), () => true), null);
  });

  test('⭐ backups = DB folder + the install package backups/ subfolder (audit #3780 M6) · mergeGroups', () => {
    const sub = path.join(path.dirname(dbPath), 'backups');
    mkdirSync(sub, { recursive: true });
    const f = path.join(sub, `${path.basename(dbPath)}.pre-1.0.0-abc1234`);
    writeFileSync(f, 'x'.repeat(500));
    utimesSync(f, new Date(D(3)), new Date(D(3)));
    try {
      assert.deepEqual(view().backups, { count: 3, bytes: 3500, oldestAt: new Date(D(1)).toISOString(), newestAt: new Date(D(3)).toISOString() });
    } finally {
      rmSync(sub, { recursive: true, force: true });
    }
    const g = { count: 1, bytes: 5, oldestAt: '2026-01-02T00:00:00.000Z', newestAt: '2026-01-02T00:00:00.000Z' };
    assert.equal(mergeGroups(null, null), null);
    assert.deepEqual(mergeGroups(g, null), g);
    assert.deepEqual(mergeGroups(null, g), g);
    const h = { count: 2, bytes: 7, oldestAt: '2026-01-01T00:00:00.000Z', newestAt: '2026-01-03T00:00:00.000Z' };
    assert.deepEqual(mergeGroups(g, h), { count: 3, bytes: 12, oldestAt: h.oldestAt, newestAt: h.newestAt });
    assert.deepEqual(mergeGroups({ ...g, oldestAt: null, newestAt: null, count: 0, bytes: 0 }, h), { count: 2, bytes: 7, oldestAt: h.oldestAt, newestAt: h.newestAt });
  });

  test('⭐ 파일 보관소 = storageOf 그대로(워크스페이스마다 · 허브 합) · 상한 대비 판정', () => {
    const v = view();
    for (const w of v.files.workspaces) {
      const s = storageOf(w.workspace, cfg());
      assert.deepEqual([w.used, w.limit, w.remaining], [s.workspaceUsed, s.workspaceLimit, s.remaining], w.workspace);
    }
    assert.deepEqual(v.files.workspaces.map((w) => [w.workspace, w.used, w.tone]), [
      ['xa', 1000, 'warn'], // 1000 / 1250 = 80%
      ['xb', 50, 'ok'],
    ]);
    assert.equal(v.files.hubUsed, storageOf('xa', cfg()).hubUsed);
    assert.equal(v.files.tone, 'warn');
    assert.deepEqual([usageTone(0, 10), usageTone(8, 10), usageTone(10, 10), usageTone(1, 0)], ['ok', 'warn', 'bad', 'unknown']);
    assert.deepEqual([diskTone(50, 100), diskTone(9, 100), diskTone(4, 100), diskTone(1, 0)], ['ok', 'warn', 'bad', 'unknown']);
  });

  test('⭐ 그림 합계 = imageStats 와 같은 값(싼 길) · 고아 셈은 ?images=scan 일 때만', async () => {
    const full = imageStats(sqlite);
    const t = imageTotals(sqlite);
    assert.deepEqual([t.images, t.totalBytes, t.limitBytes], [full.images, full.totalBytes, full.limitBytes]);
    resetImageScanForTest();
    const plain = await json<{ images: { images: number; totalBytes: number; scan: unknown } }>('/admin/storage');
    assert.deepEqual([plain.images.images, plain.images.totalBytes, plain.images.scan], [2, 100, null], '60초 갱신에는 고아 셈이 없다');
    const scanned = await json<{ images: { scan: { orphans: number; upToDate: boolean; reportsScanned: number } } }>('/admin/storage?images=scan');
    assert.equal(scanned.images.scan.orphans, full.orphans.length);
    assert.equal(scanned.images.scan.orphans, 1);
    assert.equal(scanned.images.scan.upToDate, true);
    const again = await json<{ images: { scan: { countedAt: string } } }>('/admin/storage');
    assert.deepEqual(again.images.scan, scanned.images.scan, '셈 뒤 그냥 갱신은 지난 결과를 싣는다');
  });

  test('⭐ 고아 셈 다시 쓰기 — 리포트 · 그림이 그대로면 다시 안 센다 · 새 판이 오면 "지난 셈"(upToDate=false) → 다시 세면 새 값', () => {
    resetImageScanForTest();
    let clock = 1000;
    const now = () => clock;
    const a = imageScanOf(sqlite, true, undefined, now)!;
    clock = 5000;
    const b = imageScanOf(sqlite, true, undefined, now)!;
    assert.equal(b.countedAt, a.countedAt, '같은 열쇠 — 다시 세지 않는다');
    run("INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('xa', ?, 'design-report', 'pic2', '그림2', ?, ?)", XA1, JSON.stringify({ blocks: [{ type: 'image', ref: 'img_bbbbbbbbbbbbbbbbbbbbbbbb' }] }), D(16));
    const stale = imageScanOf(sqlite, false, undefined, now)!;
    assert.deepEqual([stale.upToDate, stale.orphans], [false, 1], '새 판 — 지난 셈임을 밝힌다');
    const fresh = imageScanOf(sqlite, true, undefined, now)!;
    assert.deepEqual([fresh.upToDate, fresh.orphans, fresh.countedAt], [true, 0, new Date(5000).toISOString()]);
    assert.equal(imageScanOf(sqlite, false, { maxTotalBytes: 1 }, now)!.upToDate, false, '상한이 바뀌어도 열쇠가 다르다');
  });

  test('pm2 로그 자리 — pm2 가 자식 env 로 주는 로그 파일 칸의 폴더(겹치면 하나) · pm2 밖 = 빈', () => {
    const out = path.join(store, 'logs', 'mcp-hub-out.log');
    assert.deepEqual(pm2LogDirs({ pm_out_log_path: out, pm_err_log_path: path.join(store, 'logs', 'mcp-hub-error.log') }), [path.join(store, 'logs')]);
    assert.deepEqual(pm2LogDirs({}), []);
  });
});

// ── ③ 허브 전체 히스토리 ────────────────────────────────────────────────────
describe('③ 허브 전체 실행 히스토리', () => {
  const day = () => dayRange('2026-10-01')!;
  const strip = (l: Record<string, unknown>) => {
    const { workspace: _w, ...rest } = l;
    return JSON.stringify(rest);
  };

  test('⭐ 메시지는 한 번씩 — 그 메시지의 워크스페이스로 · 워크스페이스를 넘는 DM 도 한 번', () => {
    const v = hubHistoryView(day());
    const msgs = v.lines.filter((l) => l.kind === 'message') as Array<HistoryLine & { kind: 'message'; workspace: string | null }>;
    assert.deepEqual(msgs.map((l) => l.id).sort((a, b) => a - b), [M.q, M.a, M.dm, M.dmReply]);
    const ws = Object.fromEntries(msgs.map((l) => [l.id, l.workspace]));
    assert.deepEqual([ws[M.q], ws[M.dm], ws[M.dmReply]], ['xa', 'xb', 'xa']);
    assert.ok(!msgs.some((l) => l.id === M.other), '다음 날 메시지');
    const dm = msgs.find((l) => l.id === M.dm)!;
    assert.equal(dm.fromWorkspace, null, '자기 워크스페이스 차례에서 실었다(남의 워크스페이스에서 본 줄이 아니다)');
    assert.equal(dm.cross, true);
  });

  test('⭐ 허브 알림 — 같은 발신 · 같은 시각은 워크스페이스를 넘어 한 줄(받는 쪽 모두)', () => {
    const v = hubHistoryView(day());
    const n = v.lines.filter((l) => l.kind === 'notice' && l.sender === 'hub:tools') as Array<HistoryLine & { kind: 'notice'; workspace: string | null }>;
    assert.equal(n.length, 1, JSON.stringify(n));
    assert.deepEqual([[...n[0].to].sort(), [...n[0].ids].sort((a, b) => a - b), n[0].workspace], [[XA1, XB1].sort(), [M.n1, M.n2], null]);
  });

  test('⭐ 알림 한 통이 여러 워크스페이스 에이전트에게 가도 한 줄 · 번호 · 받는 쪽이 겹치지 않는다(워크스페이스마다 보여도 한 번)', () => {
    // 두 워크스페이스의 Flow 히스토리에는 각각 실린다 — 허브 전체에서 그 둘을 겹쳐 싣지 않는다
    for (const w of ['xa', 'xb']) assert.ok(historyView(w, day()).lines.some((l) => l.kind === 'notice' && l.ids.includes(M.nBoth)), `${w} Flow 히스토리에 그 알림이 없다 — 자료가 시험하려는 경우가 아니다`);
    const v = hubHistoryView(day());
    const lines = v.lines.filter((l) => l.kind === 'notice' && l.ids.includes(M.nBoth)) as Array<HistoryLine & { kind: 'notice'; workspace: string | null }>;
    assert.equal(lines.length, 1, `한 줄이어야 한다: ${JSON.stringify(lines)}`);
    assert.deepEqual(lines[0].ids, [M.nBoth], '번호가 겹쳤다');
    assert.deepEqual([...lines[0].to].sort(), [XA1, XB1].sort(), '받는 쪽이 겹쳤거나 빠졌다');
    assert.equal(lines[0].workspace, null);
    const all = v.lines.flatMap((l) => (l.kind === 'notice' ? l.ids : l.kind === 'message' ? [l.id] : []));
    assert.equal(new Set(all).size, all.length, '허브 전체에서 같은 메시지 번호가 두 번 실렸다');
  });

  test('⭐ 메시지 밖 줄 = 워크스페이스마다 Flow 히스토리 줄의 합(워크스페이스 칸만 더함) · 기동 · DB 이동은 한 번', () => {
    const v = hubHistoryView(day());
    const hubSet = v.lines.filter((l) => l.kind !== 'message' && l.kind !== 'notice').map((l) => strip(l as unknown as Record<string, unknown>));
    const want: string[] = [];
    for (const w of v.workspaces) {
      for (const l of historyView(w, day()).lines) {
        if (l.kind === 'message' || l.kind === 'notice') continue;
        const tagged = l.kind === 'hub_boot' || l.kind === 'migration' ? null : w;
        assert.ok(
          v.lines.some((h) => strip(h as unknown as Record<string, unknown>) === JSON.stringify(l) && h.workspace === tagged),
          `${w} 의 줄이 허브 전체에 없다(또는 워크스페이스 칸이 틀림): ${JSON.stringify(l)}`,
        );
        if (tagged !== null) want.push(JSON.stringify(l));
      }
    }
    const boots = v.lines.filter((l) => l.kind === 'hub_boot');
    assert.equal(boots.length, 1, '기동은 워크스페이스 수만큼이 아니라 한 번');
    assert.equal(hubSet.length, want.length + boots.length + v.lines.filter((l) => l.kind === 'migration').length, '남는 줄 · 겹친 줄이 없다');
    assert.deepEqual(v.workspaces, ['xa', 'xb']);
    const kinds = new Set(v.lines.map((l) => l.kind));
    for (const k of ['report', 'entry', 'entry_ack', 'context', 'hub_boot']) assert.ok(kinds.has(k as HistoryLine['kind']), `${k} 가 없다`);
  });

  test('워크스페이스 하나짜리 Flow 응답은 그대로 — 줄에 워크스페이스 칸이 없다', async () => {
    const r = await json<{ lines: Record<string, unknown>[] }>('/workspaces/xa/history?date=2026-10-01');
    assert.ok(r.lines.length > 0);
    assert.ok(r.lines.every((l) => !('workspace' in l)), 'Flow 응답이 바뀌었다(바이트가 달라진다)');
  });

  test('REST — 날짜 · 앞 날 / 다음 날 · 새것부터 · 틀린 날짜 400 · 본문 0', async () => {
    const r = await get('/admin/history?date=2026-10-01');
    assert.equal(r.statusCode, 200);
    assert.ok(!r.body.includes(MARK), '본문 · 리포트 데이터 · 컨텍스트 값이 실렸다');
    const v = r.json() as { scope: string; date: string; prevDate: string; nextDate: string; lines: { at: string }[]; counts: Record<string, number> };
    assert.deepEqual([v.scope, v.date, v.prevDate, v.nextDate], ['hub', '2026-10-01', '2026-09-30', '2026-10-02']);
    assert.deepEqual(v.lines.map((l) => l.at), [...v.lines.map((l) => l.at)].sort().reverse());
    assert.equal(v.counts.message, 4);
    assert.equal((await get('/admin/history?date=2026-02-30')).statusCode, 400);
    assert.equal((await get('/admin/history?date=x')).statusCode, 400);
  });

  test('⭐ messages 를 훑지 않는다 — 준비한 모든 messages 문장이 색인 · rowid(본문 뒤 칸 = 덮는 색인)', async () => {
    const seen: string[] = [];
    const original = sqlite.prepare;
    (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
      seen.push(source);
      return original.call(sqlite, source);
    } as unknown as typeof sqlite.prepare;
    try {
      assert.equal((await get('/admin/history?date=2026-10-01')).statusCode, 200);
    } finally {
      delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
    }
    const stmts = [...new Set(seen)].filter((s) => /\bfrom\s+"?messages"?\b/i.test(s));
    assert.ok(stmts.length >= 2, `messages 문장 ${stmts.length}개`);
    const probes = new Set<string>([SESSION_COUNT_SQL.probe, SESSION_COUNT_SQL.probeDown]);
    for (const s of stmts) {
      const plan = (sqlite.prepare(`EXPLAIN QUERY PLAN ${s}`).all(...Array((s.match(/\?/g) ?? []).length).fill(1)) as Array<{ detail: string }>).map((p) => p.detail);
      const p = plan.join(' | ');
      assert.ok(!plan.some((d) => /^SCAN messages\b/.test(d)), `훑는다: ${s} → ${p}`);
      if (probes.has(s)) continue;
      if (/\b(type|ref_msg_id|created_at|from_system|content)\b/.test(s)) assert.match(p, /USING COVERING INDEX idx_messages_ws_meta/, `${s} → ${p}`);
    }
    // 워크스페이스 밖 재료 SQL 은 Flow 와 같은 글(새 SQL = 워크스페이스 목록 하나)
    assert.ok(seen.includes(HISTORY_SQL.reports) && seen.includes(HISTORY_SQL.entries), 'Flow 히스토리와 같은 SQL 을 쓰지 않는다');
  });
});

// ── ④ 등급 · 갱신 · 값 새는 자리 ─────────────────────────────────────────────
describe('④ 등급 · 갱신 · 값', () => {
  const URLS = ['/admin/ops', '/admin/storage', '/admin/history'];

  test('⭐ 접근 표 = 로그인 세션 · 관리 등급 · 세션 없으면 401 · 있으면 200', async () => {
    for (const u of URLS) {
      const row = REST_ACCESS[`GET ${u}`];
      assert.ok(row, `${u} 접근 표 줄`);
      assert.deepEqual([row.grade, [...row.today]], ['admin', ['session']], u);
      assert.equal((await gated.inject({ method: 'GET', url: u, remoteAddress: '192.0.2.110' })).statusCode, 401, `${u} 세션 없이 열린다`);
      assert.equal((await gated.inject({ method: 'GET', url: u, remoteAddress: '192.0.2.110', headers: { cookie } })).statusCode, 200, u);
    }
  });

  test('⭐ 변경 토큰 없음 — 본문 해시 ETag(같으면 304) · 감시 밖 재료(기동 기록)가 바뀌면 같은 태그로도 200', async () => {
    const h = await get('/admin/history?date=2026-10-01');
    assert.equal((await get('/admin/history?date=2026-10-01', { 'if-none-match': String(h.headers.etag) })).statusCode, 304, '/admin/history');
    // /admin/storage 는 디스크 남은 바이트(statfs)를 싣는다 — 같은 볼륨에 다른 시험 프로세스가 쓰면 두 요청 사이에 값이 바뀌어
    // 태그가 달라진다(11-19 합친 check 에서 304 대신 200). 그래서 200 은 "본문이 정말 달랐다"일 때만 받는다: 디스크 칸이 다르고
    // 그 밖은 같아야 한다 — 본문이 같은데 304 를 안 주면(태그 고장) 그대로 빨갛다.
    const s1 = await get('/admin/storage');
    const s2 = await get('/admin/storage', { 'if-none-match': String(s1.headers.etag) });
    if (s2.statusCode !== 304) {
      assert.equal(s2.statusCode, 200, '/admin/storage');
      const [x, y] = [JSON.parse(s1.body), JSON.parse(s2.body)];
      assert.notDeepEqual(x.disk, y.disk, '/admin/storage — 본문이 같은데 304 가 아니다');
      assert.deepEqual({ ...x, disk: null, tone: null }, { ...y, disk: null, tone: null }, '/admin/storage — 디스크 밖 칸이 바뀌었다');
    }
    const tag = String((await get('/admin/history?date=2026-10-01')).headers.etag);
    run("INSERT INTO hub_boots (started_at, build_commit, build_dirty, boot_kind, build_version, prev_alive_at) VALUES (?, 'def5678', 0, 'bundle', '1.0.0', NULL)", D(18));
    assert.equal((await get('/admin/history?date=2026-10-01', { 'if-none-match': tag })).statusCode, 200);
  });

  test('⭐ 응답에 경로 · 값 · 토큰 꼴이 없다(이름 · 수 · 있음/없음만)', async () => {
    const bodies = (await Promise.all(URLS.map((u) => get(u)))).map((r) => r.body);
    const roots = [ROOT, TMP, path.dirname(process.env.DB_PATH!), KEYS, tmpdir()].flatMap((p) => [p, p.split(path.sep).join('/'), p.split(path.sep).join('\\\\')]);
    for (const b of bodies) {
      for (const r of roots) assert.ok(!b.includes(r), `경로가 실렸다: ${r}`);
      assert.ok(!/hub\.db|\.pem|\.key\b|node_modules\/|hubat_|hubdev_|__Host-/.test(b), `파일 이름 · 토큰 꼴: ${b.match(/hub\.db|\.pem|\.key\b|node_modules\/|hubat_|hubdev_|__Host-/)?.[0]}`);
    }
  });

  test('⭐ DB 쓰기 0 — 세 요청(+ 그림 셈)이 이 연결로 바꾼 행 0', async () => {
    const changes = () => (sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    resetImageScanForTest();
    const before = changes();
    for (const u of [...URLS, '/admin/storage?images=scan']) assert.equal((await get(u)).statusCode, 200, u);
    assert.equal(changes(), before);
  });
});

// ── source installs (12-09 · audit #3780 M5) ─────────────────────────────────
describe('① source install — README rules only', () => {
  /** a fake checkout: .git file pointing at a git dir whose HEAD is a commit (detached) or a branch · optional deploy bundle folder */
  function checkout(name: string, o: { detached: boolean; bundle: boolean }): string {
    const d = runDir(name, {});
    const g = path.join(TMP, `${name}-gitdir`);
    mkdirSync(g, { recursive: true });
    writeFileSync(path.join(d, '.git'), `gitdir: ${g}\n`);
    writeFileSync(path.join(g, 'HEAD'), o.detached ? `${'a'.repeat(40)}\n` : 'ref: refs/heads/main\n');
    if (o.bundle) mkdirSync(path.join(d, 'node_modules', '.cache', 'hub-bundle'), { recursive: true });
    return d;
  }

  test('⭐ which rules — run = detached HEAD + deploy bundle folder · a branch or a tag alone = source · package wins', () => {
    assert.equal(opsModeOf(checkout('m-run', { detached: true, bundle: true })), 'run');
    assert.equal(opsModeOf(checkout('m-tag', { detached: true, bundle: false })), 'source', 'a checked-out tag is not a run folder');
    assert.equal(opsModeOf(checkout('m-branch', { detached: false, bundle: true })), 'source');
    assert.equal(opsModeOf(runDir('m-zip', {})), 'source', 'no git at all (downloaded zip)');
    assert.equal(opsModeOf(checkout('m-pkg', { detached: true, bundle: true }), true), 'package');
  });

  test('⭐ source — no .env is fine · dirty and tsx are normal · no run-folder rows · lock check stays', () => {
    const dir = checkout('src-plain', { detached: false, bundle: false });
    const v = opsView({ health: health({ dirty: true, boot: 'tsx' }), runDir: dir, boots: () => [] });
    assert.equal(v.mode, 'source');
    assert.deepEqual([v.env.file, v.env.rows.length, v.env.tone], [false, 0, 'ok'], 'README: .env is optional');
    assert.equal(v.build.tone, 'ok', 'dirty · tsx are how a source checkout runs');
    assert.deepEqual(v.deps.map((d) => d.dir), ['.', 'hub-ui']);
    const run = opsView({ mode: 'run', health: health({ dirty: true, boot: 'tsx' }), runDir: dir, boots: () => [] });
    assert.deepEqual([run.env.tone, run.build.tone], ['bad', 'bad'], 'the same folder under run rules = red (why the branch exists)');
    assert.equal(opsView({ health: health({ commit: null }), runDir: dir, boots: () => [] }).build.tone, 'unknown', 'no commit = unknown, not red');
  });
});
