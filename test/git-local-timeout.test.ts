// 로컬 git 시간 제한(2026-10-15 · 보안·운영 비교 #1117 ④) — REST·MCP 가 한 프로세스라 동기 git 이 멈추면 허브 전체가 멈춘다.
//   ① 상한을 넘으면 끝내고 판정 불가(원래 실패 경로)로 답한다 + 로그 한 줄(명령 이름만)
//   ② 상한 안이면 예전 그대로
//   ③ 소스의 동기 git 호출(execFileSync/execSync/spawnSync)은 전부 timeout 을 건다 — 새 호출이 빠뜨리면 빨강
// 멈추는 git 을 만들 수 없어서 상한을 1ms 로 낮춰 진짜 git 을 부른다(Windows 프로세스 기동만 수십 ms) · Linux 는 잠만 자는 가짜 git(withSlowGit · CI ubuntu 12-07).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isGitRepo, gitLocalTimeoutMs, noteGitTimeout, GIT_LOCAL_TIMEOUT_DEFAULT_MS } from '../src/git/freshness';

let repo: string;
before(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'git-timeout-'));
  execFileSync('git', ['init', '-q', repo]);
});
after(() => {
  delete process.env.GIT_LOCAL_TIMEOUT_MS;
  rmSync(repo, { recursive: true, force: true });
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

// isGitRepo 는 10-20(B8)부터 비동기다 — 기다리는 동안의 로그까지 잡는다
async function captureLogs<T>(fn: () => T | Promise<T>): Promise<{ value: T; logs: string[] }> {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (m: string) => logs.push(String(m));
  try {
    return { value: await fn(), logs };
  } finally {
    console.log = orig;
  }
}

describe('로컬 git 시간 제한', () => {
  test('② 상한 안(기본)이면 예전 그대로', async () => {
    delete process.env.GIT_LOCAL_TIMEOUT_MS;
    assert.equal(gitLocalTimeoutMs(), GIT_LOCAL_TIMEOUT_DEFAULT_MS);
    const { value, logs } = await captureLogs(() => isGitRepo(repo));
    assert.equal(value, true);
    assert.deepEqual(logs, []);
  });

  test('① 상한을 넘으면 판정 불가로 답하고 로그 한 줄(명령 이름만 · 경로 없음)', async () => {
    process.env.GIT_LOCAL_TIMEOUT_MS = '1';
    try {
      const { value, logs } = await withSlowGit(() => captureLogs(() => isGitRepo(repo)));
      assert.equal(value, false, '시간 초과 = 판정 불가 → 저장소가 아닌 것과 같은 실패 경로');
      assert.equal(logs.length, 1);
      assert.match(logs[0], /^\[Git\] local command timed out after 1ms: git rev-parse/);
      assert.ok(!logs[0].includes(repo), '로그에 경로를 싣지 않는다');
    } finally {
      delete process.env.GIT_LOCAL_TIMEOUT_MS;
    }
  });

  test('잘못된 env 는 기본값 · noteGitTimeout 은 시간 초과만 잡는다', async () => {
    for (const v of ['0', '-5', 'abc', '']) {
      process.env.GIT_LOCAL_TIMEOUT_MS = v;
      assert.equal(gitLocalTimeoutMs(), GIT_LOCAL_TIMEOUT_DEFAULT_MS, v);
    }
    delete process.env.GIT_LOCAL_TIMEOUT_MS;
    const { value, logs } = await captureLogs(() => noteGitTimeout({ status: 128 }, ['rev-parse'], 10));
    assert.equal(value, false);
    assert.deepEqual(logs, []);
    const t = await captureLogs(() => noteGitTimeout({ code: 'ETIMEDOUT' }, ['-C', 'D:/secret/path', 'for-each-ref'], 10));
    assert.equal(t.value, true);
    assert.match(t.logs[0], /git for-each-ref/);
    assert.ok(!t.logs[0].includes('secret'));
  });

  test('③ src 의 동기 자식 프로세스 호출은 전부 timeout 을 건다', () => {
    const root = path.join(__dirname, '..', 'src');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(root);
    const calls: { file: string; line: number; text: string }[] = [];
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (/^\s*(\/\/|\*)/.test(l)) return; // 주석
        if (!/\b(execFileSync|execSync|spawnSync)\(/.test(l)) return;
        // 옵션 객체는 몇 줄에 걸칠 수 있다 — 호출부터 닫는 괄호까지(최대 12줄)를 본다
        calls.push({ file: path.relative(root, f), line: i + 1, text: lines.slice(i, i + 12).join('\n') });
      });
    }
    // 10-20(B8): freshness 의 동기 git 은 비동기(src/git/run.ts)가 됐다 — 남은 동기 호출은 기동 때 build-info 와 저장소 등록뿐
    assert.ok(calls.length >= 1, `검사가 돌았다는 증거 — 호출 ${calls.length}개`);
    const missing = calls.filter((c) => !/\btimeout\b/.test(c.text.split(');')[0]));
    assert.deepEqual(missing.map((c) => `${c.file}:${c.line}`), [], '시간 제한 없는 동기 호출');
  });
});
