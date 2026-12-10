// First run of a public install (audit #3780): one address name for setup and dashboard (A-7) · Node below engines stops init.sh (A-4).
// Run: npm run mutate -- install-first-run
import type { MutationBundle } from './types';

export default {
  about: 'Setup / dashboard addresses use 127.0.0.1 everywhere · init.sh checks package.json engines before any step',
  tests: ['test/setup-address.test.ts'],
  mutations: [
    {
      id: 'IF1',
      name: "the hub's SETUP_URL goes back to localhost",
      edits: [{ file: 'src/auth/setup.ts', from: 'export const SETUP_URL = `https://127.0.0.1:${hubApiPort()}/setup`;', to: 'export const SETUP_URL = `https://localhost:${hubApiPort()}/setup`;' }],
      expect: [/^⭐ SETUP_URL and every printed/],
    },
    {
      id: 'IF2',
      name: 'init.sh prints the dashboard on localhost again',
      edits: [{ file: 'init.sh', from: '대시보드 $scheme://127.0.0.1:$P_UI"', to: '대시보드 $scheme://localhost:$P_UI"' }],
      expect: [/^⭐ SETUP_URL and every printed/],
    },
    {
      id: 'IF3',
      name: 'the Linux navigator prints the setup page on localhost',
      edits: [{ file: 'scripts/package/install-hub.sh', from: 'SETUP_URL="https://127.0.0.1:$API/setup"', to: 'SETUP_URL="https://localhost:$API/setup"' }],
      expect: [/^⭐ SETUP_URL and every printed/],
    },
    {
      id: 'IF4',
      name: 'init.sh warns about an old Node but goes on anyway',
      edits: [{ file: 'init.sh', from: '  ask "$(T "  그래도 계속할까요?" "  Continue anyway?")" N || fail', to: '  : || fail' }],
      tests: ['test/init-sh.test.ts'],
      expect: [/^⭐ Node below package\.json engines/],
    },
  ],
} satisfies MutationBundle;
