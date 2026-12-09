// 받는 주소(src/util/bind-host.ts · 10-29 소유자 "기본 바인딩 127.0.0.1 · 루프백 밖은 명시 · 라이브는 env 로")
// 지키는 것: 기본 127.0.0.1 · 허브 두 포트 · 대시보드가 같은 값 · 루프백 밖이면 경고 · ecosystem 이 .env 값을 넘김 ·
//   배포가 실행 폴더 .env 에 HUB_HOST 없이 이 기능을 띄우지 않음 · 루프백 가르기가 넓지 않음
// 돌리기 = npm run mutate -- bind-host
import type { MutationBundle } from './types';

export default {
  about: '받는 주소 HUB_HOST — src/util/bind-host.ts · ecosystem · deploy-live',
  tests: ['test/bind-host.test.ts'],
  mutations: [
    {
      id: 'B1',
      name: '기본이 0.0.0.0(모든 네트워크)',
      edits: [{ file: 'src/util/bind-host.ts', from: "export const DEFAULT_BIND_HOST = '127.0.0.1';", to: "export const DEFAULT_BIND_HOST = '0.0.0.0';" }],
      expect: [/^① /],
    },
    {
      id: 'B2',
      name: 'MCP(평문)가 받는 주소를 무시(모든 주소)',
      edits: [{ file: 'src/index.ts', from: '  mcpServer.listen(PORT_MCP, BIND_HOST, onMcpListening);', to: '  mcpServer.listen(PORT_MCP, onMcpListening);' }],
      expect: [/^③ /],
    },
    {
      id: 'B3',
      name: 'REST(평문)가 0.0.0.0 을 글자로',
      edits: [{ file: 'src/api/index.ts', from: '    await app.listen({ port: PORT_API, host: BIND_HOST });', to: "    await app.listen({ port: PORT_API, host: '0.0.0.0' });" }],
      expect: [/^③ /, /^⑥ /],
    },
    {
      id: 'B4',
      name: '루프백 밖인데 경고 없음',
      edits: [{ file: 'src/index.ts', from: 'if (!isLoopbackHost(BIND_HOST)) log(EV.hub.lanOpen, { host: BIND_HOST });', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'B5',
      name: 'ecosystem 이 대시보드에 HUB_HOST 를 안 넘김',
      edits: [{ file: 'ecosystem.config.js', from: '        HUB_HOST,\n        PORT_UI,', to: '        PORT_UI,' }],
      expect: [/^④ /],
    },
    {
      id: 'B6',
      name: '배포가 실행 폴더 .env 의 HUB_HOST 를 안 봄',
      edits: [{ file: 'scripts/deploy-live.sh', from: `if git cat-file -e "$FULL:src/util/bind-host.ts" 2> /dev/null && ! grep -q '^HUB_HOST=' "$LIVE/.env"; then`, to: 'if false; then' }],
      expect: [/^⑤ /],
    },
    {
      id: 'B7',
      name: '루프백 가르기가 넓음(127. 로 시작하면 다)',
      edits: [{ file: 'src/util/bind-host.ts', from: '/^127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}$/', to: '/^127\\./' }],
      expect: [/^② /],
    },
  ],
} satisfies MutationBundle;
