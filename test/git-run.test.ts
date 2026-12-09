// 비동기 로컬 git 실행기(src/git/run.ts · 2026-10-20 B8) — 계약:
//   ① 동기 git 과 같은 답 — 던지지 않고 { code, out, err } · 저장소가 아니면 0 이 아닌 code
//   ② 시간 제한 그대로 — 넘으면 code 124 + 로그 한 줄(명령 이름만 · 경로 없음) · 비동기 모양(killed)도 시간 초과로 읽는다
//   ③ 프로세스 전체 동시 상한 GIT_CONCURRENCY(4) — 12 개를 한꺼번에 불러도 4 개까지만 돈다 · 끝나면 0
//   ④ **도는 동안 이벤트 루프를 막지 않는다** — 같은 프로세스의 짧은 타이머가 계속 돈다(동기로 되돌리면 빨강)
//   ⑤ 실패 code 는 git 의 종료 코드 그대로(128 — freshness 가 merge-base 의 1 과 그 밖을 가른다) ⑥ 출력이 기본 1MB 를 넘어도 잘리지 않는다
//   ⑦ 시간 제한 env 가 0 · 음수 · 글이면 기본 ⑧ git 을 띄우지 못하면 code 1(0 = 성공으로 둔갑하지 않는다)
//   (⑤ ~ ⑧ · ② 의 동기 모양 · 파일 시간 상한 = 리포트 #2211 판별력 · 11-14 묶음 M — 돌연변이 audit3-m-git 이 옛 시험으로는 놓쳤다)
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GIT_CONCURRENCY, GIT_LOCAL_TIMEOUT_DEFAULT_MS, gitLocalTimeoutMs, gitRunStats, noteGitTimeout, resetGitRunStatsForTest, runGit } from '../src/git/run';

let repo: string;
let notRepo: string;
before(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'git-run-'));
  execFileSync('git', ['init', '-q', repo], { timeout: 10_000 });
  notRepo = mkdtempSync(path.join(tmpdir(), 'git-run-no-'));
});
after(() => {
  delete process.env.GIT_LOCAL_TIMEOUT_MS;
  rmSync(repo, { recursive: true, force: true });
  rmSync(notRepo, { recursive: true, force: true });
});

/** 시간 초과를 꼭 내는 git — Windows 는 1ms 상한이면 진짜 git 도 늘 넘는다(프로세스 기동만 수십 ms). 그 밖(Linux)은 git 이 1ms 안에
 *  끝날 수 있어(CI ubuntu 12-07) PATH 맨 앞에 잠만 자는 가짜 git 을 둔다 — exec sleep 이라 죽이면 바로 끝난다. */
async function withSlowGit<T>(fn: () => Promise<T>): Promise<T> {
  if (process.platform === 'win32') return fn();
  const d = mkdtempSync(path.join(tmpdir(), 'slow-git-'));
  writeFileSync(path.join(d, 'git'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
  const old = process.env.PATH;
  process.env.PATH = `${d}${path.delimiter}${old ?? ''}`;
  try {
    return await fn();
  } finally {
    if (old === undefined) delete process.env.PATH;
    else process.env.PATH = old;
    rmSync(d, { recursive: true, force: true });
  }
}

async function captureLogs<T>(fn: () => Promise<T> | T): Promise<{ value: T; logs: string[] }> {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (m: string) => logs.push(String(m));
  try {
    return { value: await fn(), logs };
  } finally {
    console.log = orig;
  }
}

// 파일 전체 시간 상한 — 자리 셈이 새면(풀 때 안 줄면) 다음 호출이 영영 기다린다 · 빨리 빨갛게(평소 1 ~ 3초)
describe('비동기 로컬 git(run.ts)', { timeout: 45_000 }, () => {
  test('① 동기 git 과 같은 답 — 던지지 않는다', async () => {
    const ok = await runGit(['-C', repo, 'rev-parse', '--git-dir']);
    assert.equal(ok.code, 0);
    assert.equal(ok.out, '.git');
    const no = await runGit(['-C', notRepo, 'rev-parse', '--git-dir']);
    assert.notEqual(no.code, 0, '저장소가 아니면 0 이 아닌 code');
    assert.equal(no.out, '');
    assert.match(no.err, /not a git repository/i, 'stderr 는 err 로');
  });

  test('② 시간 제한 — code 124 + 로그 한 줄(명령 이름만 · 경로 없음)', async () => {
    process.env.GIT_LOCAL_TIMEOUT_MS = '1';
    try {
      const { value, logs } = await withSlowGit(() => captureLogs(() => runGit(['-C', repo, 'rev-parse', '--git-dir'])));
      assert.equal(value.code, 124);
      assert.equal(logs.length, 1);
      assert.match(logs[0], /^\[Git\] local command timed out after 1ms: git rev-parse/);
      assert.ok(!logs[0].includes(repo), '로그에 경로를 싣지 않는다');
    } finally {
      delete process.env.GIT_LOCAL_TIMEOUT_MS;
    }
    // 비동기 execFile 의 시간 초과 모양(killed) · 동기 모양(ETIMEDOUT) 둘 다 · 그 밖의 실패는 아니다
    const k = await captureLogs(() => noteGitTimeout({ killed: true, code: null }, ['-C', 'D:/secret/path', 'ls-tree'], 5));
    assert.equal(k.value, true);
    assert.match(k.logs[0], /git ls-tree/);
    assert.ok(!k.logs[0].includes('secret'));
    const n = await captureLogs(() => noteGitTimeout({ code: 128, killed: false }, ['rev-parse'], 5));
    assert.equal(n.value, false);
    assert.deepEqual(n.logs, []);
    const sync = await captureLogs(() => noteGitTimeout({ code: 'ETIMEDOUT' }, ['-C', 'D:/secret/path', 'diff'], 5));
    assert.equal(sync.value, true, '동기 모양(ETIMEDOUT)도 시간 초과');
    assert.match(sync.logs[0], /git diff/);
  });

  test(`③ 동시 상한 ${GIT_CONCURRENCY} — 12 개를 한꺼번에 불러도 상한까지만 돈다`, async () => {
    resetGitRunStatsForTest();
    const rs = await Promise.all(Array.from({ length: 12 }, () => runGit(['-C', repo, 'rev-parse', '--git-dir'])));
    assert.ok(rs.every((r) => r.code === 0), '모두 끝났다');
    const s = gitRunStats();
    assert.equal(s.maxActive, GIT_CONCURRENCY, `동시 최대 ${s.maxActive}`);
    assert.equal(s.active, 0);
    assert.equal(s.waiting, 0);
  });

  test('④ 도는 동안 이벤트 루프를 막지 않는다(짧은 타이머의 최장 간격 < 전체의 절반)', async () => {
    let last = performance.now();
    let maxGap = 0;
    const tick = setInterval(() => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
    }, 5);
    const t0 = performance.now();
    await Promise.all(Array.from({ length: 16 }, () => runGit(['-C', repo, 'rev-parse', '--git-dir'])));
    const end = performance.now();
    const total = end - t0;
    clearInterval(tick);
    // 마지막 간격도 센다 — 내내 막혔으면 타이머가 한 번도 못 돌아 위 기록이 비어 있다(처음 돌연변이가 이걸로 빠져나갔다)
    maxGap = Math.max(maxGap, end - last);
    // 동기 git 이면 16 번이 끝날 때까지 타이머가 한 번도 못 돌아 maxGap ≈ total 이다
    assert.ok(maxGap < total / 2, `최장 간격 ${maxGap.toFixed(0)}ms · 전체 ${total.toFixed(0)}ms`);
  });

  test('⑤ 실패 code = git 의 종료 코드 그대로(저장소가 아니면 128 — 0 이 아닌 아무 값이 아니다)', async () => {
    const no = await runGit(['-C', notRepo, 'rev-parse', '--git-dir']);
    assert.equal(no.code, 128);
  });

  test('⑥ 출력이 기본 1MB 를 넘어도 잘리지 않는다(트리 전체 ls-tree · 넓은 diff)', async () => {
    const big = path.join(notRepo, 'big.txt');
    const size = 2 * 1024 * 1024;
    writeFileSync(big, 'x'.repeat(size));
    const sha = execFileSync('git', ['-C', repo, 'hash-object', '-w', big], { encoding: 'utf8', timeout: 10_000 }).trim();
    const r = await runGit(['-C', repo, 'cat-file', '-p', sha]);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.length, size);
  });

  test('⑦ 시간 제한 env 가 0 · 음수 · 글 · 빈 값이면 기본(0 은 "제한 없음"이 아니다) · 양수면 그 값', () => {
    try {
      for (const v of ['0', '-5', 'abc', '']) {
        process.env.GIT_LOCAL_TIMEOUT_MS = v;
        assert.equal(gitLocalTimeoutMs(), GIT_LOCAL_TIMEOUT_DEFAULT_MS, JSON.stringify(v));
      }
      process.env.GIT_LOCAL_TIMEOUT_MS = '250';
      assert.equal(gitLocalTimeoutMs(), 250);
    } finally {
      delete process.env.GIT_LOCAL_TIMEOUT_MS;
    }
  });

  test('⑧ git 을 띄우지 못하면 code 1 · 던지지 않는다(0 = 성공으로 둔갑하지 않는다)', async () => {
    const saved = process.env.PATH;
    process.env.PATH = notRepo; // git 이 없는 빈 폴더만
    let r: Awaited<ReturnType<typeof runGit>>;
    try {
      r = await runGit(['--version']);
    } finally {
      process.env.PATH = saved;
    }
    assert.equal(r.code, 1, JSON.stringify(r));
    assert.equal(r.out, '');
  });
});
