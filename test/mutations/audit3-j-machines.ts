// 3차 점검 묶음 J — 머신 잠금(리포트 #2211 머신-3 · 5 · 6 · 7 · 11-14): 생존 신호 목록엔 세션 신원(또는 파생 역할)만 · 깨움 리스너마다 따로 ·
// 쓸기 머신마다 따로 · 기간 이력(+ 집계 스크립트)의 날짜 = 달력에 있는 날만.
// 시험 = test/machines-handover.test.ts(진짜 index.ts 배선 · refused-other-id) · test/machines-wake-sweep.test.ts · test/machines-history.test.ts ·
//        test/machine-lock-scripts.test.ts. 돌리기 = npm run mutate -- audit3-j-machines
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const INDEX = 'src/index.ts';
const PRINCIPAL = 'src/auth/principal.ts';
const STORE = 'src/machines/store.ts';
const HISTORY = 'src/machines/history.ts';
const LOCAL_TIME = 'src/util/local-time.ts';
const T_HANDOVER = ['test/machines-handover.test.ts'];
const T_WAKE = ['test/machines-wake-sweep.test.ts'];
const T_DATES = ['test/machines-history.test.ts', 'test/machine-lock-scripts.test.ts'];

export default {
  about:
    '3차 점검 묶음 J 머신 — 거절될 호출의 남의 ID 는 신호가 아니다 · 깨움 · 쓸기가 한 고장으로 다른 일을 망치지 않는다 · 없는 날짜를 굴리지 않는다(리포트 #2211 머신-3 · 5 · 6 · 7)',
  tests: [...T_HANDOVER, ...T_WAKE, ...T_DATES],
  mutations: [
    {
      id: 'M3',
      name: '세션의 신호 목록에 호출자 칸의 ID 를 다 넣는다(옛 판 — 거절될 남의 ID 도)',
      edits: [
        {
          file: INDEX,
          from: '        noteSessionRequest(sessionId, acceptedCallerOf(sessionId, msg));',
          to: '        noteSessionRequest(sessionId, callerOf(msg));',
        },
      ],
      tests: T_HANDOVER,
      expect: [/남\(A\)의 ID 로 부른 호출/],
    },
    {
      id: 'M3b',
      name: 'acceptedCallerOf 가 신원 대조를 안 본다',
      edits: [
        {
          file: PRINCIPAL,
          from: "  return caller && agentClaimOf(caller, sessionId).kind !== 'mismatch' ? caller : undefined;",
          to: '  return caller;',
        },
      ],
      tests: T_HANDOVER,
      expect: [/남\(A\)의 ID 로 부른 호출/],
    },
    {
      id: 'M5',
      name: '깨움을 emit 하나로(옛 판 — 리스너 예외가 커밋한 쓰기를 실패로 · 뒤 리스너 안 깸)',
      edits: [
        {
          file: STORE,
          from:
            '    for (const fn of bus.rawListeners(id) as (() => void)[]) {' + NL +
            '      try {' + NL +
            '        fn();' + NL +
            '      } catch (e) {' + NL +
            '        log(EV.machines.wakeFailed, { machine: id, message: errorMessage(e) }, { err: e });' + NL +
            '      }' + NL +
            '    }' + NL,
          to: '    bus.emit(id);' + NL,
        },
      ],
      tests: T_WAKE,
      expect: [/커밋한 풀기는 성공으로/],
    },
    {
      id: 'M6',
      name: '쓸기가 머신 하나의 예외를 그대로 던진다(옛 판 — 뒤 머신 · 잃음 알림 · 신호 정리를 건너뜀)',
      edits: [
        {
          file: STORE,
          from: '      log(EV.machines.sweepFailed, { message: `머신 ${id} — ${errorMessage(e)}` }, { err: e });' + NL,
          to: '      throw e;' + NL,
        },
      ],
      tests: T_WAKE,
      expect: [/뒤 머신은 정리되고/],
    },
    {
      id: 'M7',
      name: 'YYYY-MM-DD 를 달력 검사 없이 Date 로(옛 판 — 2026-13-01 → 2027-01-01)',
      edits: [{ file: LOCAL_TIME, from: '  if (!m || !isDay(s)) return null;', to: '  if (!m) return null;' }],
      tests: T_DATES,
      expect: [/달력에 없는 날은 거절/, /달력에 없는 --since/],
    },
    {
      id: 'M7b',
      name: 'ISO 시각의 날짜 칸을 안 본다(V8 Date.parse 가 2026-02-30T… 를 3월 2일로 굴린다)',
      edits: [{ file: HISTORY, from: '  if (datePart && !isDay(datePart[1])) return null;' + NL, to: '' }],
      tests: T_DATES,
      expect: [/달력에 없는 날은 거절/],
    },
    {
      id: 'M7c',
      name: 'isDay 가 꼴만 본다',
      edits: [
        {
          file: LOCAL_TIME,
          from: '  return t.getUTCFullYear() === y && t.getUTCMonth() === mo && t.getUTCDate() === d;',
          to: '  return true;',
        },
      ],
      tests: T_DATES,
      expect: [/달력에 없는 날은 거절/],
    },
  ],
} satisfies MutationBundle;
