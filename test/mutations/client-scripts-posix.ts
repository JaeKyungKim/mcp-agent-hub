// Desktop config writers of setup-hub-tls.sh keep the file's mode and write through a symlink (audit #3780 bundle 4 · C2-11)
// ⚠️ Linux · macOS only — the test checks POSIX modes and a symlink (on Windows it skips, so here it would "survive"):
// run it in WSL or on Linux. Run: npm run mutate -- client-scripts-posix
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';

export default {
  about: 'setup-hub-tls.sh desktop config writers keep the mode (0600) and the symlink — python and node (Linux)',
  tests: ['test/setup-hub-tls.test.ts'],
  mutations: [
    {
      id: 'CP1',
      name: 'python writer: no chmod before the swap (the file becomes 0644)',
      edits: [{ file: SH, from: '  try: os.chmod(t,os.stat(real).st_mode&0o777)\n  except OSError: pass\n', to: '' }],
      expect: [/^㉓ 데스크톱 설정을 고칠 때/],
    },
    {
      id: 'CP2',
      name: 'node writer: swaps the link itself (the symlink becomes a plain file)',
      edits: [{ file: SH, from: 'const saveKeep=(f,d)=>{let real=f;try{real=fs.realpathSync(f)}catch(e){}', to: 'const saveKeep=(f,d)=>{let real=f;' }],
      expect: [/^㉓ 데스크톱 설정을 고칠 때/],
    },
  ],
} satisfies MutationBundle;
