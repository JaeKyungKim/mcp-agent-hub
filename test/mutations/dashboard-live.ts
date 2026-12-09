// 대시보드가 허브 재기동 · 부재 뒤 스스로 돌아오기(11-03 소유자 "초기 데이터 없을때 'REST API에 연결할 수 없습니다 (port 4001)'" · 격리 실측)
// 지키는 것: 변경 구독 감시(죽은 스트림 75초 · CLOSED 다음 눈금 · ping 이 오면 그대로) · 워크스페이스 목록(실패 문구 한 번 · 늦춰 가며 다시 ·
//   다시 닿으면 알림 · workspaces 표가 바뀌면 다시 · 401 은 다시 안 묻기)
// 돌리기 = npm run mutate -- dashboard-live
import type { MutationBundle } from './types';

export default {
  about: '대시보드 다시 붙기 — 변경 구독 감시 · 워크스페이스 목록 다시 묻기',
  tests: ['hub-ui/test/live-reconnect.test.ts', 'hub-ui/test/workspace-list.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: '감시가 조용한 스트림을 안 본다(프록시가 쥔 죽은 스트림 그대로)',
      edits: [{ file: 'hub-ui/src/live/changes.ts', from: '    if (c.es.readyState !== 2 && now - c.seen < STALE_MS) return;', to: '    if (c.es.readyState !== 2) return;' }],
      expect: [/죽은 스트림/],
    },
    {
      id: 'L2',
      name: '감시가 CLOSED(502 뒤)를 안 연다',
      edits: [{ file: 'hub-ui/src/live/changes.ts', from: '    if (c.es.readyState !== 2 && now - c.seen < STALE_MS) return;', to: '    if (now - c.seen < STALE_MS) return;' }],
      expect: [/CLOSED/],
    },
    {
      id: 'L3',
      name: 'ping 을 산 표시로 안 센다(멀쩡한 스트림을 75초마다 끊는다)',
      edits: [{ file: 'hub-ui/src/live/changes.ts', from: "  es.addEventListener('ping', () => {\n    conn.seen = Date.now();\n  });", to: "  es.addEventListener('ping', () => {\n  });" }],
      expect: [/ping 이 오면 산다/],
    },
    {
      id: 'L4',
      name: '워크스페이스 목록이 실패 뒤 다시 안 묻는다(옛 동작)',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '        retry = setTimeout(load, retryDelay(fails));\n', to: '' }],
      expect: [/늦춰 가며 다시/],
    },
    {
      id: 'L5',
      name: '실패할 때마다 문구를 다시 띄운다',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '        if (fails === 1) o.onDown();', to: '        o.onDown();' }],
      expect: [/문구는 한 번/],
    },
    {
      id: 'L6',
      name: '다시 닿아도 알리지 않는다(문구가 남는다)',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '        if (fails > 0) o.onBack();\n', to: '' }],
      expect: [/닿으면 걷고 목록/],
    },
    {
      id: 'L7',
      name: 'workspaces 표가 바뀌어도 다시 안 읽는다(빈 허브의 첫 에이전트를 못 본다)',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '  const unsubscribe = subscribeChanges(o.label, LIVE_DEPS.workspaces, load);', to: '  const unsubscribe = () => {};' }],
      expect: [/첫 에이전트/],
    },
    {
      id: 'L8',
      name: '401 도 허브 부재로 보고 다시 묻는다',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '        if (e instanceof AxiosError && e.response?.status === 401) return;\n', to: '' }],
      expect: [/401/],
    },
  ],
} satisfies MutationBundle;
