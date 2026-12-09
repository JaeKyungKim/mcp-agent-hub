// 개발자용 설치 내비게이터(scripts/package/install-hub.ps1 · 리포트 #3346 · 11-28 소유자 "권고대로 시작") — Windows PowerShell 5.1 로 진짜로 돌린다 — 처음부터 끝까지(진짜 허브)
//   ② 처음부터(이 PC 만 · Node 진짜 · 가짜 pm2 가 허브만 진짜로) 0 ~ 15 → 종료 0 · .env · Run 키 · 이 PC 의 Claude Code(가짜 HOME) · 로그 →
//      다시 돌리기 = 0 ~ 14 모두 ✅(pm2 를 바꾸지 않는다 · Run 키 그대로) → -Check = 0(로그 · .env · pm2 무변화 · 설치기 안 부름) →
//      판 올리기(둘째 꾸러미 · 커밋 다름 · SQL 하나 더) = 기본값 Y → --upgrade-from · 백업 · /health 새 커밋 · 옛 폴더 남음 · 끝 목록 머리
//   ⑫ -Lang en 처음부터 — 설치기 글까지 한글 0(내비게이터가 HUB_SCRIPT_LANG 으로 넘긴다) · .env HUB_LANG=en · 인증서 = 영어 요약(12-05 · 1c) →
//      -Lang · HUB_SCRIPT_LANG 없이 -Check = 꾸러미 .env 의 HUB_LANG · 판 올리기 = pm2 dump 가 가리키는 옛 꾸러미 .env(12-07)
//   ⑭ LAN · 진짜 허브 · 서버 인증서 ↔ 이 PC 의 주소(12-08 실기기 — DHCP 로 주소가 바뀌어 SAN 에 없었고 요약은 옛 주소 줄을 냈다) — 처음 = ✅ ·
//      붙는 줄 = 이 PC 의 주소 → 인증서를 루프백만으로 갈면 14 ⚠️ · 남은 일 = 고치는 줄 · 요약은 붙는 줄을 안 낸다 → 그 고치는 줄 그대로 = ✅
//   나눈 까닭 = 돌연변이마다 지키는 시험 파일만 돌린다(test/mutations/package-nav.ts) · 도구 = test/package-nav-kit.ts
//   ① ⑤ ⑧ = test/package-navigator.test.ts · ② ⑫ ⑭ = -flow · ③ ④ ⑨ = -prereq · ⑥ ⑦ = -guard
// ⛔ 진짜 pm2 · winget · Run 키 · 신뢰 저장소 · 브라우저 · %LOCALAPPDATA%\mcphub · ~/.claude 를 부르지 않는다(test/package-nav-kit.ts 머리).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packageName } from '../scripts/build-package';
import { miniPackage, restamp } from './package-kit';
import { both, lastMarks, navHooks, navKit, newPm2, pkg, portArgs, runNav, shipThree, WIN } from './package-nav-kit';
import { spawnSync } from 'node:child_process';
import { routeAddress } from '../src/util/hub-tls';

navHooks();

describe('설치 내비게이터(install-hub.ps1)', { skip: !WIN && 'Windows PowerShell 5.1 만' }, () => {
  test('② 처음부터 → 다시 돌리기(모두 ✅) → -Check → 판 올리기 — 이 PC 만 · 진짜 허브 · 가짜 pm2', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('first');
    const at = join(k.root, 'downloads');
    const t1 = shipThree(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } });
    const ports = await portArgs();
    const calls = () => pm2.read().calls.map((c) => c.join(' '));
    const here = join(at, a.name);

    // 처음 — 답 없음(EOF) = 기본값: 풀기 Y · LAN N · Run 키 Y · Claude Code Y
    const r1 = await runNav(t1.nav, ports, env);
    assert.equal(r1.code, 0, both(r1));
    // 처음 = 6 ➡️(새 설치로 간다) · 13 ➡️(사람 몫 — Claude Code 다시 시작) · 나머지 ✅
    for (const [n, m] of lastMarks(r1.out, 14)) assert.equal(m, n === 6 || n === 13 ? '➡️' : '✅', `${n} 단계 = ${m}\n${r1.out}`);
    assert.match(r1.out, new RegExp(`✅ +3 Node — v${process.versions.node.split('.')[0]}\\.`));
    assert.match(r1.out, /➡️ +8 설치 — node .*install\.cjs --yes --local --port-mcp/);
    assert.match(r1.out, /✅ +11 이 PC 의 Claude Code — 붙였다/);
    assert.match(r1.out, /✅ +14 확인 — \/health — 커밋 ccccccc · tls · boot package/);
    assert.match(r1.out, /➡️ +13 첫 MCP 로그인 — Claude Code 다시 시작/, '할 일(➡️) = Claude Code 다시 시작');
    // 끝에 다시 모은 할 일엔 머리가 있다(없으면 13 줄이 한 번 더 나온 것처럼 보였다 — 12-05 실기기)
    assert.match(r1.out, /남은 일 — 위 단계에서 모음:\r?\n➡️ +13 첫 MCP 로그인/, `끝 목록 머리:\n${r1.out}`);
    const envText = readFileSync(join(here, '.env'), 'utf8');
    assert.match(envText, /^HUB_HOST=127\.0\.0\.1$/m, '기본값 = 이 PC 만');
    assert.ok(envText.includes(`HUB_DATA_DIR=${join(k.localAppData, 'mcphub', 'data').replace(/\\/g, '/')}`), `기본 자리 = 시험 LOCALAPPDATA:\n${envText}`);
    const run1 = readFileSync(k.runFile, 'utf8');
    assert.match(JSON.parse(run1)['MCPHub-pm2-resurrect'], /-WindowStyle Hidden .*pm2\.cmd' resurrect"$/, 'Run 키 = pm2 resurrect(숨은 창)');
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [`start ${join(here, 'ecosystem.config.js')} --only mcp-hub`, `start ${join(here, 'ecosystem.config.js')} --only hub-ui`, 'save']);
    assert.ok(!calls().some((c) => c.startsWith('restart')), 'pm2 restart');
    const settings = JSON.parse(readFileSync(join(k.home, '.claude', 'settings.json'), 'utf8')) as { env: Record<string, string> };
    assert.match(settings.env.NODE_EXTRA_CA_CERTS, /mcphub-ca\.pem$/, '이 PC 의 Claude Code(가짜 HOME) 설정');
    assert.ok(existsSync(join(k.root, 'trust.log')), '신뢰 저장소 = 가짜 명령으로');
    assert.deepEqual(k.calls(), [], 'Node · pm2 · openssl 이 있으면 winget · npm 을 부르지 않는다');
    const log = join(at, 'install-hub.log');
    assert.match(readFileSync(log, 'utf8'), /✅ 종료 0 — 끝/);
    assert.deepEqual(readdirSync(join(k.root, 'temp')).filter((f) => f.startsWith('mcphub-setup-hub-tls-')), [], '받은 설정 스크립트를 남겼다');

    // 다시 — 모두 ✅ · pm2 무변화 · Run 키 그대로
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r2 = await runNav(t1.nav, ports, env);
    assert.equal(r2.code, 0, both(r2));
    for (const [n, m] of lastMarks(r2.out, 14)) assert.equal(m, '✅', `다시 돌리기 ${n} 단계 = ${m}\n${r2.out}`);
    assert.match(r2.out, /✅ +2 풀기 — 이미 풀었다/);
    assert.match(r2.out, /\? 다시 띄울까요\?.*\[y\/N\] → N/, '다시 띄우기 기본 = N');
    assert.match(r2.out, /✅ +9 로그온 띄우기 — 있다/);
    assert.match(r2.out, /✅ +11 이 PC 의 Claude Code — 이미 이 허브에 붙어 있다/);
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [], `다시 돌리기가 pm2 를 바꿨다: ${calls().join(' / ')}`);
    assert.equal(readFileSync(k.runFile, 'utf8'), run1, 'Run 키를 다시 썼다');

    // -Check — 아무것도 안 바꾼다(로그 · .env · pm2 · 설치기)
    const logSize = statSync(log).size;
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r3 = await runNav(t1.nav, ['-Check', ...ports], env);
    assert.equal(r3.code, 0, both(r3));
    assert.match(r3.out, /점검만/);
    assert.ok(!r3.out.includes('MCP Agent Hub 꾸러미 설치 —'), '-Check 가 설치기를 불렀다');
    assert.equal(statSync(log).size, logSize, '-Check 가 로그를 썼다');
    assert.equal(readFileSync(join(here, '.env'), 'utf8'), envText, '-Check 가 .env 를 바꿨다');
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [], '-Check 가 pm2 를 바꿨다');

    // 판 올리기 — 둘째 꾸러미(커밋 다름 · SQL 하나 더)를 같은 폴더로 옮겨 그 내비게이터를 돌린다(기본값 Y)
    const { dir: bDir } = await miniPackage('second', { hub: true });
    writeFileSync(join(bDir, 'drizzle', '9999_nav_up.sql'), 'CREATE TABLE IF NOT EXISTS nav_up (x INTEGER);\n');
    const bStamp = restamp(bDir, { commit: 'd'.repeat(40) });
    const bName = packageName(bStamp);
    const t2 = shipThree(bDir, at, bName);
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r4 = await runNav(t2.nav, ports, env);
    assert.equal(r4.code, 0, both(r4));
    const there = join(at, bName);
    assert.match(r4.out, /\? 판 올리기로 갈까요\?.*\[Y\/n\] → Y/);
    assert.match(r4.out, new RegExp(`➡️ +8 설치 — node .*install\\.cjs --yes .*--upgrade-from ${here.replace(/\\/g, '\\\\')}`));
    assert.match(r4.out, /✅ +7 설치 꼴 — 건너뜀 — 옛 \.env 그대로/);
    assert.match(r4.out, /✅ +14 확인 — \/health — 커밋 ddddddd/);
    assert.deepEqual(
      calls().filter((c) => !c.startsWith('jlist')),
      ['delete hub-ui', 'delete mcp-hub', `start ${join(there, 'ecosystem.config.js')} --only mcp-hub`, `start ${join(there, 'ecosystem.config.js')} --only hub-ui`, 'save'],
    );
    assert.ok(pm2.read().apps.every((x) => x.cwd === there), '앱이 새 폴더로');
    assert.ok(existsSync(join(k.localAppData, 'mcphub', 'data', 'backups', `hub.db.pre-${bStamp.version}-ddddddd`)), 'DB 백업');
    assert.ok(existsSync(join(here, 'stamp.json')), '옛 폴더를 지웠다');
  });

  test('⑫ -Lang en 처음부터 — 설치기(install.cjs) 글까지 한글 0(내비게이터가 HUB_SCRIPT_LANG 으로 넘긴다) · .env HUB_LANG=en · 끝 목록 머리(12-05 · 1c)', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('lang-en');
    const at = join(k.root, 'downloads');
    const t1 = shipThree(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } }); // HUB_SCRIPT_LANG=ko — -Lang 이 이긴다
    const r = await runNav(t1.nav, ['-Lang', 'en', ...(await portArgs())], env);
    assert.equal(r.code, 0, both(r));
    const HANGUL = /[ㄱ-ㆎ가-힣]/;
    assert.deepEqual(both(r).split('\n').filter((l) => HANGUL.test(l)), [], `-Lang en 인데 한글 줄:\n${both(r)}`);
    assert.match(r.out, /MCP Agent Hub package install — /, '설치기 글 = en');
    assert.match(r.out, /CA fingerprint \(SHA-256\) [0-9A-F:]{95}/, '인증서 = 영어 요약(도구의 한국어 출력 대신)');
    assert.match(r.out, /Still to do — gathered from the steps above:\r?\n➡️ /, `끝 목록 머리:\n${r.out}`);
    const envText = readFileSync(join(at, a.name, '.env'), 'utf8');
    assert.match(envText, /^HUB_LANG=en$/m, `허브 언어 = 설치 언어:\n${envText}`);
    assert.ok(!HANGUL.test(envText), `.env 주석이 한국어:\n${envText}`);

    // 깔린 허브의 언어(12-07 소유자 "설치 때 고른 언어") — -Lang · HUB_SCRIPT_LANG 없이 꾸러미 .env 의 HUB_LANG 을 Windows 표시 언어보다 먼저
    //   (이 PC 표시 언어 = ko 면 en 이 가르고 · en 이면 마지막 ko 가 가른다)
    const envNoLang = k.env({ pm2, extra: { HUB_SCRIPT_LANG: '' } });
    const hangul = (s: string) => s.split('\n').filter((l) => HANGUL.test(l));
    const c1 = await runNav(t1.nav, ['-Check'], envNoLang);
    assert.match(c1.out, /✅ +0 Package — /, `이 폴더 꾸러미 .env = en 인데:\n${c1.out}`);
    assert.deepEqual(hangul(c1.out), [], `이 폴더 꾸러미 .env = en 인데 한글:\n${c1.out}`);
    // 판 올리기 — 새 꾸러미 폴더엔 아직 .env 가 없다 → pm2 dump(PM2_HOME = 시험 자리)가 가리키는 꾸러미 폴더(도장 있음)의 .env
    const b = await pkg('lang-next', { commit: 'e'.repeat(40) });
    const t2 = shipThree(b.dir, join(k.root, 'next'), b.name);
    mkdirSync(envNoLang.PM2_HOME, { recursive: true });
    writeFileSync(join(envNoLang.PM2_HOME, 'dump.pm2'), JSON.stringify([{ name: 'mcp-hub', pm_cwd: join(at, a.name) }, { name: 'hub-ui', pm_cwd: join(at, a.name) }]));
    const c2 = await runNav(t2.nav, ['-Check'], envNoLang);
    assert.match(c2.out, /✅ +0 Package — /, `pm2 dump 의 옛 꾸러미 .env = en 인데:\n${c2.out}`);
    assert.deepEqual(hangul(c2.out), [], `pm2 dump 의 옛 꾸러미 .env = en 인데 한글:\n${c2.out}`);
    const envFile = join(at, a.name, '.env');
    writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^HUB_LANG=en$/m, 'HUB_LANG=ko'));
    const c3 = await runNav(t2.nav, ['-Check'], envNoLang);
    assert.match(c3.out, /✅ +0 꾸러미 — /, `pm2 dump 의 옛 꾸러미 .env = ko 인데:\n${c3.out}`);
  });

  test('⑭ LAN · 진짜 허브 · 서버 인증서 ↔ 이 PC 의 주소 — ✅ → 인증서에 없으면 14 ⚠️ · 남은 일 · 붙는 줄 없음 → 고치는 줄 그대로 = ✅ (12-08 실기기)', async (t) => {
    const route = await routeAddress();
    if (!route) return t.skip('기본 경로 없음 — 이 PC 의 주소를 못 잰다');
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('san');
    const at = join(k.root, 'downloads');
    const t1 = shipThree(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } });
    const ports = await portArgs();
    const api = ports[3];
    const here = join(at, a.name);
    const ip = route.replace(/\./g, '\\.');
    const tool = (...args: string[]) => {
      const r = spawnSync(process.execPath, args, { cwd: here, env, encoding: 'utf8', timeout: 120_000 });
      assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`);
    };
    const certLine = (out: string) => out.split('\n').find((l) => / +14 확인 — 인증서 — /.test(l)) ?? '(없음)';

    // 처음 — LAN · -Yes(첫 계정이 남아 5) · 설치가 만든 인증서엔 이 PC 의 주소가 있다
    const r1 = await runNav(t1.nav, ['-Yes', '-Lan', ...ports], env);
    assert.equal(r1.code, 5, both(r1));
    assert.match(certLine(r1.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r1));
    assert.match(r1.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), `붙는 줄 = 허브가 잰 이 PC 의 주소:\n${r1.out}`);

    // 주소가 바뀐 것처럼 — 서버 인증서 = 옛 주소(예시 대역) + 루프백(CA 그대로 · 12-08 = SAN 에 옛 주소만) · 다시 띄운다
    tool('tools/make-hub-tls.cjs', '--renew-server', '--loopback-only', '--ip', '192.0.2.10');
    tool('install.cjs', '--yes', '--relaunch');
    const r2 = await runNav(t1.nav, ['-Check', ...ports], env);
    assert.equal(r2.code, 5, both(r2));
    assert.match(certLine(r2.out), new RegExp(`^⚠️ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 없다\\(주소가 바뀌었나 — DHCP\\)$`), both(r2));
    const fix = 'node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch';
    assert.ok(r2.out.includes(`14 확인 — 인증서에 이 PC 의 주소 ${route} 넣기 — 꾸러미 폴더에서 ${fix}(CA 그대로 · 다른 PC 무변화)`), `남은 일에 고치는 줄:\n${r2.out}`);
    assert.ok(!r2.out.includes('다른 PC 를 붙이는 한 줄') && !r2.out.includes('192.0.2.10:'), `인증서의 옛 주소로 붙는 줄을 냈다(12-08):\n${r2.out}`);
    assert.ok(r2.out.includes(`다른 PC: 붙이는 줄을 내지 않는다 — 인증서에 이 PC 의 주소 ${route} 가 없다(위 14 인증서 ⚠️ 먼저)`), r2.out);

    // 남은 일의 고치는 줄 그대로(꾸러미 폴더에서) → ✅ · 붙는 줄이 돌아온다
    tool('tools/make-hub-tls.cjs', '--renew-server');
    tool('install.cjs', '--yes', '--relaunch');
    const r3 = await runNav(t1.nav, ['-Check', ...ports], env);
    assert.match(certLine(r3.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r3));
    assert.match(r3.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), r3.out);

    // SAN 의 첫 LAN 주소가 이 PC 의 주소가 아닐 때(가상 어댑터 · 옛 주소가 앞) — 붙는 줄은 허브가 잰 주소로(SAN 첫 주소가 아니라)
    tool('tools/make-hub-tls.cjs', '--renew-server', '--loopback-only', '--ip', `192.0.2.10,${route}`);
    tool('install.cjs', '--yes', '--relaunch');
    const r4 = await runNav(t1.nav, ['-Check', ...ports], env);
    assert.match(certLine(r4.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r4));
    assert.match(r4.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), r4.out);
    assert.ok(!r4.out.includes('192.0.2.10:'), `붙는 줄이 SAN 의 첫 주소(이 PC 아님)를 썼다:\n${r4.out}`);
  });
});
