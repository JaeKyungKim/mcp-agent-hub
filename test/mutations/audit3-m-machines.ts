// 3차 점검 묶음 M — 판별력(리포트 #2211 · 11-14): 머신 잠금 시계(src/machines/clock.ts · 깨어남 B4)와 기간 이력(src/machines/history.ts)에
// 돌연변이 근거가 0 이었다(history 의 날짜 검사 한 줄은 묶음 audit3-j-machines M7 이 본다 — 여기서는 그 밖).
// 지키는 것: 깨어남 경계 · 앞서 본 때부터 잰다 · 판정이 먼저 시계를 본다 · 바닥 = max(기동, 깨어남) · 시험 시계 밀기는 잠이 아니다 · 시계를 바꾸면
//   기록을 지우고 다시 잰다 · 깨어남 줄 · 타이머 unref / 못 읽는 시각 = null · 한도와 같은 크기는 그대로 · 사건만 뺀 안내 · 최소 1건 · 0건은 0건.
// 시험 = test/machines-clock.test.ts(11-14 새로) · test/machines-history.test.ts(F1 · F5 · F6 은 옛 시험이 놓쳐 11-14 에 더했다).
// 목록에 없는 것: `YYYY-MM-DD` 를 현지 자정 대신 Date.parse(UTC 자정)로 — UTC 시간대 PC 에서는 같은 값이라 같은 뜻(허브 PC 는 KST 라 잡히지만
//   시간대에 따라 놓침이 되는 돌연변이는 넣지 않는다 · 기존 시험 "YYYY-MM-DD = 허브 현지 자정"이 그 자리를 본다) · 타이머가 noteClock 을 안
//   부르게(15초 실제 시간을 기다려야 한다).
// 돌리기 = npm run mutate -- audit3-m-machines
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const CLOCK = 'src/machines/clock.ts';
const HISTORY = 'src/machines/history.ts';
const T_CLOCK = ['test/machines-clock.test.ts'];
const T_HISTORY = ['test/machines-history.test.ts'];

export default {
  about: '3차 점검 묶음 M 판별력 — 머신 잠금 시계(깨어남 경계 · 바닥 · 시험 시계 · 줄 · unref)와 기간 이력(시각 읽기 · 한도 맞추기 · 리포트 #2211)',
  tests: [...T_CLOCK, ...T_HISTORY],
  mutations: [
    {
      id: 'C1',
      name: '딱 RESUME_GAP_MS 건너뛴 것도 깨어남으로',
      edits: [{ file: CLOCK, from: '  if (gap <= RESUME_GAP_MS) return;', to: '  if (gap < RESUME_GAP_MS) return;' }],
      tests: T_CLOCK,
      expect: [/^① 경계/],
    },
    {
      id: 'C2',
      name: '깨어남 감지를 끈 시험 시계의 밀기도 잠으로(옛 시험들이 거짓 유예를 받는다)',
      edits: [{ file: CLOCK, from: '  if (testNow && !testResume) return;' + NL, to: '' }],
      tests: T_CLOCK,
      expect: [/^④ 시험 시계/],
    },
    {
      id: 'C3',
      name: '앞서 본 때를 안 고친다(1분씩 걷는 시계가 3분째에 잠이 된다)',
      edits: [{ file: CLOCK, from: '  lastTickAt = now;' + NL, to: '' }],
      tests: T_CLOCK,
      expect: [/^① 경계/],
    },
    {
      id: 'C4',
      name: '깨어남을 기록하지 않는다(유예 바닥이 오래전 기동 그대로)',
      edits: [{ file: CLOCK, from: '  resumeAt = now;' + NL, to: '' }],
      tests: T_CLOCK,
      expect: [/^① 경계/],
    },
    {
      id: 'C5',
      name: '바닥 = 깨어남(기동보다 앞이어도)',
      edits: [
        {
          file: CLOCK,
          from: '  return resumeAt !== null && resumeAt > base ? resumeAt : base;',
          to: '  return resumeAt !== null ? resumeAt : base;',
        },
      ],
      tests: T_CLOCK,
      expect: [/^③ 바닥/],
    },
    {
      id: 'C6',
      name: '판정이 바닥을 읽을 때 시계를 먼저 안 본다(깬 뒤 첫 판정이 타이머보다 앞서면 잠금을 바로 만료)',
      edits: [
        {
          file: CLOCK,
          from: '  noteClock();' + NL + '  const base = testBootAt ?? PROCESS_BOOT_AT;',
          to: '  const base = testBootAt ?? PROCESS_BOOT_AT;',
        },
      ],
      tests: T_CLOCK,
      expect: [/^① 경계/],
    },
    {
      id: 'C7',
      name: '시험 시계를 바꿔도 깨어남 기록이 남는다(다음 시험에 샌다)',
      edits: [{ file: CLOCK, from: '  resumeAt = null;' + NL, to: '' }],
      tests: T_CLOCK,
      expect: [/^④ 시험 시계/],
    },
    {
      id: 'C8',
      name: '시험 시계를 바꿔도 앞서 본 때를 그대로(바꾼 차이를 잠으로)',
      edits: [{ file: CLOCK, from: '  lastTickAt = nowMs();' + NL, to: '' }],
      tests: T_CLOCK,
      expect: [/^④ 시험 시계/],
    },
    {
      id: 'C9',
      name: '깨어남 줄의 유예 끝 시각이 깨어난 시각 그대로',
      edits: [{ file: CLOCK, from: '  const until = new Date(now + BOOT_GRACE_MS);', to: '  const until = new Date(now);' }],
      tests: T_CLOCK,
      expect: [/^② 깨어남 줄/],
    },
    {
      id: 'C10',
      name: '깨어남 줄의 멈춘 분을 내림(반올림 아님)',
      edits: [{ file: CLOCK, from: 'gapMin: Math.round(gap / 60000)', to: 'gapMin: Math.floor(gap / 60000)' }],
      tests: T_CLOCK,
      expect: [/^② 깨어남 줄/],
    },
    {
      id: 'C11',
      name: '확인 타이머가 프로세스를 붙잡는다(unref 빠짐 — 이 모듈을 실은 스크립트가 안 끝난다)',
      edits: [{ file: CLOCK, from: 'CLOCK_TICK_MS).unref();', to: 'CLOCK_TICK_MS);' }],
      tests: T_CLOCK,
      expect: [/^⑤ 확인 타이머/],
    },
    {
      id: 'H1',
      name: '못 읽는 시각이 null 이 아니라 NaN(부르는 쪽 거절을 지나 던진다)',
      edits: [{ file: HISTORY, from: '  return Number.isFinite(ms) ? ms : null;', to: '  return ms;' }],
      tests: T_HISTORY,
      expect: [/^거절 —/],
    },
    {
      id: 'F1',
      name: '한도와 딱 같은 크기도 줄인다(넘을 때만이어야)',
      edits: [{ file: HISTORY, from: '  if (size(all) <= safeChars) return', to: '  if (size(all) < safeChars) return' }],
      tests: T_HISTORY,
      expect: [/^한도 안이면 그대로/],
    },
    {
      id: 'F2',
      name: '최소 1건이 아니라 0건까지 자른다(이어 받기가 제자리에서 돈다)',
      edits: [{ file: HISTORY, from: '  let lo = 1;', to: '  let lo = 0;' }],
      tests: T_HISTORY,
      expect: [/^넘치면 사건부터 뺀다/],
    },
    {
      id: 'F3',
      name: 'next_since 가 마지막으로 실은 잠금(겹친다)',
      edits: [
        {
          file: HISTORY,
          from: '...(cut ? { next_since: input.claims[k].requested_at } : {}),',
          to: '...(cut ? { next_since: input.claims[k - 1].requested_at } : {}),',
        },
      ],
      tests: T_HISTORY,
      expect: [/^넘치면 사건부터 뺀다/],
    },
    {
      id: 'F4',
      name: '사건을 빼고도 뺐다고 안 적는다',
      edits: [{ file: HISTORY, from: '          : { events_omitted: true }', to: '          : {}' }],
      tests: T_HISTORY,
      expect: [/^넘치면 사건부터 뺀다/],
    },
    {
      id: 'F5',
      name: '사건만 뺐을 때 안내(note)가 없다(왜 · 어디서 다 보나를 안 말한다)',
      edits: [{ file: HISTORY, from: '      ...(cut || (input.events !== undefined && !withEvents)', to: '      ...(cut' }],
      tests: T_HISTORY,
      expect: [/^넘치면 사건부터 뺀다/],
    },
    {
      id: 'F6',
      name: '잠금 0건을 1건으로 센다(returned 1 · claims [])',
      edits: [{ file: HISTORY, from: '  const p = build(Math.min(lo, input.claims.length), false);', to: '  const p = build(lo, false);' }],
      tests: T_HISTORY,
      expect: [/^잠금이 0건이면/],
    },
  ],
} satisfies MutationBundle;
