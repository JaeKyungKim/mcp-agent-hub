// 대시보드 dev 프록시(hub-ui/hub-tls-config.ts 의 hubProxy · vite dev) — 허브로 가는 모든 길이 원래 주소 표시(xfwd)를 붙인다 · 옛 /sse-agent 는 없다 (10-28)
// 11-26: 운영(5173)은 ui-server.ts 다 — 진짜 요청 시험(proxy-xfwd ① ③)은 그 서버를 보므로 여기 expect 에서 뺐다(운영 쪽 = 묶음 ui-server X1 · X2 · S1)
// 사람 로그인의 첫 계정 판정(루프백 소켓 + 프록시 표시 없음 · docs/DESIGN-hub-auth.md 0-2)이 이 불변식에 기댄다.
// 돌리기 = npm run mutate -- hub-ui-proxy
import type { MutationBundle } from './types';

export default {
  about: '대시보드 프록시 — 허브로 가는 길은 모두 xfwd · 표시 없이 넘기는 길(옛 /sse-agent) 0',
  tests: ['hub-ui/test/hub-tls-config.test.ts'],
  mutations: [
    {
      id: 'X1',
      name: '옛 /sse-agent(xfwd 없음 · 4000)를 되살림',
      edits: [
        {
          file: 'hub-ui/hub-tls-config.ts',
          from: '      xfwd: true,\n    },\n  }\n}',
          to: "      xfwd: true,\n    },\n    '/sse-agent': { target: target(apiPort), rewrite: (path: string) => path.replace(/^\\/sse-agent/, '/sse'), configure: closeUpstreamWithClient },\n  }\n}",
        },
      ],
      expect: [/^⑥ 허브로 가는 모든 길/],
    },
    {
      id: 'X2',
      name: '/api 의 xfwd 를 뺌',
      edits: [{ file: 'hub-ui/hub-tls-config.ts', from: '      xfwd: true,\n', to: '' }],
      expect: [/^⑥ 허브로 가는 모든 길/],
    },
  ],
} satisfies MutationBundle;
