// 머신 잠금 생존 신호 — 열린 GET 스트림(11-02 소유자 "(a) 로 고치기" · src/machines/signals.ts 신호 자리 1b)
// 지키는 것: 10-29 SDK 1.32.2 의 15초 keep-alive 로 Claude Code 가 GET 을 6분마다 다시 열지 않게 된 뒤에도, 툴 호출 없이 쉬는 MCP 잠금 ·
//   줄 선 MCP 요청이 열린 스트림으로 산다 · 신호는 그 세션이 쓴 ID 에만 · 1분 쓸기가 판정 전에 적는다 · 공급자가 던져도 쓸기는 돈다 ·
//   index.ts 가 세션 표를 건다
// 돌리기 = npm run mutate -- lock-stream-signal
import type { MutationBundle } from './types';

export default {
  about: '머신 잠금 생존 신호 — 열린 GET 스트림을 1분 쓸기가 판정 전에 신호로',
  tests: ['test/machines-stage2.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: '쓸기가 열린 스트림 신호를 안 적는다',
      edits: [{ file: 'src/machines/store.ts', from: '  try {\n    noteOpenStreams();\n  } catch (e) {', to: '  try {\n    void 0;\n  } catch (e) {' }],
      expect: [/쉬는 MCP 잠금\(11-02\)/, /줄 선 MCP 요청도 열린 GET 스트림으로/],
    },
    {
      id: 'S2',
      name: '열린 스트림 신호가 세션이 쓴 ID 가 아니라 세션 id 에 간다',
      edits: [{ file: 'src/machines/signals.ts', from: '    noteSessionRequest(sid, undefined);\n    n++;', to: '    noteSignal(sid);\n    n++;' }],
      expect: [/쉬는 MCP 잠금\(11-02\)/],
    },
    {
      id: 'S3',
      name: '공급자가 던지면 쓸기 전체가 멈춘다',
      edits: [
        {
          file: 'src/machines/store.ts',
          from: '  try {\n    noteOpenStreams();\n  } catch (e) {\n    log(EV.machines.sweepFailed, { message: `열린 스트림 신호 — ${errorMessage(e)}` }, { err: e });\n  }\n',
          to: '  noteOpenStreams();\n',
        },
      ],
      expect: [/공급자가 던져도 쓸기는 돈다/],
    },
    {
      id: 'S4',
      name: 'index.ts 가 세션 표를 안 건다',
      edits: [
        {
          file: 'src/index.ts',
          from: 'setOpenStreamSessions(() => Object.keys(sessionMeta).filter((sid) => sessionMeta[sid].openStreams > 0));',
          to: 'setOpenStreamSessions(() => []);',
        },
      ],
      expect: [/정적 게이트 — MCP 세션 길/],
    },
    {
      id: 'S5',
      name: '스트림이 없는 세션까지 신호로 센다',
      edits: [
        {
          file: 'src/index.ts',
          from: 'setOpenStreamSessions(() => Object.keys(sessionMeta).filter((sid) => sessionMeta[sid].openStreams > 0));',
          to: 'setOpenStreamSessions(() => Object.keys(sessionMeta));',
        },
      ],
      expect: [/정적 게이트 — MCP 세션 길/],
    },
  ],
} satisfies MutationBundle;
