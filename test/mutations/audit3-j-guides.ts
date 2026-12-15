// 3차 점검 묶음 J — 기능 가이드 · 기술(리포트 #2211 리포트-2 · 7 · 8 · 11-14): move_feature_guide = 한 immediate 트랜잭션(거절이 만든 폴더를 남기지 않는다) ·
// tech review_date = 달력에 있는 날만 · verify 는 읽은 뒤 바뀐 가이드에 도장을 안 찍는다 · 같은 미러의 clone · fetch 는 한 번만.
// 시험 = test/feature-guide.test.ts · test/feature-guide-repos.test.ts · test/tech.test.ts. 돌리기 = npm run mutate -- audit3-j-guides
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const STRUCTURE = 'src/tools/feature-guide/structure.ts';
const PATCH = 'src/tools/feature-guide/patch.ts';
const REPOS = 'src/feature-guides/repo-registry.ts';
const CURATE = 'src/tools/tech/curate.ts';

export default {
  about:
    '3차 점검 묶음 J 가이드 · 기술 — 거절된 이동이 폴더를 남기지 않는다 · 검토일 날짜 · 검증 경합 · 미러 동시 clone/fetch(리포트 #2211 리포트-2 · 7 · 8)',
  tests: ['test/feature-guide.test.ts', 'test/feature-guide-repos.test.ts', 'test/tech.test.ts'],
  mutations: [
    {
      id: 'R2',
      name: 'move 를 트랜잭션 없이(옛 판 — 사이클로 거절돼도 먼저 만든 폴더가 남는다)',
      edits: [
        { file: STRUCTURE, from: '        moved = db.transaction(' + NL, to: '        moved = ((f: () => typeof moved) => f())(' + NL },
        {
          file: STRUCTURE,
          from:
            '            return { id: node.id, oldPath, newPath: buildPathMap(after).get(node.id) ?? newSlug };' + NL +
            '          },' + NL +
            "          { behavior: 'immediate' }," + NL,
          to: '            return { id: node.id, oldPath, newPath: buildPathMap(after).get(node.id) ?? newSlug };' + NL + '          },' + NL,
        },
      ],
      tests: ['test/feature-guide.test.ts'],
      expect: [/사이클로 거절된 이동은 자동 생성한 폴더를 남기지 않는다/],
    },
    {
      id: 'R7',
      name: 'tech review_date 를 검사하지 않는다(옛 판 — "2026/10/30" 이 영영 "지남"이 안 됨)',
      edits: [
        {
          file: CURATE,
          from: "      if (review_date !== undefined && review_date !== '' && !isDay(review_date)) {",
          to: '      if (false) {',
        },
      ],
      tests: ['test/tech.test.ts'],
      expect: [/review_date 는 달력에 있는/],
    },
    {
      id: 'R8',
      name: 'verify 가 읽은 뒤 바뀐 가이드에도 도장을 찍는다(옛 판 — 조건 없는 UPDATE)',
      edits: [
        {
          file: PATCH,
          from: '        .set({ verified: 1, verifiedBy: from_agent_id, verifiedAt, updatedAt: now })' + NL + '        .where(unchangedSince(node))',
          to: '        .set({ verified: 1, verifiedBy: from_agent_id, verifiedAt, updatedAt: now })' + NL + '        .where(eq(featureGuides.id, node.id))',
        },
      ],
      tests: ['test/feature-guide.test.ts'],
      expect: [/검증하는 사이/],
    },
    {
      id: 'R8b',
      name: '같은 미러에 동시에 온 clone · fetch 가 각자 돈다(옛 판 — 잠금 없음)',
      edits: [{ file: REPOS, from: '  const running = mirrorRuns.get(key);' + NL + '  if (running) return running;' + NL, to: '' }],
      tests: ['test/feature-guide-repos.test.ts'],
      expect: [/첫 clone 둘이 동시에/],
    },
  ],
} satisfies MutationBundle;
