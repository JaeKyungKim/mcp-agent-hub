// 3차 점검 묶음 K — 변경 토큰 셋에서 agents 빼기(리포트 #2211 뼈대-3 ⓑ · 소유자 결정 ⑩ · 파일-4 "토큰은 구성원만" · 메시지-6 · 11-14):
// conversations · entries · threads 는 touchAgent(MCP 호출마다 agents 쓰기) 뒤에도 304 · 응답이 agents 에서 읽는 것(워크스페이스 · 역할 · 구성원)은
// identity 에 실려 바뀌면 200 · 대시보드(LIVE_DEPS)도 그 셋은 agents 를 안 듣는다.
// 시험 = test/change-token-agents.test.ts · hub-ui/test/live-policy.test.ts. 돌리기 = npm run mutate -- audit3-k-tokens
import type { MutationBundle } from './types';

const AGENTS = 'src/api/routes/agents.ts';
const FLOW = 'src/api/routes/flow.ts';
const LIVE = 'hub-ui/src/live/changes.ts';
const T = ['test/change-token-agents.test.ts'];

export default {
  about: '3차 점검 묶음 K 토큰 — 대화창 · 인계 · 줄기의 304 가 touchAgent 로 깨지지 않는다 · 읽는 값은 identity(리포트 #2211 뼈대-3 ⓑ)',
  tests: T,
  mutations: [
    {
      id: 'KT1',
      name: '대화창 토큰에 agents 가 다시(옛 판 — MCP 호출마다 200)',
      edits: [{ file: AGENTS, from: "`conversations:${req.params.id}:${agent.workspaceId}:${n}`, ['messages', 'message_targets']", to: "`conversations:${req.params.id}:${agent.workspaceId}:${n}`, ['agents', 'messages', 'message_targets']" }],
      expect: [/\/conversations$/],
    },
    {
      id: 'KT2',
      name: '대화창 identity 에 워크스페이스가 없다(바뀌면 거짓 304)',
      edits: [{ file: AGENTS, from: '`conversations:${req.params.id}:${agent.workspaceId}:${n}`', to: '`conversations:${req.params.id}:${n}`' }],
      expect: [/대화창 — 그 에이전트의 워크스페이스/],
    },
    {
      id: 'KT3',
      name: '인계 토큰에 agents 가 다시',
      edits: [{ file: AGENTS, from: "${view}`, ['entries'])", to: "${view}`, ['agents', 'entries'])" }],
      expect: [/\/entries$/],
    },
    {
      id: 'KT4',
      name: '인계 identity 에 역할이 없다(바뀌면 거짓 304 — 남의 역할 목록)',
      edits: [{ file: AGENTS, from: '`entries:${req.params.id}:${agent.workspaceId}:${role}:', to: '`entries:${req.params.id}:${agent.workspaceId}:' }],
      expect: [/인계 — 그 에이전트의 역할/],
    },
    {
      id: 'KT5',
      name: '줄기 토큰에 agents 가 다시(옛 판 — 어느 워크스페이스의 호출이든 200)',
      edits: [{ file: FLOW, from: ":${membersOf(ws)}`, ['messages', 'message_targets'])", to: ":${membersOf(ws)}`, ['messages', 'message_targets', 'agents'])" }],
      expect: [/\/threads$/],
    },
    {
      id: 'KT6',
      name: '줄기 identity 에 구성원이 없다(구성원이 바뀌어도 거짓 304)',
      edits: [{ file: FLOW, from: ':${localDate(Date.now())}:${membersOf(ws)}`', to: ':${localDate(Date.now())}`' }],
      expect: [/줄기 — 구성원이 바뀌면/],
    },
    {
      id: 'KT7',
      name: '대시보드 줄기가 다시 agents 를 듣는다(MCP 호출마다 다시 가져온다)',
      edits: [{ file: LIVE, from: "  threads: ['messages', 'message_targets'],", to: "  threads: ['messages', 'message_targets', 'agents']," }],
      tests: ['hub-ui/test/live-policy.test.ts'],
      expect: [/agents 표\(touchAgent/],
    },
  ],
} satisfies MutationBundle;
