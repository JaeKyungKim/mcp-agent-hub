// 내보낼 트리의 위생 게이트(test/tree-hygiene.test.ts · 리포트 hub-open-source-readiness #2202 §03)
// 규칙 정본 = scripts/hygiene-scan.ts(R) · 범위 정본 = scripts/export-manifest.ts(M) 의 공개 트리(ADR-005 #3170 ① ② 에서 시험 파일 밖으로 옮겼다)
// 지키는 것: 192.168 은 예시 대역만 · 정규식 꼴(점 앞 역슬래시)도 · 이 PC 대역 · 사용자 폴더 꼴(예시 이름은 받는다) ·
//   이 PC 폴더(구분 · 대소문자 · MSYS 꼴 · 부모) · 이 PC 이름(대소문자 · 문턱) · 개인 키 머리(종류 무관) · 범위(test/ 안 · CLAUDE.md 밖) ·
//   허용 목록(낡음 · 규칙까지 같아야) · 트리를 실제로 읽었나 · 이 PC 값을 실제로 담나
// ⚠️ 이 파일도 게이트 범위 안이다 — 바꿀 글에 주소 · 경로 · 키 머리를 글자 그대로 넣지 않는다.
// 돌리기 = npm run mutate -- tree-hygiene
import type { MutationBundle } from './types';

const R = 'scripts/hygiene-scan.ts';
const M = 'scripts/export-manifest.ts';

export default {
  about: '내보낼 트리의 위생 게이트 — 실제 대역 · 개인 경로 · 이 PC 이름 · 개인 키 머리가 범위 안 추적 파일에 새로 들면 빨강',
  tests: ['test/tree-hygiene.test.ts'],
  mutations: [
    {
      id: 'T1',
      name: '192.168 의 모든 셋째 자리를 예시로 받는다',
      edits: [{ file: R, from: 'if (!EXAMPLE_192.has(String(Number(m[1]))))', to: "if (!EXAMPLE_192.has('0'))" }],
      expect: [/^① /],
    },
    {
      id: 'T2',
      name: '점 앞 역슬래시(정규식 꼴)를 못 본다',
      edits: [{ file: R, from: 'const DOT = String.raw`\\\\*\\.`;', to: 'const DOT = String.raw`\\.`;' }],
      expect: [/^① /],
    },
    {
      id: 'T3',
      name: '이 PC 대역 규칙을 안 건다',
      edits: [{ file: R, from: "    if (bands.some((r) => r.test(l))) hit('own-band');", to: '    void bands;' }],
      expect: [/^① /],
    },
    {
      id: 'T3b',
      name: '이 PC 대역 뒤의 주소 꼴을 안 본다 — 같은 글자의 판(^10.1.0)에도 건다(12-02 CI 러너)',
      edits: [{ file: R, from: '(?:${DOT}(?:\\d|[xX*]|(?![A-Za-z]))|\\/\\d)`));', to: '(?!\\d)`));' }],
      expect: [/^① /],
    },
    {
      id: 'T4',
      name: '이 PC 대역에서 예시 대역을 안 뺀다',
      edits: [{ file: R, from: 'if (priv && !EXAMPLE_BANDS.has(band)) out.add(band);', to: 'if (priv) out.add(band);' }],
      expect: [/^② /],
    },
    {
      id: 'T5',
      name: '사용자 폴더의 이름을 모두 예시로 받는다',
      edits: [
        {
          file: R,
          from: 'const isPlaceholderUser = (name: string): boolean => PLACEHOLDER_USERS.has(name.toLowerCase()) || /^[<%${[]/.test(name);',
          to: 'const isPlaceholderUser = (_name: string): boolean => true;',
        },
      ],
      expect: [/^③ /],
    },
    {
      id: 'T6',
      name: '경로 구분에서 역슬래시를 못 본다',
      edits: [{ file: R, from: 'const SEP = String.raw`(?:\\\\|\\/)+`;', to: 'const SEP = String.raw`\\/+`;' }],
      expect: [/^③ /],
    },
    {
      id: 'T7',
      name: '이 PC 폴더가 대소문자를 가린다',
      edits: [{ file: R, from: "${body(parts)}${tail}`, 'i')];", to: "${body(parts)}${tail}`, '')];" }],
      expect: [/^③ /],
    },
    {
      id: 'T8',
      name: 'MSYS 꼴(/d/…)을 안 본다',
      edits: [{ file: R, from: 'if (drive) out.push(', to: 'if (drive && false) out.push(' }],
      expect: [/^③ /],
    },
    {
      id: 'T9',
      name: '이 PC 폴더의 부모를 안 담는다',
      edits: [
        {
          file: R,
          from: 'for (const d of [home, ...devDirs, ...devDirs.map((x) => posix.dirname(norm(x))), ...exact].map(norm)) {',
          to: 'for (const d of [home, ...devDirs, ...exact].map(norm)) {',
        },
      ],
      // ⑦ 은 개발 폴더의 부모가 집이 아닐 때만 잡는다(개발 폴더를 집 밖 드라이브에 둔 Windows PC) — 집 바로 아래 클론은 부모 = 집이라 ③ 만(CI ubuntu 12-07)
      expect: process.platform === 'win32' ? [/^③ /, /^⑦ /] : [/^③ /],
    },
    {
      id: 'T10',
      name: '/home · /Users 꼴을 안 본다',
      edits: [
        {
          file: R,
          from: 'if ([...l.matchAll(RE_WIN_HOME), ...l.matchAll(RE_POSIX_HOME)].some(',
          to: 'if ([...l.matchAll(RE_WIN_HOME)].some(',
        },
      ],
      expect: [/^③ /],
    },
    {
      id: 'T11',
      name: '이 PC 이름이 대소문자를 가린다',
      edits: [{ file: R, from: "${esc(h)}(?![A-Za-z0-9_-])`, 'i');", to: "${esc(h)}(?![A-Za-z0-9_-])`, '');" }],
      expect: [/^④ /],
    },
    {
      id: 'T12',
      name: '이름 문턱이 모든 이름을 건너뛴다',
      edits: [{ file: R, from: 'const MIN_HOST_LEN = 5;', to: 'const MIN_HOST_LEN = 99;' }],
      expect: [/^④ /],
    },
    {
      id: 'T13',
      name: '개인 키 머리를 한 종류만 본다',
      edits: [
        {
          file: R,
          from: 'const RE_PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;',
          to: 'const RE_PRIVATE_KEY = /-----BEGIN (?:RSA )?PRIVATE KEY-----/;',
        },
      ],
      expect: [/^⑤ /],
    },
    {
      id: 'T14',
      name: '범위에서 test/ 가 빠진다',
      edits: [{ file: M, from: "include: [/^(src|hub-ui|test|scripts|drizzle|\\.github)\\//,", to: "include: [/^(src|hub-ui|scripts|drizzle|\\.github)\\//," }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14b',
      name: '비공개 plugin/(설정 플러그인 — 12-01 첫 공개에서 뺀다)이 범위에 다시 든다',
      edits: [{ file: M, from: "include: [/^(src|hub-ui|test|scripts|drizzle|\\.github)\\//,", to: "include: [/^(src|hub-ui|test|scripts|drizzle|plugin|\\.github)\\//," }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14c',
      name: '비공개 bridge/(보류 시제품)가 범위에 다시 든다',
      edits: [{ file: M, from: "include: [/^(src|hub-ui|test|scripts|drizzle|\\.github)\\//,", to: "include: [/^(src|hub-ui|test|scripts|bridge|drizzle|\\.github)\\//," }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14d',
      name: '비공개 nginx.conf.example 제외가 빠진다',
      edits: [{ file: M, from: '    /^nginx\\.conf\\.example$/,\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14e',
      name: '재접속 기준표(test/reconnect/baselines) 제외가 빠진다',
      edits: [{ file: M, from: '    /^test\\/reconnect\\/baselines\\//,\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14f',
      name: '.github(CI · 이슈 · PR 꼴)가 범위에서 빠진다',
      edits: [{ file: M, from: "include: [/^(src|hub-ui|test|scripts|drizzle|\\.github)\\//,", to: "include: [/^(src|hub-ui|test|scripts|drizzle)\\//," }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14g',
      name: 'docs 허용 목록이 docs 전부를 연다(운영 노트 · 세션 메모까지)',
      edits: [{ file: M, from: 'export const DOCS_PUBLIC = /^docs\\/(?:README\\.md|REST\\.md|USER-GUIDE(?:\\.ko)?\\.md|DESIGN-[^/]+\\.md|history\\/[^/]+\\.md|images\\/[^/]+\\.png)$/;', to: 'export const DOCS_PUBLIC = /^docs\\//;' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14h',
      name: '공개 문서(docs 허용 목록)가 범위에서 빠진다',
      edits: [{ file: M, from: ', /^[^/]+$/, DOCS_PUBLIC],', to: ', /^[^/]+$/],' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14i',
      name: '플러그인 · bridge 만 보는 시험 · 폴더 CLAUDE.md 크기 시험 제외가 빠진다',
      edits: [{ file: M, from: '    /^test\\/(hub-bridge\\.test\\.ts|plugin-c2\\.test\\.ts|auth-client\\/e2e-plugin\\.ts|claude-md-budget\\.test\\.ts)$/,\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T14j',
      name: '시험 제외가 test/ 의 이름 앞부분만 봐도 빠진다(끝 고정 없음)',
      edits: [{ file: M, from: 'claude-md-budget\\.test\\.ts)$/,', to: 'claude-md)/,' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T15',
      name: '폴더 CLAUDE.md 가 범위에 든다(제외가 빠진다)',
      edits: [{ file: M, from: '    /\\/CLAUDE\\.md$/,\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T15b',
      name: '루트 운영 규칙 CLAUDE.local.md 가 범위에 든다(제외가 빠진다)',
      edits: [{ file: M, from: '    /^CLAUDE\\.local\\.md$/,\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T16',
      name: '허용 목록이 낡아도 모른다',
      edits: [{ file: R, from: 'return { rest, stale: allow.filter((_, i) => !used.has(i)) };', to: 'return { rest, stale: [] };' }],
      expect: [/^⑥ /],
    },
    {
      id: 'T17',
      name: '허용 목록이 규칙을 안 본다(파일만 같으면 받는다)',
      edits: [
        {
          file: R,
          from: 'const i = allow.findIndex((a) => a.file === h.file && a.rule === h.rule);',
          to: 'const i = allow.findIndex((a) => a.file === h.file);',
        },
      ],
      expect: [/^⑥ /],
    },
    {
      id: 'T18',
      name: '이 PC 의 개발 폴더를 안 담는다',
      edits: [{ file: R, from: 'ownDirs: ownDirsOf(os.homedir(), [root, main], exact)', to: 'ownDirs: ownDirsOf(os.homedir(), [], exact)' }],
      expect: [/^⑦ /],
    },
    {
      id: 'T19',
      name: '이 PC 이름을 안 담는다',
      edits: [{ file: R, from: 'hostname: os.hostname() };', to: 'hostname: null };' }],
      expect: [/^⑦ /],
    },
    {
      id: 'T20',
      name: '이 PC 대역을 안 담는다',
      edits: [{ file: R, from: 'return { ownBands: ownLanBands(ifaces),', to: 'return { ownBands: [],' }],
      expect: [/^⑦ /],
    },
    {
      id: 'T21',
      name: '트리를 하나도 안 읽는다(범위 판정 고장)',
      edits: [{ file: M, from: 'return tracked.filter(inPublicScope);', to: 'return tracked.filter(() => false);' }],
      expect: [/^⭐ /],
    },
  ],
} satisfies MutationBundle;
