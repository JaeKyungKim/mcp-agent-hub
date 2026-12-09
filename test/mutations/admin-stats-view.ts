// 관리 탭 2단계 화면 — 이용 통계 · 오류 · 경고(11-21 · 기획 #2411 04 · 05 · hub-ui/src/components/admin/adminView.ts · adminData.ts · AdminPage.tsx) —
//   시험 hub-ui/test/admin-view.test.ts ⑥. 지키는 것: 오늘 칸(오류 = error + critical) · 막대 척도(줄마다 · 작은 수도 보이게) · 흐름 줄 · 위 열 글 ·
//   기간 주소 · 감시 표 이벤트(그 표만 · agents 안 들음) · 판정 알약 = 서버 tone · 기간을 바꾸면 멈춤.
// 그려 보기(hub-ui/test/admin-page.test.tsx)는 JSX 라 이 실행기 밖 — 11-21 손으로(칸 차례 바꾸기 · 막대 척도 섞기 · 오늘 칸 빼기 · 판정 덮기 · 영어 글 빼기).
// 돌리기 = npm run mutate -- admin-stats-view
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/admin/adminView.ts';
const DATA = 'hub-ui/src/components/admin/adminData.ts';
const PAGE = 'hub-ui/src/components/admin/AdminPage.tsx';
const LIVE = 'hub-ui/src/live/changes.ts';

export default {
  about: '관리 탭 2단계 화면 — 오늘 칸 · 막대 척도 · 흐름 · 위 열 · 주소 · 구독 · 판정 그대로 · 멈춤',
  tests: ['hub-ui/test/admin-view.test.ts'],
  mutations: [
    {
      id: 'SV1',
      name: '오늘 오류 칸이 치명(critical)을 뺀다',
      edits: [{ file: VIEW, from: "value: i ? i.today.error + i.today.critical : null }", to: 'value: i ? i.today.error : null }' }],
      expect: [/오늘 칸 넷/],
    },
    {
      id: 'SV2',
      name: '작은 수의 막대가 0 으로 사라진다',
      edits: [{ file: VIEW, from: '(v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 0)', to: '(v > 0 ? Math.round((v / max) * 100) : 0)' }],
      expect: [/막대 높이/],
    },
    {
      id: 'SV3',
      name: '흐름 줄이 한 척도를 섞는다(REST 가 MCP 를 누른다)',
      edits: [{ file: VIEW, from: '    const pct = barHeights(vals);', to: '    const pct = barHeights([...vals, ...(u?.series ?? []).map((d) => d.rest)]).slice(0, vals.length);' }],
      expect: [/흐름 줄 넷/],
    },
    {
      id: 'SV4',
      name: '흐름의 오류 줄이 치명을 뺀다',
      edits: [{ file: VIEW, from: "(d) => (im.get(d)?.error ?? 0) + (im.get(d)?.critical ?? 0)", to: '(d) => im.get(d)?.error ?? 0' }],
      expect: [/흐름 줄 넷/],
    },
    {
      id: 'SV5',
      name: '기간을 주소에 안 싣는다(서버 기본 7일만)',
      edits: [{ file: VIEW, from: 'usage: `/api/admin/usage?days=${days}`', to: 'usage: `/api/admin/usage`' }],
      expect: [/주소 · 기간/, /배선 — 곧바로 둘/],
    },
    {
      id: 'SV6',
      name: '이용 칸이 agents 도 듣는다(MCP 호출마다 다시 읽는다)',
      edits: [{ file: LIVE, from: "  'admin/usage': ['usage_daily'],", to: "  'admin/usage': ['usage_daily', 'agents']," }],
      expect: [/배선 — 곧바로 둘/],
    },
    {
      id: 'SV7',
      name: '이용 칸이 변경 이벤트를 안 듣는다(60초 안전망만)',
      edits: [{ file: DATA, from: "      live: { workspace: null, tables: LIVE_DEPS['admin/usage'] },", to: '      live: null,' }],
      expect: [/배선 — 곧바로 둘/],
    },
    {
      id: 'SV8',
      name: '기본 기간이 30일',
      edits: [{ file: VIEW, from: 'export const STATS_PERIODS = [7, 30] as const;', to: 'export const STATS_PERIODS = [30, 7] as const;' }],
      expect: [/주소 · 기간/],
    },
    {
      id: 'SV9',
      name: '위 밖 수가 0 이어도 "외 0"',
      edits: [{ file: VIEW, from: '  return n > 0 ? t().admin.stats.moreN(n) : null;', to: '  return t().admin.stats.moreN(n);' }],
      expect: [/위 열 글/],
    },
    {
      id: 'SV10',
      name: '허브 PC(루프백) 표시가 빠진다',
      edits: [{ file: VIEW, from: '  return c.loopback ? `${c.tail} · ${t().admin.stats.loopback}` : c.tail;', to: '  return c.tail;' }],
      expect: [/위 열 글/],
    },
    {
      id: 'SV11',
      name: '칸 머리 알약을 화면이 다시 판정한다',
      edits: [{ file: PAGE, from: '<ToneBadge tone={p.data.issues.today.tone} />', to: "<ToneBadge tone={p.data.issues.today.error > 0 ? 'bad' : 'ok'} />" }],
      expect: [/판정 문턱이 없다/],
    },
    {
      id: 'SV12',
      name: '기간을 바꾸거나 떠나도 옛 구독이 남는다',
      edits: [{ file: PAGE, from: '    const h = startAdminStats(days, handlers);\n    stats.current = h;\n    return () => {\n      h.stop();\n', to: '    const h = startAdminStats(days, handlers);\n    stats.current = h;\n    return () => {\n' }],
      expect: [/App 배선 — 기간을 바꾸거나/],
    },
  ],
} satisfies MutationBundle;
