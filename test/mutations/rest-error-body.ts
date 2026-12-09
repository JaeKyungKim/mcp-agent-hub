// REST 5xx answers in Fastify's shape with a generic message; the original error text goes to the error log only (audit #3780 B-4).
// Run: npm run mutate -- rest-error-body
import type { MutationBundle } from './types';

export default {
  about: 'REST 5xx bodies do not carry the original error text (SQLite messages · absolute paths)',
  tests: ['test/log.test.ts'],
  mutations: [
    {
      id: 'E1',
      name: 'the 5xx body carries the original error text',
      edits: [{ file: 'src/api/index.ts', from: '        message: tr`허브 안에서 오류가 났습니다 — 자세한 내용은 허브 PC 의 error 로그에 있습니다`,', to: '        message: errorMessage(err),' }],
      expect: [/^⭐ 던진 5xx /],
    },
    {
      id: 'E2',
      name: 'the 5xx goes back to Fastify’s default body',
      edits: [{ file: 'src/api/index.ts', from: '      return reply.code(status).send({', to: '      if (status > 0) return reply.send(err);\n      return reply.code(status).send({' }],
      expect: [/^⭐ 던진 5xx /],
    },
  ],
} satisfies MutationBundle;
