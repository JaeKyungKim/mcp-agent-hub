// 작은 고침 후속 ④(11-14 · 백로그 #2415 §08) — test/auth-client/e2e-2a2.ts 하네스가 끝에 시험 계정 · 키 · 토큰을 안 지웠다
//   (결과 폴더에 cred.json · keys · Claude Code 설정 폴더(격리 허브의 OAuth 토큰) · 가짜 HOME 의 스크립트 토큰 파일이 다음 실행까지 남았다).
// 지키는 것(소스 — 하네스 실행은 무겁다): 시험 계정을 쓰는 하네스는 모두 마지막 finally 에서 계정 · 키를 지운다 · e2e-2a2 = 씨앗부터 try 안 ·
//   내린 뒤 지운다 · 설정 폴더 · 가짜 HOME 까지 · 조사용은 남긴다 · 확인 칸 · 결과 폴더 안만 · 쥔 파일은 다시 시도.
// 돌리기 = npm run mutate -- small-fix2-e2e
import type { MutationBundle } from './types';

const H = 'test/auth-client/e2e-2a2.ts';
const K6 = 'test/auth-client/e2e-k6.ts';
const ALL = /모두 마지막 finally 에서 cred\.json · keys 를 지운다/;
const ONE = /e2e-2a2 — 씨앗부터 try 안/;

export default {
  about: '작은 고침 후속 ④ — 하네스 끝 정리(시험 계정 · 키 · 토큰) · e2e-2a2 = 씨앗부터 try 안 · 내린 뒤 · 설정 폴더 · 가짜 HOME · 확인 칸 · 결과 폴더 안만',
  tests: ['test/auth-client-cleanup.test.ts'],
  mutations: [
    {
      id: 'E1',
      name: '옛 판 — e2e-2a2 의 finally 가 지우지 않는다',
      edits: [
        {
          file: H,
          from: "    const left = scrubSecrets();\n    check('위생 — 시험 계정 · 키 폴더 · 토큰 파일(Claude Code 설정 폴더 · 가짜 HOME)을 지웠다', left.length === 0, left.join(', '));\n",
          to: '',
        },
      ],
      expect: [ALL, ONE],
    },
    {
      id: 'E2',
      name: '씨앗이 try 밖(씨앗 · 계정 읽기가 실패하면 안 지운다)',
      edits: [
        { file: H, from: '  mkdirSync(OUT, { recursive: true });\n  const ccs: Cc[] = [];', to: '  mkdirSync(OUT, { recursive: true });\n  seed();\n  const ccs: Cc[] = [];' },
        { file: H, from: '    seed();\n    cred = JSON.parse', to: '    cred = JSON.parse' },
      ],
      expect: [ONE],
    },
    {
      id: 'E3',
      name: '내리기 전에 지운다(Claude Code · 허브가 쥔 파일)',
      edits: [
        {
          file: H,
          from: '    for (const c of ccs) c.kill();\n    await stopHub();\n    // 비밀이 든 것 — 성공 · 실패 어느 길이든(11-14 후속 ④ — 옛 판은 다음 실행까지 결과 폴더에 남겼다)\n    const left = scrubSecrets();\n',
          to: '    const left = scrubSecrets();\n    for (const c of ccs) c.kill();\n    await stopHub();\n',
        },
      ],
      expect: [ONE],
    },
    {
      id: 'E4',
      name: 'Claude Code 설정 폴더(OAuth 토큰)를 안 지운다',
      edits: [{ file: H, from: 'const SECRET_ENTRIES = /^(cred\\.json|keys|cc-.+|home-.+)$/;', to: 'const SECRET_ENTRIES = /^(cred\\.json|keys|home-.+)$/;' }],
      expect: [ONE],
    },
    {
      id: 'E5',
      name: '가짜 HOME(스크립트 토큰 파일)을 안 지운다',
      edits: [{ file: H, from: 'const SECRET_ENTRIES = /^(cred\\.json|keys|cc-.+|home-.+)$/;', to: 'const SECRET_ENTRIES = /^(cred\\.json|keys|cc-.+)$/;' }],
      expect: [ONE],
    },
    {
      id: 'E6',
      name: '조사용(DB · 로그)까지 지운다',
      edits: [{ file: H, from: 'const SECRET_ENTRIES = /^(cred\\.json|keys|cc-.+|home-.+)$/;', to: 'const SECRET_ENTRIES = /^(cred\\.json|keys|cc-.+|home-.+|hub.+)$/;' }],
      expect: [ONE],
    },
    {
      id: 'E7',
      name: '못 지운 것을 확인하지 않는다(결과에 안 실린다)',
      edits: [
        {
          file: H,
          from: "    check('위생 — 시험 계정 · 키 폴더 · 토큰 파일(Claude Code 설정 폴더 · 가짜 HOME)을 지웠다', left.length === 0, left.join(', '));\n",
          to: '    void left;\n',
        },
      ],
      expect: [ONE],
    },
    {
      id: 'E8',
      name: '결과 폴더 밖(작업 폴더 기준 이름)을 지운다',
      edits: [{ file: H, from: '      rmSync(join(OUT, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });', to: '      rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });' }],
      expect: [ONE],
    },
    {
      id: 'E9',
      name: '방금 내린 프로세스가 쥔 파일을 다시 시도하지 않는다',
      edits: [{ file: H, from: '{ recursive: true, force: true, maxRetries: 5, retryDelay: 300 }', to: '{ recursive: true, force: true }' }],
      expect: [ONE],
    },
    {
      id: 'E10',
      name: '다른 하네스(e2e-k6)가 끝 정리를 잃는다 — 일반 규칙이 잡는다',
      edits: [{ file: K6, from: "    for (const p of ['cred.json', 'keys', 'mr-none', 'mr-desktop']) rmSync(join(OUT, p), { recursive: true, force: true });\n", to: '' }],
      expect: [ALL],
    },
  ],
} satisfies MutationBundle;
