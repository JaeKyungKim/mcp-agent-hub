// 3차 점검 묶음 M — 판별력(리포트 #2211 · 11-14): MCP 세션 진단 로그 판정(src/mcp/session-log.ts — 순수 함수)에 돌연변이 근거가 0 이었다.
// 지키는 것: 결속 로그(바뀔 때만 · 상한 · 최초/재결속 꼴) · 5분 요약(델타 · 이름 · 스트림 나이) · 툴 집계(순서 · 합계는 전부) · 스트림 경고
//   (닫힌 스트림 · 한 번만 · 임계는 넘어야) · 길이 글의 단위 경계.
// 시험 = test/session-log.test.ts(L5 ~ L8 · L13 · L15 는 옛 시험이 놓쳐 11-14 에 더했다).
// 돌리기 = npm run mutate -- audit3-m-sessionlog
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const LOG = 'src/mcp/session-log.ts';

export default {
  about: '3차 점검 묶음 M 판별력 — MCP 세션 진단 로그 판정(결속 · 5분 요약 · 툴 집계 · 스트림 경고 · 길이 글 · 리포트 #2211)',
  tests: ['test/session-log.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: '같은 에이전트 id 가 와도 결속 로그(요청마다 한 줄)',
      edits: [{ file: LOG, from: '  if (!observed || observed === current) return null;', to: '  if (!observed) return null;' }],
      expect: [/같은 id 가 계속 오면 안 찍는다/],
    },
    {
      id: 'L2',
      name: '상한에 닿아도 한 번 더 찍는다',
      edits: [{ file: LOG, from: '  if (bindLogs >= max) return null;', to: '  if (bindLogs > max) return null;' }],
      expect: [/상한에 닿으면 바뀌어도 안 찍는다/],
    },
    {
      id: 'L3',
      name: '결속 로그 상한 1(재결속이 있었다는 사실이 안 남는다)',
      edits: [{ file: LOG, from: 'export const MAX_BIND_LOGS = 2;', to: 'export const MAX_BIND_LOGS = 1;' }],
      expect: [/id 가 바뀌면 재결속으로 찍고/],
    },
    {
      id: 'L4',
      name: '최초 결속에도 was 칸(undefined)을 싣는다',
      edits: [
        {
          file: LOG,
          from: '  return current === undefined ? { agent: observed } : { agent: observed, was: current };',
          to: '  return { agent: observed, was: current };',
        },
      ],
      expect: [/최초 결속은 찍는다/],
    },
    {
      id: 'L5',
      name: '1000ms 를 1s 가 아니라 1000ms 로',
      edits: [{ file: LOG, from: '  if (ms < 1000) return `${ms}ms`;', to: '  if (ms <= 1000) return `${ms}ms`;' }],
      expect: [/^단위가 바뀌는 자리/],
    },
    {
      id: 'L6',
      name: '60초를 1m0s 가 아니라 60s 로',
      edits: [{ file: LOG, from: '  if (s < 60) return `${s}s`;', to: '  if (s <= 60) return `${s}s`;' }],
      expect: [/^단위가 바뀌는 자리/],
    },
    {
      id: 'L7',
      name: '60분을 1h0m 이 아니라 60m0s 로',
      edits: [{ file: LOG, from: '  if (m < 60) return `${m}m${rs}s`;', to: '  if (m <= 60) return `${m}m${rs}s`;' }],
      expect: [/^단위가 바뀌는 자리/],
    },
    {
      id: 'L8',
      name: '시간 단위의 분을 60 으로 안 나눈다(1h81m)',
      edits: [{ file: LOG, from: '  return `${h}h${m % 60}m`;', to: '  return `${h}h${m}m`;' }],
      expect: [/^단위가 바뀌는 자리/],
    },
    {
      id: 'L9',
      name: '조용한 세션에도 (+0) 을 붙인다',
      edits: [{ file: LOG, from: 'delta > 0 ?', to: 'delta >= 0 ?' }],
      expect: [/^조용한 세션은 델타를 안 붙인다/],
    },
    {
      id: 'L10',
      name: '이름을 모르는 세션을 sid 전부로(앞 8자가 아니라)',
      edits: [{ file: LOG, from: 'sid.slice(0, 8)', to: 'sid' }],
      expect: [/^에이전트 이름을 알면/],
    },
    {
      id: 'L11',
      name: '같은 횟수의 툴 순서를 이름순으로 안 맞춘다(실행마다 흔들린다)',
      edits: [{ file: LOG, from: ' || a[0].localeCompare(b[0])', to: '' }],
      expect: [/^같은 횟수면 이름순/],
    },
    {
      id: 'L12',
      name: '툴 집계 합계를 실은 것만으로(잘린 것이 사라진다)',
      edits: [
        {
          file: LOG,
          from: '  const total = entries.reduce((n, [, c]) => n + c, 0);',
          to: '  const total = entries.slice(0, maxEntries).reduce((n, [, c]) => n + c, 0);',
        },
      ],
      expect: [/상한을 넘으면 잘라내되/],
    },
    {
      id: 'L13',
      name: '닫힌 스트림(열린 수 0)도 옛 나이로 외친다',
      edits: [
        {
          file: LOG,
          from: '    if (m.openStreams <= 0 || m.streamOpenedAt === undefined) continue;',
          to: '    if (m.streamOpenedAt === undefined) continue;',
        },
      ],
      expect: [/^딱 임계는 아직 정상/],
    },
    {
      id: 'L14',
      name: '같은 스트림을 5분마다 다시 외친다',
      edits: [{ file: LOG, from: '    if (m.churnWarnedAt === m.streamOpenedAt) continue;' + NL, to: '' }],
      expect: [/같은 스트림을 두 번 외치지 않는다/],
    },
    {
      id: 'L15',
      name: '딱 임계(7분)에서 외친다(넘어야 하는데)',
      edits: [{ file: LOG, from: '    if (ageMs > windowMs) held.push', to: '    if (ageMs >= windowMs) held.push' }],
      expect: [/^딱 임계는 아직 정상/],
    },
    {
      id: 'L16',
      name: '5분 요약에서 스트림 나이를 뺀다(idle 만 — 좀비가 안 보인다)',
      edits: [{ file: LOG, from: '${m.streamOpenedAt ? `(${fmtDuration(now - m.streamOpenedAt)})` : \'\'}', to: '' }],
      expect: [/요약에 스트림 나이가/],
    },
  ],
} satisfies MutationBundle;
