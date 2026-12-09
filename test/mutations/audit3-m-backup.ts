// 3차 점검 묶음 M — 판별력(리포트 #2211 · 11-14): 배포 전 백업 검증(src/db/backup.ts · scripts/backup-db.ts)에 돌연변이 근거가 0 이었다.
// 지키는 것: 행 수를 사본 앞뒤로 센다 · 판정 경계(같음 · 사이의 양 끝) · integrity_check · 원본은 읽기 전용 · 크기 줄 · 검증 표 목록 ·
//   스크립트의 덮어쓰기 거부 · 원본 없음. 시험 = test/backup-db.test.ts(B1 · B2 · B8 ~ B11 · S3 은 옛 시험이 놓쳐 11-14 에 더했다).
// 못 잡는 것(목록에 없다): 스크립트 끝 `process.exit(r.ok ? 0 : 1)` 을 늘 0 으로 — 스크립트가 검증 실패로 끝나는 길을 시험이 못 만든다
//   (VACUUM INTO 는 원본을 다시 짜므로 사본이 깨지지 않고 · 행 수 어긋남은 다른 프로세스의 쓰기 시각에 달렸다 · 끼울 자리 없음).
// 돌리기 = npm run mutate -- audit3-m-backup
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const LIB = 'src/db/backup.ts';
const CLI = 'scripts/backup-db.ts';
const COUNT_BEFORE = '    before = Object.fromEntries(tables.map((t) => [t, count(src, t)]));' + NL;
const VACUUM = "    src.prepare('VACUUM INTO ?').run(outPath);" + NL + '    opts.afterVacuum?.(); // 시험용 — 사본을 만든 직후의 동시 쓰기를 흉내 낸다' + NL;

export default {
  about: '3차 점검 묶음 M 판별력 — 배포 전 백업 검증(행 수 앞뒤 · 판정 경계 · integrity · 읽기 전용 · 크기 · 표 목록 · 스크립트 출력 · 리포트 #2211)',
  tests: ['test/backup-db.test.ts'],
  mutations: [
    {
      id: 'B1',
      name: '쓰기가 없었을 때 사본이 원본 이상이면 통과(같아야 하는데)',
      edits: [{ file: LIB, from: ': copy === before;', to: ': copy >= before;' }],
      expect: [/^① judgeCount/],
    },
    {
      id: 'B2',
      name: '사이의 위 끝을 뺀다(백업 중 쓰기가 사본 앞에 다 들어간 경우를 거짓 실패로)',
      edits: [{ file: LIB, from: 'copy <= Math.max(before, after)', to: 'copy < Math.max(before, after)' }],
      expect: [/^① judgeCount/],
    },
    {
      id: 'B3',
      name: '사이의 아래 끝을 뺀다',
      edits: [{ file: LIB, from: 'copy >= Math.min(before, after)', to: 'copy > Math.min(before, after)' }],
      expect: [/^① judgeCount/],
    },
    {
      id: 'B4',
      name: '원본을 사본 뒤에만 센다(10-19 옛 판 — 라이브 쓰기가 끼면 거짓 "행 수 불일치")',
      edits: [{ file: LIB, from: COUNT_BEFORE + VACUUM, to: VACUUM + COUNT_BEFORE }],
      expect: [/^② 백업 중 쓰기/],
    },
    {
      id: 'B5',
      name: '뒤에 다시 세지 않는다(앞 값을 뒤로 — 백업 중 쓰기를 못 본다)',
      edits: [{ file: LIB, from: '    after = Object.fromEntries(tables.map((t) => [t, count(src, t)]));', to: '    after = before;' }],
      expect: [/^② 백업 중 쓰기/],
    },
    {
      id: 'B6',
      name: '앞 ≠ 뒤를 안 본다(늘 "쓰기 없음" 판정)',
      edits: [{ file: LIB, from: '  const moved = before !== after;', to: '  const moved = false;' }],
      expect: [/^② 백업 중 쓰기/],
    },
    {
      id: 'B7',
      name: 'integrity_check 결과를 판정에 안 쓴다(찍기만 — 옛 판)',
      edits: [{ file: LIB, from: "      ok: checks.every((c) => c.ok) && integrity === 'ok',", to: '      ok: checks.every((c) => c.ok),' }],
      expect: [/^③ integrity_check/],
    },
    {
      id: 'B8',
      name: '원본을 읽기 전용으로 열지 않는다(없는 자리에 빈 DB 를 만든다)',
      edits: [{ file: LIB, from: '  const src = openSqlite(srcPath, { readonly: true });', to: '  const src = openSqlite(srcPath);' }],
      expect: [/^⑥ 함수를 직접 불러도/],
    },
    {
      id: 'B9',
      name: '크기 줄의 사본 칸에 원본 크기를 적는다',
      edits: [
        {
          file: LIB,
          from: '      sizes: { src: statSync(srcPath).size, copy: statSync(outPath).size },',
          to: '      sizes: { src: statSync(srcPath).size, copy: statSync(srcPath).size },',
        },
      ],
      expect: [/^② 백업 중 쓰기/],
    },
    {
      id: 'B10',
      name: '기본 검증 표가 빈다(스크립트가 행 수를 하나도 안 세고 "통과")',
      edits: [{ file: LIB, from: '  const tables = opts.tables ?? BACKUP_TABLES;', to: '  const tables = opts.tables ?? [];' }],
      expect: [/^④ 스크립트/],
    },
    {
      id: 'B11',
      name: '검증 표에서 messages 를 뺀다(메시지 행 수를 안 본다)',
      edits: [{ file: LIB, from: "['shared_context', 'messages', 'entries',", to: "['shared_context', 'entries'," }],
      expect: [/^⑦ 검증 표/],
    },
    {
      id: 'S1',
      name: '스크립트가 같은 이름의 사본을 덮어쓰기 전에 멈추지 않는다',
      edits: [{ file: CLI, from: 'if (existsSync(OUT)) {', to: 'if (false) {' }],
      expect: [/^④ 스크립트/],
    },
    {
      id: 'S2',
      name: '스크립트가 원본 없음을 먼저 안 본다',
      edits: [{ file: CLI, from: 'if (!existsSync(SRC)) {', to: 'if (false) {' }],
      expect: [/^⑤ 원본 =/],
    },
    {
      id: 'S3',
      name: '스크립트가 표마다 행 수 줄을 안 찍는다(통과 한 줄만)',
      edits: [{ file: CLI, from: 'for (const c of r.checks) {', to: 'for (const c of r.checks.slice(0, 0)) {' }],
      expect: [/^④ 스크립트/],
    },
  ],
} satisfies MutationBundle;
