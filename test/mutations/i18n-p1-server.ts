// 서버가 내는 웹 화면의 언어(다국어 기획 #2374 1단계 · src/util/accept-language.ts) — 시험 test/accept-language.test.ts ·
// test/i18n-pages.test.ts · hub-ui/test/preview-dual-port.test.ts(⑨ ⑩).
// 지키는 것: Accept-Language 판정(머리 없음 · `*` = 한국어 · 먼저 · q · 다른 언어만 = 영어 · kok · q=0) · 화면마다 그 요청의 언어로 그린다 ·
//   언어가 갈리는 응답에 Vary · 영어 판도 이스케이프 · 모델에게 가는 MCP 평문 안내문(POST /mcp)은 한국어 그대로(2단계).
// 돌리기 = npm run mutate -- i18n-p1-server
import type { MutationBundle } from './types';

const AL = 'src/util/accept-language.ts';
const T_AL = ['test/accept-language.test.ts'];
const T_PAGES = ['test/i18n-pages.test.ts'];
const T_PREVIEW = ['hub-ui/test/preview-dual-port.test.ts'];

export default {
  about:
    '서버 웹 화면의 언어 — Accept-Language 판정 · 화면마다 그 언어 · Vary · 이스케이프 · 모델 갈래는 한국어',
  tests: T_PAGES,
  mutations: [
    // ── 판정 ──
    {
      id: 'L1',
      name: '머리가 없으면 영어(기본이 바뀐다 — curl · 스크립트가 영어를 받는다)',
      tests: T_AL,
      edits: [
        {
          file: AL,
          from: '  if (ranges.length === 0) return fallback;',
          to: "  if (ranges.length === 0) return 'en';",
        },
      ],
      expect: [/머리 없음/],
    },
    {
      id: 'L2',
      // 11-14 다국어 2단계: `*` 뿐은 `en === ko` 줄이 먼저 가른다(아래 비교는 자리가 같을 수 없어 `<` · `<=` 가 같다 — 돌려 보니 놓침) → 그 줄로 옮겼다(뜻 그대로)
      name: '`*` 뿐(MCP 클라이언트)이 영어가 된다',
      tests: T_AL,
      edits: [
        {
          file: AL,
          from: '  if (en === ko) return fallback;',
          to: "  if (en === ko) return 'en';",
        },
      ],
      expect: [/`\*` 뿐/],
    },
    {
      id: 'L2b',
      name: '`*` 뿐이 허브 언어가 아니라 늘 한국어(HUB_LANG=en 허브의 MCP 클라이언트 · 스크립트 REST 가 한국어)',
      tests: T_AL,
      edits: [{ file: AL, from: '  if (en === ko) return fallback;\n', to: '' }],
      expect: [/2단계 — 고를 것이 없으면/],
    },
    {
      id: 'L3',
      name: 'q 를 안 보고 순서만 본다',
      tests: T_AL,
      edits: [
        { file: AL, from: "  if (ko.q !== en.q) return ko.q > en.q ? 'ko' : 'en';\n", to: '' },
      ],
      expect: [/q 가 순서보다 앞선다/],
    },
    {
      id: 'L4',
      name: 'kok(콘칸어)를 한국어로 읽는다',
      tests: T_AL,
      edits: [
        {
          file: AL,
          from: '  const own = ranges.filter((r) => r.tag === lang || r.tag.startsWith(`${lang}-`));',
          to: '  const own = ranges.filter((r) => r.tag.startsWith(lang));',
        },
      ],
      expect: [/kok/],
    },
    {
      id: 'L5',
      name: '다른 언어만이면 한국어(브라우저가 fr 이어도 한국어 화면)',
      tests: T_AL,
      edits: [
        {
          file: AL,
          from: "  if (!ko && !en) return ranges.some((r) => r.q > 0 && r.tag !== '*') ? 'en' : fallback;",
          to: "  if (!ko && !en) return 'ko';",
        },
      ],
      expect: [/다른 언어만 = 영어/],
    },
    {
      id: 'L6',
      name: 'q=0(받지 않음)을 받는 것으로 친다',
      tests: T_AL,
      edits: [{ file: AL, from: '  return b && b.q > 0 ? b : null;', to: '  return b;' }],
      expect: [/q=0 = 받지 않음/],
    },
    // ── 화면마다 그 요청의 언어 ──
    {
      id: 'P1',
      name: '/help/login 이 언어를 안 넘긴다(늘 한국어)',
      edits: [
        {
          file: 'src/api/routes/auth.ts',
          from: ", mode, lang: pickLang(req.headers['accept-language']) }),",
          to: ', mode }),',
        },
      ],
      expect: [/\/help\/login — Accept-Language/],
    },
    {
      id: 'P2',
      name: '/setup 첫 양식이 언어를 안 넘긴다',
      edits: [
        {
          file: 'src/api/routes/auth.ts',
          from: "    return reply.send(stepOneHtml(Date.now(), undefined, undefined, pickLang(req.headers['accept-language'])));",
          to: '    return reply.send(stepOneHtml(Date.now()));',
        },
      ],
      expect: [/허브 PC 에서 연 첫 양식/],
    },
    {
      id: 'P3',
      name: '/setup 안내(다른 PC)가 늘 한국어',
      edits: [
        {
          file: 'src/auth/setup.ts',
          from: 'export function setupGate(req: Req, mode: LoginMode): SetupGate {\n  const lang = langOf(req);',
          to: "export function setupGate(req: Req, mode: LoginMode): SetupGate {\n  const lang: PageLang = 'ko';",
        },
      ],
      expect: [/다른 PC 에서 연 등록 = 안내/],
    },
    {
      id: 'P4',
      name: '승인 화면 GET 이 늘 한국어',
      edits: [
        {
          file: 'src/auth/oauth/approve.ts',
          from: "  r.get('/approve', (req, res) => {\n    const now = clock();\n    const lang = langOf(req);",
          to: "  r.get('/approve', (req, res) => {\n    const now = clock();\n    const lang: PageLang = 'ko';",
        },
      ],
      expect: [/로그인 양식 — 영어/],
    },
    {
      id: 'P5',
      name: '넘김 화면이 늘 한국어',
      edits: [
        {
          file: 'src/auth/oauth/approve.ts',
          from: '  const to = `/approve?id=${encodeURIComponent(p.id)}`;\n  const lang = langOf(req);',
          to: "  const to = `/approve?id=${encodeURIComponent(p.id)}`;\n  const lang: PageLang = req ? 'ko' : 'en';",
        },
      ],
      expect: [/넘김 화면 · 로그인 양식/],
    },
    {
      id: 'P6',
      name: '로그인 거절 글이 화면 언어를 안 따른다(login.ts 에 언어를 안 넘긴다)',
      edits: [
        {
          file: 'src/auth/oauth/approve.ts',
          from: "code: field(req.body, 'code') }, mode, now, lang);\n    if (reply.status !== 200 || !reply.setCookie) {",
          to: "code: field(req.body, 'code') }, mode, now);\n    if (reply.status !== 200 || !reply.setCookie) {",
        },
      ],
      expect: [/로그인 거절 글도 그 화면의 언어/],
    },
    {
      id: 'P7',
      name: '승인 결정(POST /approve/decide)이 늘 한국어',
      edits: [
        {
          file: 'src/auth/oauth/approve.ts',
          from: "  r.post('/approve/decide', formBody, (req, res) => {\n    const now = clock();\n    const lang = langOf(req);",
          to: "  r.post('/approve/decide', formBody, (req, res) => {\n    const now = clock();\n    const lang: PageLang = 'ko';",
        },
      ],
      expect: [/끝난 요청 — 경로마다/],
    },
    {
      id: 'P8',
      name: '모르는 등록 안내가 늘 한국어',
      edits: [
        {
          file: 'src/auth/oauth/router.ts',
          from: "      const lang = pickLang(req.headers['accept-language']);",
          to: "      const lang: PageLang = 'ko';",
        },
      ],
      expect: [/모르는 등록 안내/],
    },
    {
      id: 'P9',
      name: 'REST 4001 평문 안내가 늘 한국어',
      edits: [
        {
          file: 'src/api/plain-guide.ts',
          from: "    const lang = pickLang(req.headers['accept-language']);",
          to: '    const lang = pickLang(undefined);',
        },
      ],
      expect: [/REST 4001/],
    },
    {
      id: 'P10',
      name: 'MCP 4000 의 브라우저 길(426)이 늘 한국어',
      edits: [
        {
          file: 'src/mcp/plain-guide.ts',
          from: "      .json(httpsGuide(req.headers.host, info(), pickLang(req.headers['accept-language'])));",
          to: '      .json(httpsGuide(req.headers.host, info()));',
        },
      ],
      expect: [/MCP 4000/],
    },
    {
      id: 'P11',
      name: '모델에게 가는 POST /mcp 안내문이 Accept-Language 를 따른다(허브 언어 HUB_LANG 이어야 · 2단계)',
      edits: [
        {
          file: 'src/mcp/plain-guide.ts',
          from: '    const g = httpsGuide(req.headers.host, info(), lang);\n',
          to: "    const g = httpsGuide(req.headers.host, info(), pickLang(req.headers['accept-language']));\n",
        },
      ],
      expect: [/MCP 4000/],
    },
    {
      id: 'P12',
      name: '비밀번호 사유가 늘 한국어',
      edits: [
        {
          file: 'src/auth/password.ts',
          from: '  const T = PW_TEXT[lang];',
          to: '  const T = PW_TEXT.ko;',
        },
      ],
      expect: [/비밀번호 사유/],
    },
    {
      id: 'P13',
      name: '대시보드 평문 안내(5173)가 늘 한국어',
      tests: T_PREVIEW,
      edits: [
        {
          file: 'hub-ui/preview-dual-port.ts',
          from: "    const lang = pickLang(req.headers['accept-language'])",
          to: '    const lang = pickLang(undefined)',
        },
      ],
      expect: [/⑨ 언어/],
    },
    // ── Vary ──
    {
      id: 'V1',
      // 11-14 다국어 2단계: GET 응답은 전역 훅(src/api/index.ts onSend)도 Vary 를 단다 — 화면 머리만 빼면 그대로였다(돌려 보니 놓침) → 둘 다 뺀다(뜻 그대로)
      name: '/help/login 에 Vary 가 없다(화면 머리 · GET 전역 훅 둘 다)',
      edits: [
        {
          file: 'src/auth/help-login.ts',
          from: "  'x-frame-options': 'DENY',\n  vary: 'Accept-Language',\n};",
          to: "  'x-frame-options': 'DENY',\n};",
        },
        { file: 'src/api/index.ts', from: "    if (!reply.getHeader('vary')) reply.header('vary', 'Accept-Language');\n", to: '' },
      ],
      expect: [/\/help\/login — Accept-Language/],
    },
    {
      id: 'V2',
      // 11-14 다국어 2단계: V1 과 같은 까닭으로 GET 전역 훅도 뺀다(뜻 그대로)
      name: '/setup 에 Vary 가 없다(화면 머리 · GET 전역 훅 둘 다)',
      edits: [
        {
          file: 'src/auth/setup.ts',
          from: "  'x-frame-options': 'DENY',\n  vary: 'Accept-Language',\n};",
          to: "  'x-frame-options': 'DENY',\n};",
        },
        { file: 'src/api/index.ts', from: "    if (!reply.getHeader('vary')) reply.header('vary', 'Accept-Language');\n", to: '' },
      ],
      expect: [/다른 PC 에서 연 등록 = 안내/],
    },
    {
      id: 'V3',
      name: '승인 화면에 Vary 가 없다',
      edits: [
        {
          file: 'src/auth/oauth/approve.ts',
          from: "    'x-frame-options': 'DENY',\n    ...LANG_VARY,\n",
          to: "    'x-frame-options': 'DENY',\n",
        },
      ],
      expect: [/넘김 화면 · 로그인 양식/],
    },
    {
      id: 'V4',
      name: '모르는 등록 안내에 Vary 가 없다',
      edits: [{ file: 'src/auth/oauth/router.ts', from: '      res.set(LANG_VARY);\n', to: '' }],
      expect: [/모르는 등록 안내/],
    },
    {
      id: 'V5',
      name: 'REST 평문 안내 426 에 Vary 가 없다',
      edits: [
        {
          file: 'src/api/plain-guide.ts',
          from: "    json(res, 426, g, { upgrade: 'TLS/1.2, HTTP/1.1', ...LANG_VARY });",
          to: "    json(res, 426, g, { upgrade: 'TLS/1.2, HTTP/1.1' });",
        },
      ],
      expect: [/REST 4001/],
    },
    {
      id: 'V6',
      name: '대시보드 평문 안내에 Vary 가 없다',
      tests: T_PREVIEW,
      edits: [
        {
          file: 'hub-ui/preview-dual-port.ts',
          from: "      connection: 'close',\n      vary: 'Accept-Language',\n",
          to: "      connection: 'close',\n",
        },
      ],
      expect: [/⑨ 언어/, /⑩ 언어/],
    },
    // ── 영어 판의 이스케이프 · 자리표시 ──
    {
      id: 'X1',
      name: '/help/login 영어 판이 지문을 이스케이프하지 않는다',
      edits: [
        {
          file: 'src/auth/help-login-en.ts',
          from: '  const fp = o.fingerprint ? esc(o.fingerprint) :',
          to: '  const fp = o.fingerprint ? o.fingerprint :',
        },
      ],
      expect: [/영어 판도 이스케이프/],
    },
    {
      id: 'X2',
      name: '영어 판 명령 줄의 자리표시가 한국어',
      edits: [
        {
          file: 'src/auth/help-login.ts',
          from: "const HOST_PLACEHOLDER: Record<PageLang, string> = { ko: '<허브 주소>', en: '<hub address>' };",
          to: "const HOST_PLACEHOLDER: Record<PageLang, string> = { ko: '<허브 주소>', en: '<허브 주소>' };",
        },
      ],
      expect: [/영어 판도 이스케이프/],
    },
  ],
} satisfies MutationBundle;
