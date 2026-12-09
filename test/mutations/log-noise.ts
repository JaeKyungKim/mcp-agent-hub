// 로거 소음 조정(11-02 소유자 · 10-29 ~ 11-02 Issues(5m) 94창의 대부분이 둘 — SDK 1.32.2 keep-alive 뒤의 Stream held · server/discover 탐침)
// 지키는 것: Stream held 는 정보 · 세션 없는 server/discover 탐침의 POST 거절은 정보(같은 문구) · 세션 id 를 실은 거절은 경고 그대로 ·
//   POST · GET 거절은 IP 로 묶어 한 창에 IP 마다 셋까지 · 수거 half_open 상한 7일(조용히 듣는 살아 있는 세션을 12시간에 끊지 않는다)
// 11-04(소유자 "탐침도 내리고 닫기"): 세션 없는 GET 거절(mcp-remote 의 전송 탐침 · 124 중 123 이 5초 안에 initialize)도 정보 — N10 ~ N12
// 돌리기 = npm run mutate -- log-noise
import type { MutationBundle } from './types';

const EVENTS = 'src/util/log-events.ts';

export default {
  about: '로거 소음 조정 — Stream held 정보 · discover 탐침 · GET 탐침 정보 · 거절 IP 묶음 · half_open 7일',
  tests: ['test/log.test.ts', 'test/session-reject.test.ts', 'test/session-sweeper.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: 'Stream held 가 다시 경고로',
      edits: [{ file: EVENTS, from: "      'mcp.stream_held',\n      'info',", to: "      'mcp.stream_held',\n      'warn'," }],
      tests: ['test/log.test.ts'],
      expect: [/올린 여섯/],
    },
    {
      id: 'N2',
      name: 'discover 탐침 사건이 경고로 센다',
      edits: [{ file: EVENTS, from: "event<PostRejectedF>('mcp.discover_probe', 'info',", to: "event<PostRejectedF>('mcp.discover_probe', 'warn'," }],
      tests: ['test/log.test.ts'],
      expect: [/거절 몰림/],
    },
    {
      id: 'N3',
      name: '부르는 자리가 탐침을 안 가른다(모두 경고 사건)',
      edits: [
        {
          file: 'src/index.ts',
          from: 'isDiscoverProbe(!!sessionId, peekCall(req.body).method) ? EV.mcp.discoverProbe : EV.mcp.postRejected,',
          to: 'EV.mcp.postRejected,',
        },
      ],
      tests: ['test/session-reject.test.ts'],
      expect: [/탐침이면 정보 사건/],
    },
    {
      id: 'N4',
      name: '탐침 판정이 세션 id 를 안 본다',
      edits: [{ file: 'src/mcp/session-reject.ts', from: "  return !hadSid && method === 'server/discover';", to: "  return method === 'server/discover';" }],
      tests: ['test/session-reject.test.ts'],
      expect: [/세션 없음 \+ server\/discover 만 탐침/],
    },
    {
      id: 'N5',
      name: 'POST 거절 줄에 상한이 없다',
      edits: [{ file: EVENTS, from: "'mcp.post_rejected', 'warn', 'MCP', postRejectedText, 3)", to: "'mcp.post_rejected', 'warn', 'MCP', postRejectedText)" }],
      tests: ['test/log.test.ts'],
      expect: [/거절 몰림/],
    },
    {
      id: 'N6',
      name: 'GET 거절 줄에 상한이 없다',
      edits: [{ file: EVENTS, from: "'mcp.get_rejected', 'warn', 'MCP', getRejectedText, 3)", to: "'mcp.get_rejected', 'warn', 'MCP', getRejectedText)" }],
      tests: ['test/log.test.ts'],
      expect: [/거절 몰림/],
    },
    {
      id: 'N7',
      name: 'GET 거절을 IP 로 안 묶는다',
      edits: [
        {
          file: 'src/index.ts',
          from: '{ ip: rejectedIp, known: !!sessionId }, { group: rejectedIp });',
          to: '{ ip: rejectedIp, known: !!sessionId });',
        },
      ],
      tests: ['test/session-reject.test.ts'],
      expect: [/둘 다 IP 로 묶는다/],
    },
    {
      id: 'N8',
      name: 'POST 거절을 IP 로 안 묶는다',
      edits: [{ file: 'src/index.ts', from: '      },\n      { group: rejectedIp },\n    );', to: '      },\n    );' }],
      tests: ['test/session-reject.test.ts'],
      expect: [/둘 다 IP 로 묶는다/],
    },
    {
      id: 'N9',
      name: 'half_open 상한이 12시간으로 돌아간다',
      edits: [
        {
          file: 'src/mcp/session-sweeper.ts',
          from: 'export const HARD_STALE_MS = 7 * 24 * 60 * 60 * 1000; // 7d',
          to: 'export const HARD_STALE_MS = 12 * 60 * 60 * 1000; // 12h',
        },
      ],
      tests: ['test/session-sweeper.test.ts'],
      expect: [/10-31 실례/, /상한 상수는 7일/],
    },
    {
      id: 'N10',
      name: 'GET 탐침 사건이 경고로 센다',
      edits: [{ file: EVENTS, from: "event<GetRejectedF>('mcp.get_probe', 'info',", to: "event<GetRejectedF>('mcp.get_probe', 'warn'," }],
      tests: ['test/log.test.ts'],
      expect: [/거절 몰림/],
    },
    {
      id: 'N11',
      name: '부르는 자리가 GET 탐침을 안 가른다(모두 경고 사건)',
      edits: [
        {
          file: 'src/index.ts',
          from: 'log(isGetProbe(!!sessionId) ? EV.mcp.getProbe : EV.mcp.getRejected, {',
          to: 'log(EV.mcp.getRejected, {',
        },
      ],
      tests: ['test/session-reject.test.ts'],
      expect: [/탐침이면 정보 사건/],
    },
    {
      id: 'N12',
      name: 'GET 탐침 판정이 세션 id 를 안 본다',
      edits: [{ file: 'src/mcp/session-reject.ts', from: '  return !hadSid;\n', to: '  return true;\n' }],
      tests: ['test/session-reject.test.ts'],
      expect: [/세션 없는 GET 만 탐침/],
    },
  ],
} satisfies MutationBundle;
