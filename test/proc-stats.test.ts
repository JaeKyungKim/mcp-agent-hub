// `[Proc]` 자원 줄 — 판정은 순수 함수(src/util/proc-stats.ts). 계약:
//   ① CPU 는 **직전 표본 이후**의 사용량 ÷ 흐른 시간(가동 이래 누적이 아니다)
//   ② 루프 지연은 창마다 **비운다**(안 비우면 max 가 가동 이래 최댓값이 된다) · 측정 간격을 뺀다
//   ③ 표본이 없던 창의 히스토그램 값(쓰레기)은 싣지 않는다
//   ④ 메모리는 MiB 반올림 · TCP 소켓은 `TCPSocketWrap` 만 센다
// 진짜 허브가 세션 0 에서도 이 줄을 찍는지는 test/hub-discovery.test.ts.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  createProcSampler,
  formatProcStats,
  nodeProcSources,
  type LoopHistogram,
  type ProcSources,
} from '../src/util/proc-stats';

const MiB = 1024 * 1024;

function fakeSources() {
  let cpu = { user: 1_000_000, system: 500_000 };
  let at = 10_000;
  let resets = 0;
  const loop = {
    p99: 41e6,
    max: 220e6,
    count: 250,
    percentile(p: number) {
      assert.equal(p, 99);
      return this.p99;
    },
    reset() {
      resets++;
      this.count = 0;
    },
  };
  const src: ProcSources = {
    memoryUsage: () => ({
      rss: 412.4 * MiB,
      heapTotal: 220.6 * MiB,
      heapUsed: 180.49 * MiB,
      external: 30 * MiB,
      arrayBuffers: 2.2 * MiB,
    }),
    cpuUsage: () => ({ ...cpu }),
    now: () => at,
    uptimeMs: () => 2 * 3600_000 + 5 * 60_000,
    loop: loop as unknown as LoopHistogram,
    loopResolutionMs: 20,
    resources: () => [
      'TCPServerWrap',
      'TCPSocketWrap',
      'TCPSocketWrap',
      'Timeout',
      'IntervalHistogram',
    ],
  };
  return {
    src,
    loop,
    resets: () => resets,
    advance(ms: number, userUs: number, systemUs: number) {
      at += ms;
      cpu = { user: cpu.user + userUs, system: cpu.system + systemUs };
    },
  };
}

describe('[Proc] 표본 — createProcSampler', () => {
  test('CPU = 직전 표본 이후 사용량 ÷ 흐른 시간 (누적 아님)', () => {
    const f = fakeSources();
    const sample = createProcSampler(f.src);
    f.advance(10_000, 60_000, 40_000); // 10초 동안 100ms → 1%
    assert.equal(sample().cpuPct, 1);
    f.advance(5_000, 500_000, 0); // 그다음 5초 동안 500ms → 10% (가동 이래 누적이면 4% 가 나온다)
    assert.equal(sample().cpuPct, 10);
  });

  test('루프 지연 — 측정 간격(20ms)을 빼고 ms 로 · 표본마다 비운다', () => {
    const f = fakeSources();
    const sample = createProcSampler(f.src);
    const s = sample();
    assert.equal(s.loopP99Ms, 21); // 41ms - 20ms
    assert.equal(s.loopMaxMs, 200); // 220ms - 20ms
    assert.equal(f.resets(), 1, '창마다 비우지 않으면 max 가 가동 이래 최댓값이 된다');
    sample();
    assert.equal(f.resets(), 2);
  });

  test('표본이 없던 창의 히스토그램 값은 싣지 않는다 (실측: 빈 히스토그램 p99=511ns)', () => {
    const f = fakeSources();
    f.loop.count = 0;
    f.loop.p99 = 511;
    f.loop.max = 0;
    const s = createProcSampler(f.src)();
    assert.equal(s.loopP99Ms, undefined);
    assert.equal(s.loopMaxMs, undefined);
    assert.equal(f.resets(), 1, '빈 창이어도 비운다');
  });

  test('메모리는 MiB 반올림 · 자원 수와 TCP 소켓 수', () => {
    const s = createProcSampler(fakeSources().src)();
    assert.deepEqual(
      [s.rssMB, s.heapUsedMB, s.heapTotalMB, s.externalMB, s.arrayBuffersMB],
      [412, 180, 221, 30, 2],
    );
    assert.equal(s.resources, 5);
    assert.equal(s.tcp, 2, 'TCPServerWrap(듣는 포트)는 소켓이 아니다');
  });
});

describe('[Proc] 한 줄 — formatProcStats', () => {
  test('형식 고정 — 운영 로그를 grep 으로 읽는다', () => {
    const f = fakeSources();
    const sample = createProcSampler(f.src);
    f.advance(10_000, 60_000, 40_000);
    assert.equal(
      formatProcStats(sample()),
      'rss=412MB · heap=180/221MB · ext=30MB(ab=2MB) · cpu=1.0% · loop p99=21ms max=200ms · res=5(tcp=2) · up=2h5m',
    );
  });

  test('루프·자원 정보가 없으면 그 칸만 빠진다', () => {
    const f = fakeSources();
    delete f.src.loop;
    delete f.src.resources;
    assert.equal(
      formatProcStats(createProcSampler(f.src)()),
      'rss=412MB · heap=180/221MB · ext=30MB(ab=2MB) · cpu=0.0% · up=2h5m',
    );
  });
});

describe('[Proc] 실제 프로세스 값 — nodeProcSources', () => {
  test('값이 실재한다 (메모리 > 0 · 루프 히스토그램 · 자원 목록에 TCP 이름 체계)', async () => {
    const src = nodeProcSources();
    const sample = createProcSampler(src);
    // 루프 표본이 생길 때까지 기다린다(상한 5초 · sample() 은 히스토그램을 비우므로 count 만 본다). 고정 120ms 는 전체 시험의
    // 부하에서 타이머가 늦어 가끔 표본 0 이었다(10-28 · 전체 1,693 중 1 · 혼자는 통과). 히스토그램이 안 켜졌으면 5초 뒤에도 0 이다.
    const deadline = Date.now() + 5_000;
    while ((src.loop?.count ?? 0) === 0 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    const s = sample();
    assert.ok(s.rssMB > 0 && s.heapUsedMB > 0, JSON.stringify(s));
    assert.ok(s.cpuPct >= 0);
    assert.ok(
      s.loopMaxMs !== undefined,
      '5초 동안 루프 표본이 하나도 없다 — 히스토그램이 안 켜졌다',
    );
    assert.ok(typeof s.resources === 'number' && s.resources > 0);
    assert.ok(s.uptimeMs > 0);
  });
});
