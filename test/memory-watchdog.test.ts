// 메모리 상한 감시(10-28 · 소유자 "허브 안 감시만") — 상한을 잇따라 넘으면 shutdown 으로 스스로 끝난다 → pm2 autorestart 가 다시 띄운다.
// 규칙 · 까닭(pm2 max_memory_restart 는 이 PC 에서 메모리를 못 잰다 — wmic 없음) = src/util/memory-watchdog.ts 머리.
//
// §1 판단(타이머 없이 표본을 손으로 넣는다) · §2 env · §3 진짜 허브가 정말 내려가나(shutdown 길 — DB 를 닫고 0 으로 끝난다).
import './setup-testdb';
import { TEST_DB_PATH, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createMemoryWatchdog,
  memoryWatchdogConfig,
  MEMORY_LIMIT_DEFAULT_MB,
  MEMORY_CHECK_DEFAULT_MS,
  MEMORY_GRACE_DEFAULT_MS,
  type MemoryWatchdogConfig,
} from '../src/util/memory-watchdog';

const MB = 1024 * 1024;
const cfg: MemoryWatchdogConfig = {
  limitMb: 400,
  intervalMs: 60_000,
  graceMs: 30 * 60_000,
  need: 3,
};

/** 표본(MB)을 차례로 넣는 감시 — uptime 은 표본마다 바꿀 수 있다 */
function harness(c: MemoryWatchdogConfig = cfg, uptime = 2 * 60 * 60_000) {
  let rss = 0;
  let up = uptime;
  const logs: string[] = [];
  let fired = 0;
  const tick = createMemoryWatchdog(c, {
    rssBytes: () => rss * MB,
    uptimeMs: () => up,
    log: (l) => logs.push(l),
    onLimit: () => fired++,
  });
  const feed = (...mbs: number[]) => mbs.forEach((m) => ((rss = m), tick()));
  return { feed, logs, fired: () => fired, setUptime: (ms: number) => (up = ms) };
}

describe('§1 판단 — 잇따라 3번 넘어야 · 밑이면 다시 · 기동 30분 안은 알리기만 · 한 번만', () => {
  test('상한 밑이면 아무것도 안 한다(로그도 없다)', () => {
    const h = harness();
    h.feed(150, 180, 399, 400);
    assert.equal(h.fired(), 0);
    assert.deepEqual(h.logs, []);
  });

  test('⭐ 상한과 같으면 넘긴 것이 아니다(> 만)', () => {
    const h = harness();
    h.feed(400, 400, 400, 400);
    assert.equal(h.fired(), 0);
  });

  test('⭐ 3번 잇따라 넘으면 내려간다 — 셋째 표본에서', () => {
    const h = harness();
    h.feed(401, 450);
    assert.equal(h.fired(), 0, '두 번으로는 안 내려간다(GC 직전 순간 값)');
    h.feed(500);
    assert.equal(h.fired(), 1);
    assert.match(h.logs.at(-1) ?? '', /스스로 내려간다/);
    assert.match(h.logs.join('\n'), /\(1\/3\)[\s\S]*\(2\/3\)/, '넘길 때마다 몇 번째인지 남긴다');
  });

  test('⭐ 한 번이라도 밑으로 오면 다시 센다', () => {
    const h = harness();
    h.feed(420, 430, 390, 420, 430);
    assert.equal(h.fired(), 0, '넘김 2 → 밑 → 넘김 2 는 잇따른 3번이 아니다');
    assert.ok(h.logs.some((l) => /밑으로 돌아왔다\(넘김 2번에서 멈춤\)/.test(l)));
    h.feed(440);
    assert.equal(h.fired(), 1);
  });

  test('⭐ 내려가는 것은 한 번뿐 — shutdown 이 도는 동안 표본이 또 와도 다시 안 부른다', () => {
    const h = harness();
    h.feed(500, 500, 500, 500, 500, 500);
    assert.equal(h.fired(), 1);
  });

  test('⭐ 기동 30분 안이면 내려가지 않고 한 번만 알린다 → 30분이 지나도 넘고 있으면 그때 내려간다', () => {
    const h = harness(cfg, 5 * 60_000);
    h.feed(500, 500, 500, 500, 500);
    assert.equal(h.fired(), 0, '되풀이 재기동(pm2 max_restarts 10)을 막는다');
    assert.equal(h.logs.filter((l) => /내려가지 않는다/.test(l)).length, 1, '알림은 한 번');
    h.setUptime(31 * 60_000);
    h.feed(500);
    assert.equal(h.fired(), 1);
  });

  test('기동 30분 안에 알린 뒤 밑으로 왔다가 다시 넘으면 다시 알린다', () => {
    const h = harness(cfg, 5 * 60_000);
    h.feed(500, 500, 500, 100, 500, 500, 500);
    assert.equal(h.logs.filter((l) => /내려가지 않는다/.test(l)).length, 2);
    assert.equal(h.fired(), 0);
  });
});

describe('§2 env — 기본 400MB · 0 = 끔 · 숫자가 아니면 기본값', () => {
  test('아무것도 없으면 400MB · 60초 · 30분 · 3번', () => {
    const c = memoryWatchdogConfig({});
    assert.deepEqual(c, {
      limitMb: MEMORY_LIMIT_DEFAULT_MB,
      intervalMs: MEMORY_CHECK_DEFAULT_MS,
      graceMs: MEMORY_GRACE_DEFAULT_MS,
      need: 3,
    });
    assert.equal(MEMORY_LIMIT_DEFAULT_MB, 400, '소유자가 정한 값(10-28)');
  });

  test('HUB_MEMORY_LIMIT_MB=0 → 꺼짐(null) · 250 → 250', () => {
    assert.equal(memoryWatchdogConfig({ HUB_MEMORY_LIMIT_MB: '0' }), null);
    assert.equal(memoryWatchdogConfig({ HUB_MEMORY_LIMIT_MB: '250' })?.limitMb, 250);
  });

  test('숫자가 아니거나 음수면 기본값 + ignored(기동 줄에 알린다 — 조용히 꺼지지 않는다)', () => {
    for (const v of ['abc', '-5', 'NaN']) {
      const c = memoryWatchdogConfig({ HUB_MEMORY_LIMIT_MB: v });
      assert.equal(c?.limitMb, 400, v);
      assert.equal(c?.ignored, v);
    }
  });

  test('주기 · 유예 env', () => {
    const c = memoryWatchdogConfig({ HUB_MEMORY_CHECK_MS: '150', HUB_MEMORY_GRACE_MS: '0' });
    assert.equal(c?.intervalMs, 150);
    assert.equal(c?.graceMs, 0);
    assert.equal(
      memoryWatchdogConfig({ HUB_MEMORY_CHECK_MS: '0' })?.intervalMs,
      MEMORY_CHECK_DEFAULT_MS,
      '0ms 주기는 받지 않는다',
    );
  });
});

// ─── §3 진짜 허브 ───────────────────────────────────────────────────────────────────────
async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}
const filesDir = mkdtempSync(join(tmpdir(), 'mem-watchdog-files-'));
after(() => {
  for (const d of [filesDir, TEST_TMP_DIR]) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  }
});

describe('§3 진짜 허브 — 상한을 넘기면 shutdown 으로 스스로 끝난다(pm2 autorestart 가 다시 띄울 꼴)', () => {
  test('⭐ 상한 1MB · 150ms 마다 · 유예 0 → 넘김 1/3 · 2/3 · "스스로 내려간다" → DB 닫고 0 으로 끝남', async () => {
    const hub = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      env: {
        ...process.env,
        DB_PATH: TEST_DB_PATH,
        PORT_MCP: String(await freePort()),
        PORT_API: String(await freePort()),
        HUB_FILES_DIR: filesDir,
        HUB_TLS: 'off',
        HUB_MEMORY_LIMIT_MB: '1',
        HUB_MEMORY_CHECK_MS: '150',
        HUB_MEMORY_GRACE_MS: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    hub.stdout?.setEncoding('utf8');
    hub.stderr?.setEncoding('utf8');
    hub.stdout?.on('data', (c: string) => (log += c));
    hub.stderr?.on('data', (c: string) => (log += c));
    const code = await new Promise<number | null>((resolve, reject) => {
      const t = setTimeout(() => {
        hub.kill();
        reject(new Error(`60초 안에 안 내려갔다:\n${log}`));
      }, 60_000);
      hub.on('exit', (c) => {
        clearTimeout(t);
        resolve(c);
      });
    });
    assert.match(log, /\[Mem\] 메모리 상한 감시: rss > 1MB 가 3번 잇따르면/, '기동 줄');
    assert.match(log, /\(1\/3\)[\s\S]*\(2\/3\)[\s\S]*스스로 내려간다/, '세 번 센 뒤에 내려간다');
    assert.match(log, /Shutting down \(memory-limit\)/, 'index.ts 의 shutdown 을 탔다');
    assert.match(log, /DB checkpointed and closed\./, 'WAL 을 접고 DB 를 닫았다');
    assert.equal(
      code,
      0,
      `끝 코드 0(pm2 autorestart 는 코드와 상관없이 다시 띄운다):\n${log.slice(-2000)}`,
    );
  });
});
