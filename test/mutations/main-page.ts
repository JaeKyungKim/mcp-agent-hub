// 메인 화면(Flow 탭) 화면 ②(11-07 · 기획 hub-main-page-plan #2196 · hub-ui/CLAUDE.md "메인 화면") — 시험 hub-ui/test/main-view.test.ts · live-policy.test.ts.
// 지키는 것: 30분 거르기 · 오래 기다린 순서 · 접은 인계 · 표시 셋(답할 쪽) · 히스토리 한 줄(연장 수) · 누르면 · 거르기 · 줄기 순서 ·
//   주소의 날짜 · 머신 15초 · 히스토리 구독 · LIVE_DEPS 짝 · 이름 줄이기 · 서버와 꼴 대조.
// 그려 보기(hub-ui/test/main-page.test.tsx)는 JSX 라 이 실행기 밖(dashboard-nav 와 같다) — 11-07 손으로(칸 순서 뒤집기 · 빈 문구 · 표시 셋 빼기).
// 돌리기 = npm run mutate -- main-page
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/main/mainView.ts';
const DATA = 'hub-ui/src/components/main/mainData.ts';

export default {
  about: '메인 화면 화면 — 30분 · 순서 · 접기 · 표시 셋 · 히스토리 줄 · 누르면 · 거르기 · 주기 · 구독 · 꼴 대조',
  tests: ['hub-ui/test/main-view.test.ts', 'hub-ui/test/live-policy.test.ts'],
  mutations: [
    {
      id: 'P1',
      name: '질문을 30분 전에도 띄운다',
      edits: [{ file: VIEW, from: 'return Number.isFinite(t) && nowMs - t >= cut;', to: 'return Number.isFinite(t);' }],
      expect: [/30분 뒤부터/],
    },
    {
      id: 'P2',
      name: '기다리는 것을 오래 기다린 순서로 놓지 않는다',
      edits: [{ file: VIEW, from: '  items.sort((x, y) => t(x) - t(y));\n', to: '' }],
      expect: [/기다리는 것 — 한 목록/],
    },
    {
      id: 'P3',
      name: '접은 인계만 있으면 "기다리는 것 없음"',
      edits: [{ file: VIEW, from: '    now.handoffsFolded === 0 &&\n', to: '' }],
      expect: [/^기다리는 것 없음/],
    },
    {
      id: 'P4',
      name: '질문 대기 표시를 묻는 쪽에 단다(답할 쪽이 아니라)',
      edits: [{ file: VIEW, from: '    for (const to of q.to) {', to: '    for (const to of [q.from ?? \'\']) {' }],
      expect: [/왼쪽 표시 셋/],
    },
    {
      id: 'P5',
      name: '잠금 줄에서 연장 수를 뺀다',
      edits: [{ file: VIEW, from: "${l.extended ? L.extended(l.extended) : ''}", to: '' }],
      expect: [/히스토리 한 줄/],
    },
    {
      id: 'P6',
      name: '지운 컨텍스트도 누르면 연다(없는 값을 부른다)',
      edits: [{ file: VIEW, from: "return l.what === 'deleted' ? null : { kind: 'context', key: l.key };", to: "return { kind: 'context', key: l.key };" }],
      expect: [/^누르면/],
    },
    {
      id: 'P7',
      name: '누가 거르기가 받는 쪽 메시지를 놓친다',
      edits: [{ file: VIEW, from: " || (l.kind === 'message' && l.to.includes(f.agent))", to: '' }],
      expect: [/크게 보기 거르기/],
    },
    {
      id: 'P8',
      name: '열린 줄기를 먼저 놓지 않는다',
      edits: [{ file: VIEW, from: 'return [...threads].sort((a, b) => Number(b.open) - Number(a.open));', to: 'return [...threads];' }],
      expect: [/줄기 줄/],
    },
    {
      id: 'P9',
      name: '머신 잠금을 60초마다(Machines 탭과 갈라짐)',
      edits: [{ file: 'hub-ui/src/pollPolicy.ts', from: 'export const MACHINES_POLL_MS = 15_000;', to: 'export const MACHINES_POLL_MS = 60_000;' }],
      expect: [/곧바로 다섯/, /Flow 탭\(메인 화면\)/],
    },
    {
      id: 'P10',
      name: '히스토리가 바뀜 이벤트를 안 듣는다(60초 안전망만)',
      edits: [{ file: DATA, from: 'live: { workspace: ws, tables: LIVE_DEPS.history }', to: 'live: null' }],
      expect: [/Flow 탭\(메인 화면\)/],
    },
    {
      id: 'P11',
      name: '기다림이 entries 를 안 듣는다(서버 선언보다 적다)',
      edits: [{ file: 'hub-ui/src/live/changes.ts', from: "  now: ['messages', 'message_targets', 'agents', 'entries', 'reports', 'report_status'],", to: "  now: ['messages', 'message_targets', 'agents', 'reports', 'report_status']," }],
      expect: [/^now: 클라이언트가/],
    },
    {
      id: 'P12',
      name: '날짜를 주소에 안 싣는다(앞 날로 넘겨도 오늘)',
      edits: [{ file: DATA, from: "const q = date ? `?date=${encodeURIComponent(date)}` : '';", to: "const q = '';" }],
      expect: [/^주소/, /곧바로 다섯/],
    },
    {
      id: 'P13',
      name: '다른 워크스페이스 ID 까지 앞을 뗀다',
      edits: [{ file: VIEW, from: 'return ws && id.startsWith(`${ws}-`) ? id.slice(ws.length + 1) : id;', to: 'return ws ? id.slice(id.indexOf(\'-\') + 1) : id;' }],
      expect: [/N분째 · 사이/],
    },
    {
      id: 'P14',
      name: '화면의 칸 이름이 서버와 갈라진다(handoffsFolded)',
      edits: [{ file: VIEW, from: '  handoffsFolded: number;\n  offline: { agents: number; messages: number; top: NowOffline[] };', to: '  foldedHandoffs: number;\n  offline: { agents: number; messages: number; top: NowOffline[] };' }],
      expect: [/^NowView 키가 같다/],
    },
  ],
} satisfies MutationBundle;
