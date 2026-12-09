// 3차 코드 점검 묶음 I — 대시보드-6 "허브에 닿지 못했습니다"가 남는다(리포트 #2211 · 11-14 · 개연 → 재현 확인).
//   못 닿는 동안 워크스페이스를 바꾸면 App 이 목록을 새로 시작하고(연속 실패 수 = 0) 허브가 돌아온 첫 성공에 onBack 이 없다 →
//   onBack 에서만 걷던 문구가 남았다 → onList 에서도 걷는다(App.tsx clearHubDown).
//   시험 = hub-ui/test/workspace-list.test.ts "재현" · "App 배선 — 목록이 닿으면".
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-hubdown
import type { MutationBundle } from './types';

const APP = 'hub-ui/src/App.tsx';

export default {
  about: '3차 점검 묶음 I 대시보드-6 — 목록이 닿으면(onList) 허브 부재 문구를 걷는다(다시 시작한 목록의 첫 성공엔 onBack 이 없다)',
  tests: ['hub-ui/test/workspace-list.test.ts'],
  mutations: [
    {
      id: 'H1',
      name: 'onList 가 허브 부재 문구를 안 걷는다(옛 배선 — onBack 에서만)',
      edits: [{ file: APP, from: '          setError(clearHubDown);\n          const cur = useHubStore.getState().selectedWorkspace;', to: '          const cur = useHubStore.getState().selectedWorkspace;' }],
      expect: [/App 배선 — 목록이 닿으면/],
    },
    {
      id: 'H2',
      name: '걷기가 다른 문구(Flow 실패)까지 지운다',
      edits: [{ file: APP, from: 'const clearHubDown = (e: string | null) => (e === HUB_DOWN() ? null : e);', to: 'const clearHubDown = (_e: string | null) => null;' }],
      expect: [/App 배선 — 목록이 닿으면/],
    },
    {
      id: 'H3',
      name: '목록이 성공마다 onBack(다시 닿음)을 부른다 — 로그인 상태를 60초마다 다시 읽는다 · 재현 시험의 전제(onBack 은 연속 실패 뒤에만)가 깨진다',
      edits: [{ file: 'hub-ui/src/live/workspaceList.ts', from: '        if (fails > 0) o.onBack();\n', to: '        o.onBack();\n' }],
      expect: [/재현 — 못 닿는 동안 목록을 다시 시작하면/],
    },
  ],
} satisfies MutationBundle;
