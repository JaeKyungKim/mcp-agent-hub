// Source-install tools see the hub's pm2 settings from .env (audit #3780 M2) — scripts/use-hub-env.ts · init.sh ④ port.
// Run: npm run mutate -- use-hub-env
import type { MutationBundle } from './types';

const MOD = 'scripts/use-hub-env.ts';

export default {
  about: 'auth-reset · make-hub-tls open what the pm2 hub opens · an explicit shell location wins as a whole · init.sh ④ uses the pm2 port',
  tests: ['test/use-hub-env.test.ts'],
  mutations: [
    {
      id: 'UE1',
      name: 'relative places from .env are not resolved against the ecosystem folder',
      edits: [{ file: MOD, from: '    out[k] = LOCATION_KEYS.includes(k) ? path.resolve(cwd, s) : s;', to: '    out[k] = s;' }],
      expect: [/^① overlay/],
    },
    {
      id: 'UE2',
      name: 'a shell DB_PATH no longer blocks the other .env places (HUB_DATA_DIR from .env leaks in)',
      edits: [{ file: MOD, from: '    const shellOwns = LOCATION_KEYS.includes(k) ? shellPlaces : has(k);', to: '    const shellOwns = has(k);' }],
      expect: [/^② the shell wins/],
    },
    {
      id: 'UE3',
      name: 'the module no longer applies anything',
      edits: [{ file: MOD, from: 'if (!IN_PACKAGE && ', to: 'if (IN_PACKAGE && ' }],
      expect: [/^③ end to end/],
    },
    {
      id: 'UE6',
      name: 'HUB_ENV_SHELL_ONLY=1 is ignored (tests pick up the checkout .env again)',
      edits: [{ file: MOD, from: " && process.env.HUB_ENV_SHELL_ONLY !== '1') applyHubEnv();", to: ') applyHubEnv();' }],
      expect: [/^③ end to end/],
    },
    {
      id: 'UE4',
      name: 'auth-reset no longer loads the hub settings first',
      edits: [{ file: 'scripts/auth-reset.ts', from: "import './use-hub-env'; // first:", to: '// (removed) first:' }],
      expect: [/^④ wiring/],
    },
    {
      id: 'UE5',
      name: 'init.sh ④ puts the shell port into the revocation-list address again',
      edits: [{ file: 'init.sh', from: '--crl-port "$P_API"', to: '--crl-port "$PORT_API"' }],
      expect: [/^④ wiring/],
    },
  ],
} satisfies MutationBundle;
