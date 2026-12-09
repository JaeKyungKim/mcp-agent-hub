// 관리 탭 3단계 화면 — 백업 정리(11-21 · 기획 3판 #2721 09 절 D5 · hub-ui/src/components/admin/adminView.ts · backupsData.ts) — 시험 hub-ui/test/admin-view.test.ts ⑦.
// 지키는 것: 지우기 본문 = 미리 보기의 지울 후보 꼬리 그대로(남길 것을 싣지 않는다 · 화면이 고르지 않는다) · 주소(미리 보기 GET · 지우기 POST) · 까닭 · 결과 글.
// 그려 보기(hub-ui/test/admin-page.test.tsx ⑨ · files-view.test.tsx 꼬리표)는 JSX 라 이 실행기 밖 — 11-21 손으로(지우기 단추 빼기 · 빨간 단추 하나 더 ·
//   세션 칸에 끊는 단추 · 거르개의 사라진 꼬리표 버리기 · 주소 감싸기 빼기).
// 돌리기 = npm run mutate -- admin-stage3-view
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/admin/adminView.ts';
const DATA = 'hub-ui/src/components/admin/backupsData.ts';

export default {
  about: '관리 탭 3단계 화면 — 지우기 본문 = 후보 그대로 · 주소 · 까닭 · 결과 글',
  tests: ['hub-ui/test/admin-view.test.ts'],
  mutations: [
    {
      id: 'B3V1',
      name: '⭐ 지우기 본문에 남길 것까지 싣는다',
      edits: [{ file: VIEW, from: '  return { labels: plan.targets.map((x) => x.label) };', to: '  return { labels: [...plan.targets, ...plan.kept].map((x) => x.label) };' }],
      expect: [/지우기 본문 = 미리 보기의 지울 후보/, /자료 — 미리 보기 = GET/],
    },
    {
      id: 'B3V2',
      name: '지우기를 미리 보기 주소로 보낸다',
      edits: [{ file: DATA, from: '  return (await post(backupsUrls().prune, pruneBody(plan))) as PruneResult;', to: '  return (await post(backupsUrls().preview, pruneBody(plan))) as PruneResult;' }],
      expect: [/자료 — 미리 보기 = GET/],
    },
    {
      id: 'B3V3',
      name: '남기는 까닭 글이 뒤바뀐다(마이그레이션 ↔ 최근)',
      edits: [{ file: VIEW, from: "  return why === 'recent' ? L.whyRecent : why === 'migration' ? L.whyMigration : L.whyCompanion;", to: "  return why === 'recent' ? L.whyMigration : why === 'migration' ? L.whyRecent : L.whyCompanion;" }],
      expect: [/까닭 · 결과 글/],
    },
    {
      id: 'B3V4',
      name: '결과 글이 "남길 것이 돼 건너뜀"과 "이미 없음"을 섞는다',
      edits: [{ file: VIEW, from: "  const kept = r.skipped.filter((x) => x.why === 'kept').length;", to: '  const kept = r.skipped.length;' }],
      expect: [/까닭 · 결과 글/],
    },
  ],
} satisfies MutationBundle;
