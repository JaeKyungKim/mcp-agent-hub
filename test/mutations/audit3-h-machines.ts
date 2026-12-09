// 3차 점검 묶음 H — 머신 잠금의 끝은 서버가 rules.ts 로 판정해 싣고(effectiveExpiresAt · timesOutAt) 화면은 그것만 본다
// (리포트 #2211 중-3 · 11-13 · 동작 · 화면이 바뀐 따로 커밋의 짝).
// 시험 = test/machines-judged-ends.test.ts(보여 준 시각 = 판정이 뒤집히는 순간 · 유예 · 신호 · REST = MCP) ·
//        hub-ui/test/machines-ends.test.ts(화면 규칙 + 배선 — JSX 없이).
// 손으로(JSX 라 이 실행기 밖 — audit3-b · g1 · g2-claims 와 같다 · 11-13 확인 5/5 · hub-ui/test/machines-view.test.tsx):
//   목록 카드 · 쥔 쪽 카드가 임대 끝으로(holderEnd 에 expiresAt) · 쥔 쪽 남은 시간 title 빠짐 · 줄 항목 노랑을 늘 끔 · 줄 경고 글 빠짐
//   → 그려 보기가 빨강.
// 돌리기 = npm run mutate -- audit3-h-machines
import type { MutationBundle } from './types';

const RULES = 'src/machines/rules.ts';
const STORE = 'src/machines/store.ts';
const VIEW = 'hub-ui/src/components/machines/machinesView.ts';
const PAGE = 'hub-ui/src/components/machines/MachinesPage.tsx';

export default {
  about:
    '3차 점검 묶음 H 중-3 — 목록 · 상세의 판정한 끝(heldEndsAt · queueTimesOutAt)이 실제 판정과 같고, 화면은 그 값만으로 남은 시간 · 기한 지남 · 줄 경고',
  tests: ['test/machines-judged-ends.test.ts', 'hub-ui/test/machines-ends.test.ts'],
  mutations: [
    {
      id: 'J1',
      name: 'heldEndsAt 가 기동 · 깨어남 유예를 모른다',
      edits: [
        {
          file: RULES,
          from: '  return Math.max(expiresAt, bootAt + BOOT_GRACE_MS);\n',
          to: '  return expiresAt;\n',
        },
      ],
      expect: [/허브가 다시 뜬 직후 — 임대 끝이 지났어도/],
    },
    {
      id: 'J2',
      name: 'queueTimesOutAt 가 기동 바닥을 모른다',
      edits: [
        {
          file: RULES,
          from: '  return Math.max(lastSeenAt, bootAt, signalAt ?? -Infinity) + QUEUE_LIVENESS_MS;\n',
          to: '  return Math.max(lastSeenAt, signalAt ?? -Infinity) + QUEUE_LIVENESS_MS;\n',
        },
      ],
      expect: [/줄의 바닥 = 기동/],
    },
    {
      id: 'J3',
      name: '요약의 쥔 잠금이 임대 끝을 그대로 싣는다(옛 화면이 다시 판정하던 값)',
      edits: [
        {
          file: STORE,
          from: '  const end = Number.isFinite(exp) ? iso(heldEndsAt(exp, boot)) : null;\n',
          to: '  const end = Number.isFinite(exp) ? iso(exp) : null;\n',
        },
      ],
      expect: [/허브가 다시 뜬 직후 — 임대 끝이 지났어도/, /두 입구에 같은 값/],
    },
    {
      id: 'J4',
      name: '요약이 판정과 다른 바닥(0 — 기동 · 깨어남 무시)',
      edits: [
        {
          file: STORE,
          from: '  const active = activeClaims(q, m.id);\n  const boot = bootAtMs();\n',
          to: '  const active = activeClaims(q, m.id);\n  const boot = 0;\n',
        },
      ],
      expect: [/허브가 다시 뜬 직후 — 임대 끝이 지났어도/],
    },
    {
      id: 'J5',
      name: '줄의 끝이 MCP 줄의 생존 신호를 모른다',
      edits: [
        {
          file: STORE,
          from: "    const sig = meta.get(c.id)?.via === 'mcp' ? signalAt(c.agentId) : undefined;\n",
          to: '    const sig = undefined;\n',
        },
      ],
      expect: [/MCP 줄 — 생존 신호/],
    },
    {
      id: 'J6',
      name: '감싸기 스크립트 줄(REST)도 신호로 늘린다(판정은 lastSeenAt 만)',
      edits: [
        {
          file: STORE,
          from: "meta.get(c.id)?.via === 'mcp' ? signalAt(c.agentId)",
          to: 'true ? signalAt(c.agentId)',
        },
      ],
      expect: [/감싸기 스크립트 줄\(REST\)/],
    },
    {
      id: 'J7',
      name: '상세의 줄 끝이 기동 바닥을 모른다',
      edits: [
        {
          file: STORE,
          from: 'iso(queueTimesOutAt(seen, boot, sig))',
          to: 'iso(queueTimesOutAt(seen, 0, sig))',
        },
      ],
      expect: [/줄의 바닥 = 기동/],
    },
    {
      id: 'J8',
      name: '화면 — 쥔 잠금의 남은 시간을 임대 끝으로(옛 판)',
      edits: [
        {
          file: VIEW,
          from: '  const r = remaining(h.effectiveExpiresAt, now);\n',
          to: '  const r = remaining(h.expiresAt, now);\n',
        },
      ],
      expect: [/쥔 잠금의 끝/],
    },
    {
      id: 'J9',
      name: '화면 — 맨 위 상태의 기한 지남을 임대 끝으로(옛 판)',
      edits: [
        {
          file: VIEW,
          from: '  if (d.holders.some((h) => holderEnd(h, now).overdue))\n',
          to: '  if (d.holders.some((h) => remaining(h.expiresAt, now).overdue))\n',
        },
      ],
      expect: [/맨 위 상태/],
    },
    {
      id: 'J10',
      name: '화면 — 줄 경고 창을 안 본다(늘 노랑)',
      edits: [{ file: VIEW, from: '  if (t - now <= QUEUE_WARN_MS)\n', to: '  if (true)\n' }],
      expect: [/줄의 생존/],
    },
    {
      id: 'J11',
      name: '화면 — 판정한 끝이 지난 줄을 따로 안 알린다',
      edits: [
        {
          file: VIEW,
          from: '  if (now > t) return { warn: true, text: L.queueGone, title };\n',
          to: '',
        },
      ],
      expect: [/줄의 생존/],
    },
    {
      id: 'J12',
      name: '화면 배선 — 쥔 쪽 카드가 임대 끝으로 다시 판정(옛 판)',
      edits: [
        {
          file: PAGE,
          from: '  const r = holderEnd(h, now);\n  const p = holderProgress(h, now);\n',
          to: '  const r = remaining(h.expiresAt, now);\n  const p = holderProgress(h, now);\n',
        },
      ],
      expect: [/배선/],
    },
    {
      id: 'J13',
      name: '화면 배선 — 줄 항목이 lastSeenAt 5분으로 다시 판정(옛 판)',
      edits: [
        {
          file: PAGE,
          from: '  const live = queueEnd(q, now);\n',
          to: "  const live = { warn: Date.now() - Date.parse(q.lastSeenAt) > 5 * 60_000, text: '', title: '' };\n",
        },
      ],
      expect: [/배선/],
    },
  ],
} satisfies MutationBundle;
