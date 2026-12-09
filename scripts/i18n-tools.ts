// 툴 글(제목 · 설명 · 인자 설명)의 영어 표 손질 도구 — 다국어 2단계(리포트 #2374 · docs/claude/i18n.md "툴 글").
//
//   npx tsx scripts/i18n-tools.ts extract <out.json>          지금 한국어 원문(허브 없이 · 메모리 안 tools/list)을 test/i18n-exp/tools.ko.json 의 tools 꼴로
//   npx tsx scripts/i18n-tools.ts drift                        영어 표가 지금 원문과 어긋난 칸(빠짐 · 남음 · 낡음 = 옮긴 뒤 원문이 바뀜 · 도장 없음) · 있으면 종료 1
//   npx tsx scripts/i18n-tools.ts stamp <툴 | --all>           그 툴(또는 전부)의 칸 도장을 지금 원문으로 — ⛔ 영어를 다시 옮긴 뒤에만
//
// 도장 = 영어가 옮긴 한국어 원문의 sha256 앞 12자(test/fixtures/i18n-tools.ko-stamp.json) — npm test 의 test/i18n-tools.test.ts 가 지금
// 원문과 견준다(원문을 고치고 영어를 안 고치면 그 칸이 빨개진다 · 영어가 조용히 옛 뜻으로 남지 않게).
// ⛔ 허브를 띄우지 않는다(라이브 무접촉) — registerAllTools 를 메모리 안 MCP 서버에 걸어 읽는다(test/setup-testdb 가 임시 DB 를 만든다).
import '../test/setup-testdb';

import { writeFileSync } from 'node:fs';
import { driftReport, flatEn, flatKo, koToolText, readStamps, stampOf, STAMP_FILE, titleNeedsEnglish } from '../test/_i18n-tools';

async function main(): Promise<number> {
  const [cmd, arg] = process.argv.slice(2);
  const ko = await koToolText();
  if (cmd === 'extract' && arg) {
    writeFileSync(arg, JSON.stringify(ko, null, 2) + '\n');
    console.log(`tools=${Object.keys(ko.tools).length} → ${arg}`);
    return 0;
  }
  if (cmd === 'drift') {
    const lines = driftReport(ko);
    for (const l of lines) console.log(l);
    console.log(`어긋난 칸 ${lines.length}`);
    return lines.length ? 1 : 0;
  }
  if (cmd === 'stamp' && arg) {
    const stamps = readStamps();
    const en = flatEn();
    let n = 0;
    for (const [k, v] of Object.entries(flatKo(ko))) {
      const tool = k.split(/[.:]/)[0];
      if (arg !== '--all' && tool !== arg) continue;
      if (k.endsWith('.title') && !titleNeedsEnglish(v)) continue;
      if (!(k in en)) continue; // 영어가 없는 칸은 도장도 없다(drift 가 빠짐으로 알린다)
      const s = stampOf(v);
      if (stamps[k] !== s) n++;
      stamps[k] = s;
    }
    const sorted = Object.fromEntries(Object.entries(stamps).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    writeFileSync(STAMP_FILE, JSON.stringify(sorted, null, 1) + '\n');
    console.log(`도장 바꿈 ${n} → ${STAMP_FILE}`);
    return 0;
  }
  console.error('사용: extract <out.json> | drift | stamp <툴 | --all>');
  return 2;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
