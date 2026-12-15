// npm run dev(scripts/dev.cjs · 10-29 소유자 "만들기") — 허브 → 포트 확인 → 대시보드 · 거절 · 내리기
// 지키는 것: 허브 REST 가 열린 뒤에 대시보드 · 라이브 자료가 있는 폴더(.env HUB_LIVE_DATA)에서 라이브 DB 로 안 띄움 · 겹치는 포트 거절 ·
//   ::1 로만 연 vite 도 "떴다"로 본다 · 자식에게 stdin 을 주지 않는다(주면 vite 가 뜨다 멈춘다)
// 돌리기 = npm run mutate -- dev-launcher
import type { MutationBundle } from './types';

export default {
  about: 'npm run dev — scripts/dev.cjs',
  tests: ['test/dev-launcher.test.ts'],
  mutations: [
    {
      id: 'V1',
      name: '허브를 안 기다리고 대시보드를 바로 띄움',
      edits: [{ file: 'scripts/dev.cjs', from: '  if (!(await waitPort(PORT_API, 60, () => hub.exitCode === null && !closing))) {', to: '  if (false) {' }],
      expect: [/^④ /],
    },
    {
      id: 'V2',
      name: '.env 의 HUB_LIVE_DATA(라이브 자료가 있는 폴더)를 안 봄',
      edits: [{ file: 'scripts/dev.cjs', from: '  if (!placed && fs.existsSync(envFile) &&', to: '  if (false && fs.existsSync(envFile) &&' }],
      expect: [/^① \.env/],
    },
    {
      id: 'V3',
      name: '겹치는 포트를 안 봄',
      edits: [{ file: 'scripts/dev.cjs', from: '  for (const p of [PORT_MCP, PORT_API, PORT_UI])\n', to: '  for (const p of [])\n' }],
      expect: [/^③ /],
    },
    {
      id: 'V4',
      name: '포트 확인이 127.0.0.1 만(::1 로 연 vite 를 놓침)',
      edits: [{ file: 'scripts/dev.cjs', from: " || (await portBusyOn(port, '::1'));", to: ';' }],
      expect: [/^③-b /],
    },
    {
      id: 'V5',
      name: '자식에게 stdin 을 물려줌',
      edits: [{ file: 'scripts/dev.cjs', from: "stdio: ['ignore', 'inherit', 'inherit']", to: "stdio: 'inherit'" }],
      expect: [/^④ /],
    },
  ],
} satisfies MutationBundle;
