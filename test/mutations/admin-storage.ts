// 관리 탭 D 저장 공간(11-18 · 기획 #2411 1단계 · src/admin/storage.ts · image-stats.ts imageTotals · docs/claude/admin.md) — 시험 test/admin-page.test.ts ②.
// 지키는 것: 백업 = `<DB 이름>.pre-*` 만 · 가장 옛 / 새 · 파일 보관소 = storageOf 그대로(허브 합 포함) · 상한 대비 · 디스크 판정 ·
//   그림 합계 = imageStats 와 같은 값 · 고아 셈은 ?images=scan 일 때만 · 결과 다시 쓰기(열쇠 = 리포트 · 그림 · 상한) · pm2 로그 폴더.
// 돌리기 = npm run mutate -- admin-storage
import type { MutationBundle } from './types';

const ST = 'src/admin/storage.ts';
const IMG = 'src/reports/image-stats.ts';

export default {
  about: '관리 탭 저장 공간 — 백업 · 파일 보관소 · 판정 · 그림 합계 · 고아 셈(단추 · 다시 쓰기) · 로그',
  tests: ['test/admin-page.test.ts'],
  mutations: [
    {
      id: 'AS1',
      name: 'DB 옆 아무 파일이나 백업으로 센다',
      edits: [{ file: ST, from: 'fileGroup(dbDir, (n) => n.startsWith(`${dbName}.pre-`))', to: 'fileGroup(dbDir, () => true)' }],
      expect: [/DB · WAL · 백업/],
    },
    {
      id: 'AS2',
      name: '가장 옛 · 새 시각을 뒤바꾼다',
      edits: [{ file: ST, from: '[g.oldestAt, g.newestAt] = [new Date(lo).toISOString(), new Date(hi).toISOString()];', to: '[g.oldestAt, g.newestAt] = [new Date(hi).toISOString(), new Date(lo).toISOString()];' }],
      expect: [/DB · WAL · 백업/],
    },
    {
      id: 'AS3',
      name: '허브 합을 첫 워크스페이스 값으로(storageOf 와 다른 셈)',
      edits: [{ file: ST, from: '  const hubUsed = usedBytes();', to: '  const hubUsed = per[0]?.s.workspaceUsed ?? 0;' }],
      expect: [/파일 보관소 = storageOf 그대로/],
    },
    {
      id: 'AS4',
      name: '상한 80% 를 노랑으로 안 본다',
      edits: [{ file: ST, from: "  return used >= limit * STORAGE_WARN_RATIO ? 'warn' : 'ok';", to: "  return 'ok';" }],
      expect: [/파일 보관소 = storageOf 그대로/],
    },
    {
      id: 'AS5',
      name: '다 찬 것(=)을 빨강으로 안 본다',
      edits: [{ file: ST, from: "  if (used >= limit) return 'bad';", to: "  if (used > limit) return 'bad';" }],
      expect: [/파일 보관소 = storageOf 그대로/],
    },
    {
      id: 'AS6',
      name: '디스크 5% 아래를 빨강으로 안 본다',
      edits: [{ file: ST, from: "  if (free < total * (DISK_WARN_RATIO / 2)) return 'bad';\n", to: '' }],
      expect: [/파일 보관소 = storageOf 그대로/],
    },
    {
      id: 'AS7',
      name: '그림 합계를 다른 셈으로(imageStats 와 다르다)',
      edits: [{ file: IMG, from: "COALESCE(SUM(byte_size), 0) AS b FROM report_images", to: "COALESCE(MAX(byte_size), 0) AS b FROM report_images" }],
      expect: [/그림 합계 = imageStats/],
    },
    {
      id: 'AS8',
      name: '60초 갱신에도 고아를 센다(무거운 셈이 주기에)',
      edits: [{ file: ST, from: '  if (scan && scanCache?.key !== key) {', to: '  if (scanCache?.key !== key) {' }],
      expect: [/고아 셈은 \?images=scan 일 때만/],
    },
    {
      id: 'AS9',
      name: '같은 열쇠여도 다시 센다(다시 쓰기 없음)',
      edits: [{ file: ST, from: '  if (scan && scanCache?.key !== key) {', to: '  if (scan) {' }],
      expect: [/다시 쓰기/],
    },
    {
      id: 'AS10',
      name: '새 판이 와도 "지금 셈"이라 한다',
      edits: [{ file: ST, from: 'upToDate: scanCache.key === key', to: 'upToDate: true' }],
      expect: [/다시 쓰기/],
    },
    {
      id: 'AS11',
      name: '열쇠에서 가장 새 리포트를 뺀다',
      edits: [{ file: ST, from: 'return `${r.r ?? 0}|${r.n}|${cfg.maxTotalBytes}`;', to: 'return `${r.n}|${cfg.maxTotalBytes}`;' }],
      expect: [/다시 쓰기/],
    },
    {
      id: 'AS12',
      name: 'pm2 로그 파일 자리를 폴더로 안 바꾼다',
      edits: [{ file: ST, from: '.map((p) => path.dirname(p))', to: '.map((p) => p)' }],
      expect: [/pm2 로그 자리/],
    },
  ],
} satisfies MutationBundle;
