// 머신 잠금 시계(src/machines/clock.ts · 깨어남 B4 · 10-23) — machines.test.ts 의 깨어남 시험(잠금 · 줄 유예의 흐름)이 안 밟던 칸
// (리포트 #2211 판별력 · 11-14 묶음 M · 돌연변이 audit3-m-machines):
//   ① 경계 — 벽시계가 RESUME_GAP_MS 만큼 건너뛴 것은 잠이 아니다 · 1ms 더 넘어야 깨어남 · 1분씩 걷는 시계는 아무리 걸어도 잠이 아니다 ·
//      판정이 바닥을 읽을 때(bootAtMs) 먼저 시계를 본다(깬 뒤 첫 판정이 15초 타이머보다 앞서도)
//   ② 깨어남 줄 = 멈춘 분(반올림) · 유예 분 · 유예가 끝나는 현지 시각(HH:MM)
//   ③ 바닥 = max(기동, 깨어남) — 깨어남이 기동보다 앞이면 기동
//   ④ 시험 시계 + 깨어남 감지 끔(옛 시험들의 시계 밀기)은 잠이 아니다 · 시계를 바꾸면 깨어남 기록을 지우고 그 시계로 다시 잰다
//   ⑤ 확인 타이머가 프로세스를 붙잡지 않는다(unref — 이 모듈을 실은 스크립트 · 시험이 그대로 끝난다)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { BOOT_GRACE_MS } from '../src/machines/rules';
import { bootAtMs, noteClock, RESUME_GAP_MS, setClockForTest } from '../src/machines/clock';
import { setLogSinksForTest } from '../src/util/log';

const MIN = 60_000;
let T = Date.parse('2026-11-14T01:00:00.000Z');
const BOOT = T - 24 * 60 * MIN;
after(() => setClockForTest(null));

/** fn 이 도는 동안 찍힌 로그 줄 */
function logsOf(fn: () => unknown): string[] {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => void lines.push(l), err: (l) => void lines.push(l) });
  try {
    fn();
  } finally {
    restore();
  }
  return lines;
}
const pad = (n: number) => String(n).padStart(2, '0');

test('① 경계 — 딱 RESUME_GAP_MS 는 잠이 아니다 · 1ms 더 넘으면 깨어남(바닥 = 그 순간) · 1분씩 걷는 시계는 잠이 아니다 · 판정이 먼저 시계를 본다', () => {
  setClockForTest({ now: () => T, bootAt: BOOT, resume: true });
  const walk = logsOf(() => {
    for (let i = 0; i < 10; i++) {
      T += MIN;
      noteClock();
    }
  });
  assert.deepEqual(walk, [], '1분씩 10번 — 잠이 아니다(앞서 본 때부터 잰다)');
  T += RESUME_GAP_MS;
  assert.deepEqual(logsOf(() => assert.equal(bootAtMs(), BOOT)), [], '딱 RESUME_GAP_MS 는 잠이 아니다');
  T += RESUME_GAP_MS + 1;
  let floor = 0;
  const woke = logsOf(() => (floor = bootAtMs())); // 타이머(noteClock)보다 판정이 먼저 — 판정이 시계를 본다
  assert.equal(woke.length, 1, '깨어남 한 줄');
  assert.equal(floor, T, '바닥 = 깨어난 순간');
});

test('② 깨어남 줄 = 멈춘 분(반올림) · 유예 분 · 유예가 끝나는 현지 시각', () => {
  setClockForTest({ now: () => T, bootAt: BOOT, resume: true });
  T += 95.6 * MIN;
  const lines = logsOf(() => noteClock());
  const until = new Date(T + BOOT_GRACE_MS);
  assert.deepEqual(lines, [`[Machines] 깨어남: 멈춤 96분 — 쥔 잠금 · 줄 유예 ${BOOT_GRACE_MS / MIN}분(~${pad(until.getHours())}:${pad(until.getMinutes())})`]);
});

test('③ 바닥 = max(기동, 깨어남) — 깨어남이 기동보다 앞이면 기동', () => {
  const lateBoot = T + 60 * MIN;
  setClockForTest({ now: () => T, bootAt: lateBoot, resume: true });
  T += RESUME_GAP_MS + 1;
  assert.equal(logsOf(() => noteClock()).length, 1, '깨어남은 적었다');
  assert.equal(bootAtMs(), lateBoot, '깨어남(앞)이 아니라 기동(뒤)이 바닥');
});

test('④ 시험 시계 + 깨어남 감지 끔은 잠이 아니다 · 시계를 바꾸면 깨어남 기록을 지우고 그 시계로 다시 잰다', () => {
  setClockForTest({ now: () => T, bootAt: BOOT }); // 옛 시험들 — 시계를 시간 단위로 민다
  T += 8 * 60 * MIN;
  assert.deepEqual(logsOf(() => noteClock()), [], '시계 밀기는 잠이 아니다');
  assert.equal(bootAtMs(), BOOT);
  setClockForTest({ now: () => T, bootAt: BOOT, resume: true });
  T += 8 * 60 * MIN;
  logsOf(() => noteClock());
  assert.equal(bootAtMs(), T, '깨어남');
  setClockForTest({ now: () => T, bootAt: BOOT, resume: true });
  assert.equal(bootAtMs(), BOOT, '시계를 바꿨는데 깨어남 기록이 남았다(다음 시험에 샌다)');
  const ahead = T + 8 * 60 * MIN;
  setClockForTest({ now: () => ahead, bootAt: BOOT, resume: true }); // 다른 시각의 시계로 — 바꾼 차이는 잠이 아니다
  assert.deepEqual(logsOf(() => noteClock()), [], '시계를 바꾼 차이를 잠으로 봤다');
  assert.equal(bootAtMs(), BOOT);
});

test('⑤ 확인 타이머가 프로세스를 붙잡지 않는다(unref — 이 모듈을 실은 스크립트 · 시험이 그대로 끝난다)', () => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(__dirname, '..', 'src', 'machines', 'clock.ts')], {
    encoding: 'utf8',
    env,
    timeout: 20_000,
    windowsHide: true,
  });
  assert.equal(r.error, undefined, `20초 안에 안 끝났다 — 타이머가 프로세스를 붙잡는다(${String(r.error)})`);
  assert.equal(r.status, 0, r.stderr);
});
