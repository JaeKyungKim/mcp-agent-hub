// 리포트 이미지 저장소(report_images) 통계 — 장 수 · 총 바이트 · 총량 상한 · 고아 · 옛 판만 가리키는 그림 · 깨진 ref (hub.db 읽기 전용).
// 사용: npx tsx scripts/report-images-stats.ts [DB 경로] [--json]   (DB = 인자 또는 DB_PATH 또는 ./hub.db)
//   라이브: DB_PATH=<개발 폴더>/hub.db npx tsx scripts/report-images-stats.ts
// 고아 = 어느 리포트 **판**도 image 블록 ref 로 가리키지 않는 그림 — 리포트는 append-only 라 옛 판이 한 번이라도 가리켰으면
//   고아가 아니다(그 판이 /reports/:id 로 영영 열린다). 칸반 카드에 붙은 그림 · 시나리오 오브젝트의 그림도 고아가 아니다. 판정 · 상한 기본값의 정본 = src/reports/image-stats.ts.
// ⛔ 지우지 않는다 — 이 스크립트는 SELECT 만 한다(readonly 로 연다). 정리는 소유자 몫.
// 읽은 판이 0 이면 종료 1(엉뚱한 DB 를 열었을 가능성 — 검증기는 돌았음부터).
import Database from 'better-sqlite3';
import path from 'node:path';
import { imageStats, reportImagesConfig } from '../src/reports/image-stats';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const dbArg = args.find((a) => !a.startsWith('--'));
const dbPath = dbArg || process.env.DB_PATH || path.join(process.cwd(), 'hub.db');
const db = new Database(dbPath, { readonly: true, fileMustExist: true });

try {
  const s = imageStats(db, reportImagesConfig());
  if (asJson) {
    console.log(JSON.stringify({ db: dbPath, ...s }, null, 2));
  } else {
    const mb = (b: number) => `${(b / 1024 / 1024).toFixed(2)}MB`;
    const pct = s.limitBytes > 0 ? ((s.totalBytes / s.limitBytes) * 100).toFixed(2) : '-';
    console.log(`DB ${dbPath} — 리포트 판 ${s.reportsScanned}개를 읽었다`);
    console.log(`그림 ${s.images}장 · 총 ${s.totalBytes}B(${mb(s.totalBytes)}) · 상한 ${s.limitBytes}B(${mb(s.limitBytes)}) · 사용 ${pct}%`);
    if (s.storedBytes !== s.totalBytes) console.log(`⚠️ byte_size 합(${s.totalBytes}B) ≠ 실제 BLOB 합(${s.storedBytes}B) — 표가 어긋났다`);
    if (s.unparsedReports.length) console.log(`⚠️ data 가 JSON 이 아닌 판 ${s.unparsedReports.length}개(그 판의 ref 는 못 셌다): ${s.unparsedReports.join(', ')}`);
    console.log('');
    for (const r of s.rows) {
      const where = r.refVersions.length
        ? `판 ${r.refVersions.length}개가 가리킴(최신본 ${r.latestRefVersions.length}개)${r.latestRefVersions.length ? '' : ' — 옛 판만'}: #${r.refVersions.join(' #')}`
        : r.cards.length || r.objects.length || r.apps.length ? '가리키는 판 없음' : '고아(가리키는 판 · 카드 · 시나리오 없음)';
      const mention = r.mentionedIn.length ? ` · 글에만 적힌 판 #${r.mentionedIn.join(' #')}` : '';
      console.log(`  ${r.id} ${r.byteSize}B ${r.mime} ${r.width}x${r.height} ws=${r.workspaceId ?? '-'} ${r.createdAt ?? '-'} — ${where}${r.cards.length ? ` · 칸반 카드 ${r.cards.map((c) => `K-${c}`).join(' ')}` : ''}${r.objects.length ? ` · 시나리오 오브젝트 ${r.objects.length}개` : ''}${r.apps.length ? ` · 웹앱 시나리오 ${r.apps.length}개` : ''}${mention}`);
    }
    console.log('');
    console.log(`고아 ${s.orphans.length}장${s.orphans.length ? ': ' + s.orphans.join(' ') : ''}`);
    console.log(`옛 판만 가리키는 그림 ${s.onlyOldVersions.length}장${s.onlyOldVersions.length ? ': ' + s.onlyOldVersions.join(' ') : ''} (고아 아님)`);
    console.log(
      `없는 그림을 가리키는 ref ${s.brokenRefs.length}개${s.brokenRefs.length ? ': ' + s.brokenRefs.map((b) => `${b.ref}(#${b.versions.join(' #')})`).join(' ') : ''}`,
    );
  }
  if (s.reportsScanned === 0) {
    console.error('리포트 판을 하나도 못 읽었다 — DB 경로가 맞는가?');
    process.exitCode = 1;
  }
} finally {
  db.close();
}
