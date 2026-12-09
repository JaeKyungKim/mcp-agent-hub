// 사람 로그인 — 다시 정하기(허브 PC 명령 · F9 · docs/DESIGN-hub-auth.md 0-2 · 몸통 = src/auth/reset.ts · 사람용 안내 = GET /help/login 8 절)
//
// 실행(허브 PC · 허브 DB 를 보는 폴더에서 — 라이브 = 개발 폴더의 hub.db · 다른 DB 면 DB_PATH):
//   npx tsx scripts/auth-reset.ts --list        계정 목록(ID · 상태 · 만든 때 · 살아 있는 세션 수)
//   npx tsx scripts/auth-reset.ts <ID>          그 계정의 대시보드 로그인을 모두 끊고 다시 정하기 상태로 → 허브 PC 브라우저에서 /setup
//                                               (휴대폰 바뀜 · 잊음 — 이미 된 MCP 로그인 · 짝지은 기기는 그대로 돈다)
//   npx tsx scripts/auth-reset.ts <ID> --all    유출 의심 — 위에 더해 MCP 로그인 · 스크립트 토큰 · 짝지은 기기 토큰 · 승인된 브라우저까지 끝낸다
//                                               (머신마다 다시 로그인 · 짝짓기 · 다음 MCP 로그인은 첫 기기 코드부터)
// 꾸러미(설치 꾸러미로 깐 허브) = 같은 것이 묶인 도구 — 꾸러미 폴더에서 `node tools/auth-reset.cjs --list | <ID> [--all]`(사용법 줄의 명령 글 = src/auth/reset-command.ts).
// ⛔ 비밀번호를 명령 줄로 받지 않는다 — 새 비밀번호 · TOTP 는 허브 PC 의 localhost 화면에서 정한다(일회용 코드 = 키 폴더 파일).
// 종료: 0 끝 · 1 그런 계정 없음 · 2 사용법
import './use-hub-env'; // first: the hub's settings from .env (pm2), before anything reads DB_PATH · HUB_DATA_DIR · ports
import { listAccounts, resetAccount } from '../src/auth/reset';
import { RESET } from '../src/auth/reset-command';
import { prepareKeysDir } from '../src/auth/key-folder';
import { SETUP_URL } from '../src/auth/setup';
import { hubDbPath } from '../src/util/data-dir';

const argv = process.argv.slice(2);
const all = argv.includes('--all');
const rest = argv.filter((a) => a !== '--all');
const arg = rest[0];
if (!arg || rest.length > 1 || arg === '-h' || arg === '--help' || (arg.startsWith('-') && arg !== '--list') || (arg === '--list' && all)) {
  console.log(`사용법: ${RESET.cmd} --list | <ID> [--all]`);
  process.exit(2);
}
console.log(`DB = ${hubDbPath()}`);
if (arg === '--list') {
  const rows = listAccounts();
  if (rows.length === 0) console.log(`계정 없음 — 허브 PC 브라우저에서 ${SETUP_URL} 으로 첫 계정을 만든다`);
  for (const r of rows) console.log(`  ${r.login}  상태=${r.state}  만든 때=${r.createdAt}  살아 있는 세션=${r.liveSessions}`);
  process.exit(0);
}
void (async () => {
  await prepareKeysDir(); // 허브가 session 모드로 뜬 적이 없어도 키 폴더를 이 사용자만으로
  const r = resetAccount(arg, new Date(), process.env, { all });
  if (!r.ok) {
    console.error(`🔴 그런 계정이 없다: ${arg} (--list 로 본다)`);
    process.exit(1);
  }
  console.log(`✅ ${r.login} — 다시 정하기 상태 · 대시보드 세션 ${r.revoked} 회수`);
  if (r.all)
    console.log(
      `✅ --all — MCP 로그인 ${r.all.families} · 스크립트 토큰 ${r.all.scriptTokens} · 짝지은 기기 토큰 ${r.all.deviceTokens} · 승인된 브라우저 ${r.all.browsers} 끝 ` +
        '(그 토큰의 다음 요청부터 401 · 머신마다 다시 로그인 · 짝짓기 · 다음 MCP 로그인은 첫 기기 코드부터)',
    );
  else console.log('   이미 된 MCP 로그인 · 짝지은 기기는 그대로 돈다 — 유출이 의심되면 --all 을 붙여 다시');
  console.log(`다음: 허브 PC 의 브라우저에서 ${SETUP_URL} → 일회용 코드 · 새 비밀번호 · 새 TOTP`);
  console.log(`일회용 코드 = 이 파일: ${r.codeFile}`);
  process.exit(0);
})();
