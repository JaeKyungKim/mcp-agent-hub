// write-busy 대조군(락이 없으면 즉시 성공 · 오탐 0) — 세 번 중 가장 빠른 것으로 보게 바꾼 뒤에도(10-28 · 부하 흔들림)
// 늘 느린 쓰기 길은 여전히 잡는가. 돌리기 = npm run mutate -- write-busy-control
import type { MutationBundle } from './types';

const CONTROL = /^락이 없으면 평소처럼 즉시 성공한다/;

export default {
  about: 'write-busy 대조군 — 쓰기마다 300ms 기다리는 길을 세 번 중 가장 빠른 것으로도 잡는다',
  tests: ['test/context-write-busy.test.ts', 'test/tech-write-busy.test.ts'],
  mutations: [
    {
      id: 'B1',
      name: 'set_context 가 쓰기마다 300ms 기다림',
      edits: [
        {
          file: 'src/tools/set-context.ts',
          from: '    async ({ key, value, workspace, owner_id, summary }) => {\n',
          to: '    async ({ key, value, workspace, owner_id, summary }) => {\n      await new Promise((r) => setTimeout(r, 300));\n',
        },
      ],
      tests: ['test/context-write-busy.test.ts'],
      expect: [CONTROL],
    },
    {
      id: 'B2',
      name: 'set_tech 가 쓰기마다 300ms 기다림',
      edits: [
        {
          file: 'src/tools/tech/curate.ts',
          from: '    async ({ tech_key, title, summary, rationale, tradeoffs, refs, categories, supersedes, from_agent_id }, extra) => {\n',
          to: '    async ({ tech_key, title, summary, rationale, tradeoffs, refs, categories, supersedes, from_agent_id }, extra) => {\n      await new Promise((r) => setTimeout(r, 300));\n',
        },
      ],
      tests: ['test/tech-write-busy.test.ts'],
      expect: [CONTROL],
    },
  ],
} satisfies MutationBundle;
