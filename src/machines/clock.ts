// 머신 잠금의 시계 — store.ts(판정·쓰기)와 signals.ts(생존 신호)가 **같은 시계**를 본다.
// 시험은 시각을 밀어 경계를 밟는다(setClockForTest) — 신호와 판정이 다른 시계를 보면 "신호가 임대 안에 있나"를
// 시험으로 밟을 수 없다. 그래서 store.ts 안에 있던 것을 여기로 옮겼다(store.ts 가 그대로 다시 내보낸다).
//
// ── 깨어남(B4 · 2026-10-23) ─────────────────────────────────────────────────────────────
// 유예(D8)의 바닥은 "허브가 손님을 못 받던 동안이 끝난 순간"이어야 한다. 기동 시각만 보면 **프로세스가 그대로인 채
// 기계가 잠들었다 깨는 경우**(로그오프 없이 절전 — 시작 메뉴 절전 · 전원 버튼 · 덮개)에 바닥이 오래전 기동이라,
// 깬 뒤 첫 판정이 쥔 잠금을 곧바로 만료시키고 줄도 시간 초과시킨다 — 그동안 쥔 쪽은 연장 신호를 보낼 수 없었다.
// 이 PC 의 실제 운영(10-01~10-23 · 절전 7번 모두 2~3초 전 로그오프 → pm2 째 죽고 다시 뜸)에선 아직 안 났다.
// 그래서 벽시계가 RESUME_GAP_MS 넘게 건너뛰면(그동안 이 프로세스가 한 번도 돌지 못했다 = 잠들었거나 얼었다)
// 그 순간을 깨어남으로 보고 바닥 = max(기동, 깨어남). 확인은 둘 — 판정이 바닥을 읽을 때(`bootAtMs`) 그리고
// CLOCK_TICK_MS 마다 도는 타이머(unref — 프로세스를 붙잡지 않는다). 그래서 깬 뒤 첫 판정보다 늦게 알아챌 일이 없다.
// ⚠️ 허브가 2분 넘게 얼어도 같은 유예가 걸린다 — 그동안 신호를 못 받았으니 그쪽이 맞다.
// ⚠️ 단조 시계(hrtime)와 벽시계의 차이로 재지 않는다 — Windows 에서 절전 중 단조 시계가 흐르는지가 판마다 다르다.

import { BOOT_GRACE_MS } from './rules';
import { log, guardJob } from '../util/log';
import { EV } from '../util/log-events';

// 기동 시각 = 이 프로세스가 뜬 순간(유예 D8 의 바닥).
const PROCESS_BOOT_AT = Date.now() - Math.round(process.uptime() * 1000);
/** 벽시계가 이만큼 넘게 건너뛰면 깨어남으로 본다(타이머 간격의 8배 · 1분 쓸기보다 길게). */
export const RESUME_GAP_MS = 2 * 60 * 1000;
/** 깨어남 확인 타이머 간격. */
export const CLOCK_TICK_MS = 15 * 1000;

let testNow: (() => number) | null = null;
let testBootAt: number | null = null;
/** 시험에서 깨어남 감지를 켰나 — 시계를 시간 단위로 미는 옛 시험들은 끄고(그 밀기는 잠이 아니다) 켠 시험만 잰다. */
let testResume = false;
let lastTickAt = Date.now();
let resumeAt: number | null = null;

export const nowMs = (): number => (testNow ? testNow() : Date.now());

/** 지금 시각을 본다 — 앞서 본 뒤 RESUME_GAP_MS 넘게 지났으면 깨어남으로 기록하고 로그 한 줄. */
export function noteClock(now: number = nowMs()): void {
  if (testNow && !testResume) return;
  const gap = now - lastTickAt;
  lastTickAt = now;
  if (gap <= RESUME_GAP_MS) return;
  resumeAt = now;
  const until = new Date(now + BOOT_GRACE_MS);
  const hhmm = `${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}`;
  log(EV.machines.woke, { gapMin: Math.round(gap / 60000), graceMin: BOOT_GRACE_MS / 60000, hhmm });
}

/** 유예(D8)의 바닥 = max(기동, 깨어남). 판정마다 읽으므로 여기서 먼저 시계를 본다. */
export const bootAtMs = (): number => {
  noteClock();
  const base = testBootAt ?? PROCESS_BOOT_AT;
  return resumeAt !== null && resumeAt > base ? resumeAt : base;
};

/** ⚠️ 시험 전용 — 운영 코드는 부르지 않는다. null 이면 실제 시계로 돌아간다. resume=true 면 깨어남 감지를 시험 시계로 잰다. */
export function setClockForTest(c: { now?: () => number; bootAt?: number; resume?: boolean } | null): void {
  testNow = c?.now ?? null;
  testBootAt = c?.bootAt ?? null;
  testResume = c?.resume ?? false;
  lastTickAt = nowMs();
  resumeAt = null;
}

setInterval(guardJob('machines-clock', () => noteClock(), EV.job.failed), CLOCK_TICK_MS).unref();
