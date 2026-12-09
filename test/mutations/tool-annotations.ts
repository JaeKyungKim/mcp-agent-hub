// MCP 툴 어노테이션(2026-11-07 · src/tools/tool-effects.ts toolAnnotations · registry.ts withToolAnnotations · test/tool-annotations.test.ts).
// 지키는 것: 갈래 → 힌트(read → readOnlyHint · append → destructiveHint false · change → true · 멱등 · 바깥) · 제목 그대로 ·
//   표에 없는 툴엔 힌트를 지어내지 않는다 · 물려받은 이름 · 정한 분류(read_messages = 바꾸기 · 보내기 = 덧붙이기 · 확인 길 = 읽기) ·
//   두 표의 위생 · registry 한 곳에서 붙인다 · 설정 객체를 고치지 않는다 /
//   가드의 "이미 반영됐을 수 있다"는 쓰기 두 갈래 모두(가드 의미 무변경 · test/response-budget.test.ts).
// 돌리기 = npm run mutate -- tool-annotations
import type { MutationBundle } from './types';

const E = 'src/tools/tool-effects.ts';
const REG = 'src/tools/registry.ts';
const RB = 'src/tools/response-budget.ts';
const BUDGET = ['test/response-budget.test.ts'];

export default {
  about: 'MCP 툴 어노테이션(갈래 → 힌트 · 정한 분류 · 표 위생 · 한 곳에서 붙임) + 가드의 쓰기 판정이 두 갈래 모두',
  tests: ['test/tool-annotations.test.ts'],
  mutations: [
    // ── 갈래 → 힌트(toolAnnotations) ─────────────────────────
    { id: 'A1', name: '읽기 툴을 readOnly 로 안 밝힌다', edits: [{ file: E, from: "if (effect === 'read') return { ...head, readOnlyHint: true, openWorldHint };", to: "if (effect === 'read') return { ...head, readOnlyHint: false, openWorldHint };" }], expect: [/^①/] },
    { id: 'A2', name: '쓰기를 모두 destructive 로', edits: [{ file: E, from: "    destructiveHint: effect === 'change',", to: "    destructiveHint: effect !== 'read'," }], expect: [/^①/, /^②/] },
    { id: 'A3', name: '쓰기 툴 모두에 idempotentHint', edits: [{ file: E, from: '    ...(Object.hasOwn(IDEMPOTENT_TOOLS, name) ? { idempotentHint: true } : {}),', to: '    idempotentHint: true,' }], expect: [/^①/, /^②/] },
    { id: 'A4', name: '바깥과 닿는 툴을 안 밝힌다', edits: [{ file: E, from: '  const openWorldHint = Object.hasOwn(OPEN_WORLD_TOOLS, name);', to: '  const openWorldHint = false;' }], expect: [/^①/, /^②/] },
    { id: 'A5', name: '제목을 안 옮긴다', edits: [{ file: E, from: '  const head = title === undefined ? {} : { title };', to: '  const head = {};' }], expect: [/^①/] },
    { id: 'A6', name: '표에 없는 툴에 힌트를 지어낸다', edits: [{ file: E, from: '  if (!effect) return undefined;\n  const head', to: '  if (!effect) return { readOnlyHint: true };\n  const head' }], expect: [/^④/] },
    { id: 'A7', name: '물려받은 이름(toString)을 툴로 읽는다', edits: [{ file: E, from: '  const effect = Object.hasOwn(TOOL_EFFECTS, name) ? TOOL_EFFECTS[name] : undefined;', to: '  const effect = TOOL_EFFECTS[name];' }], expect: [/^④/] },
    // ── 정한 분류(표) ─────────────────────────────────────────
    { id: 'T1', name: 'read_messages 를 덧붙이기로', edits: [{ file: E, from: "  read_messages: 'change', //", to: "  read_messages: 'append', //" }], expect: [/^②/] },
    { id: 'T2', name: 'send_message 를 바꾸기로', edits: [{ file: E, from: "  send_message: 'append',\n", to: "  send_message: 'change',\n" }], expect: [/^②/, /^③/] },
    { id: 'T3', name: '확인 길 get_message 를 쓰기로', edits: [{ file: E, from: "  get_message: 'read', // 읽음 처리 없음", to: "  get_message: 'append', // 읽음 처리 없음" }], expect: [/^②/] },
    {
      id: 'T4',
      name: '로컬 git 읽기를 바깥으로',
      edits: [{ file: E, from: "  sync_feature_guide_repo: 'git fetch --prune',\n", to: "  sync_feature_guide_repo: 'git fetch --prune',\n  get_feature_guide: '로컬 git',\n" }],
      expect: [/^②/],
    },
    { id: 'T5', name: '읽기 툴을 멱등 표에', edits: [{ file: E, from: "  release_machine: '이미 풀었으면 already',\n", to: "  release_machine: '이미 풀었으면 already',\n  get_message: '읽기',\n" }], expect: [/^③/] },
    { id: 'T6', name: '없는 이름이 멱등 표에 남는다', edits: [{ file: E, from: "  release_machine: '이미 풀었으면 already',\n", to: "  release_machine: '이미 풀었으면 already',\n  delete_message: '옛 이름',\n" }], expect: [/^③/] },
    // ── 붙이는 곳(registry) ───────────────────────────────────
    { id: 'R1', name: '어노테이션 겹을 빼먹는다', edits: [{ file: REG, from: '  const annotated = withToolAnnotations(guarded);\n', to: '  const annotated = guarded;\n' }], expect: [/^①/] },
    { id: 'R2', name: '등록 함수가 준 설정 객체를 고친다', edits: [{ file: REG, from: 'annotations ? { ...config, annotations } : config,', to: 'annotations ? Object.assign(config, { annotations }) : config,' }], expect: [/^④/] },
    // ── 가드의 쓰기 판정(뜻 무변경 — append · change 둘 다 쓰기) ──
    { id: 'G1', name: '가드가 change 만 쓰기로 본다', edits: [{ file: E, from: "  return e === 'append' || e === 'change';", to: "  return e === 'change';" }], tests: BUDGET, expect: [/쓰기 두 갈래/, /읽기\/쓰기로 분류/] },
    { id: 'G2', name: '가드가 쓰기 툴을 못 알아본다', edits: [{ file: RB, from: '  if (isWriteTool(tool)) {\n', to: '  if (!isWriteTool(tool)) {\n' }], tests: BUDGET, expect: [/쓰기 두 갈래/] },
  ],
} satisfies MutationBundle;
