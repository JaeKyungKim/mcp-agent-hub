// 배포 전 백업 — VACUUM INTO (cp 금지: pm2 stop이 WAL 체크포인트를 안 해 사본이 조용히 낡는다)
//
// ⚠️ **인라인 명령으로 하지 않는다.** 이 저장소에서 배포 전 백업을 인라인 `npx tsx -e`로 돌렸다가
//    **아무 출력 없이 실패하고 파일이 안 생긴** 적이 두 번 있다(둘 다 나중에야 발견). 실패가
//    조용하면 "백업했다"는 배포 기록이 거짓이 된다. 스크립트 파일로 두고 종료코드로 판정한다.
// 검증 로직(행 수를 사본 앞뒤로 세기 · integrity_check) = src/db/backup.ts — 10-19 라이브가 돌 때 거짓 "행 수 불일치"를 고쳤다.
// 원본 = 허브와 같은 규칙(DB_PATH › HUB_DATA_DIR/hub.db › ./hub.db — src/util/data-dir.ts · 11-12 리포트 #2211 03 절) — 예전엔 ./hub.db 를
//   글자로 봐서 .env 로 DB 를 옮긴 허브의 배포가 다른 파일을 백업했다. 배포는 실행 폴더 설정의 DB 를 DB_PATH 로 준다. 없으면 만들지 않고 1.
//
// 실행: npx tsx scripts/backup-db.ts [출력파일명]   (출력 = 지금 폴더 기준)
import { existsSync } from 'node:fs';
import { backupDb } from '../src/db/backup';
import { hubDbPath } from '../src/util/data-dir';

const OUT = process.argv[2] ?? 'hub.db.pre-deploy';
if (existsSync(OUT)) {
  console.error(`🔴 ${OUT} 가 이미 있다 — 덮어쓰지 않는다.`);
  process.exit(1);
}
const SRC = hubDbPath();
if (!existsSync(SRC)) {
  console.error(`🔴 원본 DB ${SRC} 가 없다 — DB_PATH · HUB_DATA_DIR 를 확인한다(빈 DB 를 만들지 않는다).`);
  process.exit(1);
}

const r = backupDb(SRC, OUT);
console.log(`  원본: ${SRC}`);
for (const c of r.checks) {
  const mark = c.ok ? '✅' : '🔴';
  console.log(c.moved
    ? `  ${mark} ${c.table.padEnd(20)} 원본 ${c.before}→${c.after}(백업 중 바뀜) · 사본 ${c.copy}${c.ok ? '(사이)' : '(사이 밖)'}`
    : `  ${mark} ${c.table.padEnd(20)} 원본 ${c.before} · 사본 ${c.copy}`);
}
console.log(`  integrity_check: ${JSON.stringify({ integrity_check: r.integrity })}`);
console.log(`  크기: 원본 ${r.sizes.src.toLocaleString()} · 사본 ${r.sizes.copy.toLocaleString()}`);

console.log(r.ok ? `\n✅ 백업 검증 통과 — ${OUT}` : `\n🔴 ${r.integrity !== 'ok' ? 'integrity_check 실패' : '행 수 불일치'} — 배포 중단`);
process.exit(r.ok ? 0 : 1);
