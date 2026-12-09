// 3차 점검 묶음 L — 검사 없는 비공개 표면 목록(사람 로그인 #2449 Q4 · 11-16): 새로 늘면 빨강 · 줄면 목록도 줄이라고 빨강.
// 11-17 2a-3(리포트 #2484): 툴 줄이 모두 mcp_auth 를 받아 툴 목록이 비었다 → UG1 은 툴 상수 tpub 자리로 · UG3("줄면 낡은 목록")은 남은 REST 목록 줄로(뜻 그대로).
// 11-20 3단계 ①: 그 줄에 records(read_token)가 붙어 UG3 의 자리를 그 꼴로(뜻 그대로 — m → ms = 세션 검사가 생김).
// 11-23 3단계 ②: 읽기 셋이 read_token 을 받아 REST 목록도 비었다 → UG3("목록이 낡음")은 목록 쪽에 이미 검사가 있는 줄을 남기는 꼴로(뜻 그대로) ·
//   UG4 = 읽기 셋 줄이 검사를 잃으면 새로 늚(빈 목록이 그 셋을 다시 지킨다).
// 시험 = test/access-unchecked.test.ts. 돌리기 = npm run mutate -- audit3-l-gate
import type { MutationBundle } from './types';

const AC = 'src/auth/access.ts';
const UT = 'test/access-unchecked.test.ts';
const T = [UT];

export default {
  about: '3차 점검 묶음 L 접근 표 게이트 — 검사 없는 비공개 표면이 늘거나 줄면 목록과 대조(사람 로그인 #2449 Q4)',
  tests: T,
  mutations: [
    { id: 'UG1', name: '공개 툴이 검사 없이 비공개로(새로 늚)', edits: [{ file: AC, from: "  list_report_templates: { ...tpub, note:", to: "  list_report_templates: { ...m, note:" }], expect: [/툴 — 검사 없는 비공개 툴 = 목록/] },
    { id: 'UG2', name: '세션 검사가 걸린 REST 경로가 검사를 잃는다(새로 늚)', edits: [{ file: AC, from: "  'GET /workspaces/:ws/reports': ms,", to: "  'GET /workspaces/:ws/reports': m," }], expect: [/REST — 검사 없는 비공개 경로 = 목록/] },
    { id: 'UG3', name: '목록의 REST 경로에 검사가 생겼는데 목록은 그대로(낡은 목록)', edits: [{ file: UT, from: 'const UNCHECKED_REST: string[] = [];', to: "const UNCHECKED_REST: string[] = ['GET /machines/:name'];" }], expect: [/REST — 검사 없는 비공개 경로 = 목록/] },
    { id: 'UG4', name: '읽기 셋 줄이 문(read_token)을 잃는다(새로 늚)', edits: [{ file: AC, from: "  'GET /agents/:id/inbox': { ...m, today: ['read_token'],", to: "  'GET /agents/:id/inbox': { ...m," }], expect: [/REST — 검사 없는 비공개 경로 = 목록/] },
  ],
} satisfies MutationBundle;
