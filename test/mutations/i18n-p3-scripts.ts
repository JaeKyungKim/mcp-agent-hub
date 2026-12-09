// 다국어 3단계 첫 묶음(11-24 · B1 목록 · B2 작은 스크립트 셋 · B3 플러그인 사본 · docs/claude/i18n.md "3단계") — 시험 test/i18n-scripts.test.ts.
// 지키는 것: 내줄 때 언어 자리를 바꾼다 · 본문 = ?lang › 허브 언어(Accept-Language 는 안 본다) · 목록 = ?lang › 요청 언어 · 목록 글도 그 언어 ·
//   목록의 sha256 = 그 url 의 바이트(url 은 허브 언어가 아닐 때만 ?lang) · 모르는 ?lang 은 무시 · 안 바뀐 사본 = 영어 · HUB_SCRIPT_LANG 이 이긴다 ·
//   스크립트 글이 고른 언어(note · say) · 기계가 읽는 줄 머리(태그 · 시각)는 언어와 상관없이 같다.
// 돌리기 = npm run mutate -- i18n-p3-scripts
import type { MutationBundle } from './types';

const CAT = 'src/agent-scripts/catalog.ts';
const ROUTE = 'src/api/routes/agent-scripts.ts';
const WI = 'src/agent-scripts/wait-inbox.sh';
const ROM = 'src/agent-scripts/run-on-machine.sh';
const MID = 'src/agent-scripts/machine-id.sh';
const BODY_LANG = 'renderAgentScript(req.params.file, base, langParam(req.query) ?? hubLang())';
const URL_LANG = "`${base}/scripts/${file}${lang === hubLang() ? '' : `?lang=${lang}`}`";
const ENV_LINE = 'case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac\n';

export default {
  about: '스크립트 글 언어 — 내줄 때 자리 · 본문 ?lang › 허브 언어 · 목록 언어 · 체크섬 = 받은 바이트 · 안 바뀐 사본 = 영어 · HUB_SCRIPT_LANG · 태그 그대로',
  tests: ['test/i18n-scripts.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: '내줄 때 언어 자리를 안 바꾼다(받은 본문이 늘 영어)',
      edits: [{ file: CAT, from: "        .join(hubTls()?.fingerprint256 ?? '')\n        .split(HUB_LANG_TOKEN)\n        .join(lang);", to: "        .join(hubTls()?.fingerprint256 ?? '');" }],
      expect: [/언어 자리가 바뀐다/],
    },
    {
      id: 'S2',
      name: '본문이 ?lang 을 안 본다(늘 허브 언어)',
      edits: [{ file: ROUTE, from: BODY_LANG, to: 'renderAgentScript(req.params.file, base, hubLang())' }],
      expect: [/언어 자리가 바뀐다/],
    },
    {
      id: 'S3',
      name: '본문이 Accept-Language 를 본다(브라우저 언어가 셸 글을 정한다)',
      edits: [{ file: ROUTE, from: BODY_LANG, to: 'renderAgentScript(req.params.file, base, langParam(req.query) ?? currentLang())' }],
      expect: [/브라우저 머리는 안 본다/],
    },
    {
      id: 'S4',
      name: '본문의 기본이 허브 언어가 아니라 늘 ko',
      edits: [{ file: ROUTE, from: BODY_LANG, to: "renderAgentScript(req.params.file, base, langParam(req.query) ?? 'ko')" }],
      expect: [/허브 en — \?lang 없으면 영어/],
    },
    {
      id: 'S5',
      name: '목록이 ?lang 을 안 본다(요청 언어만)',
      edits: [{ file: ROUTE, from: '    const lang = langParam(req.query) ?? currentLang();', to: '    const lang = currentLang();' }],
      expect: [/\?lang= 가 이긴다/],
    },
    {
      id: 'S6',
      name: '목록 글을 목록 언어로 안 만든다(?lang=en 인데 글은 요청 언어)',
      edits: [{ file: ROUTE, from: '    return withLang(lang, () => agentScriptIndex(base, lang));', to: '    return agentScriptIndex(base, lang);' }],
      expect: [/\?lang= 가 이긴다/],
    },
    {
      id: 'S7',
      name: '목록의 sha256 · bytes 를 허브 언어 본문으로 잰다(url 은 ?lang=en)',
      edits: [{ file: CAT, from: "        const text = renderAgentScript(s.file, base, lang) ?? '';", to: "        const text = renderAgentScript(s.file, base) ?? '';" }],
      expect: [/Accept-Language: en = 영어/],
    },
    {
      id: 'S8',
      name: 'url 에 ?lang 을 안 단다(받은 바이트 ≠ 목록의 sha256)',
      edits: [{ file: CAT, from: URL_LANG, to: '`${base}/scripts/${file}`' }],
      expect: [/Accept-Language: en = 영어/],
    },
    {
      id: 'S9',
      name: 'url 에 늘 ?lang 을 단다(허브 언어여도 — 옛 주소가 바뀐다)',
      edits: [{ file: CAT, from: URL_LANG, to: '`${base}/scripts/${file}?lang=${lang}`' }],
      expect: [/머리 없음\(허브 ko\)/],
    },
    {
      id: 'S10',
      name: '모르는 ?lang 을 영어로 읽는다',
      edits: [{ file: CAT, from: '  return p.raw !== null && !p.invalid ? p.lang : null;', to: "  return p.raw !== null ? (p.invalid ? 'en' : p.lang) : null;" }],
      expect: [/모르는 값은 무시/],
    },
    {
      id: 'S11',
      name: '안 바뀐 사본의 기본이 한국어(플러그인 사본이 한국어)',
      edits: [{ file: WI, from: '[ "$MSG_LANG" = ko ] || MSG_LANG=en', to: '[ "$MSG_LANG" = en ] || MSG_LANG=ko' }],
      expect: [/wait-inbox\.sh — 저장소 원본/],
    },
    {
      id: 'S12',
      name: 'HUB_SCRIPT_LANG 을 안 본다(run-on-machine)',
      edits: [{ file: ROM, from: ENV_LINE, to: '' }],
      expect: [/run-on-machine\.sh — 사용법 오류/, /run-on-machine\.sh — 저장소 원본/],
    },
    {
      id: 'S13',
      name: 'note 가 영어 글을 버린다(machine-id 가 늘 한국어)',
      edits: [{ file: MID, from: 'note() { if [ "$MSG_LANG" = ko ]; then echo "$1" >&2; else echo "$2" >&2; fi; }', to: 'note() { echo "$1" >&2; }' }],
      expect: [/machine-id\.sh — 사용법 오류/],
    },
    {
      id: 'S14',
      name: 'say 가 영어 글을 버린다(알림 줄이 늘 한국어)',
      edits: [{ file: ROM, from: '  [ "$#" -lt 3 ] || [ "$MSG_LANG" = ko ] || m=$3\n', to: '' }],
      expect: [/가짜 허브/],
    },
    {
      id: 'S15',
      name: '영어 알림 줄의 머리가 다르다(시각이 빠짐 — 기계가 읽는 꼴이 언어마다 갈린다)',
      edits: [
        {
          file: ROM,
          from: `  echo "$1 $(date '+%H:%M:%S') $m" >&2`,
          to: `  if [ "$MSG_LANG" = ko ]; then echo "$1 $(date '+%H:%M:%S') $m" >&2; else echo "$1: $m" >&2; fi`,
        },
      ],
      expect: [/가짜 허브/],
    },
  ],
} satisfies MutationBundle;
