// 3차 점검 묶음 L — 받는 쪽 목록 규칙 하나(리포트 #2211 메시지-5 · 결정 ⑤ · 11-16) + M 이 미룬 src/messaging/deliver.ts · direct.ts 판별력
// (묶음 M "근거 0 파일" — L 이 손대는 곳이라 미뤘다): 겹친 ID = 한 번(성공) · target_count · 자기 자신(격리 = 받음 · DM = 거절) ·
// 거절(다른 워크스페이스 발신자 · 지운 발신자 · 지운 받는 쪽 · hub: 대상) · DM 칸(is_direct · 보낸 쪽 워크스페이스 · 엣지 0) · 색인 훅.
// 시험 = test/deliver-targets.test.ts · handlers-coverage · search-messages-hooks. 돌리기 = npm run mutate -- audit3-l-deliver
import type { MutationBundle } from './types';

const DL = 'src/messaging/deliver.ts';
const DR = 'src/messaging/direct.ts';
const SEND = 'src/tools/send-message.ts';
const T = ['test/deliver-targets.test.ts'];
const T_HOOK = ['test/search-messages-hooks.test.ts'];

export default {
  about: '3차 점검 묶음 L 배달 — 겹침 한 번 · 자기 자신 · 거절 · DM 칸 · 색인 훅(리포트 #2211 메시지-5 · M 이 미룬 deliver.ts · direct.ts)',
  tests: [...T, ...T_HOOK, 'test/handlers-coverage.test.ts'],
  mutations: [
    { id: 'DL1', name: '격리 배달이 겹친 ID 를 안 지운다(옛 판 — 빈 목록의 targets_not_found)', edits: [{ file: DL, from: 'const uniqueTargets = Array.from(new Set(targets));', to: 'const uniqueTargets = targets;' }], tests: T, expect: [/\[b, b\] → 성공/] },
    { id: 'DL2', name: 'target_count 가 겹친 수 그대로', edits: [{ file: SEND, from: 'target_count: outcome.targetCount,', to: 'target_count: targets.length,' }], tests: T, expect: [/\[b, b\] → 성공/] },
    { id: 'DL3', name: '다른 워크스페이스 발신자를 받는다', edits: [{ file: DL, from: '.where(and(eq(agents.id, fromAgentId), eq(agents.workspaceId, workspace)))', to: '.where(eq(agents.id, fromAgentId))' }], tests: T, expect: [/격리 배달의 거절/] },
    { id: 'DL4', name: '지운 발신자를 받는다', edits: [{ file: DL, from: "  if (sender.status === 'deleted') {\n    return { ok: false, code: 'sender_deleted'", to: "  if (false) {\n    return { ok: false, code: 'sender_deleted'" }], tests: T, expect: [/격리 배달의 거절/] },
    { id: 'DL5', name: '지운 받는 쪽에 보낸다(못 받는 pending 행)', edits: [{ file: DL, from: ".where(and(eq(agents.workspaceId, workspace), ne(agents.status, 'deleted'), inArray(agents.id, uniqueTargets)))", to: '.where(and(eq(agents.workspaceId, workspace), inArray(agents.id, uniqueTargets)))' }], tests: T, expect: [/격리 배달의 거절/] },
    { id: 'DL6', name: 'hub: 대상을 안 막는다', edits: [{ file: DL, from: '  if (sys) return { ok: false, code: sys.code, message: sys.message };', to: '' }], tests: T, expect: [/격리 배달의 거절/] },
    { id: 'DL7', name: '격리 배달이 색인을 안 한다', edits: [{ file: DL, from: '    indexMessage({ id: newId, content }, [workspace]);', to: '' }], tests: T_HOOK },
    { id: 'DR1', name: 'DM 이 자기 자신을 받는다', edits: [{ file: DR, from: '  if (uniqueTargets.includes(fromAgentId)) {', to: '  if (false) {' }], tests: T, expect: [/자기 자신/] },
    { id: 'DR2', name: 'DM 이 겹친 ID 를 안 지운다', edits: [{ file: DR, from: '  const uniqueTargets = Array.from(new Set(targets));', to: '  const uniqueTargets = targets;' }], tests: T, expect: [/DM 길과 같은 규칙/] },
    { id: 'DR3', name: 'DM 이 지운 발신자를 받는다', edits: [{ file: DR, from: "  if (sender.status === 'deleted') {", to: '  if (false) {' }], tests: T, expect: [/DM 길/] },
    { id: 'DR4', name: 'DM 이 지운 받는 쪽에 보낸다', edits: [{ file: DR, from: ".where(and(inArray(agents.id, uniqueTargets), ne(agents.status, 'deleted')))", to: '.where(inArray(agents.id, uniqueTargets))' }], tests: T, expect: [/DM 길/] },
    { id: 'DR5', name: 'DM 표시(is_direct)를 안 단다', edits: [{ file: DR, from: '          isDirect: 1,\n', to: '' }], tests: T, expect: [/DM 길/] },
    { id: 'DR6', name: 'DM 을 보낸 쪽 워크스페이스에만 색인(받는 쪽이 못 찾는다)', edits: [{ file: DR, from: 'indexMessage({ id: newId, content }, [sender.workspaceId, ...targetAgents.map((a) => a.workspaceId)]);', to: 'indexMessage({ id: newId, content }, [sender.workspaceId]);' }], tests: T_HOOK },
  ],
} satisfies MutationBundle;
