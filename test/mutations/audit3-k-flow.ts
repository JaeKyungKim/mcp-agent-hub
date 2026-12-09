// 3차 점검 묶음 K — Flow 앞 날 비용(리포트 #2211 파일-4 · 11-14): 그날 뒤는 그날 아직 답 없는 질문 번호에 단 답만(덮는 색인 범위) ·
// 볼 질문이 없으면 그날 뒤를 안 본다 · 답은 옛 셈(그날 뒤 전부)과 같다(밖에서 온 답 · 허브 알림 · 이 워크스페이스에 안 닿는 답).
// 시험 = test/flow-day-cost.test.ts(+ 줄기 규칙 test/flow-main-page.test.ts). 돌리기 = npm run mutate -- audit3-k-flow
import type { MutationBundle } from './types';

const THREADS = 'src/flow/threads.ts';
const SCOPE = 'src/flow/scope.ts';
const T = ['test/flow-day-cost.test.ts', 'test/flow-main-page.test.ts'];

export default {
  about: '3차 점검 묶음 K Flow — 앞 날 줄기가 그날 뒤 전부를 읽지 않는다 · 같은 답(리포트 #2211 파일-4)',
  tests: T,
  mutations: [
    {
      id: 'KF1',
      name: '그날 뒤 전부를 읽는다(옛 판 — scopeMessages(ws, hi, null))',
      edits: [
        {
          file: THREADS,
          from:
            "  const unanswered = hi === null ? [] : scope.messages.filter((m) => !m.system && m.type === 'question' && !answered.has(m.id)).map((m) => m.id);\n" +
            '  if (hi !== null) for (const id of answeredFrom(ws, hi, unanswered, scope.agents)) answered.add(id);\n',
          to: '  if (hi !== null) for (const m of scopeMessages(ws, hi, null, scope.agents).messages) if (m.ref !== null) answered.add(m.ref);\n',
        },
      ],
      expect: [/JS 로 옮기는 줄 수/],
    },
    {
      id: 'KF2',
      name: '다른 워크스페이스에 놓인 답(밖에서 온 DM 답)을 안 본다',
      edits: [{ file: SCOPE, from: '  for (const w of sqlite.prepare(SCOPE_SQL.otherWorkspaces).all(ws) as Array<{ id: string }>) foreign.push(', to: '  for (const w of [] as Array<{ id: string }>) foreign.push(' }],
      expect: [/그날\(10-01\) ka/, /날마다/],
    },
    {
      id: 'KF3',
      name: '밖의 답이면 이 워크스페이스에 안 닿아도 답으로 센다(받는 쪽을 안 본다)',
      edits: [{ file: SCOPE, from: '    if ((targetsIn(r.id, r.id + 1).get(r.id) ?? []).some((t) => agents.has(t.agent))) out.add(r.ref);', to: '    out.add(r.ref);' }],
      expect: [/그날\(10-01\) ka/, /날마다/],
    },
    {
      id: 'KF4',
      name: '워크스페이스 없는 메시지(허브 알림)의 답을 안 본다',
      edits: [{ file: SCOPE, from: '  const foreign = sqlite.prepare(SCOPE_SQL.noWsRepliesFrom).all(from, want) as ReplyRow[];', to: '  const foreign: ReplyRow[] = [];' }],
      expect: [/그날\(10-01\) ka/, /날마다/],
    },
    {
      id: 'KF5',
      name: '볼 질문이 없어도 그날 뒤 문장을 돌린다(빈 날 바로 끝 없음)',
      edits: [{ file: SCOPE, from: '  if (qs.length === 0) return out;\n', to: '' }],
      expect: [/빈 날/, /질문 없는 날/, /그날 다 답한 날/],
    },
  ],
} satisfies MutationBundle;
