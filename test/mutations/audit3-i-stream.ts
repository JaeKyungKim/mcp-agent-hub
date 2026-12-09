// 3차 코드 점검 묶음 I — 대시보드-8 변경 구독의 EventSource 를 페이지에 하나로(리포트 #2211 · 11-14).
//   옛 규칙 "라벨당 하나"는 워크스페이스 화면 · 전체(*) 화면 · 인증(auth) 구독이 같은 이벤트를 받는 연결을 따로 열었다(11월 auth 라벨 연결 52).
//   지금: 구독자 전부가 하나를 나눈다 · 라벨(서버 로그용) = 가장 나중에 들어온 워크스페이스(connLabel) · 바뀌면 같은 차례를 묶어 한 번 새로 열고 전부 깨운다 ·
//   인증 구독은 라벨 없이(null) auth 표를 듣는다.
//   시험 = hub-ui/test/live-reconnect.test.ts(가짜 EventSource · 가짜 시계) · hub-ui/test/auth-view.test.ts(인증 구독 배선).
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-stream
import type { MutationBundle } from './types';

const LIVE = 'hub-ui/src/live/changes.ts';

export default {
  about: '3차 점검 묶음 I 대시보드-8 — 변경 구독 연결 하나(라벨 = 가장 나중 워크스페이스 · 로그용) · 인증 구독은 라벨 없이',
  tests: ['hub-ui/test/live-reconnect.test.ts'],
  mutations: [
    {
      id: 'C1',
      name: '구독마다 연결을 새로 연다(옛 "라벨당 하나"보다 더 — 연결이 여럿)',
      edits: [{ file: LIVE, from: '  if (shared) {\n    shared.subs.add(sub);', to: '  if (shared && false) {\n    shared.subs.add(sub);' }],
      expect: [/연결 하나/],
    },
    {
      id: 'C2',
      name: '라벨을 안 바꾼다(처음 연 화면의 라벨이 끝까지 — 서버 로그가 보는 워크스페이스를 잃는다)',
      edits: [{ file: LIVE, from: '    if (c && labelOf(c) !== c.label) reattach(c);', to: '    if (c && false) reattach(c);' }],
      expect: [/라벨 = 가장 나중에 들어온 워크스페이스/],
    },
    {
      id: 'C3',
      name: '라벨이 가장 먼저 들어온 워크스페이스',
      edits: [{ file: LIVE, from: '  for (let i = workspaces.length - 1; i >= 0; i--) {', to: '  for (let i = 0; i < workspaces.length; i++) {' }],
      expect: [/connLabel/],
    },
    {
      id: 'C4',
      name: '라벨 바꾸기를 같은 차례로 묶지 않는다(워크스페이스를 바꿀 때 연결을 두 번 연다)',
      edits: [
        {
          file: LIVE,
          from: '  queueMicrotask(() => {\n    relabelQueued = false;\n    const c = shared;\n    if (c && labelOf(c) !== c.label) reattach(c);\n  });',
          to: '  (() => {\n    relabelQueued = false;\n    const c = shared;\n    if (c && labelOf(c) !== c.label) reattach(c);\n  })();',
        },
      ],
      expect: [/라벨 = 가장 나중에 들어온 워크스페이스/],
    },
    {
      id: 'C5',
      name: '남은 구독자가 있는데 풀면 닫는다',
      edits: [{ file: LIVE, from: '    if (c.subs.size > 0) {\n      relabelSoon();\n      return;\n    }\n', to: '' }],
      expect: [/연결 하나/],
    },
    {
      id: 'C6',
      name: '인증 구독이 다시 auth 라벨로(그 라벨이 가장 나중이면 로그 라벨이 auth · 접속 기기 탭을 열 때마다 새로 연다)',
      edits: [{ file: 'hub-ui/src/auth/useAuthWaiting.ts', from: '    const unsubscribe = subscribeChanges(null, [AUTH_CHANGE_LABEL], () => void load())', to: '    const unsubscribe = subscribeChanges(AUTH_CHANGE_LABEL, [AUTH_CHANGE_LABEL], () => void load())' }],
      tests: ['hub-ui/test/auth-view.test.ts'],
      expect: [/useAuthWaiting/],
    },
    {
      id: 'C7',
      name: '접속 기기 탭의 인증 구독이 다시 auth 라벨로',
      edits: [{ file: 'hub-ui/src/components/devices/useAuthOverview.ts', from: '    const unsubscribe = subscribeChanges(null, [AUTH_CHANGE_LABEL], () => void load());', to: '    const unsubscribe = subscribeChanges(AUTH_CHANGE_LABEL, [AUTH_CHANGE_LABEL], () => void load());' }],
      tests: ['hub-ui/test/auth-view.test.ts'],
      expect: [/useAuthOverview/],
    },
  ],
} satisfies MutationBundle;
