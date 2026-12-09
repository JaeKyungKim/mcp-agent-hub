// 3차 점검 묶음 L — JSON-RPC 묶음 = 원소마다 엿보기(리포트 #2211 뼈대-9 · Q1 · 11-16) + M 이 미룬 src/mcp/call-peek.ts 판별력
// (묶음 M "근거 0 파일" — L 이 손대는 곳이라 미뤘다): 원소마다 · 빈 묶음 · 상한 · 첫 원소 + batch=N · id 필드 셋과 그 차례 · tools/call 만 tool ·
// 제어 문자 · 길이 상한 · 던지지 않음 · clientInfo 는 initialize 만.
// 시험 = test/batch-peek.test.ts(진짜 index.ts · 자식 프로세스) · test/call-peek.test.ts. 돌리기 = npm run mutate -- audit3-l-peek
import type { MutationBundle } from './types';

const CP = 'src/mcp/call-peek.ts';
const IDX = 'src/index.ts';
const T_B = ['test/batch-peek.test.ts'];
const T_P = ['test/call-peek.test.ts'];

export default {
  about: '3차 점검 묶음 L 묶음 엿보기 + call-peek.ts — 원소마다 · 상한 · id 필드 · 로그 주입 · 던지지 않음(리포트 #2211 뼈대-9 · M 이 미룬 call-peek.ts)',
  tests: [...T_B, ...T_P],
  mutations: [
    { id: 'PK1', name: '묶음을 통째로 하나로 본다(옛 판)', edits: [{ file: CP, from: '  return Array.isArray(body) && body.length > 0 ? body.slice(0, MAX_BATCH_PEEK) : [body];', to: '  return [body];' }], tests: T_B, expect: [/묶음으로 보낸 호출자도/] },
    { id: 'PK2', name: '세션 첫 신원 고정만 본문 통째로(원소를 안 본다)', edits: [{ file: IDX, from: '        pinSessionAgent(sessionId, msg);', to: '        pinSessionAgent(sessionId, req.body);' }], tests: T_B, expect: [/묶음으로 보낸 호출자도/] },
    { id: 'PK3', name: '묶음 상한이 없다', edits: [{ file: CP, from: 'body.slice(0, MAX_BATCH_PEEK)', to: 'body' }], tests: T_B, expect: [/rpcMessages · peekSuffix/] },
    { id: 'PK4', name: '거절 줄에 묶음 표시가 없다', edits: [{ file: CP, from: "    Array.isArray(body) ? `batch=${body.length}` : '',\n", to: '' }], tests: T_B, expect: [/rpcMessages · peekSuffix/] },
    { id: 'PK5', name: '빈 묶음이면 엿볼 것이 0(세션 요청 신호도 0)', edits: [{ file: CP, from: 'Array.isArray(body) && body.length > 0 ?', to: 'Array.isArray(body) ?' }], tests: T_B, expect: [/rpcMessages · peekSuffix/] },
    { id: 'PK6', name: 'id 필드 차례가 바뀐다(대상 칸 agent_id 가 먼저)', edits: [{ file: CP, from: "const AGENT_ID_FIELDS = ['from_agent_id', 'agent_id', 'owner_id'] as const;", to: "const AGENT_ID_FIELDS = ['agent_id', 'from_agent_id', 'owner_id'] as const;" }], tests: T_P, expect: [/id 필드명 3종/] },
    { id: 'PK7', name: 'owner_id 를 안 본다', edits: [{ file: CP, from: "const AGENT_ID_FIELDS = ['from_agent_id', 'agent_id', 'owner_id'] as const;", to: "const AGENT_ID_FIELDS = ['from_agent_id', 'agent_id'] as const;" }], tests: T_P, expect: [/id 필드명 3종/] },
    { id: 'PK8', name: 'tools/call 이 아니어도 tool 을 뽑는다', edits: [{ file: CP, from: "  if (method === 'tools/call') {\n    const tool = safe(params.name);", to: "  if (true) {\n    const tool = safe(params.name);" }], tests: T_P, expect: [/tools\/call 이 아니면 tool 은 비운다/] },
    { id: 'PK9', name: '제어 문자를 안 지운다(로그 줄 위조)', edits: [{ file: CP, from: "    out += cp < 0x20 || cp === 0x7f ? ' ' : ch;", to: '    out += ch;' }], tests: T_P, expect: [/로그 주입을 막는다/] },
    { id: 'PK10', name: '길이 상한이 없다', edits: [{ file: CP, from: '  return cleaned ? cleaned.slice(0, MAX_PEEK_CHARS) : undefined;', to: '  return cleaned ? cleaned : undefined;' }, { file: CP, from: '    if (out.length >= MAX_PEEK_CHARS) break;\n', to: '' }], tests: T_P, expect: [/로그 주입을 막는다/] },
    { id: 'PK11', name: 'clientInfo 를 initialize 가 아닌 본문에서도 읽는다', edits: [{ file: CP, from: "  const params = b?.method === 'initialize' ? asRecord(b.params) : undefined;", to: '  const params = asRecord(b?.params);' }], tests: T_P, expect: [/initialize 가 아닌 본문이면 User-Agent 만/] },
  ],
} satisfies MutationBundle;
