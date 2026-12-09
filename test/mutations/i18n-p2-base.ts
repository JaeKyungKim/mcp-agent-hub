// 다국어 2단계 A 바탕(리포트 #2374 05 · src/i18n/lang.ts · src/i18n/index.ts tr · 표 규칙 test/_i18n-msgs.ts) — 시험 test/hub-lang.test.ts ·
// test/i18n-msgs.test.ts.
// 지키는 것: HUB_LANG 판정(없음 = ko · 공백 · 대소문자 · 모르는 값 = ko + 경고) · 기동 때 한 번 읽어 고정 · 기동 로그 배선 · pm2 길(ecosystem) ·
//   tr 의 한국어 = 태그 없는 템플릿 바이트 · 영어 = 표 · 언어 = withLang › 허브 언어 · inHubLang · 키 규칙(실행 중 = 시험) ·
//   표 규칙의 판별력(빠짐 · 한글 · NFKC · 인자 버림) · 모듈 맨 위 tr 게이트.
// 돌리기 = npm run mutate -- i18n-p2-base
import type { MutationBundle } from './types';

const LANG = 'src/i18n/lang.ts';
const IDX = 'src/i18n/index.ts';
const RULES = 'test/_i18n-msgs.ts';
const T_LANG = ['test/hub-lang.test.ts'];
const T_MSGS = ['test/i18n-msgs.test.ts'];

export default {
  about: '허브 언어 HUB_LANG 판정 · 한 번 읽어 고정 · 기동 로그 · pm2 길 · tr(한국어 바이트 · 영어 표 · 언어 범위 · 키) · 표 규칙의 판별력 · 모듈 맨 위 tr 게이트',
  tests: [...T_LANG, ...T_MSGS],
  mutations: [
    {
      id: 'B1',
      name: 'en-US 같은 모르는 값을 앞머리로 받아 준다(조용히 영어 — 지문이 바뀌어 알림이 나간다)',
      tests: T_LANG,
      edits: [{ file: LANG, from: '  const hit = HUB_LANGS.find((l) => l === low);', to: '  const hit = HUB_LANGS.find((l) => low.startsWith(l));' }],
      expect: [/① 판정/],
    },
    {
      id: 'B2',
      name: '없거나 빈 값이 영어(기본이 바뀐다 — 지금 사용자 모두 영어)',
      tests: T_LANG,
      edits: [{ file: LANG, from: "  if (v === '') return { lang: DEFAULT_HUB_LANG, raw: null, invalid: false };", to: "  if (v === '') return { lang: 'en', raw: null, invalid: false };" }],
      expect: [/① 판정/],
    },
    {
      id: 'B3',
      name: '부를 때마다 env 를 읽는다(기동 뒤 env 를 바꾸면 설명과 응답의 언어가 갈린다)',
      tests: T_LANG,
      edits: [{ file: LANG, from: '  fixed ??= parseHubLang(process.env.HUB_LANG);\n  return fixed;', to: '  return parseHubLang(process.env.HUB_LANG);' }],
      expect: [/② 기동 때 한 번/],
    },
    {
      id: 'B4',
      name: '대소문자를 가린다(EN · Ko 가 모르는 값)',
      tests: T_LANG,
      edits: [{ file: LANG, from: '  const low = v.toLowerCase();', to: '  const low = v;' }],
      expect: [/① 판정/],
    },
    {
      id: 'B5',
      name: '모르는 값이어도 기동 로그에 경고가 없다(조용히 한국어)',
      tests: T_LANG,
      edits: [{ file: 'src/index.ts', from: 'if (HUB_LANG_SETTING.invalid && HUB_LANG_SETTING.raw !== null) log(EV.hub.langInvalid, { raw: HUB_LANG_SETTING.raw });\n', to: '' }],
      expect: [/③ 기동 로그/],
    },
    {
      id: 'B6',
      name: '모르는 값 경고가 정보 줄(code= 도 · 5분 요약에도 안 잡힌다)',
      tests: T_LANG,
      edits: [{ file: 'src/util/log-events.ts', from: "      'hub.lang_invalid',\n      'warn',", to: "      'hub.lang_invalid',\n      'info'," }],
      expect: [/③ 기동 로그/],
    },
    {
      id: 'B7',
      name: 'ecosystem 이 HUB_LANG 을 안 넘긴다(.env 에 적어도 허브는 한국어)',
      tests: T_LANG,
      edits: [{ file: 'ecosystem.config.js', from: "'HUB_DATA_DIR', 'HUB_LANG']", to: "'HUB_DATA_DIR']" }],
      expect: [/⑤ pm2 길/],
    },
    // ── tr ──
    {
      id: 'B8',
      name: '언어가 withLang 범위를 안 본다(REST 가 요청 언어를 못 고른다)',
      tests: T_MSGS,
      edits: [{ file: IDX, from: '  return scope.getStore() ?? hubLang();', to: '  return hubLang();' }],
      expect: [/⑤ 언어/],
    },
    {
      id: 'B9',
      name: '한국어 이어 붙이기가 값을 다르게 바꾼다(null → 빈 글 — 태그 없는 템플릿과 바이트가 갈린다)',
      tests: T_MSGS,
      edits: [{ file: IDX, from: '  for (let i = 0; i < values.length; i++) s += String(values[i]) + strings[i + 1];', to: "  for (let i = 0; i < values.length; i++) s += String(values[i] ?? '') + strings[i + 1];" }],
      expect: [/④ ⭐ 한국어/],
    },
    {
      id: 'B10',
      name: '영어 표를 안 본다(HUB_LANG=en 이어도 한국어)',
      tests: T_MSGS,
      edits: [{ file: IDX, from: '  const en = Object.prototype.hasOwnProperty.call(table, k) ? table[k] : undefined;', to: '  const en = undefined as Msg | undefined;' }],
      expect: [/④ ⭐ 한국어/],
    },
    {
      id: 'B11',
      name: '저장해 두는 글(inHubLang)이 요청한 사람의 언어를 따른다',
      tests: T_MSGS,
      edits: [{ file: IDX, from: '  return scope.run(hubLang(), fn);', to: '  return fn();' }],
      expect: [/⑤ 언어/],
    },
    {
      id: 'B12',
      name: '실행 중 키의 자리표 번호가 1 부터(시험이 만든 키와 갈린다 — 영어를 하나도 못 찾는다)',
      tests: T_MSGS,
      edits: [{ file: IDX, from: '  for (let i = 1; i < strings.length; i++) k += `{${i - 1}}${strings[i]}`;', to: '  for (let i = 1; i < strings.length; i++) k += `{${i}}${strings[i]}`;' }],
      expect: [/⑥ 실행 중 키/],
    },
    // ── 표 규칙의 판별력(고장 난 견본을 잡나) ──
    {
      id: 'B13',
      name: '규칙 — 영어 표에 빠진 키를 안 본다',
      tests: T_MSGS,
      edits: [{ file: RULES, from: "  for (const [key, s] of want) if (!have.has(key)) add('missing', key, `영어 표에 없다 (${s.at})`);\n", to: '' }],
      expect: [/① 규칙의 판별력/],
    },
    {
      id: 'B14',
      name: '규칙 — 영어의 한글을 안 본다',
      tests: T_MSGS,
      edits: [{ file: RULES, from: '    const m = HANGUL.exec(text);', to: '    const m = null as RegExpExecArray | null;' }],
      expect: [/① 규칙의 판별력/],
    },
    {
      id: 'B15',
      name: '규칙 — NFKC 로 바뀌는 글자(… · ①)를 안 본다',
      tests: T_MSGS,
      edits: [{ file: RULES, from: "    if (text.normalize('NFKC') !== text) add('nfkc',", to: "    if (text.length < 0) add('nfkc'," }],
      expect: [/① 규칙의 판별력/],
    },
    {
      id: 'B16',
      name: '규칙 — 함수가 받은 인자를 버려도 모른다',
      tests: T_MSGS,
      edits: [{ file: RULES, from: "      if (marks(text).join() !== want2.join()) add('arg',", to: "      if (marks(text).length < 0) add('arg'," }],
      expect: [/① 규칙의 판별력/],
    },
    {
      id: 'B17',
      name: '게이트 — 모듈 맨 위 tr 을 못 찾는다',
      tests: T_MSGS,
      edits: [{ file: RULES, from: "    if (!fn && ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'tr')\n      lines.push(", to: "    if (!fn && ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'trr')\n      lines.push(" }],
      expect: [/③ ⛔ 모듈 맨 위/],
    },
  ],
} satisfies MutationBundle;
