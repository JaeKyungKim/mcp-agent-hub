// 사람 로그인 2a-3 ① — 허브 PC 운영 스크립트의 /mcp 머리(리포트 #2484 · 11-17): 2a-3 뒤 로그인 모드 허브는 머리 없는 /mcp 를 401 로 막는다 →
// /mcp 를 부르는 운영 스크립트(verify-live-reports · verify-search-deployed)는 운영 토큰을 Bearer 로 싣는다(4000 의 고르는 문은 Bearer 만 본다).
// 시험 = test/auth-ops.test.ts. 돌리기 = npm run mutate -- auth-2a3-ops
import type { MutationBundle } from './types';

const OPS = 'src/auth/ops-token.ts';
const T = ['test/auth-ops.test.ts'];

export default {
  about: '2a-3 운영 스크립트 /mcp 머리 — 운영 토큰 Bearer · /mcp 를 부르는 스크립트 모두(리포트 #2484)',
  tests: T,
  mutations: [
    {
      id: 'OPM1',
      name: '/mcp 머리를 REST 꼴(x-hub-ops-token)로 싣는다(4000 은 Bearer 만 본다)',
      edits: [{ file: OPS, from: '  return t ? { authorization: `Bearer ${t}` } : {};', to: '  return t ? { [OPS_HEADER]: t } : {};' }],
      expect: [/Bearer <그 파일>/],
    },
    {
      id: 'OPM2',
      name: 'verify-search-deployed 의 /mcp 가 머리 없이',
      edits: [{ file: 'scripts/verify-search-deployed.ts', from: "accept: 'application/json, text/event-stream', ...opsMcpHeaders() };", to: "accept: 'application/json, text/event-stream' };" }],
      expect: [/opsMcpHeaders 를 싣는다/],
    },
    {
      id: 'OPM3',
      name: 'verify-live-reports 의 /mcp 가 머리 없이',
      edits: [{ file: 'scripts/verify-live-reports.ts', from: "Accept: 'application/json, text/event-stream', ...opsMcpHeaders() };", to: "Accept: 'application/json, text/event-stream' };" }],
      expect: [/opsMcpHeaders 를 싣는다/],
    },
  ],
} satisfies MutationBundle;
