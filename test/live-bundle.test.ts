// src/boot/live-bundle.cjs — 실행 폴더 기동 단축(묶은 판 만들기 · 기동 때 고르기 · 10-22).
//   ① 고르기: 묶은 판 없음 · 개발 폴더(브랜치 HEAD) · 다른 커밋 도장 · 도장 없음/깨짐 → 모두 tsx · 던지지 않는다
//   ② 고르기: worktree(.git 파일 → gitdir)의 떨어진 HEAD 와 도장이 같을 때만 묶은 판
//   ③ 만들기: 실행 폴더(떨어진 HEAD)가 아니면 거절 · 만들다 실패하면 옛 도장이 남지 않는다(→ tsx)
//   ④ 진짜로 묶어 격리 포트로 띄운다 — 툴 수 = manifest · 옆 파일(.sh)을 읽는 /scripts/:file 이 된다(__dirname 보존) ·
//      표가 있는 시험 DB 사본에 심은 줄을 REST 로 읽고 기동 기록을 그 DB 에 쓴다(DB 길 · 준 DB_PATH)
import { TEST_DB_PATH } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { TOOL_MANIFEST } from '../src/tools/manifest';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lb = require('../src/boot/live-bundle.cjs') as {
  BUNDLE_DIR: string;
  pick(root: string): { file?: string; line: string };
  detachedHead(root: string): string | null;
  build(
    root: string,
    outDir: string,
    commit: string,
  ): Promise<{ commit: string; inputs: number; bytes: number }>;
  buildForLive(root: string): Promise<unknown>;
};

const REPO = resolve(__dirname, '..');
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
let work = '';

before(() => {
  work = mkdtempSync(join(tmpdir(), 'live-bundle-test-'));
});
after(() => {
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

/** 가짜 폴더 — head = '<40자>'(떨어진) 또는 'ref: refs/heads/dev' · worktree 면 .git 이 파일(gitdir: …). */
function fakeRoot(
  name: string,
  head: string,
  opts: { worktree?: boolean; bundle?: boolean; stamp?: string | null } = {},
) {
  const root = join(work, name);
  mkdirSync(root, { recursive: true });
  if (opts.worktree) {
    const gd = join(work, `${name}-gitdir`);
    mkdirSync(gd, { recursive: true });
    writeFileSync(join(gd, 'HEAD'), `${head}\n`);
    writeFileSync(join(root, '.git'), `gitdir: ${gd}\n`);
  } else {
    mkdirSync(join(root, '.git'), { recursive: true });
    writeFileSync(join(root, '.git', 'HEAD'), `${head}\n`);
  }
  const dir = join(root, lb.BUNDLE_DIR);
  if (opts.bundle !== false) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'hub.cjs'), '// fake');
  }
  if (opts.stamp !== undefined && opts.stamp !== null) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'stamp.json'), opts.stamp);
  }
  return root;
}

describe('고르기(pick) — 모르면 tsx', () => {
  test('① 묶은 판 없음 → tsx', () => {
    const r = lb.pick(fakeRoot('none', SHA_A, { worktree: true, bundle: false }));
    assert.equal(r.file, undefined);
    assert.match(r.line, /^\[Boot\] tsx — 묶은 판 없음/);
  });

  test('① 개발 폴더(브랜치 HEAD)는 묶은 판 · 맞는 도장이 있어도 tsx — 고친 src 가 그대로 돌아야 한다', () => {
    const root = fakeRoot('branch', 'ref: refs/heads/dev', {
      stamp: JSON.stringify({ commit: SHA_A }),
    });
    const r = lb.pick(root);
    assert.equal(r.file, undefined);
    assert.match(r.line, /떨어진 커밋이 아니다/);
    assert.equal(lb.detachedHead(root), null);
  });

  test('① 도장이 다른 커밋 → tsx(옛 판이 새 체크아웃에서 돌지 않는다)', () => {
    const r = lb.pick(
      fakeRoot('other', SHA_A, { worktree: true, stamp: JSON.stringify({ commit: SHA_B }) }),
    );
    assert.equal(r.file, undefined);
    assert.match(r.line, /다른 커밋\(bbbbbbb · HEAD aaaaaaa\)/);
  });

  test('① 도장이 없거나 깨졌으면 tsx — 던지지 않는다', () => {
    const none = lb.pick(fakeRoot('nostamp', SHA_A, { worktree: true }));
    assert.equal(none.file, undefined);
    assert.match(none.line, /도장이 없다/);
    const broken = lb.pick(fakeRoot('broken', SHA_A, { worktree: true, stamp: '{not json' }));
    assert.equal(broken.file, undefined);
    const nullish = lb.pick(fakeRoot('nullish', SHA_A, { worktree: true, stamp: 'null' }));
    assert.equal(nullish.file, undefined);
  });

  test('② worktree(.git 파일 → gitdir)의 떨어진 HEAD = 도장 커밋 → 묶은 판', () => {
    const root = fakeRoot('live', SHA_A, {
      worktree: true,
      stamp: JSON.stringify({ commit: SHA_A }),
    });
    assert.equal(lb.detachedHead(root), SHA_A);
    const r = lb.pick(root);
    assert.equal(r.file, join(root, lb.BUNDLE_DIR, 'hub.cjs'));
    assert.match(
      r.line,
      /^\[Boot\] 묶은 판 aaaaaaa — node_modules\/\.cache\/hub-bundle\/hub\.cjs$/,
    );
  });

  test('② 이 저장소의 실제 .git 도 읽는다 — 브랜치면 null · 떨어졌으면 git 과 같은 해시', () => {
    const viaGit =
      spawnSync('git', ['symbolic-ref', '-q', 'HEAD'], { cwd: REPO }).status === 0
        ? null
        : spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
    assert.equal(lb.detachedHead(REPO), viaGit);
  });
});

describe('만들기(build)', () => {
  test('③ 실행 폴더(떨어진 HEAD)가 아니면 만들지 않는다', async () => {
    await assert.rejects(
      lb.buildForLive(fakeRoot('b-branch', 'ref: refs/heads/dev', { bundle: false })),
      /떨어진 커밋이 아니다/,
    );
  });

  test('③ 만들다 실패하면 옛 도장이 남지 않는다 → 다음 기동은 tsx', async () => {
    // 묶을 입구가 깨진 가짜 폴더 — esbuild 는 이 저장소 것을 찾도록 저장소 node_modules 아래에 둔다
    const root = join(REPO, 'node_modules', '.cache', `lb-test-broken-${process.pid}`);
    try {
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'src', 'index.ts'), 'export const x = ;\n');
      const out = join(root, 'out');
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, 'stamp.json'), JSON.stringify({ commit: SHA_A }));
      await assert.rejects(lb.build(root, out, SHA_A));
      assert.equal(
        existsSync(join(out, 'stamp.json')),
        false,
        '실패했는데 옛 도장이 남았다 — 낡은 판이 뜰 수 있다',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('③ 도장 커밋은 40자 해시여야 한다', async () => {
    await assert.rejects(lb.build(REPO, join(work, 'x'), 'abc1234'), /40자/);
  });
});

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}
function killTree(p: ChildProcess) {
  if (!p.pid) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore' });
  else p.kill('SIGKILL');
}

describe('④ 진짜로 묶어 띄운다', () => {
  test('④ 이 저장소를 묶은 판이 격리 포트로 뜬다 — 툴 수 = manifest · .sh 를 읽는 /scripts/:file · 기동 로그', async () => {
    // 묶지 않은 네이티브 모듈(better-sqlite3)을 찾도록 저장소 node_modules 아래에 만든다(실제 자리와 같은 깊이)
    const out = join(REPO, 'node_modules', '.cache', `lb-test-${process.pid}`);
    const db = join(work, 'hub.db');
    const src = new Database(TEST_DB_PATH);
    src.prepare('VACUUM INTO ?').run(db);
    src.close();
    // DB 를 읽고 쓰는 길도 묶은 판으로 거친다(11-23 백로그 §08) — 사본(저장소 밖 임시 자리 · setup-testdb 가 drizzle/*.sql 로 만든 시험 DB)에
    // 표가 있는지 먼저 보고(없으면 허브는 뜨지만 DB 길이 안 돈다) 알아볼 줄을 심는다 → 뜬 허브가 그 줄을 REST 로 읽고 기동 기록을 그 DB 에 쓴다.
    const LB_WS = 'lb-test-ws';
    const LB_AT = '2026-11-23T00:00:00.000Z';
    const seed = new Database(db);
    const tables = new Set(
      (seed.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name),
    );
    for (const t of ['workspaces', 'projects', 'agents', 'messages', 'hub_boots'])
      assert.ok(tables.has(t), `시험 DB 사본에 ${t} 표가 없다 — 묶은 판이 DB 길 없이 뜬다`);
    seed.prepare("INSERT INTO workspaces (id, name) VALUES (?, 'live-bundle test')").run(LB_WS);
    seed.prepare("INSERT INTO projects (id, workspace_id, name) VALUES (?, ?, 'p')").run(`${LB_WS}-p`, LB_WS);
    seed
      .prepare("INSERT INTO agents (id, project_id, workspace_id, status) VALUES (?, ?, ?, 'offline')")
      .run(`${LB_WS}-p-a`, `${LB_WS}-p`, LB_WS);
    seed
      .prepare("INSERT INTO messages (from_agent_id, workspace_id, content, created_at) VALUES (?, ?, 'lb', ?)")
      .run(`${LB_WS}-p-a`, LB_WS, LB_AT);
    seed.close();
    let child: ChildProcess | undefined;
    try {
      const info = await lb.build(REPO, out, SHA_A);
      assert.ok(
        info.inputs > 500,
        `입력이 ${info.inputs}개뿐이다 — node_modules 까지 묶이지 않았다`,
      );
      assert.ok(existsSync(join(out, 'hub.cjs.map')), '소스맵이 없다');
      const stamp = JSON.parse(readFileSync(join(out, 'stamp.json'), 'utf8'));
      assert.equal(stamp.commit, SHA_A);
      const bundled = readFileSync(join(out, 'hub.cjs'), 'utf8');
      assert.match(
        bundled,
        /require\("better-sqlite3"\)/,
        'better-sqlite3 를 밖에서 싣지 않는다(네이티브는 묶으면 .node 를 못 찾는다)',
      );
      // C4b(2026-10-26) — 0xFF 넘는 글자가 하나라도 있으면 V8 이 묶은 판 소스 전체를 두 바이트로 쥔다(4.5MB 판 → heap 8.5MB).
      // 돌연변이로 확인: minifyWhitespace 를 빼면(주석의 한글이 남는다) · near-miss.ts 의 따옴표 정규식을 글자 그대로 두면 빨강.
      let wideAt = -1;
      for (let i = 0; i < bundled.length; i++) {
        if (bundled.charCodeAt(i) > 0xff) {
          wideAt = i;
          break;
        }
      }
      assert.equal(
        wideAt,
        -1,
        `묶은 판에 0xFF 넘는 글자가 있다(첫째 위치 ${wideAt}: ${JSON.stringify(bundled.slice(Math.max(0, wideAt - 40), wideAt + 40))}) — 코드엔 백슬래시-u 로 적을 것`,
      );
      // C4a(2026-10-26) — sharp 는 기동 때 싣지 않는다: 정적 require 가 없고 동적 import 만 있다(첫 업로드 때 · images.ts loadSharp).
      assert.ok(!bundled.includes('require("sharp")'), 'sharp 를 기동 때 싣는다(정적 require) — images.ts 에서 값 import 를 되살렸다');
      assert.ok(bundled.includes('import("sharp")'), 'sharp 의 동적 import 가 묶은 판에 없다');

      const MCP = await freePort();
      const API = await freePort();
      const env: Record<string, string> = {
        ...(process.env as Record<string, string>),
        DB_PATH: db,
        PORT_MCP: String(MCP),
        PORT_API: String(API),
        HUB_TLS: 'off',
        HUB_FILES_DIR: join(work, 'files'),
        FEATURE_GUIDE_CLONES_DIR: join(work, 'repos'),
        FEATURE_GUIDE_REPOS: '{}',
      };
      delete env.HUB_TOKEN;
      child = spawn(process.execPath, ['--enable-source-maps', join(out, 'hub.cjs')], {
        cwd: REPO,
        env,
        windowsHide: true,
      });
      let log = '';
      child.stdout?.setEncoding('utf8').on('data', (c: string) => (log += c));
      child.stderr?.setEncoding('utf8').on('data', (c: string) => (log += c));
      let health: { tools?: number; boot?: string } | undefined;
      const t0 = Date.now();
      while (Date.now() - t0 < 30_000 && !health) {
        try {
          const r = await fetch(`http://127.0.0.1:${API}/health`);
          if (r.ok) health = (await r.json()) as { tools?: number; boot?: string };
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      assert.ok(health, `묶은 판이 30초 안에 안 떴다:\n${log.slice(-2000)}`);
      assert.equal(health.tools, TOOL_MANIFEST.length, '묶은 판의 툴 수가 manifest 와 다르다');
      assert.equal(health.boot, 'bundle', '/health 가 묶은 판으로 떴다고 말하지 않는다');
      // DB 읽기 — 심은 줄을 준 DB_PATH 에서 읽는다(drizzle select · 색인 끝에서 마지막 메시지 찾기 · 변경 토큰)
      const sum = await fetch(`http://127.0.0.1:${API}/workspaces/summary`);
      assert.equal(sum.status, 200, `DB 를 읽는 REST 가 묶은 판에서 실패했다:\n${log.slice(-2000)}`);
      const ws = ((await sum.json()) as Array<{ id: string; agentCount: number; lastMessageAt: string | null }>).find(
        (w) => w.id === LB_WS,
      );
      assert.deepEqual(
        ws && { agentCount: ws.agentCount, lastMessageAt: ws.lastMessageAt },
        { agentCount: 1, lastMessageAt: LB_AT },
        '심은 워크스페이스 · 에이전트 · 메시지를 못 읽었다 — 준 DB_PATH 가 아닌 DB 를 열었거나 묶은 판의 질의가 깨졌다',
      );
      // DB 쓰기 — 기동 기록(src/mcp/hub-boots.ts)이 그 DB 에 묶은 판으로 한 줄
      let boots: Array<{ boot_kind: string }> = [];
      for (const t1 = Date.now(); Date.now() - t1 < 5_000 && boots.length === 0; ) {
        const ro = new Database(db, { readonly: true });
        boots = ro.prepare('SELECT boot_kind FROM hub_boots').all() as Array<{ boot_kind: string }>;
        ro.close();
        if (boots.length === 0) await new Promise((r) => setTimeout(r, 100));
      }
      assert.deepEqual(boots, [{ boot_kind: 'bundle' }], `기동 기록이 준 DB 에 없다:\n${log.slice(-2000)}`);
      const sh = await fetch(`http://127.0.0.1:${API}/scripts/wait-inbox.sh`);
      assert.equal(
        sh.status,
        200,
        '옆 파일(.sh)을 못 읽었다 — 묶으면서 __dirname 이 묶은 판 자리로 바뀌었다',
      );
      assert.match(await sh.text(), /^#!/);
      // 다국어 2단계(리포트 #2374) — 묶을 때 템플릿을 낮춰도(live-bundle.cjs supported) tr`…` 이 그대로 돈다: 머리 없음 = 허브 언어(ko) 원문 · en = 영어 표
      const states = async (lang?: string) => {
        const r = await fetch(`http://127.0.0.1:${API}/reports/status-states`, lang ? { headers: { 'accept-language': lang } } : {});
        assert.equal(r.status, 200);
        return (await r.json()) as { states: { state: string; label: string }[] };
      };
      assert.equal((await states()).states.find((s) => s.state === 'draft')?.label, '초안', '묶은 판의 tr 한국어 길');
      assert.equal((await states('en')).states.find((s) => s.state === 'draft')?.label, 'Draft', '묶은 판의 tr 영어 표 길');
      assert.doesNotMatch(log, /Error|error:/, `기동 로그에 오류:\n${log}`);
      // 기동 구간 계측(src/util/boot-timing.ts) — listening 줄 앞부분은 그대로(재접속 시험대가 포함 여부로 찾는다)
      for (const [what, port] of [
        ['MCP server', MCP],
        ['Fastify server', API],
      ] as const) {
        const m = new RegExp(
          `${what} listening on port ${port} · node 뜬 뒤 (\\d+\\.\\d\\d)s`,
        ).exec(log);
        assert.ok(m, `${what} listening 줄에 node 뜬 뒤가 없다:\n${log}`);
        const s = Number(m[1]);
        assert.ok(
          s > 0 && s < 60,
          `${what} listening 이 node 뜬 뒤 ${s}s — 초 단위가 아니다(30초 안에 떴다)`,
        );
      }
    } finally {
      if (child) killTree(child);
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('⑤ start-server.js 배선', () => {
  // 가짜 실행 폴더 — 진짜 start-server.js · live-bundle.cjs 를 복사하고, 묶은 판 · TS 입구는 찍기만 하는 가짜.
  // tsx 를 찾도록 저장소 node_modules 아래에 둔다.
  function fakeLive(stampCommit: string) {
    const root = join(REPO, 'node_modules', '.cache', `lb-start-${process.pid}-${stampCommit[0]}`);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'src', 'boot'), { recursive: true });
    writeFileSync(join(root, 'start-server.js'), readFileSync(join(REPO, 'start-server.js')));
    writeFileSync(
      join(root, 'src', 'boot', 'live-bundle.cjs'),
      readFileSync(join(REPO, 'src', 'boot', 'live-bundle.cjs')),
    );
    writeFileSync(
      join(root, 'src', 'index.ts'),
      "const n: number = 1;\nconsole.log('TSX RAN ' + n);\n",
    );
    const gd = join(root, 'gitdir');
    mkdirSync(gd);
    writeFileSync(join(gd, 'HEAD'), `${SHA_A}\n`);
    writeFileSync(join(root, '.git'), `gitdir: ${gd}\n`);
    const dir = join(root, lb.BUNDLE_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'hub.cjs'),
      "console.log('BUNDLE RAN maps=' + process.sourceMapsEnabled);\n",
    );
    writeFileSync(join(dir, 'stamp.json'), JSON.stringify({ commit: stampCommit }));
    return root;
  }
  const run = (root: string) =>
    spawnSync(process.execPath, ['start-server.js'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 60_000,
    });
  /** 기동 구간 계측 줄(10-22) — 첫 줄 끝 "node 시작 <ISO> · 여기까지 N.NNs" · 실은 뒤 "[Boot] 적재 끝 · node 뜬 뒤 N.NNs". */
  function assertTiming(stdout: string, ranMark: RegExp, spawnedAt: number) {
    const m = /^\[Boot\] .* · node 시작 (\S+Z) · 여기까지 (\d+\.\d\d)s$/m.exec(stdout);
    assert.ok(m, `첫 줄에 node 시작 · 여기까지가 없다:\n${stdout}`);
    const started = Date.parse(m[1]);
    assert.ok(
      started >= spawnedAt - 1000 && started <= Date.now(),
      `node 시작 ${m[1]} 이 띄운 시각(${new Date(spawnedAt).toISOString()})과 맞지 않는다`,
    );
    assert.ok(Number(m[2]) < 30, `여기까지 ${m[2]}s — 초 단위가 아니다`);
    const lines = stdout.split(/\r?\n/);
    const ran = lines.findIndex((l) => ranMark.test(l));
    const done = lines.findIndex((l) => /^\[Boot\] 적재 끝 · node 뜬 뒤 \d+\.\d\ds$/.test(l));
    assert.ok(ran >= 0 && done > ran, `적재 끝 줄이 실은 뒤에 없다:\n${stdout}`);
    const loaded = Number(/^\[Boot\] 적재 끝 · node 뜬 뒤 (\d+\.\d\d)s$/m.exec(stdout)?.[1]);
    assert.ok(
      loaded >= Number(m[2]) && loaded < 30,
      `적재 끝 ${loaded}s 가 첫 줄(${m[2]}s)보다 앞이거나 초 단위가 아니다`,
    );
  }

  test('⑤ 도장이 맞으면 묶은 판을 싣는다(소스맵 켬) · 고른 길을 한 줄 남긴다', () => {
    const root = fakeLive(SHA_A);
    try {
      const t = Date.now();
      const r = run(root);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^\[Boot\] 묶은 판 aaaaaaa/m);
      assert.match(r.stdout, /BUNDLE RAN maps=true/);
      assert.doesNotMatch(r.stdout, /TSX RAN/);
      assertTiming(r.stdout, /BUNDLE RAN/, t);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // warm-boot.sh = 이 Windows 허브 PC 의 라이브 배포 길(netstat -ano · taskkill) → Windows 만(CI ubuntu 12-07)
  test('⑥ 예행 기동(scripts/warm-boot.sh)이 실행 폴더 모양에서 묶은 판으로 띄워 확인한다 — 배포가 기대는 길', { skip: process.platform !== 'win32' && 'Windows 만 — 이 PC 의 라이브 배포 길' }, async () => {
    // 가짜 실행 폴더 = 진짜 start-server.js · live-bundle.cjs + 떨어진 HEAD + 이 저장소를 묶은 진짜 판(같은 도장).
    // /health 의 commit 은 묶은 판이 원래 자리(이 저장소)에서 git 으로 읽는다 → 이 저장소 HEAD.
    const root = fakeLive(SHA_A);
    const db = join(work, 'warm.db');
    const s = new Database(TEST_DB_PATH);
    s.prepare('VACUUM INTO ?').run(db);
    s.close();
    try {
      await lb.build(REPO, join(root, lb.BUNDLE_DIR), SHA_A);
      const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: REPO,
        encoding: 'utf8',
      }).stdout.trim();
      const bash =
        process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
          ? 'C:/Program Files/Git/bin/bash.exe'
          : 'bash';
      const posix = (p: string) => p.replace(/\\/g, '/');
      const r = spawnSync(
        bash,
        [posix(join(REPO, 'scripts', 'warm-boot.sh')), posix(root), head, posix(db)],
        {
          encoding: 'utf8',
          timeout: 180_000,
          env: {
            ...process.env,
            WARM_PORT_MCP: String(await freePort()),
            WARM_PORT_API: String(await freePort()),
            WARM_TIMEOUT_S: '120',
          },
        },
      );
      const out = `${r.stdout}${r.stderr}`;
      assert.equal(r.status, 0, out);
      assert.match(out, /^예행 기동 길: bundle$/m, out);
      assert.match(
        out.trim().split(/\r?\n/).pop() ?? '',
        new RegExp(`^예행 기동: \\d+ms · ${head}$`),
        out,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('⑤ 도장이 다르면 tsx 로 TS 입구를 싣는다(예전 길)', () => {
    const root = fakeLive(SHA_B);
    try {
      const t = Date.now();
      const r = run(root);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^\[Boot\] tsx — 묶은 판이 다른 커밋/m);
      assert.match(r.stdout, /TSX RAN 1/);
      assert.doesNotMatch(r.stdout, /BUNDLE RAN/);
      assertTiming(r.stdout, /TSX RAN/, t);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
