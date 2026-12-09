// 파일 보관소 받기 이어받기(10-28 · 소유자 "사무실엔 회색 지대") — 시험이 Range 읽기 · 이어받기 규칙(같은 주소 · 시작 > 0 · 창) ·
// 끊김/완료 로그 · 416 · 명령(조각 이름 sha · -C - · 멈춤 감지 · curl 을 새로 띄우는 셸 고리 · 끝내 실패하면 0 아님)을 정말 가르는가.
// 돌리기 = npm run mutate -- files-range
import type { MutationBundle } from './types';

const STORE = 'src/files/store.ts';
const ROUTE = 'src/api/routes/files.ts';

export default {
  about:
    '받기 이어받기 — Range 읽기 · 쓴 주소 이어받기 규칙 · 끊김/완료 로그 · 416 · 이어받는 명령',
  tests: ['test/files-range.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: '`bytes=크기-` 를 "거꾸로"로 읽어 416 대신 전체 200',
      edits: [
        {
          file: STORE,
          from: "  if (start >= size) return 'unsatisfiable'; // 먼저",
          to: '  // 먼저',
        },
        {
          file: STORE,
          from: '  if (end < start) return null;\n',
          to: "  if (end < start) return null;\n  if (start >= size) return 'unsatisfiable';\n",
        },
      ],
      expect: [/시작이 크기 이상 · 끝에서 0/],
    },
    {
      id: 'R2',
      name: '다른 주소(IP)에서도 쓴 주소로 이어받기',
      edits: [{ file: STORE, from: '    : g.ip !== ip\n', to: '    : false\n' }],
      expect: [/다른 주소\(IP\)에서 이어받기/],
    },
    {
      id: 'R3',
      name: 'bytes=0- 도 이어받기로 봄(쓴 주소로 처음부터 또 받기)',
      // 11-12 판정이 isResumeRange 로 옮겼다(#2211 중-1) — 같은 뜻: 시작 0 도 이어받기로
      edits: [{ file: STORE, from: 'start !== null && start > 0 && parseRange(header, size) !== null', to: 'start !== null && start >= 0 && parseRange(header, size) !== null' }],
      expect: [/Range 없이 · bytes=0- 로 다시/],
    },
    {
      id: 'R4',
      name: '이어받기 창 없음',
      edits: [
        { file: STORE, from: '        : now - g.firstAt > resumeMs\n', to: '        : false\n' },
      ],
      expect: [/이어받기 창/],
    },
    {
      id: 'R5',
      name: '첫 사용 때 이어받기 기억을 안 남김',
      edits: [
        {
          file: STORE,
          from: '    resumeGrants.set(hash, { versionId: first.version.id, size: first.version.size, ip, firstAt: now, tries: 1 });\n',
          to: '',
        },
      ],
      expect: [/두 조각/],
    },
    {
      id: 'R6',
      name: '끊긴 받기를 완료로 적음',
      edits: [
        {
          file: ROUTE,
          // 10-28 로거로 옮긴 자리(뜻 그대로 — 끊긴 받기를 "done" 사건으로 적는다)
          from: 'if (!finished) log(EV.files.downloadAborted, {',
          to: 'if (!finished) log(EV.files.downloadDone, { rate: "?", ',
        },
      ],
      expect: [/16MB 를 받다가 끊고/],
    },
    {
      id: 'R7',
      name: 'Content-Range 끝이 하나 밀림',
      edits: [
        {
          file: ROUTE,
          from: '`bytes ${start}-${end}/${size}`',
          to: '`bytes ${start}-${end + 1}/${size}`',
        },
      ],
      expect: [/첫 사용에 Range = 206/],
    },
    {
      id: 'R8',
      name: '조각 이름에 sha 없음(같은 경로의 다른 판에 이어 붙음)',
      edits: [
        {
          file: STORE,
          from: "const part = `\"<FILE>.${(sha256 ?? '').slice(0, 8) || 'dl'}.part\"`;",
          to: 'const part = `"<FILE>.part"`;',
        },
      ],
      expect: [/명령 꼴/, /그 판의 sha 를 조각 이름에/],
    },
    {
      id: 'R9',
      name: 'curl 명령에 -C - 없음(끊기면 처음부터)',
      edits: [
        { file: STORE, from: '`${bin} -fsS${ca} -C - ${STALL_FLAGS}', to: '`${bin} -fsS${ca} ${STALL_FLAGS}' },
      ],
      expect: [/진짜 curl/],
    },
    {
      id: 'R10',
      name: '416 응답을 JSON 으로 안 되돌림(Fastify 가 본문을 거부)',
      edits: [
        {
          file: ROUTE,
          from: "reply.status(416).type('application/json')",
          to: 'reply.status(416)',
        },
      ],
      expect: [/= 416 \+ Content-Range/],
    },
    {
      id: 'R11',
      name: '멈춤 감지 없음(조용히 멈춘 연결에 curl 이 끝없이 기다림)',
      edits: [{ file: STORE, from: ' -C - ${STALL_FLAGS} -o ', to: ' -C - -o ' }],
      expect: [/멈추면/],
    },
    {
      id: 'R12',
      name: '셸 고리 없음 — 한 번만 시도',
      edits: [{ file: STORE, from: 'export const DOWNLOAD_TRIES = 6;', to: 'export const DOWNLOAD_TRIES = 1;' }],
      expect: [/멈추면/],
    },
    {
      id: 'R13',
      name: 'curl 의 --retry 로 되돌림(받은 것을 버리고 Range 없이 다시 → 쓴 주소 410)',
      edits: [
        {
          file: STORE,
          from: ' -C - ${STALL_FLAGS} -o ',
          to: ' -C - --retry 5 --retry-delay 3 --retry-all-errors ${STALL_FLAGS} -o ',
        },
        { file: STORE, from: 'export const DOWNLOAD_TRIES = 6;', to: 'export const DOWNLOAD_TRIES = 1;' },
      ],
      expect: [/명령 꼴/],
    },
    {
      id: 'R14',
      name: '끝내 실패해도 종료 0(sh 고리 뒤 검사 없음)',
      edits: [{ file: STORE, from: 'done; [ $ok = 0 ]`', to: 'done`' }],
      expect: [/끝내 못 받으면/],
    },
    {
      id: 'R15',
      name: 'PowerShell 이 끝내 실패해도 throw 없음',
      edits: [{ file: STORE, from: "; if (-not $ok) { throw 'download failed' }", to: '' }],
      expect: [/PowerShell\(curl\.exe\)/],
    },
  ],
} satisfies MutationBundle;
