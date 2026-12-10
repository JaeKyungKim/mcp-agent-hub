// 머신 잠금 추천 스크립트 — **받은 스크립트를 진짜 HTTP 허브에 대고 돌린다**(목록 계약은 test/agent-scripts.test.ts 가 모든 항목에 건다).
//   machine-id.sh  — 지문 = sha256(접두 + 원본) · 원본은 안 나간다 · ID 를 못 읽거나 모양이 틀리면 해시 없이 종료 5(#6302 C6)
//   run-on-machine.sh — 잡기 → 실행 → 풀기 · 줄이면 대기 주소로 기다림 · 실행 중 연장 · ⭐ 잠금을 잃으면 자기 명령만 끝내고 6(D9) ·
//                       허브에 못 닿는 동안은 명령을 두고 다시 시도 · TERM 에도 푼다 · kill -9 는 짧은 임대가 정리(D10)
// ⚠️ 스크립트는 **비동기** spawn 으로 돌린다 — 허브가 이 프로세스 안에 떠 있어서 spawnSync 면 응답을 못 한다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { endFamily, saveClient, startFamily } from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import {
  claimMachine,
  forceRelease,
  joinMachine,
  releaseClaim,
  setClockForTest,
  sweepMachines,
} from '../src/machines/store';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const FP = sha(FINGERPRINT_PREFIX + 'MAC-UUID-SCRIPTS');
const A = 'msc-p-a';
const B = 'msc-p-b';
const OUT = 'msc-p-out'; // 등록 안 한 에이전트

let app: FastifyInstance;
let base = '';
let proxyBase = '';
let proxy: Server;
let proxyFailing = false;
/** 중계의 가짜 로그인 문(11-23 B안 시험) — null 이 아니면 `Authorization: Bearer <이 값>` 이 아닌 요청에 401(허브의 셸 쓰기 문 흉내 · 시험 허브는 로그인이 꺼져 있다) */
let proxyGate: string | null = null;
let proxy401 = 0;
let idScript = '';
let runScript = '';

interface Run {
  code: number | null;
  out: string;
  err: string;
  ms: number;
}
/** 프로세스 나무째 끈다(Windows = taskkill /T · POSIX = ps 로 찾은 자손 모두 — 명령은 set -m 으로 따로 세운 그룹이라 그룹 하나로는 안 닿는다).
 *  p.kill() 은 Windows 에서 bash 하나만 끝내(TerminateProcess · trap 없음) 명령 · 손자가 고아로 남고 파이프를 쥐어 'close' 가 오지 않았다
 *  (11-23 돌연변이 rom-login-401 L2 — 실행기 300초까지 멈추고 고아 둘씩 남김). */
function killTree(pid: number | undefined) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    return;
  }
  const kids = new Map<number, number[]>();
  for (const line of (spawnSync('ps', ['-A', '-o', 'pid=,ppid=']).stdout?.toString() ?? '').split('\n')) {
    const [c, pp] = line.trim().split(/\s+/).map(Number);
    if (c && pp) kids.set(pp, [...(kids.get(pp) ?? []), c]);
  }
  const all = [pid];
  for (let i = 0; i < all.length; i++) all.push(...(kids.get(all[i]) ?? []));
  for (const x of all) {
    try {
      process.kill(x, 'SIGKILL');
    } catch {
      // 이미 끝났다
    }
  }
}
/** 이 파일이 띄운 스크립트 · 곁 프로세스 — 시험이 실패 · 시간 초과로 끝나도 afterEach 가 나무째 끈다(돌연변이가 고아를 남기지 않게). */
const spawned = new Set<ChildProcess>();
function track<P extends ChildProcess>(p: P): P {
  spawned.add(p);
  p.once('exit', () => spawned.delete(p));
  return p;
}
/** MSYS pid(명령이 `echo $$` 로 적은 것)의 그룹 · 그 하나를 끈다 — 스크립트가 먼저 죽어 나무가 끊긴 명령도 닿는다. */
const killMsys = (pid: string) =>
  pid && spawnSync(BASH, ['-c', `kill -KILL -- -${pid} 2>/dev/null; kill -KILL ${pid} 2>/dev/null; true`]);
function runBash(
  file: string,
  args: string[],
  env: Record<string, string> = {},
  killAfterMs = 60_000,
): Promise<Run> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = track(spawn(BASH, [posix(file), ...args], { env: { ...process.env, ...env } }));
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    let force: NodeJS.Timeout | undefined;
    const killer = setTimeout(() => {
      killTree(p.pid);
      // 나무 밖 고아(스크립트가 먼저 죽어 끊긴 가지)가 파이프를 쥐면 'close' 가 안 온다 — 잠깐 뒤 이쪽 끝을 닫고 끝낸다
      force = setTimeout(() => {
        p.stdout.destroy();
        p.stderr.destroy();
      }, 3000);
    }, killAfterMs);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      clearTimeout(force);
      resolve({ code, out, err, ms: Date.now() - t0 });
    });
  });
}
afterEach(async () => {
  for (const p of spawned) killTree(p.pid);
  const t0 = Date.now();
  while (spawned.size && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 50));
});
const alive = (pid: string) => spawnSync(BASH, ['-c', `kill -0 ${pid} 2>/dev/null`]).status === 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 10_000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('시간 안에 조건이 안 됐다');
    await sleep(50);
  }
}
const claimOf = (agent: string) =>
  sqlite
    .prepare('SELECT id, status FROM machine_claims WHERE agent_id = ? ORDER BY rowid DESC LIMIT 1')
    .get(agent) as { id: string; status: string } | undefined;
const extendedCount = (claimId: string) =>
  (
    sqlite
      .prepare("SELECT count(*) n FROM machine_events WHERE kind = 'extended' AND claim_id = ?")
      .get(claimId) as { n: number }
  ).n;
/** 빠른 시험 설정 — 연장 1초 · 눈금 0.2초 · 재시도 0.2초. */
const FAST = {
  RUN_ON_MACHINE_EXTEND_S: '1',
  RUN_ON_MACHINE_TICK_S: '0.2',
  RUN_ON_MACHINE_RETRY_S: '0.2',
  RUN_ON_MACHINE_EXTEND_RETRY_S: '0',
  RUN_ON_MACHINE_KILL_GRACE_S: '2',
};

before(async () => {
  for (const l of ['a', 'b', 'out'])
    await call('register_agent', { workspace: 'msc', project: 'p', laptop: l });
  assert.ok(joinMachine({ agentId: A, fingerprint: FP, name: 'mac' }).ok);
  assert.ok(joinMachine({ agentId: B, fingerprint: FP }).ok);
  app = await buildApiApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  // 허브 앞의 작은 중계 — proxyFailing 동안 503(허브에 못 닿는 상황 흉내)
  proxy = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (proxyFailing) {
      res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"down"}');
      return;
    }
    if (proxyGate !== null && req.headers.authorization !== `Bearer ${proxyGate}`) {
      proxy401++;
      res
        .writeHead(401, { 'content-type': 'application/json' })
        .end('{"error":"invalid_token","message":"gate: login ended - log in again"}');
      return;
    }
    const r = await fetch(base + req.url, {
      method: req.method,
      headers: req.headers['content-type']
        ? { 'content-type': String(req.headers['content-type']) }
        : {},
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    });
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', () => r()));
  proxyBase = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  for (const [file, dest] of [
    ['machine-id.sh', 'id'],
    ['run-on-machine.sh', 'run'],
  ]) {
    const res = await fetch(`${base}/scripts/${file}`);
    assert.equal(res.status, 200, file);
    const path = join(TEST_TMP_DIR, file);
    writeFileSync(path, await res.text());
    if (dest === 'id') idScript = path;
    else runScript = path;
  }
});
after(async () => {
  setClockForTest(null);
  try {
    proxy?.close();
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('machine-id.sh — 지문 · 가드', () => {
  const UUID = 'ABCDEF01-2345-6789-ABCD-EF0123456789';
  const HEX32 = '0123456789abcdef0123456789abcdef';
  const fakeIoreg = (body: string) => {
    const p = join(TEST_TMP_DIR, `ioreg-${sha(body).slice(0, 6)}.sh`);
    writeFileSync(p, `#!/usr/bin/env bash\nprintf '%s\\n' ${JSON.stringify(body)}\n`);
    return posix(p);
  };
  test('macOS — IOPlatformUUID 의 해시 · 원본은 어디에도 안 찍힌다', async () => {
    const r = await runBash(idScript, [], {
      MACHINE_ID_OS: 'Darwin',
      MACHINE_ID_IOREG: `bash ${fakeIoreg(`  | "IOPlatformUUID" = "${UUID}"`)}`,
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.trim(), sha(FINGERPRINT_PREFIX + UUID));
    assert.ok(!r.out.includes(UUID) && !r.err.includes(UUID), '원본 ID 가 새면 안 된다');
  });
  test('⭐ ID 를 못 읽으면(샌드박스가 ioreg 를 막음) 해시를 내지 않고 5 — 빈 값의 해시 상수가 나가지 않는다', async () => {
    const r = await runBash(idScript, [], {
      MACHINE_ID_OS: 'Darwin',
      MACHINE_ID_IOREG: `bash ${fakeIoreg('')}`,
    });
    assert.equal(r.code, 5);
    assert.equal(r.out, '');
    assert.match(r.err, /샌드박스/);
  });
  test('Linux — /etc/machine-id 32 hex · 빈 파일·없는 파일·모양 틀림은 5', async () => {
    const f = (name: string, body: string) => {
      const p = join(TEST_TMP_DIR, name);
      writeFileSync(p, body);
      return posix(p);
    };
    const ok = await runBash(idScript, [], {
      MACHINE_ID_OS: 'Linux',
      MACHINE_ID_FILES: f('mid-ok', HEX32 + '\n'),
    });
    assert.equal(ok.code, 0, ok.err);
    assert.equal(ok.out.trim(), sha(FINGERPRINT_PREFIX + HEX32));
    for (const [name, body] of [
      ['mid-empty', ''],
      ['mid-upper', HEX32.toUpperCase()],
      ['mid-short', HEX32.slice(1)],
    ]) {
      const r = await runBash(idScript, [], {
        MACHINE_ID_OS: 'Linux',
        MACHINE_ID_FILES: f(name, body),
      });
      assert.equal(r.code, 5, name);
      assert.equal(r.out, '', name);
    }
    const none = await runBash(idScript, [], {
      MACHINE_ID_OS: 'Linux',
      MACHINE_ID_FILES: '/no/such/machine-id',
    });
    assert.equal(none.code, 5);
  });
  test('지원하지 않는 OS·인자 = 1', async () => {
    assert.equal((await runBash(idScript, [], { MACHINE_ID_OS: 'Plan9' })).code, 1);
    assert.equal((await runBash(idScript, ['x'])).code, 1);
  });
  if (process.platform === 'win32') {
    test('이 기계(Windows Git Bash)에서 실제로 — 64 hex 한 줄', async () => {
      const r = await runBash(idScript, []);
      assert.equal(r.code, 0, r.err);
      assert.match(r.out.trim(), /^[0-9a-f]{64}$/);
    });
  }
});

describe('run-on-machine.sh — 잡기 → 실행 → 풀기', () => {
  test('바로 잡히면 실행하고 명령의 종료 코드를 그대로 낸다 · 끝나면 푼다', async () => {
    const r = await runBash(
      runScript,
      [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'echo hello; exit 7'],
      { HUB: base, ...FAST },
    );
    assert.equal(r.code, 7, r.err);
    assert.match(r.out, /hello/);
    assert.match(r.err, /HELD/);
    assert.equal(claimOf(B)?.status, 'released');
  });
  test('⭐ 줄이면 대기 주소로 기다렸다가 — 쥔 쪽이 풀리는 순간 실행한다', async () => {
    const h = claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive' });
    assert.ok(h.ok);
    const p = runBash(runScript, [B, 'mac', 'shared', '5', '--', 'bash', '-c', 'echo ran'], {
      HUB: base,
      ...FAST,
    });
    await until(() => claimOf(B)?.status === 'queued');
    await sleep(500);
    assert.equal(claimOf(B)?.status, 'queued', '쥔 쪽이 있는 동안은 줄에 있다');
    assert.ok(releaseClaim({ agentId: A, claimId: (h as { claimId: string }).claimId }).ok);
    const r = await p;
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /QUEUED[\s\S]*HELD/);
    assert.match(r.out, /ran/);
  });
  test('⭐ 명령이 끝나면 바로 푼다 — 기본 눈금(1초)에서 1초짜리 명령의 잠금을 오래 쥐지 않는다', async () => {
    const r = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'sleep', '1'], {
      HUB: base,
    });
    assert.equal(r.code, 0, r.err);
    assert.ok(r.ms < 6000, `${r.ms}ms — 끝난 명령의 잠금을 쥐고 있었다`);
    assert.equal(claimOf(B)?.status, 'released');
  });
  test('실행 중 연장한다(연장 간격마다)', async () => {
    const r = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'sleep', '3'], {
      HUB: base,
      ...FAST,
    });
    assert.equal(r.code, 0, r.err);
    const c = claimOf(B)!;
    assert.ok(extendedCount(c.id) >= 2, `연장 ${extendedCount(c.id)}회`);
  });
  test('⭐ 잠금을 잃으면(강제 해제) 자기 명령만 끝내고 6 — 다른 프로세스는 그대로', async () => {
    const pidFile = posix(join(TEST_TMP_DIR, 'child.pid'));
    rmSync(pidFile, { force: true });
    const bystander = track(
      spawn(BASH, ['-c', `echo $$ > ${posix(join(TEST_TMP_DIR, 'by.pid'))}; exec sleep 30`]),
    );
    // 20초 = 아래 15초 단언 + 여유 — 넘기면 runBash 가 나무째 끄고 돌려준다(잃음을 놓친 돌연변이가 명령 30초 · 실행기 300초를 기다리지 않게)
    const p = runBash(
      runScript,
      [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`],
      {
        HUB: base,
        ...FAST,
      },
      20_000,
    );
    let child = '';
    try {
      await until(() => claimOf(B)?.status === 'held' && existsSync(pidFile));
      await until(() => existsSync(join(TEST_TMP_DIR, 'by.pid')));
      child = readFileSync(pidFile, 'utf8').trim();
      const by = readFileSync(join(TEST_TMP_DIR, 'by.pid'), 'utf8').trim();
      assert.ok(alive(child));
      assert.ok(
        forceRelease({ machine: 'mac', claimId: claimOf(B)!.id }, { ip: '127.0.0.1', ua: 'test' }).ok,
      );
      const r = await p;
      assert.equal(r.code, 6, r.err);
      assert.match(r.err, /LOCK_LOST/);
      assert.ok(r.ms < 15_000, `${r.ms}ms`);
      assert.ok(!alive(child), '자기 명령은 끝났다');
      assert.ok(alive(by), '다른 프로세스는 건드리지 않는다');
    } finally {
      killTree(bystander.pid);
      if (child) killMsys(child);
    }
  });
  test('⭐ 허브에 못 닿는 동안(5xx)은 잃은 게 아니다 — 명령을 두고 다시 시도하다가 이어 붙는다', async () => {
    const p = runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'sleep', '4'], {
      HUB: proxyBase,
      ...FAST,
    });
    await until(() => claimOf(B)?.status === 'held');
    const id = claimOf(B)!.id;
    await sleep(300);
    proxyFailing = true;
    const before = extendedCount(id);
    await sleep(1800);
    assert.equal(extendedCount(id), before, '못 닿는 동안은 연장이 안 된다');
    proxyFailing = false;
    const r = await p;
    assert.equal(r.code, 0, r.err);
    assert.ok(!/LOCK_LOST/.test(r.err));
    assert.ok(extendedCount(id) > before, '돌아온 뒤 연장이 이어진다');
    assert.equal(claimOf(B)?.status, 'released');
  });
  test('종료 신호(TERM)를 받으면 명령을 끝내고 풀고 143', async () => {
    const r = await runBash(
      runScript,
      [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'kill -TERM $PPID; sleep 20'],
      {
        HUB: base,
        ...FAST,
      },
    );
    assert.equal(r.code, 143, r.err);
    assert.equal(claimOf(B)?.status, 'released');
  });
  // terminal or SSH closed (HUP) · QUIT: without a trap only the wrapper died — the command (its own process group)
  // ran on while the extend stopped, so another agent could take the machine under a running command
  for (const [sig, want] of [
    ['HUP', 129],
    ['QUIT', 131],
  ] as const) {
    test(`⭐ ${sig}(터미널 · SSH 끊김 등)도 명령을 끝내고 풀고 ${want} — 감싸기만 죽고 명령이 잠금 없이 남지 않는다`, async () => {
      const d = mkdtempSync(join(tmpdir(), 'rom-sig-'));
      const pidFile = posix(join(d, 'child.pid'));
      let child = '';
      try {
        const r = await runBash(
          runScript,
          [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $$ > ${pidFile}; kill -${sig} $PPID; exec sleep 20`],
          { HUB: base, ...FAST },
        );
        child = existsSync(pidFile) ? readFileSync(pidFile, 'utf8').trim() : '';
        assert.equal(r.code, want, r.err);
        assert.ok(r.ms < 15_000, `명령이 끝까지 돌았다(${r.ms}ms) — 감싸기가 끝내지 않았다`);
        assert.ok(child, '명령이 pid 를 남기지 않았다');
        assert.notEqual(spawnSync(BASH, ['-c', `kill -0 ${child}`]).status, 0, '명령이 아직 돈다');
        assert.equal(claimOf(B)?.status, 'released');
      } finally {
        if (child) spawnSync(BASH, ['-c', `kill -KILL ${child} 2>/dev/null`]);
        rmSync(d, { recursive: true, force: true });
      }
    });
  }
  test('⭐ kill -9(trap 이 못 돈다) — 잠금은 남지만 짧은 임대가 끝나면 쓸기가 정리한다', async () => {
    const r = await runBash(
      runScript,
      [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'kill -KILL $PPID; sleep 1'],
      {
        HUB: base,
        ...FAST,
      },
    );
    assert.notEqual(r.code, 0);
    const c = claimOf(B)!;
    assert.equal(c.status, 'held', '풀지 못하고 죽었다');
    const T = Date.now();
    setClockForTest({ now: () => T + 11 * 60_000, bootAt: T - 3600_000 });
    sweepMachines();
    setClockForTest(null);
    assert.equal(claimOf(B)?.status, 'expired', '임대 10분이 지나면 풀린다');
  });
  test('등록 안 한 에이전트 = 4 · 허브에 못 닿으면 = 3 · 사용법 = 1', async () => {
    const out = await runBash(runScript, [OUT, 'mac', 'shared', '5', '--', 'true'], {
      HUB: base,
      ...FAST,
    });
    assert.equal(out.code, 4, out.err);
    assert.match(out.err, /not_member/);
    const down = await runBash(runScript, [B, 'mac', 'shared', '5', '--', 'true'], {
      HUB: 'http://127.0.0.1:9',
      ...FAST,
      RUN_ON_MACHINE_MAX_FAILS: '2',
    });
    assert.equal(down.code, 3, down.err);
    assert.equal(
      (await runBash(runScript, [B, 'mac', 'shared', '5', 'true'], { HUB: base })).code,
      1,
    );
    assert.equal(
      (await runBash(runScript, [B, 'mac', 'shared', '0', '--', 'true'], { HUB: base })).code,
      1,
    );
  });

  test('⭐ 눈금 · 다시 시도 간격이 0 · 글자면 1(쉬지 않고 돈다) · HTTPS 허브인데 인증서 파일이 없으면 1(설정 — 3 은 "허브 상태 확인") — 리포트 #2211 하 8.5 · 8.7', async () => {
    const claims = () =>
      (sqlite.prepare('SELECT count(*) n FROM machine_claims WHERE agent_id = ?').get(B) as { n: number }).n;
    const before = claims();
    for (const bad of [
      { RUN_ON_MACHINE_TICK_S: '0' },
      { RUN_ON_MACHINE_TICK_S: '0.0' },
      { RUN_ON_MACHINE_TICK_S: 'x' },
      { RUN_ON_MACHINE_RETRY_S: '0' },
      { RUN_ON_MACHINE_RETRY_S: 'abc' },
    ]) {
      const r = await runBash(runScript, [B, 'mac', 'shared', '5', '--', 'true'], { HUB: base, ...FAST, ...bad });
      assert.equal(r.code, 1, `${JSON.stringify(bad)} → ${r.err}`);
      assert.match(r.err, /사용:/);
    }
    const noCa = await runBash(runScript, [B, 'mac', 'shared', '5', '--', 'true'], {
      HUB: 'https://127.0.0.1:9',
      HUB_CA: posix(join(TEST_TMP_DIR, 'nope-ca.pem')),
      ...FAST,
    });
    assert.equal(noCa.code, 1, noCa.err);
    assert.match(noCa.err, /인증서 파일이 없다/);
    assert.equal(claims(), before, '어느 것도 잡지 않았다(검사가 잡기보다 먼저)');
  });

  test('⭐ 잠금을 잃으면 명령이 띄운 네이티브 손자(node → node)도 끝난다 — 측정을 고정(11-13 · 리포트 #2211 하 8.8 은 이 PC 에서 재현 안 됨)', async () => {
    // 하 8.8 의 걱정: TERM · KILL 이 프로세스 그룹(MSYS)에만 가서 Windows 네이티브 손자(node · npm 이 띄운 node)가 남는다(개연).
    // 11-13 이 PC(Git Bash · MSYS2 3.6.6) 실측 = 남지 않는다 — node → node(작업 객체) · cmd → node · npm run · detached 모두.
    // 그래서 끝내기는 그대로 두고(warm-boot 처럼 taskkill /T /F 를 먼저 하면 셸 명령의 TERM 정리(trap)를 건너뛴다) 이 시험으로 지킨다.
    const gcFile = join(TEST_TMP_DIR, 'gc.pid');
    const gpFile = join(TEST_TMP_DIR, 'gc-parent.pid');
    const parent = join(TEST_TMP_DIR, 'gc-parent.cjs');
    writeFileSync(
      parent,
      `const { spawn } = require('child_process');\n` +
        `require('fs').writeFileSync(${JSON.stringify(posix(gpFile))}, String(process.pid));\n` +
        `spawn(process.execPath, ['-e', 'require("fs").writeFileSync(${JSON.stringify(posix(gcFile))}, String(process.pid)); setInterval(() => {}, 1000)'], { stdio: 'ignore' });\n` +
        `setInterval(() => {}, 1000);\n`,
    );
    rmSync(gcFile, { force: true });
    rmSync(gpFile, { force: true });
    const nativeAlive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const nativePid = (f: string) => (existsSync(f) ? Number(readFileSync(f, 'utf8')) || 0 : 0);
    // 20초 — 잃음을 놓친 돌연변이면 runBash 가 나무째(스크립트 → 껍데기 → node → node) 끄고 돌려준다
    const p = runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'node', posix(parent)], { HUB: base, ...FAST }, 20_000);
    try {
      await until(() => claimOf(B)?.status === 'held' && nativePid(gcFile) > 0);
      const gc = nativePid(gcFile);
      assert.ok(nativeAlive(gc), '손자가 떴다');
      assert.ok(forceRelease({ machine: 'mac', claimId: claimOf(B)!.id }, { ip: '127.0.0.1', ua: 'test' }).ok);
      const r = await p;
      assert.equal(r.code, 6, r.err);
      await until(() => !nativeAlive(gc), 5_000);
    } finally {
      // 스크립트가 먼저 죽어 나무가 끊긴 경우에도(돌연변이) node 둘은 pid 로 닿는다
      for (const pid of [nativePid(gpFile), nativePid(gcFile)]) if (pid && nativeAlive(pid)) process.kill(pid, 'SIGKILL');
    }
  });

  test('⭐ 이 ID 로 이미 쥐었거나 줄 선 잠금이 있으면(MCP 로 먼저 · 다른 실행) — 다른 모드든 같은 모드든 돌리지도 풀지도 않고 4 · 그 잠금은 그대로(리포트 #2211 중-2)', async () => {
    // 허브의 잡기는 같은 ID 의 쥔/줄 선 잠금이 있으면 모드를 안 보고 그것을 준다(already — MCP claim_machine 의 멱등 · 그대로 둔다).
    // 옛 스크립트는 status 만 보고 "HELD <요청 모드>" 를 찍고 그 아래서 명령을 돌린 뒤 EXIT trap 으로 그 잠금(스크립트가 안 잡은 것)을 풀었다.
    const mark = join(TEST_TMP_DIR, 'h2-ran');
    const statusOf = (id: string) =>
      (sqlite.prepare('SELECT status FROM machine_claims WHERE id = ?').get(id) as { status: string }).status;
    const refused = async (mode: string, id: string) => {
      rmSync(mark, { force: true });
      const r = await runBash(runScript, [B, 'mac', mode, '5', '--', 'bash', '-c', `echo ran > ${posix(mark)}`], {
        HUB: base,
        ...FAST,
      });
      assert.equal(r.code, 4, `${mode}: ${r.err}`);
      assert.match(r.err, /CLAIM_REFUSED/);
      assert.ok(r.err.includes(id), `${mode}: 그 잠금(claim id)을 알린다 — ${r.err}`);
      assert.ok(!/HELD|RELEASED/.test(r.err), `${mode}: 돌리거나 풀었다 — ${r.err}`);
      assert.ok(!existsSync(mark), `${mode}: 명령이 돌았다`);
    };
    // ① MCP 로 먼저 쥔 잠금(shared) — 스크립트가 다른 모드(exclusive) · 같은 모드(shared)
    const h = claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' });
    assert.ok(h.ok && !h.already && h.status === 'held', JSON.stringify(h));
    const hid = (h as { claimId: string }).claimId;
    for (const mode of ['exclusive', 'shared']) {
      await refused(mode, hid);
      assert.equal(statusOf(hid), 'held', `${mode}: 그 잠금은 쥔 채 그대로`);
    }
    assert.ok(releaseClaim({ agentId: B, claimId: hid }).ok);
    // ② 줄에 선 잠금(MCP) — 기다리지도 않고 4 · 줄에 그대로
    const a = claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive' });
    assert.ok(a.ok && a.status === 'held', JSON.stringify(a));
    const q = claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' });
    assert.ok(q.ok && q.status === 'queued', JSON.stringify(q));
    const qid = (q as { claimId: string }).claimId;
    await refused('shared', qid);
    assert.equal(statusOf(qid), 'queued', '줄에 그대로');
    assert.ok(releaseClaim({ agentId: B, claimId: qid }).ok);
    assert.ok(releaseClaim({ agentId: A, claimId: (a as { claimId: string }).claimId }).ok);
    // ③ 같은 ID 의 다른 실행이 쥔 동안 — 둘째는 4 · 첫째는 끝까지 돌고 자기 잠금을 푼다(옛 판 = 둘째가 그 아래서 돌고 먼저 끝나면 풀었다)
    const first = runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'sleep', '4'], { HUB: base, ...FAST });
    await until(() => claimOf(B)?.status === 'held');
    const held = claimOf(B)!.id;
    await refused('exclusive', held);
    assert.equal(statusOf(held), 'held', '첫 실행의 잠금은 그대로');
    const r1 = await first;
    assert.equal(r1.code, 0, r1.err);
    assert.equal(statusOf(held), 'released', '첫 실행이 끝에 자기 잠금을 푼다');
  });
});

// 2a-2 ③ 로그인 머리(docs/DESIGN-auth-2a-2.md 6-2) — 받은 스크립트가 토큰 파일을 읽어 넷 길에 머리를 싣고, 허브가 갈래별로 센다(응답은 그대로).
describe('run-on-machine.sh — 로그인 머리(2a-2 ③)', () => {
  let token = '';
  let familyId = '';
  /** 이 묶음을 시작한 날 — 셈은 이날부터 모든 날을 더한다. 허브는 요청마다 그 순간의 날(localDate)로 센다 →
   *  "오늘" 하나만 읽으면 자정을 넘긴 실행(앞 셈 · 잡기는 어제 · 풀기 · 뒤 셈은 오늘)이 빨갰다(11-14 23:55 시작한 전체 시험에서 실제로 걸림). */
  let day0 = '';
  const emptyHome = () => mkdtempSync(join(tmpdir(), 'rom-home-'));
  const sums = (): Record<string, number> =>
    Object.fromEntries(
      (
        sqlite
          .prepare("SELECT route || ' ' || kind k, sum(requests) n FROM shell_auth_daily WHERE day >= ? GROUP BY route, kind")
          .all(day0) as Array<{ k: string; n: number }>
      ).map((r) => [r.k, r.n]),
    );
  const grew = (before: Record<string, number>, after: Record<string, number>) =>
    Object.fromEntries(Object.entries(after).filter(([k, n]) => n > (before[k] ?? 0)).map(([k, n]) => [k, n - (before[k] ?? 0)]));

  before(() => {
    day0 = localDate(new Date());
    const owner = newUserId();
    createOrResetOwner({ id: owner, login: 'rom-owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    const c = saveClient({ clientId: 'cl_rom', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip: '127.0.0.1' });
    assert.ok(c);
    familyId = startFamily({ userId: owner, clientId: c.clientId, ip: '127.0.0.1' }).family.id;
    const s = createScriptToken({ familyId, ip: '127.0.0.1' });
    assert.ok(s.ok);
    token = s.token;
  });

  test('⭐ 토큰 파일이 있으면 잡기 · 늘이기 · 풀기에 머리를 싣는다 — 허브가 script 로 센다 · 출력 · 남은 파일에 토큰 0', async () => {
    const home = emptyHome();
    const tmp = mkdtempSync(join(tmpdir(), 'rom-tmp-'));
    const file = join(home, 'tok');
    writeFileSync(file, `${token}\n`);
    const before = sums();
    const r = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'sleep 1.5; exit 0'], {
      HUB: base,
      HOME: posix(home),
      HUB_TOKEN_FILE: posix(file),
      TMPDIR: posix(tmp),
      ...FAST,
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(readdirSync(tmp), [], '머리 파일 자리(mktemp -d)를 끝날 때 지웠다');
    const g = grew(before, sums());
    assert.equal(g['claims script'], 1, JSON.stringify(g));
    assert.ok((g['extend script'] ?? 0) >= 1, JSON.stringify(g));
    assert.equal(g['release script'], 1, JSON.stringify(g));
    assert.equal(g['claims none'] ?? 0, 0, '머리 없는 잡기가 섞이지 않았다');
    assert.ok(!r.out.includes(token) && !r.err.includes(token), '출력에 토큰이 없다');
  });

  test('기본 자리(~/.claude/hub-script-token)도 읽는다 · 파일이 없으면 머리 없이(none — 지금과 같다)', async () => {
    const home = emptyHome();
    const none0 = sums();
    const plain = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'true'], { HUB: base, HOME: posix(home), ...FAST });
    assert.equal(plain.code, 0, plain.err);
    const gNone = grew(none0, sums());
    assert.deepEqual([gNone['claims none'], gNone['release none'], gNone['claims script'] ?? 0], [1, 1, 0]);
    mkdirSync(join(home, '.claude'));
    writeFileSync(join(home, '.claude', 'hub-script-token'), token);
    const s0 = sums();
    const withFile = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'true'], { HUB: base, HOME: posix(home), ...FAST });
    assert.equal(withFile.code, 0, withFile.err);
    const gScript = grew(s0, sums());
    assert.deepEqual([gScript['claims script'], gScript['release script'], gScript['claims none'] ?? 0], [1, 1, 0]);
  });

  test('⭐ 토큰이 끝났어도(로그인 끝) 셸 쓰기는 그대로 — 명령의 코드 · invalid 로 센다(Q4 · 2a-3 전까지)', async () => {
    const home = emptyHome();
    const file = join(home, 'tok');
    writeFileSync(file, token);
    endFamily(familyId, 'revoked');
    const before = sums();
    const r = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'exit 5'], { HUB: base, HOME: posix(home), HUB_TOKEN_FILE: posix(file), ...FAST });
    assert.equal(r.code, 5, r.err);
    const g = grew(before, sums());
    assert.deepEqual([g['claims invalid'], g['release invalid']], [1, 1]);
  });
});

// 11-23 B안(백로그 #2974 §08 고침 6 · 소유자 "B안 + 안내") — 실행 중 연장이 401(로그인 없음 · 끝남)이면 잠금을 잃은 게 아니다(허브엔 임대 끝까지
//   남는다): 명령을 두고 다시 연장하며 부를 때마다 토큰 파일을 다시 읽고, 임대 끝 − LOGIN_MARGIN_S 까지 못 이으면 그때 6. 401 은 중계의 가짜 문
//   (proxyGate)이 낸다. 그 밖의 4xx 가 바로 6 인 것은 위 "잠금을 잃으면(강제 해제)" 시험이 지킨다(돌연변이 rom-login-401 L2).
describe('run-on-machine.sh — 실행 중 연장 401(11-23 B안)', () => {
  const tokenHome = (tok: string) => {
    const home = mkdtempSync(join(tmpdir(), 'rom-401-'));
    const file = join(home, 'tok');
    writeFileSync(file, `${tok}\n`);
    return { home, file };
  };
  const tagLines = (s: string, tag: string) => s.split('\n').filter((l) => l.startsWith(`${tag} `)).length;
  const newToken = (p: string) => `${p}-${sha(String(Math.random())).slice(0, 12)}`;
  const cleanup = () => {
    proxyGate = null;
    const c = claimOf(B);
    if (c && (c.status === 'held' || c.status === 'queued'))
      forceRelease({ machine: 'mac', claimId: c.id }, { ip: '127.0.0.1', ua: 'test' });
  };

  test('⭐ 401 이 이어지면 명령을 두고 다시 연장하다가 임대 끝 − 여유에 끝내고 6 — 표준 오류는 처음 · 끝 한 줄씩 · 토큰 0', async () => {
    const tok = newToken('rom-a');
    const { home, file } = tokenHome(tok);
    const pidFile = posix(join(home, 'child.pid'));
    const p = runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], {
      HUB: proxyBase,
      HOME: posix(home),
      HUB_TOKEN_FILE: posix(file),
      ...FAST,
      // 임대 60초 − 여유 52초 = 마지막 성공 연장 8초 뒤에 끝낸다
      RUN_ON_MACHINE_LEASE_MIN: '1',
      RUN_ON_MACHINE_LOGIN_MARGIN_S: '52',
    });
    try {
      await until(() => claimOf(B)?.status === 'held' && existsSync(pidFile));
      const id = claimOf(B)!.id;
      await until(() => extendedCount(id) >= 1);
      const child = readFileSync(pidFile, 'utf8').trim();
      const n401 = proxy401;
      proxyGate = newToken('someone-else'); // 이 실행의 토큰은 이제 안 받는다(로그인 끝 · 회수 · 다른 토큰으로 바뀜)
      const t0 = Date.now();
      // 정해진 창(옛 3초)이 아니라 401 을 기다린다(11-24 · 부하가 크면 3초 안에 다시 연장이 한 번뿐이라 흔들렸다).
      // 살았나는 첫 401 뒤에 본다 — 둘째 401 은 늦으면 끝내는 때(마지막 연장 + 8초)를 넘겨 끄기와 겹친다.
      await until(() => proxy401 - n401 >= 1, 7000);
      assert.ok(alive(child), '401 이 와도 명령은 그대로 돈다(잠금은 아직 이 실행의 것)');
      await until(() => proxy401 - n401 >= 2, 7000); // 다시 연장한다(401 을 받고도 다시 묻는다)
      const r = await p;
      const waited = Date.now() - t0;
      assert.equal(r.code, 6, r.err);
      assert.ok(waited >= 4000 && waited < 20_000, `401 뒤 ${waited}ms 에 끝냈다(마지막 성공 연장 + 8초 근처여야)`);
      assert.ok(!alive(child), '자기 명령은 끝냈다');
      assert.deepEqual(
        [tagLines(r.err, 'LOGIN_REQUIRED'), tagLines(r.err, 'LOCK_LOST'), tagLines(r.err, 'LOGIN_OK')],
        [1, 1, 0],
        r.err,
      );
      // 무엇이 · 언제까지 · 할 일(사람이 읽는 줄) — 처음 줄엔 허브 본문(할 일)도
      assert.match(r.err, /^LOGIN_REQUIRED .*\[401\].*\d\d:\d\d:\d\d 까지 못 이으면 명령을 끝내고 6.*다시 로그인.*gate: login ended/m);
      assert.match(r.err, /^LOCK_LOST .*\[401\] 임대 끝\(\d\d:\d\d:\d\d\).*다시 로그인/m);
      assert.equal(claimOf(B)?.status, 'held', '풀지 않는다(풀기도 401) — 허브의 잠금은 임대 끝까지 남는다');
      assert.ok(!r.out.includes(tok) && !r.err.includes(tok), '출력에 토큰이 없다');
    } finally {
      cleanup();
      await p;
    }
  });

  test('⭐ 401 동안 토큰 파일이 바뀌면(다시 로그인 · 새 스크립트 토큰) 이어진다 — LOGIN_OK 한 줄 · 명령의 코드 · 새 토큰으로 풀기 · 토큰 0', async () => {
    const tok1 = newToken('rom-b1');
    const tok2 = newToken('rom-b2');
    const { home, file } = tokenHome(tok1);
    proxyGate = tok1;
    const p = runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', 'sleep 7; exit 7'], {
      HUB: proxyBase,
      HOME: posix(home),
      HUB_TOKEN_FILE: posix(file),
      ...FAST,
      RUN_ON_MACHINE_LEASE_MIN: '1',
      RUN_ON_MACHINE_LOGIN_MARGIN_S: '30', // 마지막 성공 연장 30초 뒤까지 기다린다 — 명령(7초)보다 길다
    });
    try {
      await until(() => claimOf(B)?.status === 'held');
      const id = claimOf(B)!.id;
      await until(() => extendedCount(id) >= 1);
      const n401 = proxy401;
      proxyGate = tok2; // 옛 토큰이 끝났다(issue_script_token 은 같은 로그인의 옛 토큰을 바로 끝낸다 — replaced)
      await until(() => proxy401 - n401 >= 2);
      const before = extendedCount(id);
      writeFileSync(file, `${tok2}\n`); // 1회용 받기 명령이 새 토큰을 같은 파일에 쓴다
      const r = await p;
      assert.equal(r.code, 7, `명령의 코드: ${r.err}`);
      assert.ok(extendedCount(id) > before, '새 토큰으로 연장이 이어졌다');
      assert.deepEqual(
        [tagLines(r.err, 'LOGIN_REQUIRED'), tagLines(r.err, 'LOGIN_OK'), tagLines(r.err, 'LOCK_LOST')],
        [1, 1, 0],
        r.err,
      );
      assert.equal(claimOf(B)?.status, 'released', '끝에 새 토큰으로 푼다');
      assert.ok(![tok1, tok2].some((t) => r.out.includes(t) || r.err.includes(t)), '출력에 토큰이 없다');
    } finally {
      cleanup();
      await p;
    }
  });
});

// 11-23 SIGPIPE(백로그 #3017 §08) — 스크립트를 띄운 쪽이 먼저 죽어 표준 오류를 읽는 쪽이 없으면, 멈추는 길의 첫 알림(say)에서 bash 가
//   SIGPIPE 로 죽어 stop_child 전에 끝났다 → 명령이 잠금 없이 남았다(Git Bash 실측 · 종료 3328 = 13<<8). 고침 = 명령을 띄운 **뒤** trap '' PIPE.
//   여기서는 표준 오류만 끊고(이쪽 끝을 닫는다 — 표준 출력은 계속 읽는다) 멈추는 길 셋을 지나게 한 뒤: 종료 코드가 오늘과 같다 · 명령이 끝났다 ·
//   'close'(표준 출력을 물려받은 프로세스가 모두 끝났다)가 온다. 명령이 무시를 물려받지 않는지는 넷째가 본다. 판별력 = npm run mutate -- rom-sigpipe
describe('run-on-machine.sh — 표준 오류를 읽던 쪽이 죽어도(11-23 SIGPIPE)', () => {
  interface Started {
    p: ChildProcess;
    err: string;
    exited: Promise<number | null>;
    closed: Promise<void>;
  }
  function start(args: string[], env: Record<string, string>): Started {
    const p = track(spawn(BASH, [posix(runScript), ...args], { env: { ...process.env, ...env } }));
    const s: Started = {
      p,
      err: '',
      exited: new Promise((r) => p.once('exit', (code) => r(code))),
      closed: new Promise((r) => p.once('close', () => r())),
    };
    p.stdout!.resume();
    p.stderr!.setEncoding('utf8');
    p.stderr!.on('data', (c: string) => (s.err += c));
    return s;
  }
  async function within<T>(pr: Promise<T>, ms: number, what: string): Promise<T> {
    let t: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        pr,
        new Promise<never>((_, rej) => (t = setTimeout(() => rej(new Error(`${ms}ms 안에 ${what}`)), ms))),
      ]);
    } finally {
      clearTimeout(t);
    }
  }
  const readPid = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim() : '');
  /** 표준 오류를 읽던 쪽이 죽는다 — 이쪽 끝(파이프 읽는 쪽)을 닫는다. 스크립트의 다음 알림은 EPIPE(무시 안 했으면 SIGPIPE). */
  const dropStderr = (s: Started) => s.p.stderr!.destroy();
  /** 이 묶음이 만든 임시 자리 — 끝에 지운다 */
  const made: string[] = [];
  const dir = (prefix = 'rom-pipe-') => {
    const d = mkdtempSync(join(tmpdir(), prefix));
    made.push(d);
    return d;
  };
  after(() => {
    for (const d of made) rmSync(d, { recursive: true, force: true });
  });
  const finish = (s: Started, pids: string[]) => {
    proxyGate = null;
    if (s.p.exitCode === null && s.p.signalCode === null) killTree(s.p.pid);
    for (const pid of pids) if (pid) killMsys(pid);
    const c = claimOf(B);
    if (c && (c.status === 'held' || c.status === 'queued'))
      forceRelease({ machine: 'mac', claimId: c.id }, { ip: '127.0.0.1', ua: 'test' });
  };
  /** 스크립트가 끝난 뒤 — 명령이 끝났고 표준 출력을 쥔 프로세스가 하나도 없다('close'). */
  async function nothingLeft(s: Started, child: string) {
    await until(() => !alive(child), 3_000).catch(() => assert.fail(`명령(pid ${child})이 잠금 없이 남았다`));
    await within(s.closed, 5_000, "'close' 가 안 왔다 — 표준 출력을 쥔 프로세스가 남았다");
  }

  test('⭐ 표준 오류를 읽던 쪽이 죽은 뒤 잠금을 잃으면(강제 해제) — 그래도 자기 명령을 끝내고 6 · 남는 프로세스 0', async () => {
    const d = dir();
    const pidFile = posix(join(d, 'child.pid'));
    const s = start([B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], {
      HUB: base,
      ...FAST,
    });
    try {
      await until(() => claimOf(B)?.status === 'held' && readPid(pidFile) !== '' && s.err.includes('HELD'));
      const child = readPid(pidFile);
      dropStderr(s);
      assert.ok(forceRelease({ machine: 'mac', claimId: claimOf(B)!.id }, { ip: '127.0.0.1', ua: 'test' }).ok);
      const code = await within(s.exited, 15_000, '스크립트가 끝나지 않았다');
      assert.equal(code, 6, `종료 ${code} — 알림을 쓰다 죽었나(3328 · 141 = SIGPIPE)`);
      await nothingLeft(s, child);
      assert.equal(claimOf(B)?.status, 'forced', '강제 해제 그대로(스크립트는 풀지 않는다)');
    } finally {
      finish(s, [readPid(pidFile)]);
    }
  });

  test('⭐ 표준 오류를 읽던 쪽이 죽은 뒤 401 이 임대 끝 − 여유까지 이어지면 — 그래도 명령을 끝내고 6 · 남는 프로세스 0', async () => {
    const d = dir();
    const pidFile = posix(join(d, 'child.pid'));
    const tok = `rom-pipe-${sha(String(Math.random())).slice(0, 12)}`;
    writeFileSync(join(d, 'tok'), `${tok}\n`);
    const s = start([B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $$ > ${pidFile}; exec sleep 30`], {
      HUB: proxyBase,
      HOME: posix(d),
      HUB_TOKEN_FILE: posix(join(d, 'tok')),
      ...FAST,
      // 임대 60초 − 여유 52초 = 마지막 성공 연장 8초 뒤에 끝낸다
      RUN_ON_MACHINE_LEASE_MIN: '1',
      RUN_ON_MACHINE_LOGIN_MARGIN_S: '52',
    });
    try {
      await until(() => claimOf(B)?.status === 'held' && readPid(pidFile) !== '');
      await until(() => extendedCount(claimOf(B)!.id) >= 1);
      const child = readPid(pidFile);
      proxyGate = `someone-else-${tok}`; // 이 실행의 토큰은 이제 안 받는다
      await until(() => s.err.includes('LOGIN_REQUIRED'));
      dropStderr(s); // 처음 줄(LOGIN_REQUIRED)까지는 읽었다 — 끝내는 길(login_lost)의 알림이 끊긴 파이프에 간다
      const code = await within(s.exited, 20_000, '스크립트가 끝나지 않았다');
      assert.equal(code, 6, `종료 ${code} — 알림을 쓰다 죽었나(3328 · 141 = SIGPIPE)`);
      await nothingLeft(s, child);
      assert.equal(claimOf(B)?.status, 'held', '풀지 않는다(풀기도 401) — 허브의 잠금은 임대 끝까지 남는다');
    } finally {
      finish(s, [readPid(pidFile)]);
    }
  });

  test('⭐ 표준 오류를 읽던 쪽이 죽은 뒤 종료 신호(TERM) — 명령을 끝내고 풀고 143 · 머리 파일 자리도 지운다', async () => {
    const d = dir();
    const tmp = dir('rom-pipe-tmp-');
    const pidFile = posix(join(d, 'child.pid'));
    const ppidFile = posix(join(d, 'script.pid'));
    writeFileSync(join(d, 'tok'), `rom-pipe-${sha(String(Math.random())).slice(0, 12)}\n`);
    const s = start(
      [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `echo $PPID > ${ppidFile}; echo $$ > ${pidFile}; exec sleep 30`],
      { HUB: base, HOME: posix(d), HUB_TOKEN_FILE: posix(join(d, 'tok')), TMPDIR: posix(tmp), ...FAST },
    );
    try {
      await until(() => claimOf(B)?.status === 'held' && readPid(pidFile) !== '' && readPid(ppidFile) !== '');
      const child = readPid(pidFile);
      dropStderr(s);
      // 스크립트(MSYS pid = 명령의 $PPID)에 TERM — Node 의 kill 은 Windows 에서 TerminateProcess 라 trap 이 안 돈다
      spawnSync(BASH, ['-c', `kill -TERM ${readPid(ppidFile)}`]);
      const code = await within(s.exited, 15_000, '스크립트가 끝나지 않았다');
      assert.equal(code, 143, `종료 ${code} — RELEASED 알림을 쓰다 죽었나(3328 · 141 = SIGPIPE)`);
      await nothingLeft(s, child);
      assert.equal(claimOf(B)?.status, 'released', '풀었다');
      assert.deepEqual(readdirSync(tmp), [], '머리 파일 자리(mktemp -d)를 끝날 때 지웠다(EXIT trap 까지 돌았다)');
    } finally {
      finish(s, [readPid(pidFile)]);
    }
  });

  test('⭐ 명령은 SIGPIPE 무시를 물려받지 않는다 — 파이프 앞 프로그램(yes | head)이 그대로 신호로 끝난다', async () => {
    const st = posix(join(dir(), 'yes.status'));
    const probe = 'yes | head -n 1 > /dev/null; echo "${PIPESTATUS[0]}"';
    const direct = spawnSync(BASH, ['-c', probe]).stdout.toString().trim();
    assert.equal(direct, '141', `이 셸에서 바로 돌리면 yes 는 SIGPIPE 로 끝난다(128 + 13) — ${direct}`);
    const r = await runBash(runScript, [B, 'mac', 'exclusive', '5', '--', 'bash', '-c', `${probe} > ${st}`], {
      HUB: base,
      ...FAST,
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(
      readFileSync(st, 'utf8').trim(),
      direct,
      '스크립트 아래에서도 같아야 한다 — 1 이면 무시를 물려받아 yes 가 쓰기 오류로 끝났다',
    );
  });
});
