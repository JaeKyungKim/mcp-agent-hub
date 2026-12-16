// 3차 점검 묶음 L → 11-21 거절 — 세션 신원 대조(리포트 #2211 리포트-6 · 결정 ② · 11-16 기록만 → 11-21 거절 · src/tools/caller-check.ts refuseCaller):
// 다섯 툴이 남의 ID · 구성원 아닌 저자를 거절 · 쓰기 0 · 경고 한 줄 · 빈 저자는 그대로 · 거절하는 툴(callerRefusal)의 기록은 그대로.
// 시험 = test/caller-refuse.test.ts. 돌리기 = npm run mutate -- audit3-l-caller
import type { MutationBundle } from './types';

const CC = 'src/tools/caller-check.ts';
const EN = 'src/tools/entries.ts';
const TU = 'src/tools/tech/usage.ts';
const RP = 'src/tools/report.ts';
const FG = 'src/tools/feature-guide/patch.ts';
const T = ['test/caller-refuse.test.ts'];

const unwire = (file: string, call: string) => ({
  file,
  from: `      const refused = refuseCaller(${call});\n      if (refused) return refused;`,
  to: `      const refused = refuseCaller(${call});\n      void refused;`,
});

export default {
  about: '3차 점검 묶음 L 신원 대조 — 다섯 툴 거절 · 쓰기 0 · 경고 줄 · 구성원 · 빈 저자 그대로 · 거절 툴 기록 그대로(리포트 #2211 리포트-6 · 11-21)',
  tests: T,
  mutations: [
    { id: 'CR1', name: '판정이 나와도 거절하지 않는다(옛 기록만)', edits: [{ file: CC, from: "'machines', c);\n  return v ? refusedWithLine(c, v) : null;", to: "'machines', c);\n  return v ? null : null;" }], expect: [/남의 ID = identity_mismatch 거절/] },
    { id: 'CR2', name: 'create_entry 가 거절하지 않는다', edits: [unwire(EN, "{ tool: 'create_entry', agentId: from_agent_id, extra, ws: workspace }")], expect: [/남의 ID = identity_mismatch 거절/] },
    { id: 'CR3', name: 'ack_entry 가 거절하지 않는다', edits: [unwire(EN, "{ tool: 'ack_entry', agentId: by_agent_id, extra, field: 'by_agent_id' }")], expect: [/남의 ID = identity_mismatch 거절/] },
    { id: 'CR11', name: 'remove_tech_usage 가 거절하지 않는다(남의 usage 를 지운다)', edits: [unwire(TU, "{ tool: 'remove_tech_usage', agentId: from_agent_id, extra }")], expect: [/^⑥ remove_tech_usage/] },
    { id: 'CR4', name: 'set_tech_usage 가 거절하지 않는다', edits: [unwire(TU, "{ tool: 'set_tech_usage', agentId: from_agent_id, extra }")], expect: [/남의 ID = identity_mismatch 거절/] },
    {
      id: 'CR5',
      name: 'register_report 저자의 소속을 안 본다(머신 규칙)',
      edits: [{ file: RP, from: "refuseCaller({ tool: 'register_report', agentId: from_agent_id, extra, ws: workspace });", to: "refuseCaller({ tool: 'register_report', agentId: from_agent_id, extra });" }],
      expect: [/구성원이 아님 = agent_not_in_workspace/],
    },
    { id: 'CR6', name: '거절하는 툴이 어긋남을 안 남긴다(옛 기록이 빠짐)', edits: [{ file: CC, from: '  if (v.mismatch) log(RULES[domain].mismatchEvent, v.mismatch);\n', to: '' }], expect: [/거절하는 툴은 그대로 거절/] },
    { id: 'CR7', name: 'verify_feature_guide 가 거절하지 않는다', edits: [unwire(FG, "{ tool: 'verify_feature_guide', agentId: from_agent_id, extra, ws: workspace }")], expect: [/verify_feature_guide 배선/] },
    { id: 'CR8', name: '거절하면서 경고 줄을 안 남긴다', edits: [{ file: CC, from: '  log(EV.mcp.callerRefused, {', to: '  void ({' }], expect: [/남의 ID = identity_mismatch 거절/] },
    { id: 'CR9', name: '빈 저자도 거절한다(register_report 의 선택 칸)', edits: [{ file: CC, from: '  if (!c.agentId) return null;\n  const v = callerVerdict(', to: '  const v = callerVerdict(' }], expect: [/저자 없이 = 그대로/] },
  ],
} satisfies MutationBundle;
