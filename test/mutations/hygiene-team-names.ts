// 위생 게이트 (e) 다른 팀 이름(scripts/hygiene-scan.ts · test/hygiene-team-names.test.ts · 공개 계획 #3466 1a · 12-01)
// 지키는 것: 이름 고르기(허브 자신 · 4자 · 일반 낱말) · 맞추기(대소문자 · `-`/`_` · 영숫자 경계) · 근원(두 표 · 없음 · env) ·
//   이 PC 값에 실림(공개 트리 게이트가 타는 길) · CLI 켜짐/꺼짐 줄 · 출력에 이름 없음 · 이 PC 에서 실제로 켜짐
// ⚠️ 이 파일도 게이트 범위 안이다 — 실제 워크스페이스 이름을 넣지 않는다.
// 돌리기 = npm run mutate -- hygiene-team-names
import type { MutationBundle } from './types';

const R = 'scripts/hygiene-scan.ts';

export default {
  about: '위생 게이트의 다른 팀 이름 규칙 — 허브 DB 의 다른 워크스페이스 이름이 공개 트리 · 결과물에 들면 빨강(값은 안 찍는다)',
  tests: ['test/hygiene-team-names.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: '이름이 맞아도 걸지 않는다',
      edits: [{ file: R, from: "    if (team?.test(l)) hit('team-name');\n", to: '' }],
      expect: [/^② /],
    },
    {
      id: 'N2',
      name: '대소문자를 가린다',
      edits: [{ file: R, from: "return new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`, 'i');", to: "return new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`, '');" }],
      expect: [/^② /],
    },
    {
      id: 'N3',
      name: '`-` 와 `_` 를 같게 보지 않는다',
      edits: [{ file: R, from: ".map((n) => n.split(/[-_]/).map(esc).join('[-_]'))", to: '.map((n) => esc(n))' }],
      expect: [/^② /],
    },
    {
      id: 'N4',
      name: '영숫자 경계를 안 본다(더 긴 낱말 안도 걸린다)',
      edits: [{ file: R, from: 'return new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`', to: 'return new RegExp(`(?:${alt})`' }],
      expect: [/^② /],
    },
    {
      id: 'N5',
      name: '경계를 `_` · `-` 까지 넓힌다(ID · 붙은 이름을 놓친다)',
      edits: [{ file: R, from: 'return new RegExp(`(?<![A-Za-z0-9])(?:${alt})(?![A-Za-z0-9])`', to: 'return new RegExp(`(?<![\\w-])(?:${alt})(?![\\w-])`' }],
      expect: [/^② /],
    },
    {
      id: 'N6',
      name: '허브 자신(mcp_hub)도 다른 팀으로 센다',
      edits: [{ file: R, from: " || id.toLowerCase().replace(/-/g, '_') === SELF_WORKSPACE) continue;", to: ') continue;' }],
      expect: [/^① /],
    },
    {
      id: 'N7',
      name: '일반 낱말로만 된 이름도 센다(흔한 낱말이 빨강)',
      edits: [{ file: R, from: '    if (words.every((w) => GENERIC_NAME_WORDS.has(w))) continue;\n', to: '' }],
      expect: [/^① /],
    },
    {
      id: 'N17',
      name: 'CSS 색 이름을 일반 낱말로 안 본다(남의 색 표에서 결과물 게이트가 빨개진다)',
      edits: [{ file: R, from: '  ...CSS_COLOR_WORDS,\n', to: '' }],
      expect: [/^① /],
    },
    {
      id: 'N8',
      name: '짧은 이름 문턱이 없다',
      edits: [{ file: R, from: 'export const MIN_TEAM_NAME_LEN = 4;', to: 'export const MIN_TEAM_NAME_LEN = 1;' }],
      expect: [/^① /],
    },
    {
      id: 'N9',
      name: '근원에서 workspaces 표를 안 읽는다',
      edits: [{ file: R, from: "'SELECT workspace_id AS id FROM agents UNION SELECT id FROM workspaces'", to: "'SELECT workspace_id AS id FROM agents'" }],
      expect: [/^③ /],
    },
    {
      id: 'N10',
      name: '없는 DB 를 못 읽음(unreadable)으로 센다',
      edits: [{ file: R, from: "  if (!existsSync(dbPath)) return { names: [], source: 'none' };\n", to: '' }],
      expect: [/^③ /],
    },
    {
      id: 'N11',
      name: '이 PC 값에 이름을 싣지 않는다(공개 트리 게이트가 규칙 없이 돈다)',
      edits: [{ file: R, from: 'teamNames: team.names, teamSource: team.source,', to: 'teamNames: [], teamSource: team.source,' }],
      expect: [/^④ /, /^⑦ /],
    },
    {
      id: 'N12',
      name: 'env HYGIENE_HUB_DB 를 안 본다',
      edits: [{ file: R, from: 'given ?? process.env.HYGIENE_HUB_DB ?? join(main, ', to: 'given ?? join(main, ' }],
      expect: [/^④ /],
    },
    {
      id: 'N13',
      name: '바이너리에도 건다',
      edits: [{ file: R, from: "new Set<Rule>(['own-dir', 'own-band', 'host-name'])", to: "new Set<Rule>(['own-dir', 'own-band', 'host-name', 'team-name'])" }],
      expect: [/^⑤ /],
    },
    {
      id: 'N14',
      name: 'CLI 가 켜짐/꺼짐 줄을 안 찍는다',
      edits: [{ file: R, from: '  say(teamLine(r.ctx));\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'N15',
      name: 'CLI 줄에 이름을 싣는다',
      edits: [{ file: R, from: '허브 DB 의 이름 ${n}개(값은 찍지 않는다)`;', to: '허브 DB 의 이름 ${n}개 ${(ctx.teamNames ?? []).join(\',\')}`;' }],
      expect: [/^⑥ /],
    },
    {
      id: 'N16',
      name: '못 읽은 DB 를 빈 근원(none)으로 숨긴다',
      edits: [{ file: R, from: "    return { names: [], source: 'unreadable' };", to: "    return { names: [], source: 'none' };" }],
      expect: [/^③ /],
    },
  ],
} satisfies MutationBundle;
