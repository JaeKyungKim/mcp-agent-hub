// 대시보드 다국어 1단계의 뼈대(다국어 기획 #2374 · hub-ui/src/i18n) — 시험 hub-ui/test/i18n-format.test.ts · i18n-dict.test.ts.
// 지키는 것: 날짜 · 수 형식은 i18n/format.ts 한 곳(화면이 toLocale* 을 직접 부르면 빨강) · 모듈 맨 위에서 t() 를 부르지 않는다 ·
//   liveTable = 읽을 때마다 지금 사전(꼴 그대로) · rich = 자리표에 요소 · 글은 글자 그대로 · 한국어 사전에 빈 글 없음.
// 돌리기 = npm run mutate -- i18n-p1
import type { MutationBundle } from './types';

const I18N = 'hub-ui/src/i18n/index.ts';
const T_FORMAT = ['hub-ui/test/i18n-format.test.ts'];

export default {
  about:
    '대시보드 다국어 뼈대 — 형식 한 곳 · 모듈 맨 위 t() 금지 · liveTable · rich · 한국어 사전 빈 글',
  tests: ['hub-ui/test/i18n-dict.test.ts'],
  mutations: [
    {
      id: 'F1',
      name: '화면이 날짜를 직접 형식화한다(toLocaleTimeString — 언어를 붙일 자리가 갈라진다)',
      tests: T_FORMAT,
      edits: [
        {
          file: 'hub-ui/src/components/AgentList.tsx',
          from: '{agent.lastSeen ? fmtTime(agent.lastSeen) : ',
          to: '{agent.lastSeen ? new Date(agent.lastSeen).toLocaleTimeString() : ',
        },
      ],
      expect: [/직접 쓰지 않는다/],
    },
    {
      id: 'F2',
      name: '화면이 로캘 글자를 직접 쓴다',
      tests: T_FORMAT,
      edits: [
        {
          file: 'hub-ui/src/App.tsx',
          from: 'const FLOW_FAIL = () => t().app.flowFail;',
          to: "const FLOW_FAIL = () => (Number(1).toLocaleString('ko-KR'), t().app.flowFail);",
        },
      ],
      expect: [/직접 쓰지 않는다/],
    },
    {
      id: 'T1',
      name: '모듈 맨 위에서 t() — 언어를 바꿔도 머리줄 문구가 옛 언어로 남는다',
      edits: [
        {
          file: 'hub-ui/src/App.tsx',
          from: 'const HUB_DOWN = () => t().app.hubDown;',
          to: 'const HUB_DOWN_NOW = t().app.hubDown;\nconst HUB_DOWN = () => HUB_DOWN_NOW;',
        },
      ],
      expect: [/함수 밖 t\(\) 0/],
    },
    {
      id: 'L1',
      name: 'liveTable 이 만들 때 한 번만 고른다(읽을 때마다가 아니다)',
      edits: [
        {
          file: I18N,
          from: '  const now = () => pick(t()) as Record<PropertyKey, unknown>;',
          to: '  const snap = pick(t()) as Record<PropertyKey, unknown>;\n  const now = () => snap;',
        },
      ],
      expect: [/읽을 때마다 pick 을 다시 부른다/],
    },
    {
      id: 'L2',
      name: 'liveTable 의 키 목록이 빈다(Object.keys · entries 를 쓰는 곳이 빈 표를 본다)',
      edits: [{ file: I18N, from: '    ownKeys: () => Reflect.ownKeys(now()),\n', to: '' }],
      expect: [/키 · 값 · in · entries/],
    },
    {
      id: 'R1',
      name: 'rich 가 모르는 자리표를 지운다',
      edits: [{ file: 'hub-ui/src/i18n/rich.ts', from: ' : `{${p}}`);', to: " : '');" }],
      expect: [/모르는 자리표는 글자 그대로/],
    },
    {
      id: 'R2',
      name: 'rich 가 자리 사이 글의 공백을 깎는다(바이트가 바뀐다)',
      edits: [
        {
          file: 'hub-ui/src/i18n/rich.ts',
          from: '      if (p) out.push(p);',
          to: '      if (p) out.push(p.trim());',
        },
      ],
      expect: [/순서 · 여러 자리/],
    },
    {
      id: 'K1',
      name: '한국어 사전에 빈 글',
      edits: [{ file: 'hub-ui/src/i18n/ko/nav.ts', from: "  other: '그 밖',", to: "  other: ''," }],
      expect: [/빈 글 없음/],
    },
  ],
} satisfies MutationBundle;
