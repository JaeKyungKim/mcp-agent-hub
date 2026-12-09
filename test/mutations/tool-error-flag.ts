// 툴 오류 = isError(2026-11-07 · src/tools/_response.ts err() · test/tool-error-flag.test.ts).
// 지키는 것: err() 결과에 isError: true · 본문은 예전 바이트 그대로(pretty-print · extra 는 본문 안) · ok() 엔 칸이 없다 ·
//   모르는 인자 거절 · 가드의 response_too_large 가 err() 를 지난다(실패로 나간다) · 툴 오류 로그는 본문 머리로 한 줄.
// (알림 층이 isError · 옛 꼴 봉투에 안 붙는 것 = 묶음 auth-notices 의 L1 · L2)
// 돌리기 = npm run mutate -- tool-error-flag
import type { MutationBundle } from './types';

const R = 'src/tools/_response.ts';
const ERR_LINE = '  return { ...ok({ error: code, message, ...extra }), isError: true as const };';

export default {
  about: '툴 오류 = isError(err() 봉투 · 본문 바이트 · ok() 무변경 · 거절 · 가드 · 로그 한 줄)',
  tests: ['test/tool-error-flag.test.ts'],
  mutations: [
    { id: 'E1', name: 'err() 가 isError 를 안 단다(예전)', edits: [{ file: R, from: ERR_LINE, to: '  return ok({ error: code, message, ...extra });' }], expect: [/^err\(\) = isError true/, /^툴 오류\(err\) → isError true/] },
    {
      id: 'E2',
      name: 'ok() 에도 isError 칸(성공 바이트가 바뀐다)',
      edits: [{ file: R, from: "  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] };", to: "  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }], isError: false };" }],
      expect: [/^ok\(\) 엔 isError 칸이 없다/, /^성공 → isError 칸 없음/],
    },
    {
      id: 'E3',
      name: 'err() 본문을 한 줄 JSON 으로(바이트가 바뀐다)',
      edits: [{ file: R, from: ERR_LINE, to: "  return { content: [{ type: 'text' as const, text: JSON.stringify({ error: code, message, ...extra }) }], isError: true as const };" }],
      expect: [/^err\(\) = isError true/, /^툴 오류 로그/],
    },
    { id: 'E4', name: 'extra 를 본문 대신 봉투에', edits: [{ file: R, from: ERR_LINE, to: '  return { ...ok({ error: code, message }), isError: true as const, ...extra };' }], expect: [/^err\(\) = isError true/, /^extra 는 본문 안의 칸일 뿐/] },
    {
      id: 'E5',
      name: '모르는 인자 거절이 err() 를 안 지난다',
      edits: [{ file: 'src/tools/unknown-args.ts', from: "import { err } from './_response';", to: "import { ok } from './_response';\nconst err = (code: string, message: string, extra?: Record<string, unknown>) => ok({ error: code, message, ...extra });" }],
      expect: [/^모르는 인자 거절 → isError true/],
    },
    {
      id: 'E6',
      name: '가드의 response_too_large 가 err() 를 안 지난다',
      edits: [{ file: 'src/tools/response-budget.ts', from: "import { err } from './_response';", to: "import { ok } from './_response';\nconst err = (code: string, message: string, extra?: Record<string, unknown>) => ok({ error: code, message, ...extra });" }],
      expect: [/^가드의 response_too_large → isError/],
    },
  ],
} satisfies MutationBundle;
