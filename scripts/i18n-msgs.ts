// 서버 글(tr 태그)의 영어 표 손질 도구 — 다국어 2단계(리포트 #2374 · docs/claude/i18n.md "2단계").
//
//   npx tsx scripts/i18n-msgs.ts check                  규칙(빠짐 · 남음 · 겹침 · 자리표 · 한글 · NFKC) — 어긋나면 종료 1(test/i18n-msgs.test.ts 와 같은 판정)
//   npx tsx scripts/i18n-msgs.ts missing [<경로 앞머리>]  영어 표에 없는 키를 src/i18n/en/<영역>.ts 에 붙일 꼴로(경로 앞머리 = src/files 처럼 고를 때)
//
// 키 = 한국어 원문(고정 부분 + 자리표 {0} {1} …) — 원문을 고치면 키가 바뀐다(옛 키는 "남음", 새 키는 "빠짐"으로 나온다 → 영어도 다시).
import { checkMsgs, scanSrc } from '../test/_i18n-msgs';
import { EN_AREAS } from '../src/i18n/en';

const [cmd, prefix] = process.argv.slice(2);
const sites = scanSrc();
if (cmd === 'check') {
  const found = checkMsgs(sites, EN_AREAS);
  for (const f of found) console.log(`${f.rule}\t${JSON.stringify(f.key).slice(0, 140)}\t${f.what}`);
  console.log(`tr 자리 ${sites.length} · 키 ${new Set(sites.map((s) => s.key)).size} · 어긋남 ${found.length}`);
  process.exit(found.length ? 1 : 0);
} else if (cmd === 'missing') {
  const have = new Set(Object.values(EN_AREAS).flatMap((t) => Object.keys(t)));
  const seen = new Set<string>();
  for (const s of sites) {
    if (prefix && !s.at.startsWith(prefix)) continue;
    if (have.has(s.key) || seen.has(s.key)) continue;
    seen.add(s.key);
    console.log(`  // ${s.at}${s.slots ? ` · 자리 ${s.slots}` : ''}\n  ${JSON.stringify(s.key)}: ${JSON.stringify('')},`);
  }
  console.log(`// 빠진 키 ${seen.size}`);
  process.exit(0);
} else {
  console.error('사용: check | missing [<경로 앞머리>]');
  process.exit(2);
}
