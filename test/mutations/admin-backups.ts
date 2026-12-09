// 관리 탭 3단계 D5 백업 정리(11-21 · 기획 3판 #2721 09 절 · src/admin/backups.ts · 라우트 src/api/routes/admin.ts · 접근 표) — 시험 test/admin-backups.test.ts.
// 지키는 것: 남길 것 판정(최근 10 ∪ 마이그레이션 앞 · 최근 = 파일 시각 둘 중 늦은 쪽 · 같은 시각 이름 차례 · 곁 파일 밖 · 후보 오래된 것부터) ·
//   폴더 읽기(`<DB 이름>.pre-*` 파일만) · 지우기 다시 판정(요청 ∩ 지금 후보 · 경로 글로 못 빠져나감 · kept · gone · 실패는 던지지 않음) ·
//   본문 검사 · 6자리 다시 · 로그(정보 한 줄 + 실패 경고).
// 돌리기 = npm run mutate -- admin-backups
import type { MutationBundle } from './types';

const B = 'src/admin/backups.ts';
const R = 'src/api/routes/admin.ts';
const ACC = 'src/auth/access.ts';

export default {
  about: '관리 탭 백업 정리 — 남길 것 판정 · 폴더 읽기 · 누르는 순간 다시 판정 · 본문 · 6자리 다시 · 로그',
  tests: ['test/admin-backups.test.ts'],
  mutations: [
    {
      id: 'AB1',
      name: '최근을 하나 더 남긴다(11개)',
      edits: [{ file: B, from: '    if (recent < keepRecent) {', to: '    if (recent <= keepRecent) {' }],
      expect: [/최근 10개 \+ 마이그레이션 앞/],
    },
    {
      id: 'AB2',
      name: '마이그레이션 꼴에서 "-" 를 뺀다(숫자로 시작하는 커밋 꼬리도 남김)',
      edits: [{ file: B, from: 'export const MIGRATION_LABEL = /^\\d{4}-/;', to: 'export const MIGRATION_LABEL = /^\\d{4}/;' }],
      expect: [/마이그레이션 앞 꼴/],
    },
    {
      id: 'AB3',
      name: '최근 10 밖의 마이그레이션 앞 백업을 후보로 넘긴다',
      edits: [{ file: B, from: "    } else if (it.kind === 'migration') kept.push({ ...it, why: 'migration' });\n", to: '    }\n' }],
      expect: [/최근 10개 \+ 마이그레이션 앞/],
    },
    {
      id: 'AB4',
      name: '최근 = mtime 만(만든 시각을 안 본다)',
      edits: [{ file: B, from: 'Math.max(e.mtimeMs, e.birthtimeMs || 0)', to: 'e.mtimeMs' }],
      expect: [/파일 시각 둘 중 늦은 쪽/],
    },
    {
      id: 'AB5',
      name: '최근 = 둘 중 이른 쪽',
      edits: [{ file: B, from: 'Math.max(e.mtimeMs, e.birthtimeMs || 0)', to: 'Math.min(e.mtimeMs, e.birthtimeMs || Infinity)' }],
      expect: [/파일 시각 둘 중 늦은 쪽/],
    },
    {
      id: 'AB6',
      name: '같은 시각의 차례를 들어온 차례에 맡긴다',
      edits: [{ file: B, from: '.sort((a, b) => b.r - a.r || (a.e.label < b.e.label ? 1 : a.e.label > b.e.label ? -1 : 0))', to: '.sort((a, b) => b.r - a.r)' }],
      expect: [/같은 시각이면 이름 큰 쪽이 먼저/],
    },
    {
      id: 'AB7',
      name: '후보를 새것부터 둔다(지우는 차례가 뒤집힘)',
      edits: [{ file: B, from: '  targets.reverse(); // 오래된 것부터\n', to: '' }],
      expect: [/오래된 것부터/],
    },
    {
      id: 'AB8',
      name: '곁 파일이 최근 10 을 먹는다',
      edits: [{ file: B, from: "    if (it.kind === 'companion') {\n      kept.push({ ...it, why: 'companion' });\n      continue;\n    }\n", to: '' }],
      expect: [/곁 파일/],
    },
    {
      id: 'AB9',
      name: '폴더 읽기가 DB 옆 아무 파일이나 백업으로 센다',
      edits: [{ file: B, from: '    if (!n.startsWith(prefix) || n.length === prefix.length) continue;', to: '    if (n.length === prefix.length) continue;' }],
      expect: [/pre-\*` 파일만/],
    },
    {
      id: 'AB10',
      name: '폴더 읽기가 하위 폴더도 백업으로 센다',
      edits: [{ file: B, from: '      if (!st.isFile()) continue;\n      out.push', to: '      out.push' }],
      expect: [/pre-\*` 파일만/],
    },
    {
      id: 'AB11',
      name: '⭐ 지우기가 요청 목록을 안 보고 지금 후보를 다 지운다(미리 보기 뒤 밀려난 것까지)',
      edits: [{ file: B, from: '    if (!want.has(t.label)) continue; // 미리 보기 목록 밖 — 손대지 않는다\n', to: '' }],
      expect: [/미리 보기 뒤 새 백업이 생기면/],
    },
    {
      id: 'AB12',
      name: '⭐ 지우기가 다시 판정하지 않고 요청한 이름을 그대로 지운다',
      edits: [{ file: B, from: '  for (const t of now.targets) {', to: '  for (const t of [...want].map((label) => ({ label, bytes: 0 }))) {' }],
      expect: [/미리 보기의 후보를 지운다/, /그사이 남길 것이 된 이름은 건너뛴다/, /경로 글로 못 빠져나간다/],
    },
    {
      id: 'AB13',
      name: '지우다 실패하면 던진다(나머지를 안 지운다)',
      edits: [{ file: B, from: "      failed.push({ label: t.label, code: (e as NodeJS.ErrnoException)?.code ?? 'error' });", to: '      throw e;' }],
      expect: [/지우다 실패하면 failed/],
    },
    {
      id: 'AB14',
      name: '건너뛴 까닭을 늘 "이미 없음"으로',
      edits: [{ file: B, from: "why: keptNow.has(label) ? 'kept' : 'gone'", to: "why: 'gone' as const" }],
      expect: [/그사이 남길 것이 된 이름은 건너뛴다/],
    },
    {
      id: 'AB15',
      name: '본문 검사가 빈 배열을 받는다',
      edits: [{ file: B, from: '  if (!Array.isArray(v) || v.length === 0 || v.length > PRUNE_MAX_LABELS) return null;', to: '  if (!Array.isArray(v) || v.length > PRUNE_MAX_LABELS) return null;' }],
      expect: [/요청 본문 검사/, /본문 검사 — labels/],
    },
    {
      id: 'AB16',
      name: '실패해도 경고 줄을 안 남긴다',
      edits: [{ file: B, from: '  if (r.failed.length) log(EV.admin.backupPruneFailed', to: '  if (false as boolean) log(EV.admin.backupPruneFailed' }],
      expect: [/실패 — 정보 줄에 실패 수/],
    },
    {
      id: 'AB17',
      name: '라우트가 지운 기록을 안 남긴다',
      edits: [{ file: R, from: '    logPruneResult(r, whoOf(req));\n', to: '' }],
      expect: [/로그 — 지운 수 · 크기 한 줄/],
    },
    {
      id: 'AB18',
      name: '⭐ 지우기에 6자리 다시를 안 묻는다',
      edits: [{ file: ACC, from: "  'POST /admin/backups/prune': {\n    grade: 'admin',\n    today: ['lan_socket', 'session', 'step_up'],", to: "  'POST /admin/backups/prune': {\n    grade: 'admin',\n    today: ['lan_socket', 'session'],"}],
      expect: [/접근 표 — 미리 보기 = 세션/, /관문 — 세션 없으면 401/],
    },
    {
      id: 'AB19',
      name: '⭐ 지우기에 사설망 소켓 검사가 없다(LAN 밖에서도 지운다)',
      edits: [{ file: R, from: '    if (!isPrivateAddress(clientIpOf(req))) {\n      reply.status(403);\n      return { error: \'lan_only\'', to: '    if (false as boolean) {\n      reply.status(403);\n      return { error: \'lan_only\'' }],
      expect: [/LAN 밖 소켓이면 403 lan_only/],
    },
  ],
} satisfies MutationBundle;
