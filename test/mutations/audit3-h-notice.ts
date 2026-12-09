// 3차 점검 묶음 H — 스크립트 토큰 "받아 간 주소 밖" 경고판 알림이 셸 길(감싸기 스크립트)이 먼저 써도 열린다
// (리포트 #2211 중-8 · 11-13 · 동작이 바뀐 따로 커밋의 짝). 시험 = test/auth-notices.test.ts(셸 먼저 · /mcp 먼저 대조군 · 배선) ·
// test/auth-shell-record.test.ts(셸 판정이 그 가족의 clientId 를 싣는다).
// 돌리기 = npm run mutate -- audit3-h-notice
import type { MutationBundle } from './types';

const SHELL = 'src/auth/shell-auth.ts';
const PRINCIPAL = 'src/auth/principal.ts';

export default {
  about:
    '3차 점검 묶음 H 중-8 — 셸 길도 그 가족의 clientId 를 넘겨 다른 주소 경고판 알림이 열린다(기억이 먼저 채워져도)',
  tests: ['test/auth-notices.test.ts', 'test/auth-shell-record.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: '옛 판 — 셸 길이 clientId 없이 부른다(기록만 · 기억을 채워 알림이 영영 안 열림)',
      edits: [
        {
          file: SHELL,
          from: 'noteScriptOtherIp({ tokenId: a.tokenId, issuedIp: a.issuedIp, clientId: a.clientId }, ip, reqUa(req), now);',
          to: 'noteScriptOtherIp({ tokenId: a.tokenId, issuedIp: a.issuedIp }, ip, reqUa(req), now);',
        },
      ],
      expect: [/중-8/],
    },
    {
      id: 'N2',
      name: '셸 판정이 clientId 를 안 싣는다',
      edits: [
        {
          file: PRINCIPAL,
          from: "{ kind: 'script', tokenId: v.row.id, familyId: v.family.id, clientId: v.family.clientId, issuedIp: v.row.issuedIp }",
          to: "{ kind: 'script', tokenId: v.row.id, familyId: v.family.id, issuedIp: v.row.issuedIp }",
        },
      ],
      expect: [/중-8/],
    },
    {
      id: 'N3',
      name: '셸 판정이 남의 것(가족 id)을 클라이언트로 싣는다 — 알림 대상이 틀림',
      edits: [
        {
          file: PRINCIPAL,
          from: 'clientId: v.family.clientId, issuedIp: v.row.issuedIp }',
          to: 'clientId: v.family.id, issuedIp: v.row.issuedIp }',
        },
      ],
      expect: [/중-8/],
    },
  ],
} satisfies MutationBundle;
