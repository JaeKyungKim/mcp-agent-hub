// README Configuration = the .env contract for both ecosystems (audit #3780 M1) · HUB_TOKEN no longer passed (A-5) · the deploy's
// HUB_TOKEN check still sees a value in .env (scripts/hub-env.cjs reads the file).
// Run: npm run mutate -- ecosystem-env
import type { MutationBundle } from './types';

const ECO = 'ecosystem.config.js';
const PKG = 'scripts/package/ecosystem.config.js';

export default {
  about: 'README Configuration variables reach the hub in both ecosystems · HUB_TOKEN not passed · hub-env still sees it in .env',
  tests: ['test/ecosystem-env.test.ts'],
  mutations: [
    {
      id: 'EV1',
      name: 'the source ecosystem drops HUB_TLS again',
      edits: [{ file: ECO, from: "  'HUB_TLS',\n  'HUB_TRUSTED_PROXIES',", to: "  'HUB_TRUSTED_PROXIES'," }],
      expect: [/^① ② source install/],
    },
    {
      id: 'EV2',
      name: 'the source dashboard app no longer gets HUB_TLS',
      edits: [{ file: ECO, from: "const UI_KEYS = ['HUB_DATA_DIR', 'HUB_TLS', 'HUB_ALLOWED_HOSTS'];", to: "const UI_KEYS = ['HUB_DATA_DIR', 'HUB_ALLOWED_HOSTS'];" }],
      expect: [/^① ② source install/],
    },
    {
      id: 'EV3',
      name: 'the source hub gets HUB_TOKEN again',
      edits: [{ file: ECO, from: '        HUB_HOST,\n        ...passThrough,', to: "        HUB_HOST,\n        HUB_TOKEN: secrets.HUB_TOKEN || '',\n        ...passThrough," }],
      expect: [/^③ source install/],
    },
    {
      id: 'EV4',
      name: 'the package drops MCP_BODY_LIMIT',
      edits: [{ file: PKG, from: "'HUB_TRUSTED_PROXIES', 'HUB_TLS', 'MCP_BODY_LIMIT'];", to: "'HUB_TRUSTED_PROXIES', 'HUB_TLS'];" }],
      expect: [/^④ install package/],
    },
    {
      id: 'EV5',
      name: 'the package dashboard app no longer gets HUB_TLS',
      edits: [{ file: PKG, from: "const UI_PASS = ['HUB_DATA_DIR', 'HUB_TLS_DIR', 'LOG_DIR', 'HUB_ALLOWED_HOSTS', 'HUB_TLS'];", to: "const UI_PASS = ['HUB_DATA_DIR', 'HUB_TLS_DIR', 'LOG_DIR', 'HUB_ALLOWED_HOSTS'];" }],
      expect: [/^④ install package/],
    },
    {
      id: 'EV6',
      name: 'hub-env stops reading HUB_TOKEN from .env (the deploy guard goes blind)',
      edits: [{ file: 'scripts/hub-env.cjs', from: "  ['HUB_TOKEN', String(env.HUB_TOKEN || '').trim() || tokenInDotEnv() ? 'set' : 'unset'],", to: "  ['HUB_TOKEN', String(env.HUB_TOKEN || '').trim() ? 'set' : 'unset']," }],
      tests: ['test/hub-env.test.ts'],
      expect: [/^⑥ 이 저장소 ecosystem/],
    },
  ],
} satisfies MutationBundle;
