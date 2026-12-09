// 3차 코드 점검 묶음 I — 대시보드-3 워크스페이스 id 를 넣는 REST 주소는 늘 인코딩(리포트 #2211 · 11-14).
//   옛 열한 곳(ReportCardList 둘 · GuidesPage 넷 · GuideView 하나 · RepoManager 넷)이 `/api/workspaces/${workspaceId}/…` 에 날것을 넣었다.
//   시험 = hub-ui/test/live-policy.test.ts "주소 — 워크스페이스 id 를 넣는 자리는 모두 인코딩한다"(hub-ui/src 를 훑는 정적 게이트).
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-urls
import type { MutationBundle } from './types';

export default {
  about: '3차 점검 묶음 I 대시보드-3 — 대시보드 REST 주소의 워크스페이스 id 인코딩(정적 게이트)',
  tests: ['hub-ui/test/live-policy.test.ts'],
  mutations: [
    {
      id: 'U1',
      name: '가이드 본문 주소에 워크스페이스 id 를 날것으로',
      edits: [
        {
          file: 'hub-ui/src/components/guides/GuideView.tsx',
          from: '      .get<GuideDetail>(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guides/${encoded}`)',
          to: '      .get<GuideDetail>(`/api/workspaces/${workspaceId}/feature-guides/${encoded}`)',
        },
      ],
      expect: [/모두 인코딩한다/],
    },
    {
      id: 'U2',
      name: '리포트 ★ 주소에 워크스페이스 id 를 날것으로',
      edits: [
        {
          file: 'hub-ui/src/components/reports/ReportCardList.tsx',
          from: '      const url = `/api/workspaces/${encodeURIComponent(workspaceId)}/reports/favorites`;',
          to: '      const url = `/api/workspaces/${workspaceId}/reports/favorites`;',
        },
      ],
      expect: [/모두 인코딩한다/],
    },
    {
      id: 'U3',
      name: 'repo 관리 브랜치 목록 주소에 워크스페이스 id 를 날것으로',
      edits: [
        {
          file: 'hub-ui/src/components/guides/RepoManager.tsx',
          from: '      const { data } = await axios.get(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo/branches`, { params: { project: proj } });',
          to: '      const { data } = await axios.get(`/api/workspaces/${workspaceId}/feature-guide-repo/branches`, { params: { project: proj } });',
        },
      ],
      expect: [/모두 인코딩한다/],
    },
    {
      id: 'U4',
      name: '메인 화면 주소의 담은 이름(w)이 인코딩을 안 거친다 — 같은 파일의 이름 규칙을 게이트가 본다',
      edits: [{ file: 'hub-ui/src/components/main/mainData.ts', from: '  const w = encodeURIComponent(ws);', to: '  const w = ws;' }],
      expect: [/모두 인코딩한다/],
    },
  ],
} satisfies MutationBundle;
