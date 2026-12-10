// English on the main path (audit #3780 M3 · Q2) — init.sh and auth-reset print Korean or English
// (--lang › HUB_SCRIPT_LANG › HUB_LANG › locale) · every Korean line has an English pair · README asks for ?lang=en.
// Run: npm run mutate -- english-path (the init.sh ones run the whole init-sh test file — about a minute and a half each)
import type { MutationBundle } from './types';

const INIT = 'init.sh';
const RESET = 'scripts/auth-reset.ts';
const PICK = 'src/i18n/script-lang.ts';
const T_INIT = ['test/init-sh.test.ts'];

export default {
  about: 'init.sh · auth-reset print the chosen language (--lang › HUB_SCRIPT_LANG › HUB_LANG › locale) · no unpaired Korean line · README ?lang=en · dashboard commands follow the screen language',
  tests: ['test/script-lang.test.ts'],
  mutations: [
    // init.sh
    {
      id: 'EP1',
      name: 'init.sh T always picks Korean',
      edits: [{ file: INIT, from: 'T() { if [ "$L" = ko ]', to: 'T() { if [ "$L" != xx ]' }],
      tests: T_INIT,
      expect: [/^ⓛ② a default run in English/],
    },
    {
      id: 'EP2',
      name: 'init.sh M always prints Korean',
      edits: [{ file: INIT, from: 'M() { if [ "$L" = ko ]', to: 'M() { if [ "$L" != xx ]' }],
      tests: T_INIT,
      expect: [/^ⓛ② a default run in English/],
    },
    {
      id: 'EP3',
      name: 'init.sh ignores HUB_SCRIPT_LANG',
      edits: [{ file: INIT, from: 'elif [ "$envl" = ko ] || [ "$envl" = en ]; then', to: 'elif false; then' }],
      tests: T_INIT,
      expect: [/^ⓛ③ --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'EP4',
      name: 'init.sh ignores HUB_LANG in .env',
      edits: [{ file: INIT, from: '  L=$(env_hub_lang)', to: "  L=''" }],
      tests: T_INIT,
      expect: [/^ⓛ③ --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'EP5',
      name: 'init.sh ignores a Korean locale',
      edits: [{ file: INIT, from: 'ko*) L=ko ;; *) L=en ;;', to: 'ko*) L=en ;; *) L=en ;;' }],
      tests: T_INIT,
      expect: [/^ⓛ③ --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'EP6',
      name: 'init.sh ignores --lang',
      edits: [{ file: INIT, from: '  L=$(lower "$LANG_ARG")', to: '  L=$envl' }],
      tests: T_INIT,
      expect: [/^ⓛ③ --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'EP7',
      name: 'the table check (node) prints Korean in an English run',
      edits: [{ file: INIT, from: 'const en = process.env.INIT_LANG === "en";', to: 'const en = false;' }],
      tests: T_INIT,
      expect: [/^ⓛ② a default run in English/],
    },
    {
      id: 'EP8',
      name: 'a Korean line without its English pair',
      edits: [{ file: INIT, from: '      M "  $1 — 이미 떠 있습니다(그대로)" "  $1 — already running (left as is)"', to: '      echo "  $1 — 이미 떠 있습니다(그대로)"' }],
      tests: T_INIT,
      expect: [/^ⓛ① every line that prints Korean is a T\/M pair/],
    },
    // auth-reset · the shared rule
    {
      id: 'SL1',
      name: 'HUB_SCRIPT_LANG is skipped',
      edits: [{ file: PICK, from: 'return known(env.HUB_SCRIPT_LANG) ?? known(env.HUB_LANG) ??', to: 'return known(env.HUB_LANG) ??' }],
      expect: [/^① --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'SL2',
      name: 'a Korean locale gives English',
      edits: [{ file: PICK, from: "(locale.startsWith('ko') ? 'ko' : 'en')", to: "'en'" }],
      expect: [/^① --lang › HUB_SCRIPT_LANG/],
    },
    {
      id: 'SL3',
      name: 'auth-reset always prints Korean',
      edits: [{ file: RESET, from: "const T = (ko: string, en: string) => (lang === 'en' ? en : ko);", to: "const T = (ko: string, en: string) => (lang === 'xx' ? en : ko);" }],
      expect: [/^③ auth-reset prints in the chosen language/],
    },
    {
      id: 'SL4',
      name: 'auth-reset ignores --lang',
      edits: [{ file: RESET, from: 'const lang = pickScriptLang(langArg);', to: 'const lang = pickScriptLang(undefined);' }],
      expect: [/^③ auth-reset prints in the chosen language/],
    },
    {
      id: 'SL5',
      name: 'an auth-reset message without its English pair',
      edits: [
        {
          file: RESET,
          from: 'console.error(T(`🔴 그런 계정이 없다: ${arg} (--list 로 본다)`, `🔴 No such account: ${arg} (see --list)`));',
          to: 'console.error(`🔴 그런 계정이 없다: ${arg} (--list 로 본다)`);',
        },
      ],
      expect: [/^③ auth-reset prints in the chosen language/],
    },
    {
      id: 'SL6',
      name: '--lang leaves its value among the arguments',
      edits: [{ file: PICK, from: "if (a === '--lang') lang = argv[++i] ?? '';", to: "if (a === '--lang') lang = argv[i + 1] ?? '';" }],
      expect: [/^② --lang \/ --lang= come out/],
    },
    {
      id: 'SL7',
      name: 'README.md client command without ?lang=en (an English reader gets Korean output)',
      edits: [{ file: 'README.md', from: '/scripts/setup-hub-tls.sh?lang=en"', to: '/scripts/setup-hub-tls.sh"' }],
      expect: [/^④ README/],
    },
    // the dashboard's Getting started dialog shows the same client commands as the README of its screen language
    {
      id: 'SL8',
      name: 'the dashboard client command ignores the screen language (an English screen gets the Korean form)',
      edits: [{ file: 'hub-ui/src/start/startView.ts', from: "(lang === 'ko' ? `${base}.${ext}`", to: "(true ? `${base}.${ext}`" }],
      tests: ['hub-ui/test/start-view.test.ts'],
      expect: [/^⭐ 명령 꼴 = 화면 언어의 README/],
    },
    {
      id: 'SL9',
      name: 'the Getting started dialog builds the commands without the screen language',
      edits: [{ file: 'hub-ui/src/start/GettingStarted.tsx', from: 'DEFAULT_REST_PORT, lang())}', to: 'DEFAULT_REST_PORT)}' }],
      tests: ['hub-ui/test/start-view.test.ts'],
      expect: [/^⭐ 배선 — 시작하기 창은/],
    },
  ],
} satisfies MutationBundle;
