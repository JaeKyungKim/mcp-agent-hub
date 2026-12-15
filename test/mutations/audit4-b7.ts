// 4th audit bundle 7 (#3780 low items A-5 · A-6 · B-3 · C1-3 · C1-7 · C1-8 · D-4 · D-5 · D-9) — a re-anchor does not overwrite a concurrent edit · a failed logout does not
// look like one · a cut tech list says so · overlapping step-up prompts share one answer · a large body waits for the token check · REST /context sizes without the values
// · the branch chosen with a registration stays when its clone fails · a project name shared by two workspaces shows in both · folders next to the clone are
// named before they are shared · the retired HUB_TOKEN is no folder mark.
// Run = npm run mutate -- audit4-b7
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);

export default {
  about: '4차 점검 묶음 7 — 재앵커 경합(C1-3) · 로그아웃 실패(D-4) · Tech 목록 잘림(D-5) · TOTP 다시 묻기 겹침(D-9) · 로그인 전 큰 본문(B-3) · 컨텍스트 목록 · 등록 브랜치(C1-8) · 같은 이름의 project(C1-7) · 옆 폴더(A-6) · 폴더 표지(A-5)',
  tests: ['hub-ui/test/auth-client.test.ts'],
  mutations: [
    {
      id: 'AN1',
      name: 'the re-anchor writes whatever happened while it waited on git',
      edits: [
        {
          file: 'src/tools/feature-guide/patch.ts',
          from: '        .set({ anchorCommit: anchor_commit, updatedAt: now })' + NL + '        .where(unchangedSince(node))',
          to: '        .set({ anchorCommit: anchor_commit, updatedAt: now })' + NL + '        .where(eq(featureGuides.id, node.id))',
        },
      ],
      tests: ['test/feature-guide.test.ts'],
      expect: [/while set_feature_guide_anchor waits on git/],
    },
    {
      id: 'LO1',
      name: 'a logout the hub never saw clears the tab anyway',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '    if (status !== 401) return {', to: '    if (status === 0) return {' }],
      expect: [/logout keeps the tab signed in/],
    },
    {
      id: 'SU1',
      name: 'every refused request opens its own prompt',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '  if (asking) return asking' + NL, to: '' }],
      expect: [/share one prompt/],
    },
    {
      id: 'TL1',
      name: 'GET /tech never says it was cut',
      edits: [{ file: 'src/api/routes/tech.ts', from: 'truncated: all.length > rows.length', to: 'truncated: false' }],
      tests: ['test/tech.test.ts'],
      expect: [/says when the list is cut/],
    },
    {
      id: 'BG1',
      name: 'every body is parsed before the login again',
      edits: [{ file: 'src/mcp/body-gate.ts', from: 'mayBeLarge(req.headers) && !known(req) ? next()', to: 'false ? next()' }],
      tests: ['test/mcp-body-gate.test.ts'],
      expect: [/large body from an unknown caller/],
    },
    {
      id: 'BG2',
      name: 'a compressed body counts by its packed size',
      edits: [{ file: 'src/mcp/body-gate.ts', from: "  if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity') return true;" + NL, to: '' }],
      tests: ['test/mcp-body-gate.test.ts'],
      expect: [/cannot hide the size/],
    },
    {
      id: 'CX1',
      name: 'REST /context answers in key order instead of its old order',
      edits: [{ file: 'src/api/routes/context.ts', from: 'contextRows(workspace).sort((a, b) => a.rid - b.rid)', to: 'contextRows(workspace)' }],
      tests: ['test/api.test.ts'],
      expect: [/GET \/context keeps its order and sizes/],
    },
    {
      id: 'RB1',
      name: 'the dashboard drops the chosen branch when the clone fails, without a word',
      edits: [
        {
          file: 'src/api/routes/feature-guides.ts',
          from: 'const pinned = await pinRegisteredBranch(ws, project, branch, sync);',
          to: "const pinned = sync.ok ? await pinRegisteredBranch(ws, project, branch, sync) : 'none';",
        },
      ],
      tests: ['test/feature-guide-repos.test.ts'],
      expect: [/REST: the chosen branch stays after a failed first clone/, /REST: a fetch that fails on an existing mirror/],
    },
    {
      id: 'RB2',
      name: 'a branch the mirror does not have is stored anyway',
      edits: [
        {
          file: 'src/feature-guides/repo-registry.ts',
          from: "  if ((await mirrorHasBranch(workspace, project, branch)) === false) return 'missing';" + NL,
          to: '',
        },
      ],
      tests: ['test/feature-guide-repos.test.ts'],
      expect: [/MCP: a fetch that fails on an existing mirror/, /REST: a fetch that fails on an existing mirror/],
    },
    {
      id: 'PR1',
      name: 'a project name another workspace registered first is missing from this one',
      edits: [{ file: 'src/api/routes/workspaces.ts', from: '      if (listed.has(a.id)) continue;', to: '      if (a) continue;' }],
      tests: ['test/api.test.ts'],
      expect: [/lists a project whose name another workspace registered first/],
    },
    {
      id: 'SB1',
      name: 'the sign-in key folder is not named among the shared ones (npm run dev)',
      edits: [{ file: 'src/util/data-dir.ts', from: 'return [hubTlsDir, hubKeysDir, hubFilesDir, hubReposDir]', to: 'return [hubTlsDir, hubFilesDir, hubReposDir]' }],
      tests: ['test/hub-env.test.ts'],
      expect: [/①-b SIBLINGS/],
    },
    {
      id: 'SB2',
      name: 'init.sh says nothing about the folders it is about to share',
      edits: [{ file: 'init.sh', from: 'if [ -n "$SIBLINGS" ]; then', to: 'if false; then' }],
      tests: ['test/init-sh.test.ts'],
      expect: [/folders already next to the clone are named/],
    },
    {
      id: 'LD1',
      name: 'the retired HUB_TOKEN marks a live folder again',
      edits: [{ file: 'init.sh', from: "'^[[:space:]]*HUB_LIVE_DATA[[:space:]]*=", to: "'^[[:space:]]*HUB_(LIVE_DATA|TOKEN)[[:space:]]*=" }],
      tests: ['test/init-sh.test.ts'],
      expect: [/걷힌 HUB_TOKEN 은 거절하지 않는다/],
    },
  ],
} satisfies MutationBundle;
