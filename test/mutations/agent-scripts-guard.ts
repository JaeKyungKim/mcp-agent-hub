// 허브가 권하는 스크립트의 잘림 방지(#1117 ⑦ · 10-28) — 받다가 끊긴 파일은 아무것도 실행하지 않는다
// 돌리기 = npm run mutate -- agent-scripts-guard
import type { MutationBundle } from './types';

export default {
  about: '스크립트 잘림 방지(main 으로 감싸고 맨 끝 { main "$@"; } 에서만 부른다 · ps1 은 Main)',
  tests: ['test/agent-scripts.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: 'wait-inbox.sh 감싸기를 뺌(옛 꼴)',
      edits: [
        { file: 'src/agent-scripts/wait-inbox.sh', from: 'main() {\nset -u', to: 'set -u' },
        { file: 'src/agent-scripts/wait-inbox.sh', from: '}\n{ main "$@"; }\n', to: '' },
      ],
      expect: [/^wait-inbox\.sh — 이름/, /^wait-inbox\.sh — 어디서 끊겨도/],
    },
    {
      id: 'G2',
      name: 'setup-hub-tls.sh 부르는 줄을 맨 main "$@" 로(`main` 까지만 받아지면 인자 없이 돈다)',
      edits: [
        { file: 'src/agent-scripts/setup-hub-tls.sh', from: '{ main "$@"; }\n', to: 'main "$@"\n' },
      ],
      expect: [/^setup-hub-tls\.sh — 어디서 끊겨도/],
    },
    {
      id: 'G3',
      name: 'machine-id.sh 감싸기 밖에 실행 줄',
      edits: [
        {
          file: 'src/agent-scripts/machine-id.sh',
          from: 'main() {\nset -u',
          to: 'echo start >&2\nmain() {\nset -u',
        },
      ],
      expect: [/^machine-id\.sh — 어디서 끊겨도/],
    },
    {
      id: 'G4',
      name: 'setup-hub-tls.ps1 감싸기를 뺌',
      edits: [
        { file: 'src/agent-scripts/setup-hub-tls.ps1', from: 'function Main {\n', to: '' },
        { file: 'src/agent-scripts/setup-hub-tls.ps1', from: '}\nMain\n', to: '' },
      ],
      expect: [/^setup-hub-tls\.ps1 — 끊긴 파일은/],
    },
  ],
} satisfies MutationBundle;
