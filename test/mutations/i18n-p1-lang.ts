// 대시보드 화면 언어 고르기(다국어 기획 #2374 D3 · hub-ui/src/i18n · nav/LangToggle) — 시험 hub-ui/test/i18n-lang.test.ts · i18n-format.test.ts.
// 지키는 것: 기억 › 브라우저 첫 언어(ko 로 시작하면 한국어 · 아니면 영어 · kok 는 아님) › 한국어 · 기억은 try/catch · 처음 고르기는 기억 안 함 ·
//   고르면 사전 · <html lang> · 날짜 로캘 · 기억 · 알림 · 시험(Node)은 한국어 · 배선(main.tsx · LangRoot key · 위 막대 토글).
// 그려 보기(토글 · 영어 화면)는 hub-ui/test/i18n-smoke.test.tsx — JSX 라 이 실행기 밖.
// 돌리기 = npm run mutate -- i18n-p1-lang
import type { MutationBundle } from './types';

const I18N = 'hub-ui/src/i18n/index.ts';
const STATE = 'hub-ui/src/i18n/state.ts';

export default {
  about: '대시보드 언어 고르기 — 기본 · 기억 · 처음 고르기 · 바꾸기 · 날짜 로캘 · 배선',
  tests: ['hub-ui/test/i18n-lang.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: 'ko 로 "시작"하는 다른 언어(kok)를 한국어로',
      edits: [
        {
          file: I18N,
          from: '  const want: Lang = /^ko(-|$)/i.test(first.trim())',
          to: '  const want: Lang = /^ko/i.test(first.trim())',
        },
      ],
      expect: [/ko 로 시작하면 한국어/],
    },
    {
      id: 'G2',
      name: '브라우저 언어가 없으면 영어(기본이 바뀐다)',
      edits: [
        {
          file: I18N,
          from: '  if (!first) return DEFAULT_LANG;',
          to: "  if (!first) return 'en';",
        },
      ],
      expect: [/브라우저 언어가 없으면 한국어/],
    },
    {
      id: 'G3',
      name: '기억한 언어를 안 본다',
      edits: [{ file: I18N, from: '  if (can(o.stored)) return o.stored;\n', to: '' }],
      expect: [/기억한 언어가 브라우저보다 앞/],
    },
    {
      id: 'G4',
      name: '고를 수 없는 기억(fr)도 그대로 쓴다',
      edits: [
        {
          file: I18N,
          from: '  if (can(o.stored)) return o.stored;',
          to: '  if (o.stored) return o.stored as Lang;',
        },
      ],
      expect: [/고를 수 없는 기억은 버린다/],
    },
    {
      id: 'G5',
      name: '저장소 읽기가 던지면 화면이 죽는다',
      edits: [
        {
          file: I18N,
          from: '  try {\n    return store?.getItem(LANG_KEY) ?? null;\n  } catch {\n    return null;\n  }',
          to: '  return store?.getItem(LANG_KEY) ?? null;',
        },
      ],
      expect: [/저장소가 던지면/],
    },
    {
      id: 'G6',
      name: '저장소 쓰기가 던지면 화면이 죽는다',
      edits: [
        {
          file: I18N,
          from: '  try {\n    store?.setItem(LANG_KEY, l);\n  } catch {',
          to: '  store?.setItem(LANG_KEY, l);\n  {',
        },
      ],
      expect: [/저장소가 던지면/],
    },
    {
      id: 'G7',
      name: '처음 고른 언어(브라우저 언어)를 기억한다 — 사용자가 고른 것처럼 굳는다',
      edits: [
        {
          file: I18N,
          from: '  if (!(await apply(want))) await apply(DEFAULT_LANG);\n  return lang();',
          to: '  if (!(await apply(want))) await apply(DEFAULT_LANG);\n  saveLang(lang());\n  return lang();',
        },
      ],
      expect: [/기억은 쓰지 않는다/],
    },
    {
      id: 'G8',
      name: '화면에서 고른 언어를 기억하지 않는다',
      edits: [{ file: I18N, from: '  if (await apply(l)) saveLang(l);', to: '  await apply(l);' }],
      expect: [/고르면 사전 · <html lang>/],
    },
    {
      id: 'G9',
      name: '<html lang> 을 안 바꾼다(화면 읽기 · 맞춤법 · 글꼴이 옛 언어)',
      edits: [
        {
          file: I18N,
          from: "  if (typeof document !== 'undefined') document.documentElement.lang = l;\n",
          to: '',
        },
      ],
      expect: [/고르면 사전 · <html lang>/],
    },
    {
      id: 'G10',
      name: '브라우저가 아니어도(Node) 브라우저 언어를 읽는다 — 시험이 머신의 언어를 따라간다',
      edits: [
        {
          file: STATE,
          from: "  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;",
          to: "  if (typeof navigator === 'undefined') return null;",
        },
      ],
      expect: [/브라우저가 아니면 한국어/],
    },
    {
      id: 'G11',
      name: '언어가 바뀌어도 알리지 않는다(LangRoot 가 새로 안 그린다)',
      edits: [{ file: STATE, from: '  for (const f of [...listeners]) f();\n', to: '' }],
      expect: [/고르면 사전 · <html lang>/],
    },
    {
      id: 'G12',
      name: '날짜 로캘이 화면 언어를 안 따른다(영어 화면에 "오후")',
      tests: ['hub-ui/test/i18n-format.test.ts'],
      edits: [
        {
          file: 'hub-ui/src/i18n/format.ts',
          from: "  if (lang() === 'ko') return 'ko-KR';",
          to: "  if (lang()) return 'ko-KR';",
        },
      ],
      expect: [/영어 = en-US/],
    },
    {
      id: 'G13',
      name: 'LangRoot 가 언어로 새로 그리지 않는다(useMemo 에 남은 옛 글)',
      edits: [
        {
          file: 'hub-ui/src/i18n/LangRoot.tsx',
          from: '<Fragment key={l}>{children}</Fragment>',
          to: '<Fragment>{children}</Fragment>',
        },
      ],
      expect: [/LangRoot/],
    },
    {
      id: 'G14',
      name: '위 막대에 토글이 없다',
      edits: [{ file: 'hub-ui/src/nav/TopBar.tsx', from: '        <LangToggle />\n', to: '' }],
      expect: [/위 막대에 토글/],
    },
    {
      id: 'G15',
      name: '언어를 고르기 전에 그린다(영어 사용자에게 한국어가 먼저 비친다)',
      edits: [
        {
          file: 'hub-ui/src/main.tsx',
          from: 'void initLang().then(() =>\n  createRoot(',
          to: 'void initLang()\n;(() =>\n  createRoot(',
        },
      ],
      expect: [/main\.tsx/],
    },
    {
      id: 'G16',
      name: '로그인 화면에 토글이 없다(로그인 전엔 언어를 못 바꾼다)',
      edits: [{ file: 'hub-ui/src/auth/AuthGate.tsx', from: '        <LangToggle />\n', to: '' }],
      expect: [/로그인 화면에도 토글/],
    },
  ],
} satisfies MutationBundle;
