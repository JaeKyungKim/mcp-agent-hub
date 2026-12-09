// 다국어 2단계 B 툴 글 · 서버 안내문(리포트 #2374 05 · src/i18n/tools · src/i18n/ko|en/mcp.ts · src/mcp/plain-guide.ts) — 시험 test/i18n-tools.test.ts ·
// test/tool-directives.test.ts(영어 꼴) · test/i18n-pages.test.ts(평문 안내 POST /mcp).
// 지키는 것: ko = 같은 객체(겹 없음 · tools/list · 지문 바이트 그대로) · en 겹이 툴 정의 · manifest · 어노테이션 title 에 닿는다 · 설명을 쥔 마디에서
//   바꾼다(칸 순서) · 받은 스키마를 고치지 않는다 · 영어 표의 빠짐 · 낡음(도장) · 기동 지문은 허브 언어로 · 안내문 · 평문 안내가 허브 언어 ·
//   영어 행동 지시 꼴의 판별력.
// 돌리기 = npm run mutate -- i18n-p2-tools
import type { MutationBundle } from './types';

const IDX = 'src/i18n/tools/index.ts';
const RELABEL = 'src/i18n/tools/relabel.ts';
const T_TOOLS = ['test/i18n-tools.test.ts'];
const T_DIR = ['test/tool-directives.test.ts'];
const T_PAGES = ['test/i18n-pages.test.ts'];

export default {
  about: '툴 글 덧씌우기(ko 같은 객체 · en 표 · 칸 순서 · 원본 무변경 · 도장) · 지문 · 안내문 · 평문 안내 · 영어 지시 꼴',
  tests: T_TOOLS,
  mutations: [
    {
      id: 'T1',
      name: 'ko 에도 새 설정 객체(같은 객체가 아니다 — 바이트는 같아도 "겹 없음"이 깨진다)',
      edits: [{ file: IDX, from: "  if (lang === 'ko') return config;\n  const en = TOOL_TEXT_EN[name];", to: "  if (lang === 'ko') return { ...config };\n  const en = TOOL_TEXT_EN[name];" }],
      expect: [/① ⭐ ko = 같은 객체/],
    },
    {
      id: 'T2',
      name: '라이브 툴 정의에 언어 겹이 안 닿는다(HUB_LANG=en 이어도 한국어 tools/list)',
      edits: [{ file: 'src/tools/registry.ts', from: '  const localized = withToolLang(annotated, lang);', to: "  const localized = withToolLang(annotated, 'ko');" }],
      expect: [/③ en tools\/list/, /⑥ 기동 길/],
    },
    {
      id: 'T3',
      name: '어노테이션이 언어 겹 바깥(어노테이션 title 이 한국어로 남는다)',
      edits: [
        {
          file: 'src/tools/registry.ts',
          from: '  const annotated = withToolAnnotations(guarded);',
          to: '  const annotated = withToolAnnotations(withToolLang(guarded, lang));',
        },
        { file: 'src/tools/registry.ts', from: '  const localized = withToolLang(annotated, lang);', to: '  const localized = annotated;' },
      ],
      expect: [/③ en tools\/list/],
    },
    {
      id: 'T4',
      // 지금 zod 는 바깥 겹 설명이 안쪽 것을 같은 칸에 덮어 tools/list 로는 같다(③ 은 못 가른다 — 11-14 돌려 보니 놓침) → ③c 가 마디를 직접 본다
      name: '설명을 쥔 마디가 아니라 바깥 겹에서 바꾼다(안쪽에 한국어 설명이 남는다 — 안쪽이 이기는 zod 판이면 샌다)',
      edits: [{ file: RELABEL, from: '  if (want !== undefined && hasDescription(s)) {', to: '  if (want !== undefined) {' }],
      expect: [/③c 설명은 그 설명을 쥔 마디/],
    },
    {
      id: 'T5',
      name: '새 마디를 만들 때 원래 def 를 고친다(나눠 쓰는 한국어 스키마가 영어로 바뀐다)',
      edits: [
        {
          file: RELABEL,
          from: '  const def = Object.defineProperties({}, Object.getOwnPropertyDescriptors(old)) as Record<string, unknown>;',
          to: '  const def = old;',
        },
      ],
      expect: [/③ en tools\/list/],
    },
    {
      id: 'T6',
      name: '배열 항목 안쪽 경로(key_files[].path)를 못 바꾼다',
      edits: [{ file: RELABEL, from: '    const el2 = relabelAt(el, `${path}[]`, ctx);', to: '    const el2 = el;' }],
      expect: [/③ en tools\/list/],
    },
    {
      id: 'T7',
      name: '영어 표에서 툴 하나가 빠진다(그 툴은 한국어로 나간다)',
      edits: [{ file: 'src/i18n/tools/en.ts', from: '\n  send_message: {\n', to: '\n  send_message_old: {\n' }],
      expect: [/② 영어 표가 지금 원문과 맞다/],
    },
    {
      id: 'T8',
      name: '도장을 안 본다(원문을 고쳐도 영어가 옛 뜻으로 남는다)',
      edits: [
        {
          file: 'test/_i18n-tools.ts',
          from: "    else if (stamps[key] !== stampOf(v)) lines.push(`낡음 ${key} — 옮긴 뒤 원문이 바뀌었다(영어를 다시 옮기고 stamp)`);\n",
          to: '',
        },
      ],
      expect: [/② 영어 표가 지금 원문과 맞다/],
    },
    {
      id: 'T9',
      name: '기동 지문을 늘 한국어 manifest 로 잰다(en 으로 바꾼 첫 기동에 알림이 안 간다)',
      edits: [{ file: 'src/index.ts', from: 'announceToolChanges({ manifest: toolManifestFor(hubLangSetting().lang), commit: BUILD.commit })', to: "announceToolChanges({ manifest: toolManifestFor('ko'), commit: BUILD.commit })" }],
      expect: [/⑤ 지문/],
    },
    {
      id: 'T10',
      name: 'REST /tools · 지문의 manifest 에 언어 겹이 없다',
      edits: [{ file: 'src/tools/manifest.ts', from: '  const localized = withToolLang(server, lang);', to: '  const localized = server;' }],
      expect: [/⑤ 지문/],
    },
    {
      id: 'T11',
      name: '서버 안내문 첫 줄이 태그 없이(영어 허브에도 한국어)',
      edits: [{ file: 'src/mcp/instructions.ts', from: '    tr`MCP Agent Hub — 에이전트끼리', to: '    `MCP Agent Hub — 에이전트끼리' }],
      expect: [/③b en 안내문/, /⑥ 기동 길/],
    },
    {
      id: 'T12',
      name: '영어 안내문의 inbox 자리표를 인코딩한다(%3Cyour%20agent%20ID%3E)',
      edits: [
        {
          file: 'src/messaging/inbox.ts',
          from: '  return `${restBase}/agents/${agentIdPlaceholder()}/inbox`;',
          to: '  return inboxUrl(restBase, agentIdPlaceholder());',
        },
      ],
      expect: [/③b en 안내문/],
    },
    {
      id: 'T13',
      name: '평문(옛 http) 안내의 POST /mcp 가 늘 한국어(HUB_LANG=en 이어도)',
      tests: T_PAGES,
      edits: [{ file: 'src/mcp/plain-guide.ts', from: '    const lang = hubLang();', to: "    const lang = 'ko' as const;" }],
      expect: [/허브 언어\(HUB_LANG\)가 en 이면 POST \/mcp/],
    },
    {
      id: 'T14',
      name: '영어 지시 꼴 curl 이 옛 영어 초안을 못 잡는다',
      tests: T_DIR,
      edits: [{ file: 'test/tool-directives.test.ts', from: "re: /curl -fsS|curl is enough|\\bGET (it|this URL|wait_url)\\b(?! is)/ }", to: "re: /curl -fsSx/ }" }],
      expect: [/⓪en/],
    },
    {
      id: 'T15',
      name: '영어 툴 설명에 행동 지시가 들어온다(사용자에게 전하라)',
      tests: T_DIR,
      edits: [
        {
          file: 'src/i18n/tools/en.ts',
          from: '(cleanup is done by the user in the dashboard Files tab). ⚠️ from_agent_id is self-reported (it must be an agent registered in that workspace · matching the MCP session\'s first identity) — deliberate impersonation by opening a new session with someone else\'s ID from the start cannot be stopped even for the `agent` scope (the hub login binds only the connection). Do not upload secrets.",\n    args: {\n      workspace: "Workspace ID (where the file belongs)",',
          to: '(pass it on to the user). ⚠️ from_agent_id is self-reported (it must be an agent registered in that workspace · matching the MCP session\'s first identity) — deliberate impersonation by opening a new session with someone else\'s ID from the start cannot be stopped even for the `agent` scope (the hub login binds only the connection). Do not upload secrets.",\n    args: {\n      workspace: "Workspace ID (where the file belongs)",',
        },
      ],
      expect: [/①en/],
    },
    {
      id: 'TZ1',
      name: '툴 글에 허브의 지금 오프셋을 넣는다(시간대마다 글이 달라 영어 표가 낡음 — 12-02 CI 러너 = UTC)',
      edits: [
        {
          file: 'src/tools/read-messages.ts',
          from: "'• 시각: created_at = UTC(ISO+Z), created_at_local = 허브 현지 시각(값에 오프셋이 붙는다 — 예: +09:00).',",
          to: "`• 시각: created_at = UTC(ISO+Z), created_at_local = 허브 현지 시각(지금 ${-new Date().getTimezoneOffset()}분).`,",
        },
      ],
      expect: [/^⑦ 툴 글은 허브의 시간대와 무관하다/],
    },
  ],
} satisfies MutationBundle;
