// 3차 점검 묶음 L — "안 받은 인계" 정의 하나(리포트 #2211 파일-3 · 결정 ③ · 11-16): 역할마다 가장 새 handoff 가 active ·
// /agents 배지(0 · 1) = Flow 지금 기다리는 것 · 확인 수는 acked 만 · get_latest 그대로.
// 시험 = test/handoff-unreceived.test.ts · test/flow-main-page.test.ts. 돌리기 = npm run mutate -- audit3-l-handoff
import type { MutationBundle } from './types';

const UN = 'src/entries/unreceived.ts';
const AG = 'src/api/routes/agents.ts';
const T = ['test/handoff-unreceived.test.ts'];

export default {
  about: '3차 점검 묶음 L 안 받은 인계 — 가장 새 handoff 가 active · /agents 배지 = Flow · acked 수(리포트 #2211 파일-3)',
  tests: [...T, 'test/flow-main-page.test.ts'],
  mutations: [
    {
      id: 'HU1',
      name: '가장 새 것이 받혀도 "안 받음"(상태를 안 본다)',
      edits: [{ file: UN, from: "export const isUnreceived = (h: Pick<NewestHandoff, 'status'>): boolean => h.status === 'active';", to: "export const isUnreceived = (h: Pick<NewestHandoff, 'status'>): boolean => h.status !== 'superseded';" }],
      tests: T,
      expect: [/\/agents 배지/],
    },
    {
      id: 'HU2',
      name: '가장 새 것 대신 가장 옛 것을 본다',
      edits: [{ file: UN, from: 'SELECT to_role AS role, MAX(id) AS id FROM entries', to: 'SELECT to_role AS role, MIN(id) AS id FROM entries' }],
      tests: T,
      expect: [/\/agents 배지|Flow 지금 기다리는 것/],
    },
    {
      id: 'HU3',
      name: '/agents 배지가 판정을 안 쓴다(늘 0)',
      edits: [{ file: AG, from: 'unreceivedByWs.set(ws, unreceivedRoles(ws));', to: 'unreceivedByWs.set(ws, new Set());' }],
      tests: T,
      expect: [/\/agents 배지/],
    },
    {
      id: 'HU4',
      name: '확인(handoffAcked) 수에 active 도 센다',
      edits: [{ file: AG, from: ".where(and(eq(entries.kind, 'handoff'), eq(entries.status, 'acked')))", to: ".where(eq(entries.kind, 'handoff'))" }],
      tests: T,
      expect: [/\/agents 배지/],
    },
  ],
} satisfies MutationBundle;
