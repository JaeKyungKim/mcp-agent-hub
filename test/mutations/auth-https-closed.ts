// Closed for HTTPS — a plain-HTTP LAN hub with accounts refuses at every door (src/auth/mode.ts closedForHttps · audit #3780 M7).
// Guards: the one verdict · the REST gate · /mcp (no token honoured · no OAuth resource metadata) · shell writes · reads ·
//   no blocked-connection notice for these refusals.
// Run: npm run mutate -- auth-https-closed
import type { MutationBundle } from './types';

const T = ['test/auth-https-closed.test.ts'];

export default {
  about: 'Plain-HTTP LAN hub with accounts is closed at every door (REST · /mcp · shell writes · reads)',
  tests: T,
  mutations: [
    {
      id: 'H1',
      name: 'the verdict never closes',
      edits: [{ file: 'src/auth/mode.ts', from: "mode === 'https_required' && accounts > 0;", to: "mode === 'https_required' && accounts < 0;" }],
      expect: [/^① /, /^③ /, /^④ /],
    },
    {
      id: 'H2',
      name: '/mcp stays open on plain HTTP (the old behaviour)',
      edits: [{ file: 'src/auth/mcp-gate.ts', from: '      if (!closedForHttps(mode, accountCount())) return { ok: true, auth: NONE };', to: '      return { ok: true, auth: NONE };' }],
      expect: [/^④ /],
    },
    {
      id: 'H3',
      name: '/mcp advertises the OAuth login it cannot finish',
      edits: [{ file: 'src/auth/mcp-gate.ts', from: "    res.status(401).set('www-authenticate', 'Bearer').json({ error: b.error, error_description: b.message });", to: "    res.status(401).set('www-authenticate', wwwAuthenticate(origin, false)).json({ error: b.error, error_description: b.message });" }],
      expect: [/^④ /],
    },
    {
      id: 'H4',
      name: 'shell writes stay open on plain HTTP',
      edits: [{ file: 'src/auth/shell-auth.ts', from: '      return closedForHttps(mode, accountCount()) ? { status: 401, body: httpsRequiredBody() } : null;', to: '      return accountCount() < 0 ? { status: 401, body: httpsRequiredBody() } : null;' }],
      expect: [/^③ /],
    },
    {
      id: 'H5',
      name: 'reads stay open on plain HTTP',
      edits: [{ file: 'src/auth/read-auth.ts', from: '      return closedForHttps(mode, accountCount()) ? { status: 401, body: httpsRequiredBody() } : null;', to: '      return accountCount() < 0 ? { status: 401, body: httpsRequiredBody() } : null;' }],
      expect: [/^③ /],
    },
    {
      id: 'H6',
      name: 'the REST gate asks for a login it cannot take',
      edits: [{ file: 'src/auth/gate.ts', from: '  if (closedForHttps(mode, accounts)) return { pass: false, status: 401, ...httpsRequiredBody() };\n', to: '' }],
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'H7',
      name: 'the refusals raise blocked-connection notices',
      edits: [{ file: 'src/auth/read-auth.ts', from: "r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection(", to: 'r.status === 401) noteBlockedConnection(' }],
      expect: [/^③ /],
    },
  ],
} satisfies MutationBundle;
