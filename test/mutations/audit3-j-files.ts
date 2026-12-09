// 3차 점검 묶음 J — 파일 보관소(리포트 #2211 파일-1 · 2 · 5 · 6 · 11-14): 판을 적는 순간 용량을 다시 잰다 · 판을 적다 던지면 바이트를 버린다 ·
// 스위퍼는 최종 자리 바이트도 · 이름 정제(C1 · 방향 제어 · 예약 이름) · 디스크 쓰기 오류 = storage_write_failed · 지운 바탕 판 = base_version_deleted.
// 시험 = test/files.test.ts "묶음 J". 돌리기 = npm run mutate -- audit3-j-files
// 줄바꿈 · 역슬래시는 String.fromCharCode 로 만든다(편집 도구가 \u · \n 을 바꿔 넣는 일이 있었다 — 11-14).
import type { MutationBundle } from './types';

const STORE = 'src/files/store.ts';
const ROUTE = 'src/api/routes/files.ts';
const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);
const u = (hex: string) => BS + 'u' + hex;

export default {
  about:
    '3차 점검 묶음 J 파일 — 동시 업로드가 상한을 함께 넘지 않는다 · 판 적기 실패 · 디스크 쓰기 오류 · 지운 바탕 판 · 이름 정제(리포트 #2211 파일-1 · 2 · 5 · 6)',
  tests: ['test/files.test.ts'],
  mutations: [
    {
      id: 'F1',
      name: '판을 적는 순간 워크스페이스 용량을 다시 재지 않는다(옛 판 — 동시 업로드 둘이 상한을 함께 넘는다)',
      edits: [
        {
          file: STORE,
          from: "      if (size > wsLeft) return { ok: false, reason: 'full', refusal: storageFullRefusal('workspace', wsLeft) };" + NL,
          to: '',
        },
      ],
      expect: [/파일-1 동시에 올리면/],
    },
    {
      id: 'F1b',
      name: '판을 적는 순간 허브 전체 용량을 다시 재지 않는다',
      edits: [
        {
          file: STORE,
          from: "      if (size > hubLeft) return { ok: false, reason: 'full', refusal: storageFullRefusal('hub', hubLeft) };" + NL,
          to: '',
        },
      ],
      expect: [/파일-1 동시에 올리면/],
    },
    {
      id: 'F2',
      name: '판을 적다 던지면 최종 자리의 바이트를 남긴다(고아 바이트)',
      edits: [{ file: ROUTE, from: '      discardBytes(cfg, t.version.id);' + NL + '      try {' + NL, to: '      try {' + NL }],
      expect: [/파일-2 판을 적다 실패하면/],
    },
    {
      id: 'F2b',
      name: '판을 적다 던지면 판을 pending 으로 둔다(failed 로 안 바꾼다)',
      edits: [{ file: ROUTE, from: '      try {' + NL + '        markFailed(t.version.id);' + NL, to: '      try {' + NL + '        void 0;' + NL }],
      expect: [/파일-2 판을 적다 실패하면/],
    },
    {
      id: 'F2c',
      name: '스위퍼가 오래된 pending 의 최종 자리 바이트를 안 지운다(조각만 — 옛 판)',
      edits: [{ file: STORE, from: '    removeQuietly(bytesPath(cfg, id));' + NL + '  }' + NL, to: '  }' + NL }],
      expect: [/파일-2 스위퍼/],
    },
    {
      id: 'F5a',
      name: '이름 정제가 C1 · 방향 제어 · 줄 나눔을 남긴다(옛 판 — C0 · DEL 만)',
      edits: [
        {
          file: STORE,
          from: u('007f') + '-' + u('009f') + u('061c') + u('200e') + u('200f') + u('202a') + '-' + u('202e') + u('2066') + '-' + u('2069') + u('2028') + u('2029') + ']/g;',
          to: u('007f') + ']/g;',
        },
      ],
      expect: [/파일-5 이름 정제/],
    },
    {
      id: 'F5b',
      name: 'Windows 예약 이름(CON · NUL.txt · COM1.log)에 _ 를 안 붙인다',
      edits: [{ file: STORE, from: "  if (WINDOWS_RESERVED.test(s.split('.')[0].trimEnd())) s = `_${s}`;" + NL, to: '' }],
      expect: [/파일-5 이름 정제/, /파일-5 — 정제한 이름이/],
    },
    {
      id: 'F6a',
      name: '조각을 못 쓰면 "다시 보내세요"(400 upload_interrupted · 옛 판)',
      edits: [
        {
          file: STORE,
          from: "    out.once('error', (e) => settle({ diskError: e })); // 디스크 쪽 — \"다시 보내세요\" 가 아니다(파일-6)",
          to: "    out.once('error', () => settle('interrupted'));",
        },
      ],
      expect: [/파일-6 디스크에 못 쓰면/],
    },
    {
      id: 'F6b',
      name: '최종 자리로 못 옮기면 그대로 던진다(옛 판 — Fastify 기본 500 · 조각 남음)',
      edits: [
        {
          file: STORE,
          from:
            '  try {' + NL +
            '    fs.renameSync(part, bytesPath(cfg, version.id));' + NL +
            '  } catch (e) {' + NL +
            '    removeQuietly(part);' + NL +
            "    return writeFailed(version, 'rename', e);" + NL +
            '  }' + NL,
          to: '  fs.renameSync(part, bytesPath(cfg, version.id));' + NL,
        },
      ],
      expect: [/파일-6 디스크에 못 쓰면/],
    },
    {
      id: 'F6d',
      name: '디스크 쓰기 실패 뒤 연결을 안 끊는다(남은 본문 최대 수백 MB 를 받아 버린다)',
      edits: [{ file: STORE, from: '    closeConnection: true,' + NL, to: '' }],
      expect: [/파일-6 디스크에 못 쓰면/],
    },
    {
      id: 'F6c',
      name: '바탕 판을 사용자가 지웠어도 "다른 판이 먼저"(version_conflict · 옛 판)',
      edits: [{ file: STORE, from: "reason: base?.status === 'deleted' ? 'base_deleted' : 'conflict', latest }", to: "reason: 'conflict', latest }" }],
      expect: [/파일-6 바탕 판을 사용자가 지웠으면/],
    },
  ],
} satisfies MutationBundle;
