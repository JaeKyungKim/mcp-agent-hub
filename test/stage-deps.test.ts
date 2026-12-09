// scripts/stage-deps.sh — 의존성(package-lock)이 바뀐 배포의 옆 폴더 준비 · 바꿔 끼우기 · 치우기 (2026-10-28)
//   ① prepare: 그 커밋의 worktree(옆 폴더)에서 부분마다 npm ci · 실행 폴더 무변경 · 남은 옆 폴더면 멈춘다 · 실패하면 옆 폴더를 걷는다
//   ② swap: 실행 폴더 node_modules → 옛 것 둘 곳 · 옆 폴더 것 → 그 자리 · 모자라면 아무것도 안 바꾼다
//      · Windows: 네이티브 모듈을 올린 프로세스가 떠 있어도 **이름 바꾸기는 된다**(지우기만 막힌다 — 10-28 npm ci EPERM 의 정체)
//   ③ drop: worktree 와 옛 것을 치운다 · 없으면 그냥 0 · (Git Bash 의 rm 은 올린 모듈이 남은 옛 것도 치운다 — node 의 지우기 = npm 은 못 한다)
// npm 은 가짜(STAGE_DEPS_NPM) — 이 시험은 npm 이 아니라 스크립트의 순서 · 실패 갈래를 본다. 왜 있나는 스크립트 머리에.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'scripts', 'stage-deps.sh');
const fwd = (p: string) => p.replace(/\\/g, '/');

let T = '';
let repo = '';
let commit = '';
let fakeNpm = '';

const run = (args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, STAGE_DEPS_NPM: `node ${fwd(fakeNpm)}`, ...env },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const git = (...a: string[]) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
const worktrees = () => git('worktree', 'list', '--porcelain').stdout;
const write = (p: string, s: string) => {
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, s);
};

before(() => {
  T = mkdtempSync(join(tmpdir(), 'stage-deps-'));
  repo = join(T, 'repo');
  mkdirSync(repo);
  write(join(repo, 'package.json'), '{"name":"r","version":"1.0.0"}\n');
  write(join(repo, 'package-lock.json'), '{"lockfileVersion":3}\n');
  write(join(repo, 'hub-ui', 'package.json'), '{"name":"u","version":"1.0.0"}\n');
  write(join(repo, 'hub-ui', 'package-lock.json'), '{"lockfileVersion":3}\n');
  write(join(repo, '.gitignore'), 'node_modules/\n');
  for (const a of [
    ['init', '-q'],
    ['add', '-A'],
    ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'init'],
  ])
    assert.equal(git(...a).status, 0, a.join(' '));
  commit = git('rev-parse', 'HEAD').stdout.trim();
  // 가짜 npm — `ci` 만 · 그 자리에 node_modules/MARK(어느 부분인지) · FAKE_NPM_FAIL 이 그 부분이면 실패
  fakeNpm = join(T, 'fake-npm.cjs');
  writeFileSync(
    fakeNpm,
    [
      "const fs = require('fs');",
      "if (process.argv[2] !== 'ci') process.exit(2);",
      "const part = require('path').basename(process.cwd());",
      'if (process.env.FAKE_NPM_FAIL && part === process.env.FAKE_NPM_FAIL) process.exit(1);',
      "fs.mkdirSync('node_modules', { recursive: true });",
      "fs.writeFileSync('node_modules/MARK', 'new ' + part);",
    ].join('\n'),
  );
});
after(() => {
  spawnSync('git', ['-C', repo, 'worktree', 'prune']);
  rmSync(T, { recursive: true, force: true });
});

describe('① prepare — 옆 폴더에서 npm ci', () => {
  test('그 커밋의 worktree 에 부분마다 npm ci · HEAD 는 떨어진 그 커밋', () => {
    const stage = join(T, 'stage1');
    const r = run(['prepare', fwd(repo), commit, fwd(stage), '.', 'hub-ui']);
    assert.equal(r.status, 0, r.out);
    assert.equal(readFileSync(join(stage, 'node_modules', 'MARK'), 'utf8'), 'new stage1');
    assert.equal(readFileSync(join(stage, 'hub-ui', 'node_modules', 'MARK'), 'utf8'), 'new hub-ui');
    assert.ok(
      worktrees().includes(fwd(stage)) || worktrees().includes(stage),
      '옆 폴더가 worktree 가 아니다',
    );
    assert.equal(
      spawnSync('git', ['-C', stage, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
      commit,
    );
    assert.equal(run(['drop', fwd(repo), fwd(stage), fwd(join(T, 'old1'))]).status, 0);
  });

  test('앞 배포가 남긴 옆 폴더가 있으면 1 · 아무것도 안 바꾼다', () => {
    const stage = join(T, 'stage2');
    mkdirSync(stage);
    writeFileSync(join(stage, 'KEEP'), 'x');
    const r = run(['prepare', fwd(repo), commit, fwd(stage), '.']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /이미 있다/);
    assert.ok(existsSync(join(stage, 'KEEP')), '남은 옆 폴더를 건드렸다');
    rmSync(stage, { recursive: true, force: true });
  });

  test('npm ci 가 실패하면 1 · 옆 폴더 worktree 를 걷는다(다음 배포가 남은 것에 막히지 않는다)', () => {
    const stage = join(T, 'stage3');
    const r = run(['prepare', fwd(repo), commit, fwd(stage), '.', 'hub-ui'], {
      FAKE_NPM_FAIL: 'hub-ui',
    });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /npm ci 실패: hub-ui/);
    assert.ok(!existsSync(stage), '실패한 옆 폴더가 남았다');
    assert.ok(!worktrees().includes('stage3'), 'worktree 기록이 남았다');
  });
});

describe('② swap — 멈춘 동안 바꿔 끼우기', () => {
  const setupLive = (name: string) => {
    const live = join(T, name);
    write(join(live, 'node_modules', 'OLD'), 'old root');
    write(join(live, 'hub-ui', 'node_modules', 'OLD'), 'old ui');
    return live;
  };

  test('옛 것은 둘 곳으로 · 옆 폴더 것은 그 자리로 · 부분마다', () => {
    const live = setupLive('live1');
    const stage = join(T, 'stage4');
    const trash = join(T, 'trash4');
    assert.equal(run(['prepare', fwd(repo), commit, fwd(stage), '.', 'hub-ui']).status, 0);
    for (const p of ['.', 'hub-ui']) {
      const r = run(['swap', fwd(live), fwd(stage), fwd(trash), p]);
      assert.equal(r.status, 0, r.out);
    }
    assert.equal(readFileSync(join(live, 'node_modules', 'MARK'), 'utf8'), 'new stage4');
    assert.equal(readFileSync(join(live, 'hub-ui', 'node_modules', 'MARK'), 'utf8'), 'new hub-ui');
    assert.equal(readFileSync(join(trash, 'root-node_modules', 'OLD'), 'utf8'), 'old root');
    assert.equal(readFileSync(join(trash, 'hub-ui-node_modules', 'OLD'), 'utf8'), 'old ui');
    assert.ok(!existsSync(join(stage, 'node_modules')), '옆 폴더에 남았다(옮기지 않고 복사했다)');
    assert.equal(run(['drop', fwd(repo), fwd(stage), fwd(trash)]).status, 0);
  });

  test('옆 폴더에 그 부분이 없거나 둘 곳이 이미 차 있으면 1 · 실행 폴더 그대로', () => {
    const live = setupLive('live2');
    const stage = join(T, 'stage5');
    const trash = join(T, 'trash5');
    let r = run(['swap', fwd(live), fwd(stage), fwd(trash), '.']);
    assert.equal(r.status, 1, r.out);
    assert.equal(run(['prepare', fwd(repo), commit, fwd(stage), '.']).status, 0);
    write(join(trash, 'root-node_modules', 'STALE'), 'x');
    r = run(['swap', fwd(live), fwd(stage), fwd(trash), '.']);
    assert.equal(r.status, 1, r.out);
    assert.equal(
      readFileSync(join(live, 'node_modules', 'OLD'), 'utf8'),
      'old root',
      '실행 폴더가 바뀌었다',
    );
    assert.ok(existsSync(join(stage, 'node_modules', 'MARK')), '옆 폴더 것이 사라졌다');
    assert.equal(run(['drop', fwd(repo), fwd(stage), fwd(trash)]).status, 0);
  });

  test(
    '⭐ Windows — 네이티브 모듈을 올린 프로세스가 떠 있어도 이름 바꾸기는 된다 · node 의 지우기(npm)만 막힌다 · drop(Git Bash rm)은 치운다',
    { skip: process.platform !== 'win32' },
    async () => {
      // 10-28 실측의 재현: npm ci 의 EPERM 은 "지우기"였다 — 같은 파일이 든 폴더의 이름 바꾸기는 된다.
      // 진짜 샘플 = 이 저장소에 설치된 better-sqlite3 prebuild(이 OS 판)의 복사본(만든 바이트가 아니다).
      const live = setupLive('live3');
      const held = join(live, 'node_modules', 'held', 'held.node');
      mkdirSync(join(held, '..'), { recursive: true });
      copyFileSync(
        join(REPO, 'node_modules', 'better-sqlite3', 'prebuilds', `${process.platform}-${process.arch}.node`),
        held,
      );
      const child: ChildProcess = spawn(
        process.execPath,
        [
          '-e',
          `require(${JSON.stringify(held)}); console.log('loaded'); setInterval(() => {}, 1000)`,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      try {
        await new Promise<void>((ok, bad) => {
          const t = setTimeout(() => bad(new Error('모듈을 못 올렸다')), 10_000);
          child.stdout!.on('data', (d) => {
            if (String(d).includes('loaded')) {
              clearTimeout(t);
              ok();
            }
          });
          child.on('exit', (c) => bad(new Error(`자식이 끝났다 ${c}`)));
        });
        assert.throws(
          () => rmSync(held),
          /EPERM|EBUSY|EACCES/,
          '올린 모듈을 지울 수 있다 — 10-28 의 전제가 틀렸다',
        );
        const stage = join(T, 'stage6');
        const trash = join(T, 'trash6');
        assert.equal(run(['prepare', fwd(repo), commit, fwd(stage), '.']).status, 0);
        const r = run(['swap', fwd(live), fwd(stage), fwd(trash), '.']);
        assert.equal(r.status, 0, r.out);
        assert.ok(
          existsSync(join(trash, 'root-node_modules', 'held', 'held.node')),
          '옛 것이 둘 곳에 없다',
        );
        assert.equal(readFileSync(join(live, 'node_modules', 'MARK'), 'utf8'), 'new stage6');
        // 10-28 실측: Git Bash(msys)의 rm 은 쓰는 중인 파일을 옆으로 치우고 지운다고 답한다(node 의 rmSync 는 위에서 EPERM) —
        // 그래서 옛 것은 프로세스가 떠 있어도 치워진다. 배포는 그래도 멈춘 뒤에 치운다(옛 프로세스가 늦게 부르는 모듈이 사라지지 않게).
        const d = run(['drop', fwd(repo), fwd(stage), fwd(trash)]);
        assert.equal(d.status, 0, d.out);
        assert.ok(!existsSync(trash) && !existsSync(stage), '옆 폴더 · 옛 것이 남았다');
        assert.equal(child.exitCode, null, '모듈을 올린 프로세스가 죽었다');
      } finally {
        if (child.exitCode === null) child.kill();
      }
    },
  );
});

describe('③ drop', () => {
  test('worktree 와 옛 것을 치운다 · 없으면 그냥 0', () => {
    const stage = join(T, 'stage7');
    const trash = join(T, 'trash7');
    assert.equal(run(['prepare', fwd(repo), commit, fwd(stage), '.']).status, 0);
    write(join(trash, 'root-node_modules', 'OLD'), 'x');
    const r = run(['drop', fwd(repo), fwd(stage), fwd(trash)]);
    assert.equal(r.status, 0, r.out);
    assert.ok(!existsSync(stage) && !existsSync(trash));
    assert.ok(!worktrees().includes('stage7'), 'worktree 기록이 남았다');
    assert.equal(
      run(['drop', fwd(repo), fwd(stage), fwd(trash)]).status,
      0,
      '두 번째도 0 이어야 한다',
    );
  });

  test('사용법이 틀리면 1', () => {
    assert.equal(run([]).status, 1);
    assert.equal(run(['swap', 'a', 'b']).status, 1);
    assert.equal(run(['prepare', fwd(repo), commit, fwd(join(T, 'stage8'))]).status, 1);
  });
});
