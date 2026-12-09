// 3차 점검 묶음 L — 끝난 로그인 기록 정리(리포트 #2211 인증-4 = F2-5 · 결정 ⑧ · 11-16): 끝난 지 30일 지난 OAuth 토큰(자기 끝 · 가족 끝) ·
// 대시보드 세션(끝 · 회수)만 · 하루 한 번(기동 배선).
// 시험 = test/auth-retention.test.ts. 돌리기 = npm run mutate -- audit3-l-retention
import type { MutationBundle } from './types';

const R = 'src/auth/retention.ts';
const IDX = 'src/index.ts';
const T = ['test/auth-retention.test.ts'];

export default {
  about: '3차 점검 묶음 L 끝난 로그인 기록 정리 — 30일 · 가족 끝 · 회수 · 기동 배선(리포트 #2211 인증-4)',
  tests: T,
  mutations: [
    { id: 'AR1', name: '보관 기간이 29일', edits: [{ file: R, from: 'export const AUTH_RETENTION_DAYS = 30;', to: 'export const AUTH_RETENTION_DAYS = 29;' }], expect: [/보관 기간 = 30일|끝난 지 30일 지난 것만/] },
    { id: 'AR2', name: '끝난 가족의 토큰을 안 지운다(토큰 끝까지 남김)', edits: [{ file: R, from: '\n               OR family_id IN (SELECT id FROM oauth_families WHERE ended_at IS NOT NULL AND ended_at < @cut)', to: '' }], expect: [/끝난 지 30일 지난 것만/] },
    { id: 'AR3', name: '회수한 세션을 끝 시각까지 남김', edits: [{ file: R, from: '\n                 OR (revoked_at IS NOT NULL AND revoked_at < @cut)', to: '' }], expect: [/끝난 지 30일 지난 것만/] },
    { id: 'AR4', name: '기동이 정리를 안 건다(지우는 코드가 있어도 안 돈다)', edits: [{ file: IDX, from: '\n  startAuthRetention();\n', to: '\n' }], expect: [/기동 배선/] },
  ],
} satisfies MutationBundle;
