// 3차 코드 점검 묶음 G2 — 잠금 상태 · 끝 사유 이름표를 한 표로(리포트 #2211 §06 · 하 4.2 · 11-13) · 화면 글이 바뀐 커밋의 판별력.
//   메인 화면 히스토리의 옛 표(CLAIM_END)는 yielded 를 "넘김"(Machines 탭은 "양보") · released 를 "풂"이라 불렀고 queue_timeout 이
//   없어 원문 "yielded" 가 보였다 → hub-ui/src/components/machines/machinesView.ts 의 claimBadge 한 표(끝 사유 표 + 지금 상태)에서
//   Machines 탭(끝난 잠금 배지 · 사건 이름 · 사건 점)과 메인 화면이 같이 가져간다. 시험 = hub-ui/test/main-view.test.ts(서버 값 대조 포함).
//   손으로(JSX 라 이 실행기 밖): Machines 탭은 claimBadge 를 부를 뿐이다 — 그려 보기 hub-ui/test/machines-view.test.tsx(11-13 확인).
//   이 커밋을 빼면 이 묶음 파일도 뺀다(audit3-g2 핵심 묶음은 이 화면 글에 기대지 않는다).
// 돌리기 = npm run mutate -- audit3-g2-claims
import type { MutationBundle } from './types';

const MV = 'hub-ui/src/components/machines/machinesView.ts';

export default {
  about: '3차 점검 묶음 G2 — 잠금 상태 · 끝 사유 이름표 한 표(Machines 탭 · 메인 화면 히스토리)',
  tests: ['hub-ui/test/main-view.test.ts'],
  mutations: [
    {
      id: 'C1',
      name: '메인 화면이 잠금 끝 이름 표를 다시 따로(옛 CLAIM_END — 넘김 · 풂 · queue_timeout 없음)',
      edits: [
        {
          file: 'hub-ui/src/components/main/mainView.ts',
          from: '      const end = claimBadge(l.status, l.endReason).text;',
          to: "      const end = ({ released: '풂', yielded: '넘김', held: '쥐는 중' } as Record<string, string>)[l.endReason ?? l.status] ?? l.status;",
        },
      ],
      expect: [/잠금 한 줄의 상태/],
    },
    {
      id: 'C2',
      name: 'yielded 를 "넘김"으로(Machines 탭과 메인 화면이 다른 말)',
      edits: [
        {
          // 이름은 사전(다국어 1단계 · 키 = 서버 값) — 무게는 machinesView.ts 표
          file: 'hub-ui/src/i18n/ko/machines.ts',
          from: "      yielded: '양보',",
          to: "      yielded: '넘김',",
        },
      ],
      expect: [/잠금 한 줄의 상태/],
    },
    {
      id: 'C3',
      name: '끝 사유 표에서 queue_timeout 을 뺌(줄 시간 초과가 "양보"로 묻힌다 · 사건 이름 · 점도 빠진다)',
      edits: [
        { file: MV, from: "  queue_timeout: { text: n.queue_timeout, tone: 'warn' },\n", to: '' },
      ],
      expect: [/잠금 한 줄의 상태/, /잠금 상태 · 끝 사유 이름표는 한 표/],
    },
    {
      id: 'C4',
      name: '모르는 상태를 "풀림"으로 덮음(옛 Machines 탭)',
      edits: [
        {
          file: MV,
          from: "?? { text: status, tone: 'plain' }",
          to: "?? { text: '풀림', tone: 'plain' }",
        },
      ],
      expect: [/잠금 상태 · 끝 사유 이름표는 한 표/],
    },
    {
      id: 'C5',
      name: '표 읽기가 Object 의 이름(toString · constructor)을 값으로 읽음',
      edits: [
        {
          file: MV,
          from: 'return k != null && Object.hasOwn(m, k) ? m[k] : undefined;',
          to: 'return k != null ? m[k] : undefined;',
        },
      ],
      expect: [/잠금 상태 · 끝 사유 이름표는 한 표/],
    },
    {
      id: 'C6',
      name: '사건 점 색을 따로 짬 — 줄 시간 초과가 회색(이름표 무게와 갈라짐)',
      edits: [
        {
          file: MV,
          from: "  if ((own(CLAIM_ENDS, kind)?.tone ?? 'plain') !== 'plain') return 'bg-red-400';",
          to: "  if (kind === 'expired' || kind === 'forced') return 'bg-red-400';",
        },
      ],
      expect: [/잠금 상태 · 끝 사유 이름표는 한 표/],
    },
    {
      id: 'C7',
      name: '사건 이름 표가 끝 사건을 따로 적음(양보 · 줄 시간 초과가 빠짐)',
      edits: [
        {
          file: MV,
          from: '  ...Object.fromEntries(Object.entries(CLAIM_ENDS).map(([k, v]) => [k, v.text])),\n',
          to: "  released: '풀림',\n  expired: '만료',\n  forced: '강제 해제',\n",
        },
      ],
      expect: [/잠금 상태 · 끝 사유 이름표는 한 표/],
    },
  ],
} satisfies MutationBundle;
