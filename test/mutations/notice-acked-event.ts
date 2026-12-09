// 작은 고침 ①(11-14) — 사람이 [확인]한 경고판 알림을 쓸기가 같은 사건 동안 다시 열지 않는다(src/auth/notice-sweep.ts 머리 "확인한 알림" ·
// 옛 판 = 확인 다음 쓸기(1분)에 같은 알림이 새 줄로 · 라이브 11-11 login_ended 26초 뒤 · 11-10 new_device 21초 뒤).
// 지키는 것: 확인을 본다 · 찾는 열쇠(종류 · 대상 갈래 · 대상 · 확인한 것만) · 사건 창(login_ended = 그 끝 뒤 · ending_soon = 그 끝의 경고 창 —
//   클라이언트 1시간 · 기기 토큰 7일 · new_device = 가장 늦은 기다리는 요청 뒤의 확인 · 짝짓기도 센다) · 끝이 바뀌면 새 사건.
// 시험 = test/auth-notices.test.ts 의 "⭐ 확인 —" 으로 시작하는 시험들.
// 돌리기 = npm run mutate -- notice-acked-event
import type { MutationBundle } from './types';

const SW = 'src/auth/notice-sweep.ts';
const KEY = /종류 · 대상마다/;

export default {
  about:
    '작은 고침 ① — 확인한 경고판 알림은 같은 사건(끝 시각 · 기다리는 요청) 동안 쓸기가 다시 열지 않는다 · 끝이 바뀌거나 새 요청이면 연다',
  tests: ['test/auth-notices.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: '옛 판 — 쓸기가 확인을 안 본다(열린 것만 보고 새 줄)',
      edits: [
        {
          file: SW,
          from: '  if (ev && ackedSameEvent(kind, target, ev, c.now.getTime())) return;\n',
          to: '',
        },
      ],
      expect: [/⭐ 확인 — login_ended/, /⭐ 확인 뒤 할 일이 없는 쓸기/],
    },
    {
      id: 'K2',
      name: '확인 찾기가 대상(ref)을 안 가린다 — 다른 대상의 확인이 덮는다',
      edits: [
        {
          file: SW,
          from: "    eq(hubNotices.targetRef, target.kind === 'all' ? '' : target.ref),\n",
          to: '',
        },
      ],
      expect: [KEY],
    },
    {
      id: 'K3',
      name: '확인 찾기가 종류를 안 가린다 — 다른 종류의 확인이 덮는다',
      edits: [{ file: SW, from: '    eq(hubNotices.kind, kind),\n', to: '' }],
      expect: [KEY],
    },
    {
      id: 'K4',
      name: '확인 찾기가 대상 갈래를 안 가린다 — 기기 토큰의 확인이 같은 ref 의 클라이언트를 덮는다',
      edits: [{ file: SW, from: '    eq(hubNotices.targetKind, target.kind),\n', to: '' }],
      expect: [KEY],
    },
    {
      id: 'K5',
      name: '풀린 알림도 확인으로 친다',
      edits: [{ file: SW, from: '    isNotNull(hubNotices.ackedAt),\n', to: '' }],
      expect: [KEY],
    },
    {
      id: 'K6',
      name: 'login_ended 사건이 끝 시각을 안 본다(한 번 확인하면 그 클라이언트의 로그인 끝을 다시 안 연다)',
      edits: [
        {
          file: SW,
          from: "ensure(c, 'login_ended', target, { createdFrom: end },",
          to: "ensure(c, 'login_ended', target, { createdFrom: 0 },",
        },
      ],
      expect: [/⭐ 확인 — login_ended/],
    },
    {
      id: 'K7',
      name: 'ending_soon(클라이언트) 사건 창이 끝 시각부터 — 경고 창 안의 확인을 못 본다',
      edits: [
        { file: SW, from: '{ createdFrom: end - FAMILY_WARN_MS }', to: '{ createdFrom: end }' },
      ],
      expect: [/⭐ 확인 — ending_soon/],
    },
    {
      id: 'K8',
      name: 'ending_soon(클라이언트) 사건이 끝 시각을 안 본다 — [연장]한 새 끝도 덮는다',
      edits: [
        { file: SW, from: '{ createdFrom: end - FAMILY_WARN_MS }', to: '{ createdFrom: 0 }' },
      ],
      expect: [/⭐ 확인 — ending_soon/],
    },
    {
      id: 'K9',
      name: '기기 토큰 ending_soon 창 = 1시간(7일 창 안의 확인을 못 본다)',
      edits: [
        {
          file: SW,
          from: '{ createdFrom: exp - DEVICE_TOKEN_WARN_MS }',
          to: '{ createdFrom: exp - FAMILY_WARN_MS }',
        },
      ],
      expect: [/⭐ 확인 — 기기 토큰/],
    },
    {
      id: 'K10',
      name: '기기 토큰 ending_soon 사건이 기한을 안 본다 — 연장한 새 기한도 덮는다',
      edits: [
        { file: SW, from: '{ createdFrom: exp - DEVICE_TOKEN_WARN_MS }', to: '{ createdFrom: 0 }' },
      ],
      expect: [/⭐ 확인 — 기기 토큰/],
    },
    {
      id: 'K11',
      name: '기기 토큰 login_ended 는 확인을 안 본다',
      edits: [
        {
          file: SW,
          from: "ensure(c, 'login_ended', target, { createdFrom: exp },",
          to: "ensure(c, 'login_ended', target, null,",
        },
      ],
      expect: [/⭐ 확인 — 기기 토큰/],
    },
    {
      id: 'K12',
      name: 'new_device 사건 = 가장 이른 요청(확인 뒤 새 요청을 못 본다)',
      edits: [
        {
          file: SW,
          from: '{ ackedFrom: Math.max(...times) }',
          to: '{ ackedFrom: Math.min(...times) }',
        },
      ],
      expect: [/⭐ 확인 — new_device/],
    },
    {
      id: 'K13',
      name: 'new_device 사건이 짝짓기 요청을 안 센다',
      edits: [
        {
          file: SW,
          from: '{ ackedFrom: Math.max(...times) }',
          to: '{ ackedFrom: Math.max(...waitingBrowserTimes(now), 0) }',
        },
      ],
      expect: [/⭐ 확인 — new_device/],
    },
    {
      id: 'K14',
      name: 'new_device 를 확인 시각이 아니라 알림이 생긴 시각으로 가른다(알림 뒤 · 확인 전에 들어온 요청을 새 사건으로)',
      edits: [
        {
          file: SW,
          from: '{ ackedFrom: Math.max(...times) }',
          to: '{ createdFrom: Math.max(...times) }',
        },
      ],
      expect: [/⭐ 확인 — new_device/],
    },
    {
      id: 'K15',
      name: 'new_device 확인 읽기 창이 0(지금 뒤에 생긴 것만)',
      edits: [{ file: SW, from: ': now - LOGIN_ENDED_LOOKBACK_MS;', to: ': now;' }],
      expect: [/⭐ 확인 — new_device/],
    },
  ],
} satisfies MutationBundle;
