// 옛 문서 분류 넣기 — 어림 분류표(CSV)를 소유자가 고친 뒤 한 번에(기획 리포트 #2785 P3 · drizzle/0049 report_categories).
//
// 사용:  npx tsx scripts/import-report-categories.ts --db <hub.db> <분류표.csv>            말림(기본) — 무엇을 쓸지 센다 · 쓰기 0
//        npx tsx scripts/import-report-categories.ts --db <hub.db> <분류표.csv> --apply    한 immediate 트랜잭션으로 쓴다
//   · `--db` 는 늘 밝힌다(빼면 거절 — cwd/hub.db 를 조용히 열지 않게 · 없는 파일도 거절 — 빈 DB 를 만들지 않게). 라이브에 넣기 전 백업
//     (`npx tsx scripts/backup-db.ts hub.db.pre-<이름>`) · 사본에 먼저 말림.
//   · 표 = 머리 "워크스페이스" · "이름" · "대분류(어림)" · "고칠 대분류"(차 있으면 이것) — src/reports/category-import.ts 머리.
//     ⛔ 표에는 다른 팀 문서 이름이 들어 있다 — 저장소 · 허브에 두지 않는다(시험은 만든 가짜 표로).
//   · 멱등: 같은 표를 다시 넣으면 쓰기 0(고른 줄과 같음 = same · 줄 없이 템플릿 기본값과 같음 = default — 줄을 만들지 않는다).
//   · 못 읽은 대분류가 하나라도 있으면 --apply 여도 쓰지 않는다(표를 고치고 다시) · 없는 문서 · 겹친 줄은 건너뛰고 나머지를 쓴다.
// 종료: 0 = 알릴 줄 없음 · 1 = 알릴 줄 있음(못 읽음이면 쓰기 0) · 2 = 사용법 · 파일 · 표 머리.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');
const dbAt = argv.indexOf('--db');
const dbPath = dbAt >= 0 ? argv[dbAt + 1] : undefined;
const csvPath = argv.filter((a, i) => !a.startsWith('--') && i !== dbAt + 1)[0];

function usage(msg: string): never {
  console.error(`${msg}\n사용: npx tsx scripts/import-report-categories.ts --db <hub.db> <분류표.csv> [--apply]`);
  process.exit(2);
}
if (!dbPath) usage('--db <hub.db> 를 밝히세요(빼면 거절 — cwd 의 hub.db 를 조용히 열지 않게).');
if (!csvPath) usage('분류표(CSV) 경로가 없습니다.');
if (!existsSync(dbPath)) usage(`DB 파일이 없습니다: ${dbPath} (없는 파일을 열면 빈 DB 가 생긴다 — 거절)`);
if (!existsSync(csvPath)) usage(`분류표가 없습니다: ${csvPath}`);

// src/db 는 가져오는 순간 DB_PATH 로 연다 — 그 전에 정한다(동적 import).
process.env.DB_PATH = path.resolve(dbPath);

(async () => {
  const { readCategoryTable } = await import('../src/reports/category-import.js');
  const { importReportCategories } = await import('../src/reports/category-store.js');
  const { sqlite } = await import('../src/db/index.js');

  const hasTable = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'report_categories'").get();
  if (!hasTable) usage('이 DB 에 report_categories 표가 없습니다 — 먼저 drizzle/0049_report_categories.sql(apply-sql)');

  const table = readCategoryTable(readFileSync(csvPath, 'utf8'));
  if (!table.ok) usage(`표를 못 읽었습니다 — ${table.error}`);

  const s = importReportCategories(table.rows, { apply });
  const c = s.counts;
  console.log(`■ 옛 문서 분류 넣기 — ${apply ? (s.applied ? '씀(한 트랜잭션)' : '쓰지 않음(못 읽은 대분류)') : '말림(쓰기 0)'} · DB ${process.env.DB_PATH}`);
  console.log(`   줄 ${s.rows.toLocaleString()}${table.skippedNoName ? ` (+ 이름 · 워크스페이스 빈 줄 ${table.skippedNoName} 건너뜀)` : ''}`);
  console.log(`   ${s.applied ? '쓴 것' : '쓸 것'} 새로 ${c.set} · 바꿈 ${c.change} — ${Object.entries(s.byCategory).map(([k, v]) => `${k} ${v}`).join(' · ') || '없음'}`);
  console.log(`   그대로 — 고른 값과 같음 ${c.same} · 템플릿 기본값과 같음 ${c.default}(줄을 만들지 않는다)`);
  console.log(`   알릴 줄 — 없는 문서 ${c.not_found} · 못 읽은 대분류 ${c.bad_category} · 겹친 줄 ${c.duplicate}`);
  for (const p of s.problems) console.log(`     줄 ${p.line}: ${p.outcome}${p.raw !== undefined ? ` (대분류 ${JSON.stringify(p.raw)})` : ''} — ${p.workspace} / ${p.name}`);
  if (!apply && c.set + c.change > 0) console.log('   → 쓰려면 같은 명령에 --apply');
  process.exit(c.not_found + c.bad_category + c.duplicate > 0 ? 1 : 0);
})();
