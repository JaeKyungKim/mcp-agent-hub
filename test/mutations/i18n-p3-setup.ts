// 다국어 3단계 둘째 묶음(11-24 · 설정 스크립트 setup-hub-tls.sh · .ps1 · 받는 명령의 언어 · docs/claude/i18n.md "3단계") —
//   시험 test/i18n-scripts.test.ts ⑥(빠름 — 기본) · test/setup-hub-tls-lang.test.ts(느림 · 약 2분 — 끝 줄 · 짝짓기 시작 줄 돌연변이만).
// 지키는 것: 두 스크립트의 언어 자리 · HUB_SCRIPT_LANG 이 이김 · 안 바뀐 사본 = 영어 · 글이 고른 언어(tx · msg · note / Tx) · 알림은 표준 오류 ·
//   사람에게 옮길 줄의 영어 머리 = "👉 Tell the user:"(시작 · 끝 · sh · ps1) · 받는 명령 = 화면 언어(허브 언어와 다를 때만 ?lang= · 그때만 따옴표) ·
//   평문 갈래 본문 = ?lang › 허브 언어(Accept-Language 는 안 본다) · /help/login 이 그 페이지 언어를 넘긴다.
// 돌리기 = npm run mutate -- i18n-p3-setup
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS = 'src/agent-scripts/setup-hub-tls.ps1';
const GUIDE = 'src/util/https-guide.ts';
const PLAIN = 'src/api/plain-guide.ts';
const HELP = 'src/auth/help-login.ts';
const FAST = ['test/i18n-scripts.test.ts'];
const LANG = ['test/setup-hub-tls-lang.test.ts'];
const NOHUB = /허브 없이 도는 줄/;
const PLAIN_BODY = 'renderAgentScript(m[1], base, langParam(query) ?? hubLang())';

export default {
  about: '설정 스크립트 글 언어 — 자리 · HUB_SCRIPT_LANG · 안 바뀐 사본 = 영어 · 영어 머리 "👉 Tell the user:" · 받는 명령 ?lang(따옴표) · 평문 갈래 본문 언어',
  tests: FAST,
  mutations: [
    {
      id: 'U1',
      name: 'sh — 언어 자리가 없다(늘 ko · 허브가 고른 언어가 안 먹고 안 바뀐 사본도 한국어)',
      edits: [{ file: SH, from: "MSG_LANG='__HUB_LANG__'", to: "MSG_LANG='ko'" }],
      expect: [/본문 — 원본엔 언어 자리/, NOHUB],
    },
    {
      id: 'U2',
      name: 'sh — HUB_SCRIPT_LANG 을 안 본다',
      edits: [{ file: SH, from: 'case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac\n', to: '' }],
      expect: [NOHUB],
    },
    {
      id: 'U3',
      name: 'sh — msg 가 영어를 버린다(줄마다 한국어)',
      edits: [{ file: SH, from: 'msg() { if [ "$MSG_LANG" = ko ]; then echo "$1"; else echo "$2"; fi; }', to: 'msg() { echo "$1"; }' }],
      expect: [NOHUB],
    },
    {
      id: 'U4',
      name: 'sh — tx 가 영어를 버린다(변수에 넣는 글 · 사용법이 한국어)',
      edits: [{ file: SH, from: "tx() { if [ \"$MSG_LANG\" = ko ]; then printf '%s' \"$1\"; else printf '%s' \"$2\"; fi; }", to: "tx() { printf '%s' \"$1\"; }" }],
      expect: [NOHUB],
    },
    {
      id: 'U5',
      name: 'sh — note 가 표준 출력으로 간다(오류 줄이 출력에 섞인다)',
      edits: [{ file: SH, from: 'note() { msg "$1" "$2" >&2; }', to: 'note() { msg "$1" "$2"; }' }],
      expect: [NOHUB],
    },
    {
      id: 'U6',
      name: 'sh — 모르는 값 · 안 바뀐 자리를 ko 로 읽는다(안 바뀐 사본이 한국어)',
      edits: [{ file: SH, from: '[ "$MSG_LANG" = ko ] || MSG_LANG=en\n# tx ', to: '[ "$MSG_LANG" = en ] || MSG_LANG=ko\n# tx ' }],
      expect: [NOHUB],
    },
    {
      id: 'U7',
      name: 'sh — 영어 끝 줄의 머리가 한국어(에이전트가 영어 줄을 못 찾는다)',
      edits: [{ file: SH, from: '"👉 Tell the user: Setup is done', to: '"👉 사용자에게 전한다: Setup is done' }],
      tests: LANG,
      expect: [/⑳-b 끝까지 영어 판/],
    },
    {
      id: 'U8',
      name: 'sh — 영어 짝짓기 시작 줄의 머리가 한국어',
      edits: [{ file: SH, from: '"👉 Tell the user: Hub dashboard', to: '"👉 사용자에게 전한다: Hub dashboard' }],
      tests: LANG,
      expect: [/⑳-g 짝짓기 sh --pair-start/],
    },
    {
      id: 'U9',
      name: 'ps1 — 언어 자리가 없다(늘 ko)',
      edits: [{ file: PS, from: "$MsgLang = '__HUB_LANG__'", to: "$MsgLang = 'ko'" }],
      expect: [/본문 — 원본엔 언어 자리/],
    },
    {
      id: 'U10',
      name: 'ps1 — HUB_SCRIPT_LANG 을 안 본다',
      edits: [{ file: PS, from: "if ($env:HUB_SCRIPT_LANG -eq 'ko') { $MsgLang = 'ko' } elseif ($env:HUB_SCRIPT_LANG -eq 'en') { $MsgLang = 'en' }\n", to: '' }],
      expect: [NOHUB],
    },
    {
      id: 'U11',
      name: 'ps1 — Tx 가 영어를 버린다',
      edits: [{ file: PS, from: "function Tx([string]$ko, [string]$en) { if ($MsgLang -ceq 'ko') { $ko } else { $en } }", to: 'function Tx([string]$ko, [string]$en) { $ko }' }],
      expect: [NOHUB],
    },
    {
      id: 'U12',
      name: 'ps1 — 영어 짝짓기 시작 줄의 머리가 한국어',
      edits: [{ file: PS, from: '"👉 Tell the user: Hub dashboard', to: '"👉 사용자에게 전한다: Hub dashboard' }],
      tests: LANG,
      expect: [/⑳-i 짝짓기 PowerShell -PairStart/],
    },
    {
      id: 'U13',
      name: 'ps1 — 영어 끝 줄의 머리가 한국어',
      edits: [{ file: PS, from: '"👉 Tell the user: Setup is done', to: '"👉 사용자에게 전한다: Setup is done' }],
      tests: LANG,
      expect: [/⑳-f PowerShell 영어 판/],
    },
    {
      id: 'U14',
      name: '받는 명령(sh)이 화면 언어를 안 본다(늘 허브 언어 — 영어 안내가 한국어 스크립트를 받게 한다)',
      edits: [{ file: GUIDE, from: 'arg(agentScriptUrl(httpBase, SETUP_SH, lang))', to: 'arg(agentScriptUrl(httpBase, SETUP_SH))' }],
      expect: [/평문 안내\(httpsGuide\)/, /\/help\/login — 받는 명령/],
    },
    {
      id: 'U15',
      name: '?lang 이 든 주소를 따옴표로 안 감싼다(zsh 가 no matches found 로 멈춘다)',
      edits: [{ file: GUIDE, from: "const arg = (u: string) => (u.includes('?') ? `\"${u}\"` : u);", to: 'const arg = (u: string) => u;' }],
      expect: [/평문 안내\(httpsGuide\)/, /받는 명령이 실제로/],
    },
    {
      id: 'U16',
      name: '평문 갈래 본문이 ?lang 을 안 본다(받는 명령의 ?lang=en 이 안 먹는다)',
      edits: [{ file: PLAIN, from: PLAIN_BODY, to: 'renderAgentScript(m[1], base)' }],
      expect: [/받는 명령이 실제로/],
    },
    {
      id: 'U17',
      name: '평문 갈래 본문이 Accept-Language 를 본다',
      edits: [{ file: PLAIN, from: PLAIN_BODY, to: 'renderAgentScript(m[1], base, langParam(query) ?? lang)' }],
      expect: [/받는 명령이 실제로/],
    },
    {
      id: 'U18',
      name: '/help/login 이 페이지 언어를 넘기지 않는다(영어 판 명령이 한국어 스크립트를 받는다)',
      edits: [{ file: HELP, from: 'return setupCommandLines(`http://${host}:${apiPort}`, lang, sh, ps);', to: "return setupCommandLines(`http://${host}:${apiPort}`, 'ko', sh, ps);" }],
      expect: [/\/help\/login — 받는 명령/],
    },
  ],
} satisfies MutationBundle;
