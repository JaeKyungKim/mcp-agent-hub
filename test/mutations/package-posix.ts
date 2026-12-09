// 설치 꾸러미의 POSIX 권한(12-08 설치 꾸러미 리뷰 I2) — scripts/package/install.cjs ownOnly · scripts/make-hub-tls.ts
// 지키는 것: 자리 셋(자료 · 키 · 로그)을 0700 으로 만든다 · 헐거운 옛 폴더를 좁힌다 · tls 폴더 0700 · TLS 개인 키(ca.key · hub.key) 0600 —
//   내비게이터 sh 의 umask 022 · systemd 의 pm2 띄우기 아래에서도(전엔 DB · 백업 · 개인 키가 0644)
// ⚠️ Linux · macOS 만(시험이 POSIX 권한을 본다 — Windows 에선 건너뛰어 "놓침"): WSL 에서 돌린다 — docs/claude/package-linux.md
// ⚠️ 시험이 진짜 pm2 를 부르지 않는다(test/package-kit.ts) · 꾸러미 · 자리는 OS 임시 자리.
// 돌리기 = (WSL) npm run mutate -- package-posix
import type { MutationBundle } from './types';

const INSTALL = 'scripts/package/install.cjs';
const TLS = 'scripts/make-hub-tls.ts';

export default {
  about: '설치 꾸러미의 POSIX 권한 — 자리 셋 0700 · 헐거운 옛 폴더 좁히기 · tls 폴더 0700 · 개인 키 0600(Linux 에서)',
  tests: ['test/package-install.test.ts'],
  mutations: [
    {
      id: 'X1',
      name: '헐거운 옛 자리를 안 좁힌다(0755 그대로 — 남이 DB · 백업을 읽는다)',
      edits: [{ file: INSTALL, from: '  fs.chmodSync(dir, 0o700);\n  return true;', to: '  return true;' }],
      expect: [/^⑪ I2 /],
    },
    {
      id: 'X2',
      name: '자리를 umask 그대로 만든다(0755)',
      edits: [{ file: INSTALL, from: '  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });', to: '  fs.mkdirSync(dir, { recursive: true });' }],
      expect: [/^⑪ I2 ownOnly/],
    },
    {
      id: 'X3',
      name: 'TLS 개인 키를 umask 그대로 쓴다(0644)',
      edits: [{ file: TLS, from: '    writeFileSync(P(f), readFileSync(W(f)), secret ? { mode: 0o600 } : {});\n    if (posix && secret) chmodSync(P(f), 0o600);', to: '    writeFileSync(P(f), readFileSync(W(f)));' }],
      expect: [/^① /],
    },
    {
      id: 'X4',
      name: 'tls 폴더를 umask 그대로 만든다(0755)',
      edits: [{ file: TLS, from: '  mkdirSync(dir, { recursive: true, mode: 0o700 });\n  if (posix) chmodSync(dir, 0o700);', to: '  mkdirSync(dir, { recursive: true });' }],
      expect: [/^① /],
    },
  ],
} satisfies MutationBundle;
