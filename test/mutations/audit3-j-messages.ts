// 3차 점검 묶음 J — 메시지 · 계보(리포트 #2211 메시지-4 · 7 · 11-14): 지운 에이전트의 inbox = 없는 ID 와 같은 404 · read_messages = agent_deleted ·
// 계보 걷기의 끝남 = 방문 집합(64 는 판정이 아니다) · 보호 상한에 닿으면 닫힌 쪽.
// 시험 = test/inbox.test.ts · test/update-agent.test.ts. 돌리기 = npm run mutate -- audit3-j-messages
// ⚠️ 방문 집합을 빼는 돌연변이(망가진 순환에서 끝나지 않음)는 넣지 않았다 — 기존 시험 "이미 망가진 사이클이 DB 에 있어도 끝난다"가 시간 초과로만
//    잡아 한 번에 5분을 쓴다(판별력은 그 시험이 이미 지킨다).
import type { MutationBundle } from './types';

const INBOX = 'src/messaging/inbox.ts';
const READ = 'src/tools/read-messages.ts';
const LINEAGE = 'src/agents/lineage.ts';
const T_INBOX = ['test/inbox.test.ts'];
const T_LINEAGE = ['test/update-agent.test.ts'];

export default {
  about: '3차 점검 묶음 J 메시지 · 계보 — 지운 에이전트를 기다리게 하지 않는다 · 깊은 사슬도 사이클 · 조상(리포트 #2211 메시지-4 · 7)',
  tests: [...T_INBOX, ...T_LINEAGE],
  mutations: [
    {
      id: 'G4',
      name: '지운 에이전트의 inbox 가 pending 을 답한다(옛 판 — 0 을 영원히 기다림)',
      edits: [{ file: INBOX, from: "  if (!row || row.status === 'deleted') return null;", to: '  if (!row) return null;' }],
      tests: T_INBOX,
      expect: [/inbox 는 없는 ID 와 같은 404/],
    },
    {
      id: 'G4b',
      name: 'read_messages 가 지운 에이전트를 안 가린다(옛 판 — 0건 + next_check)',
      edits: [{ file: READ, from: "      if (self?.status === 'deleted') {", to: '      if (false) {' }],
      tests: T_INBOX,
      expect: [/inbox 는 없는 ID 와 같은 404/],
    },
    {
      id: 'G7',
      name: '계보 상한 64 가 판정(옛 판 — 64 보다 깊은 사이클을 받고 먼 조상을 계보 밖으로)',
      edits: [{ file: LINEAGE, from: 'export const LINEAGE_MAX_DEPTH = 4096;', to: 'export const LINEAGE_MAX_DEPTH = 64;' }],
      tests: T_LINEAGE,
      expect: [/사슬이 64보다 깊어도/],
    },
    {
      id: 'G7b',
      name: '보호 상한에 닿으면 "사이클 없음"(열린 쪽)',
      edits: [{ file: LINEAGE, from: '    if (seen.size >= MAX_DEPTH) return true;', to: '    if (seen.size >= MAX_DEPTH) return false;' }],
      tests: T_LINEAGE,
      expect: [/보호 상한을 넘는 사슬은 닫힌 쪽/],
    },
    {
      id: 'G7c',
      name: '조상 걷기에 상한이 없다(상한 너머 조상도 "조상이다" — 열린 쪽)',
      edits: [{ file: LINEAGE, from: '  for (let i = 0; i < MAX_DEPTH && cur; i++) {', to: '  for (let i = 0; cur; i++) {' }],
      tests: T_LINEAGE,
      expect: [/보호 상한을 넘는 사슬은 닫힌 쪽/],
    },
  ],
} satisfies MutationBundle;
