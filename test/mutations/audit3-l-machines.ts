// 3차 점검 묶음 L — 지운 에이전트의 머신 잠금(리포트 #2211 머신-4 · 결정 ⑥ · 11-16): delete_agent 가 쥔(released) · 줄 선(yielded) 잠금을
// 같은 트랜잭션에서 끝내고(end_reason agent_deleted · 사건) 다음 차례를 잡아 준다 · 응답 ended_claims 는 있을 때만 · REST 연장 = 살아 있는 에이전트만.
// 시험 = test/machines-deleted-agent.test.ts. 돌리기 = npm run mutate -- audit3-l-machines
import type { MutationBundle } from './types';

const ST = 'src/machines/store.ts';
const DEL = 'src/tools/delete-agent.ts';
const T = ['test/machines-deleted-agent.test.ts'];

export default {
  about: '3차 점검 묶음 L 지운 에이전트의 잠금 — 끝냄 · 다음 차례 · ended_claims · REST 연장(리포트 #2211 머신-4)',
  tests: T,
  mutations: [
    { id: 'MD1', name: '지워도 잠금을 안 끝낸다(옛 판)', edits: [{ file: ST, from: '    const machineIds = [...new Set(mineNow().map((c) => c.machineId))];', to: '    const machineIds: string[] = [];' }], expect: [/쥔 것 · 줄 선 것을 끝내고/] },
    { id: 'MD2', name: '줄에 선 것도 released', edits: [{ file: ST, from: "const kind = c.status === 'held' ? ('released' as const) : ('yielded' as const);", to: "const kind = 'released' as const;" }], expect: [/줄에 서 있던 지운 에이전트 = yielded/] },
    { id: 'MD3', name: '끝낸 뒤 줄을 다시 판정하지 않는다(다음 차례가 1분 쓸기까지 기다림)', edits: [{ file: ST, from: '      settle(tx, m, now, touched); // 다음 차례를 잡아 주고 깨운다\n      touched.add(m.id);\n    }\n    return out;', to: '      touched.add(m.id);\n    }\n    return out;' }], expect: [/쥔 것 · 줄 선 것을 끝내고/] },
    { id: 'MD4', name: 'REST 연장이 지운 에이전트를 받는다(옛 판)', edits: [{ file: ST, from: '  if (!liveAgent(input.agentId))\n    return no(404, \'agent_not_found\', tr`${input.agentId} 는 등록된 에이전트가 아닙니다.`);\n  return write((tx, touched) => {\n    const own = ownClaim(input.agentId, input.claimId, tx);\n    if (\'ok\' in own) return own;\n    const now = nowMs();\n    settle(tx, own.m, now, touched, {}, own.c.id);\n    const c = claimById(own.c.id, tx)!;\n    if (c.status === \'queued\')', to: '  return write((tx, touched) => {\n    const own = ownClaim(input.agentId, input.claimId, tx);\n    if (\'ok\' in own) return own;\n    const now = nowMs();\n    settle(tx, own.m, now, touched, {}, own.c.id);\n    const c = claimById(own.c.id, tx)!;\n    if (c.status === \'queued\')' }], expect: [/REST 연장 = 살아 있는 에이전트만/] },
    { id: 'MD5', name: '끝낸 잠금이 없어도 ended_claims 칸(예전 응답과 다름)', edits: [{ file: DEL, from: '...(ended.length ? { ended_claims:', to: '...(true ? { ended_claims:' }], expect: [/잠금이 없으면 칸도 없다/] },
    { id: 'MD6', name: '끝 사유가 agent_deleted 가 아니다(사용자가 풀었는지 · 지워서인지 못 가름)', edits: [{ file: ST, from: "endClaim(tx, c, kind, 'agent_deleted', at);", to: 'endClaim(tx, c, kind, kind, at);' }], expect: [/쥔 것 · 줄 선 것을 끝내고/] },
  ],
} satisfies MutationBundle;
