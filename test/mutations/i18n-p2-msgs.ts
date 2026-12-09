// 다국어 2단계 C 툴 응답 글(리포트 #2374 · src/i18n tr · 영어 표 src/i18n/en/*) — 시험 test/i18n-responses.test.ts(HUB_LANG=en 응답에 한글 0) ·
// test/i18n-rest.test.ts ④(허브 알림 = 허브 언어) · i18n-responses ③(경고판 알림 글 = 허브 언어 · C11 ~ C14) · test/i18n-tools.test.ts ⑥(한국어 manifest = 등록은 inKo) · test/i18n-msgs.test.ts ②(키 집합).
// 지키는 것: 응답 글의 태그 · 표의 영어 · 모듈 맨 위 표를 부를 때마다 고르기(getter · thunk) · 허브 알림의 틀과 문안은 허브 언어 · 툴 설명 원문은 한국어로 만든다.
// 돌리기 = npm run mutate -- i18n-p2-msgs
import type { MutationBundle } from './types';

const T_RESP = ['test/i18n-responses.test.ts'];
const T_REST = ['test/i18n-rest.test.ts'];
const T_TOOLS = ['test/i18n-tools.test.ts'];
const T_MSGS = ['test/i18n-msgs.test.ts'];

export default {
  about: '툴 응답 글 — 태그 · 영어 표 · 부를 때마다 고르는 표 · 허브 알림은 허브 언어 · 툴 설명 원문은 한국어',
  tests: T_RESP,
  mutations: [
    {
      id: 'C1',
      name: '흔한 오류 글 하나의 태그가 빠진다(영어 허브에 한국어가 샌다)',
      edits: [{ file: 'src/tools/delete-agent.ts', from: "return err('agent_not_found', tr`에이전트 ${agent_id}가 존재하지 않습니다.`);", to: "return err('agent_not_found', `에이전트 ${agent_id}가 존재하지 않습니다.`);" }],
      expect: [/① HUB_LANG=en/],
    },
    {
      id: 'C2',
      name: '모르는 인자 거절 글의 태그가 빠진다(모든 툴에 걸리는 글)',
      edits: [{ file: 'src/tools/unknown-args.ts', from: '          tr`${tool} 는 칸 ${shown.join', to: '          `${tool} 는 칸 ${shown.join' }],
      expect: [/① HUB_LANG=en/],
    },
    {
      id: 'C3',
      name: '응답 한도 안내 표(NARROW_HINTS)가 모듈을 읽을 때의 한국어로 굳는다',
      edits: [{ file: 'src/tools/response-budget.ts', from: '  list_agents: () => tr`workspace·project 로 좁혀 다시 부르세요.`,', to: "  list_agents: () => 'workspace·project 로 좁혀 다시 부르세요.'," }],
      tests: ['test/i18n-msgs.test.ts'],
      expect: [/② 실제 표/],
    },
    {
      id: 'C4',
      name: '영어 표에서 한 줄이 빠진다(그 글은 한국어로 나간다)',
      edits: [{ file: 'src/i18n/en/machines.ts', from: /\n {2}\/\/ src\/machines\/store\.ts:\d+[^\n]*\n {2}"머신 \{0\} 이 없습니다\.":\n {4}"[^"\n]*",/, to: '' }],
      tests: T_MSGS,
      expect: [/② 실제 표/],
    },
    {
      id: 'C5',
      name: '리포트 상태 이름이 getter 가 아니라 굳은 한국어(REST · 응답 모두 한국어)',
      edits: [{ file: 'src/reports/status.ts', from: '    get label() {\n      return tr`초안`;\n    },', to: "    label: '초안'," }],
      tests: T_REST,
      expect: [/① 오류 message/],
    },
    {
      id: 'C6',
      name: '허브 알림의 틀이 요청한 사람의 언어를 따른다(영어 대시보드의 강제 해제 → 영어 틀로 저장)',
      edits: [{ file: 'src/messaging/system.ts', from: '  return inHubLang(() => {', to: '  return ((f: () => string) => f())(() => {' }],
      tests: T_REST,
      expect: [/④ ⭐ 허브 알림은 허브 언어/],
    },
    {
      id: 'C7',
      name: '강제 해제 알림 문안이 요청 언어로 만들어진다',
      edits: [{ file: 'src/machines/store.ts', from: '...inHubLang(() => M3(m0, c, now, reason))', to: '...M3(m0, c, now, reason)' }],
      tests: T_REST,
      expect: [/④ ⭐ 허브 알림은 허브 언어/],
    },
    {
      id: 'C8',
      // 11-14 돌려 보니 놓침 — ④ 는 줄 없는 강제 해제(M3)만 봐서 notify 를 안 지났다 → ④b(줄의 MCP 잠금 넘겨줌 M1)
      name: '쓸기의 알림(차례가 온 잠금 M1)이 요청 언어로 만들어진다',
      edits: [{ file: 'src/machines/store.ts', from: '...inHubLang(build)', to: '...build()' }],
      tests: T_REST,
      expect: [/④b ⭐ 줄에서 기다린 MCP 잠금의 넘겨줌/],
    },
    {
      id: 'C9',
      name: '툴 정의를 등록할 때 inKo 를 안 씌운다(HUB_LANG=en 이면 한국어 manifest 에 영어 조각)',
      edits: [{ file: 'src/tools/manifest.ts', from: '  inKo(() => {\n    for (const register of TOOL_REGISTRARS) register(localized);\n  });', to: '  for (const register of TOOL_REGISTRARS) register(localized);' }],
      tests: T_TOOLS,
      expect: [/⑥ 기동 길/],
    },
    {
      id: 'C10',
      name: '리포트 템플릿 목록이 한국어로 굳은 표(REPORT_CATALOG)를 그대로 낸다',
      edits: [{ file: 'src/tools/report.ts', from: '      if (template === undefined) return ok(reportCatalog());', to: '      if (template === undefined) return ok(REPORT_CATALOG);' }, { file: 'src/tools/report.ts', from: "import { reportCatalog, templateSkeleton } from '../reports/catalog';", to: "import { REPORT_CATALOG, reportCatalog, templateSkeleton } from '../reports/catalog';" }],
      expect: [/① HUB_LANG=en/],
    },
    // ── 11-14 small-fix-2 위(05) — 허브 알림 글은 허브 언어 · search_hub 안내 글 ──
    {
      id: 'C11',
      name: '알림 문안(noticeText)이 허브 언어 범위를 안 연다(영어 대시보드 요청이 만든 알림이 그 언어로 저장)',
      edits: [{ file: 'src/auth/notices.ts', from: '(...a: never[]) => inHubLang(() => f(...a));', to: 'f;' }],
      expect: [/③ 허브 알림 글 = 허브 언어/],
    },
    {
      id: 'C12',
      name: '알림의 클라이언트 이름(clientText)이 허브 언어 범위를 안 연다(문안 밖에서 만든 이름이 요청 언어)',
      edits: [{ file: 'src/auth/notices.ts', from: '  return inHubLang(() => clientTextIn(clientId, rawName, ip));', to: '  return clientTextIn(clientId, rawName, ip);' }],
      expect: [/③ 허브 알림 글 = 허브 언어/],
    },
    {
      id: 'C13',
      name: '알려진 다리 이름이 늘 ko 칸(영어 허브 알림에 한국어 이름)',
      // 11-17 2a-3: 막힌 연결 글(whoText)도 같은 식을 써 두 번 — 처음부터 지킨 clientTextIn 자리로(뜻 그대로)
      edits: [{ file: 'src/auth/notices.ts', from: "  if (known) return tr`${currentLang() === 'en' ? known.en : known.ko}(${ip", to: '  if (known) return tr`${known.ko}(${ip' }],
      expect: [/③ 허브 알림 글 = 허브 언어/],
    },
    {
      id: 'C14',
      name: '툴 응답 둘째 덩어리(noticeBlock)의 머리가 요청 언어(알림 줄과 다른 언어)',
      // 11-17 2a-3: noticeBlock 이 막힌 연결을 주소마다 묶으며 몸이 길어졌다 — 같은 inHubLang 자리(뜻 그대로)
      edits: [{ file: 'src/auth/notices.ts', from: '  return inHubLang(() => {\n    const ipOf', to: '  return ((f: () => string) => f())(() => {\n    const ipOf' }],
      expect: [/③ 허브 알림 글 = 허브 언어/],
    },
    {
      id: 'C15',
      name: 'search_hub 0건 글의 태그가 빠진다',
      edits: [{ file: 'src/tools/search-hub.ts', from: '            ? tr`이 색인(', to: '            ? `이 색인(' }],
      expect: [/① HUB_LANG=en/],
    },
    {
      id: 'C16',
      name: 'search_hub workspace 없이 부른 글(not_searched)의 태그가 빠진다',
      edits: [{ file: 'src/tools/search-hub.ts', from: '  tr`메시지는 찾지 않았습니다(workspace 없이 부름)', to: '  `메시지는 찾지 않았습니다(workspace 없이 부름)' }],
      expect: [/① HUB_LANG=en/],
    },
    {
      id: 'C17',
      name: 'search_hub 다른 워크스페이스 적중 글의 태그가 빠진다',
      edits: [{ file: 'src/tools/search-hub.ts', from: '              ? tr`다른 워크스페이스에 ${elsewhere}건', to: '              ? `다른 워크스페이스에 ${elsewhere}건' }],
      expect: [/① HUB_LANG=en/],
    },
    {
      id: 'C18',
      name: 'search_hub 질의 오류 글(쓰는 법)의 태그가 빠진다',
      edits: [{ file: 'src/tools/search-hub.ts', from: '            tr`${e.message}\\n한국어 낱말은', to: '            `${e.message}\\n한국어 낱말은' }],
      expect: [/① HUB_LANG=en/],
    },
  ],
} satisfies MutationBundle;
