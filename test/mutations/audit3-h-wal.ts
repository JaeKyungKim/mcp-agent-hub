// 3차 점검 묶음 H — 5분 WAL 체크포인트가 다른 프로세스의 읽기 동안 이벤트 루프를 막지 않는다(그 호출만 busy_timeout 0) ·
// 읽기가 끝난 다음 회차에 접는다(리포트 #2211 중-12 · 11-13 · 동작이 바뀐 따로 커밋의 짝).
// 시험 = test/wal-checkpoint-busy.test.ts(격리 두 프로세스 · 시간 상한) · test/wal-checkpoint.test.ts(사본의 최신성 · WAL 0B).
// 돌리기 = npm run mutate -- audit3-h-wal(W1 은 옛 판처럼 약 5초 기다린 뒤 잡힌다)
import type { MutationBundle } from './types';

const CK = 'src/db/checkpoint.ts';

export default {
  about:
    '3차 점검 묶음 H 중-12 — 체크포인트 한 회가 읽는 프로세스를 기다리지 않고 · busy_timeout 은 그대로 · 다음 회차에 WAL 0B',
  tests: ['test/wal-checkpoint-busy.test.ts', 'test/wal-checkpoint.test.ts'],
  mutations: [
    {
      id: 'W1',
      name: '옛 판 — busy_timeout(5초)만큼 기다린다',
      edits: [{ file: CK, from: "    handle.pragma('busy_timeout = 0');\n", to: '' }],
      expect: [/① 읽는 쪽이 WAL 을 쥔 동안/],
    },
    {
      id: 'W2',
      name: 'busy_timeout 을 되돌리지 않는다(다른 쓰기가 기다리지 않게 됨)',
      edits: [{ file: CK, from: '        handle.pragma(`busy_timeout = ${saved}`);\n', to: '' }],
      expect: [/① 읽는 쪽이 WAL 을 쥔 동안/],
    },
    {
      id: 'W3',
      name: 'PASSIVE 만 — WAL 을 0 으로 접지 않는다(파일이 끝없이 남음)',
      edits: [
        {
          file: CK,
          from: "handle.pragma('wal_checkpoint(TRUNCATE)')",
          to: "handle.pragma('wal_checkpoint(PASSIVE)')",
        },
      ],
      expect: [/② 읽기가 끝난 다음 회차/],
    },
  ],
} satisfies MutationBundle;
