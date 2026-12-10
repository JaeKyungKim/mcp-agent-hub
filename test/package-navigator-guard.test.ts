// 개발자용 설치 내비게이터(scripts/package/install-hub.ps1 · 리포트 #3346 · 11-28 소유자 "권고대로 시작") — Windows PowerShell 5.1 로 진짜로 돌린다 — 덮지 않기 · 코드
//   ⑥ pm2 의 허브가 다른 폴더(꾸러미 아님) = 3 — pm2 를 읽기만 · 설치기 안 부름 · ping 이 띄운 데몬(오래 사는 자식)을 기다리지 않는다(12-01)
//   ⑦ LAN 첫 계정 · 첫 기기 코드 — 사람 화면(HUB_NAV_TTY=1)에만 크게 · /setup 을 연다 · 로그 · 요약엔 없다 · -Yes 면 화면에도 없다(파일 자리만)
//   ⑩ pm2 의 허브가 옛 꾸러미 폴더인데 그 폴더가 지워졌다(도장 없음 · 폴더 없음) = 3 — "같은 이름 아님" 이 아니라 그 까닭 · 옛 앱 내리기 ·
//      pm2 가 쥔 지난 설정으로 다시 돌릴 줄(12-01 ④ 실기기)
//   ⑬ pm2 목록이 비었는데 저장된 목록(dump.pm2)의 허브가 옛 꾸러미(같은 이름 · 도장) = 판 올리기(12-08 리뷰 I4 — 로그온 띄우기 없이 다시 켠 PC 가
//      새 설치로 갔다) · -Check = ⚠️ 6 + 할 일 --upgrade-from · 읽기만 · 그 폴더에 도장이 없으면 옛 길(새 설치) 그대로
//   나눈 까닭 = 돌연변이마다 지키는 시험 파일만 돌린다(test/mutations/package-nav.ts) · 도구 = test/package-nav-kit.ts
//   ① ⑤ ⑧ = test/package-navigator.test.ts · ② ⑫ = -flow · ③ ④ ⑨ = -prereq · ⑥ ⑦ ⑩ ⑬ = -guard
// ⛔ 진짜 pm2 · winget · Run 키 · 신뢰 저장소 · 브라우저 · %LOCALAPPDATA%\mcphub · ~/.claude 를 부르지 않는다(test/package-nav-kit.ts 머리).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { packageName } from '../scripts/build-package';
import { both, navHooks, navKit, navTemp, newPm2, pkg, portArgs, runNav, shipThree, WIN } from './package-nav-kit';
import { killPid, PKG_VERSION } from './package-kit';

navHooks();

describe('설치 내비게이터(install-hub.ps1)', { skip: !WIN && 'Windows PowerShell 5.1 만' }, () => {
  test('⑥ pm2 의 허브가 다른 폴더(꾸러미 아님 — 실행 폴더 같은 것) = 3 — 읽기만 · 설치기 안 부름 · 데몬을 띄운 ping 을 끝까지 기다리지 않는다', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('other');
    const t = shipThree(a.dir, join(k.root, 'dl'), a.name);
    const live = navTemp('pkg-nav-live-');
    pm2.seed([{ name: 'mcp-hub', cwd: live }]);
    // 데몬이 없던 PC(12-01 ④ 실기기): ping 이 데몬(오래 사는 떨어진 자식)을 띄운다 — Start-Process -Wait 는 자손까지 기다려 4단계에서 멈췄다
    const daemonPid = join(k.root, 'daemon.pid');
    const env = k.env({ pm2, extra: { FAKE_PM2_PING_DAEMON_MS: '600000', FAKE_PM2_PING_PID: daemonPid } });
    let r: Awaited<ReturnType<typeof runNav>>;
    try {
      r = await runNav(t.nav, ['-Yes'], env, '', 150_000);
    } finally {
      if (existsSync(daemonPid)) killPid(Number(readFileSync(daemonPid, 'utf8')));
    }
    assert.ok(existsSync(daemonPid), 'ping 이 데몬을 안 띄웠다 — 이 시험이 멈춤을 재지 못한다');
    assert.equal(r.code, 3, `데몬을 띄운 ping 에서 멈췄다(시간 초과 = null)\n${both(r)}`);
    assert.match(r.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 다른 폴더의 것이다.*덮지 않는다/);
    assert.deepEqual([...new Set(pm2.read().calls.map((c) => c[0]))], ['jlist'], 'pm2 를 읽기 말고 불렀다');
    assert.ok(!existsSync(join(k.root, 'dl', a.name, '.env')), '설치기를 불렀다');
  });
  test('⑦ LAN 첫 계정 · 첫 기기 코드 — 사람 화면에만 크게 · /setup 을 연다 · 로그 · 요약엔 없다 · -Yes 면 화면에도 없다', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('lan');
    const at = join(k.root, 'dl');
    const t = shipThree(a.dir, at, a.name);
    const keys = join(k.localAppData, 'mcphub', 'keys');
    mkdirSync(keys, { recursive: true });
    const code = 'ABCDE-FGHJK';
    const dev = 'KMNPQ-RSTUV';
    writeFileSync(join(keys, 'setup-code.txt'), `${code}\n`);
    writeFileSync(join(keys, 'device-code.txt'), `${dev}\n`);
    const ports = await portArgs();
    const api = ports[3];
    // 가짜 "브라우저 열기" 가 등록을 끝낸 것처럼 setup-code.txt 를 지운다(허브가 등록 뒤 지우는 것과 같은 결과)
    const env = k.env({ pm2, extra: { HUB_NAV_TTY: '1', NAVFAKE_OPEN_DELETE: join(keys, 'setup-code.txt') } });
    // 답: 풀기 Y · LAN y · Run 키 Y · (12) Enter · (13) Enter
    const r = await runNav(t.nav, ports, env, '\ny\n\n\n\n');
    const spaced = (c: string) => c.split('').join(' ');
    assert.match(r.out, /✅ +7 설치 꼴 — LAN/, both(r));
    assert.ok(r.out.includes(spaced(code)), `첫 계정 코드를 화면에 안 보였다:\n${r.out}`);
    assert.ok(r.out.includes(spaced(dev)), '첫 기기 코드를 화면에 안 보였다');
    assert.match(r.out, /✅ +12 첫 계정 — 계정을 만들었다/);
    assert.match(r.out, /✅ +13 첫 MCP 로그인 — 사람이 끝냈다고 했다/);
    assert.deepEqual(k.calls().filter((c) => c[0] === 'open'), [['open', `https://127.0.0.1:${api}/setup`]], '/setup 을 이 PC 주소 이름(127.0.0.1)으로 연다');
    const log = readFileSync(join(at, 'install-hub.log'), 'utf8');
    for (const c of [code, dev, spaced(code), spaced(dev), code.replace('-', ''), dev.replace('-', '')]) assert.ok(!log.includes(c), `로그에 코드(${c})가 있다`);
    const summary = r.out.slice(r.out.search(/➡️ +15 요약/));
    assert.ok(summary.length > 0 && !summary.includes(spaced(code)) && !summary.includes(spaced(dev)) && !summary.includes(code) && !summary.includes(dev), '요약에 코드가 있다');

    // -Yes(에이전트) — 코드를 화면에도 안 싣는다 · 파일 자리만 · 등록이 남았으면 ⚠️(5)
    writeFileSync(join(keys, 'setup-code.txt'), `${code}\n`);
    const r2 = await runNav(t.nav, ['-Yes', ...ports], env);
    assert.equal(r2.code, 5, both(r2));
    assert.ok(!r2.out.includes(code) && !r2.out.includes(spaced(code)) && !r2.out.includes(dev), `-Yes 인데 코드를 보였다:\n${r2.out}`);
    assert.match(r2.out, /⚠️ +12 첫 계정 — 계정이 아직 없다 — 사람이 이 PC 에서: .*setup-code\.txt\(이 화면엔 안 보인다\)/);
    assert.equal(k.calls().filter((c) => c[0] === 'open').length, 1, '-Yes 인데 브라우저를 열었다');
  });
  test('⑩ pm2 의 허브가 옛 꾸러미 폴더인데 그 폴더가 지워졌다 = 3 — 도장 없음 · 폴더 없음을 그대로 · 옛 앱 내리기 · 지난 설정으로 다시 돌릴 줄 · 읽기만', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('gone');
    const at = join(k.root, 'dl');
    const t = shipThree(a.dir, at, a.name);
    // 옛 꾸러미 폴더 = 새 것 옆 · 같은 이름 꼴(커밋만 다름) · 지우다 멈춘 찌꺼기(허브가 쥔 .node 만 남음 · 도장 · .env 없음)
    const old = join(at, packageName({ ...a.stamp, commit: 'abcdef0'.padEnd(40, '0') }));
    mkdirSync(join(old, 'node_modules', 'better-sqlite3', 'build', 'Release'), { recursive: true });
    writeFileSync(join(old, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'), 'x');
    const last = { HUB_HOST: '0.0.0.0', PORT_MCP: '4100', PORT_API: '4101', PORT_UI: '5200', HUB_DATA_DIR: 'C:/hub data/mcphub/data', HUB_KEYS_DIR: 'C:/hub data/mcphub/keys', LOG_DIR: 'C:/hub data/mcphub/logs' };
    pm2.seed([
      { name: 'mcp-hub', cwd: old, env: last },
      { name: 'hub-ui', cwd: old, env: { PORT_UI: '5200' } },
    ]);
    const env = k.env({ pm2 });
    const r = await runNav(t.nav, ['-Yes'], env);
    assert.equal(r.code, 3, both(r));
    assert.match(r.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 옛 꾸러미 폴더\(.+\)의 것인데 그 폴더에 꾸러미 도장\(stamp\.json\)이 없다 — 지워졌거나 깨졌다/);
    assert.doesNotMatch(r.out, /같은 이름의 꾸러미 폴더가 아니다/, '옛 꾸러미 폴더를 "다른 폴더" 로 안내했다');
    assert.match(r.out, /➡️ +6 이미 깔렸나 — 사람이: pm2\.cmd delete hub-ui · pm2\.cmd delete mcp-hub/);
    const again = '-Lan -PortMcp 4100 -PortApi 4101 -PortUi 5200 -Data "C:/hub data/mcphub/data" -Keys "C:/hub data/mcphub/keys" -Logs "C:/hub data/mcphub/logs"';
    assert.ok(r.out.includes(`그다음 새 설치(pm2 가 쥔 지난 설정 그대로): powershell -NoProfile -ExecutionPolicy Bypass -File .\\install-hub.ps1 ${again}`), `지난 설정으로 다시 돌릴 줄이 없다:\n${r.out}`);
    assert.deepEqual([...new Set(pm2.read().calls.map((c) => c[0]))], ['jlist'], 'pm2 를 읽기 말고 불렀다');
    assert.ok(!existsSync(join(at, a.name, '.env')), '설치기를 불렀다');

    // 폴더째 없다 — 같은 안내 · 까닭만 "그 폴더가 없다"
    rmSync(old, { recursive: true, force: true });
    const r2 = await runNav(t.nav, ['-Yes'], env);
    assert.equal(r2.code, 3, both(r2));
    assert.match(r2.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 옛 꾸러미 폴더\(.+\)의 것인데 그 폴더가 없다 — 지워졌거나 깨졌다/);
    assert.ok(r2.out.includes(again), r2.out);
  });

  test('⑬ pm2 목록이 비었는데 저장된 목록(dump)의 허브가 옛 꾸러미 = 판 올리기(-Check = ⚠️ 6 · 할 일 --upgrade-from · 읽기만) · 그 폴더에 도장이 없으면 새 설치 그대로(12-08 리뷰 I4)', async () => {
    const k = navKit();
    const pm2 = newPm2(); // 목록 = 빈 것(로그온 띄우기 없이 다시 켠 PC)
    const a = await pkg('dump-new');
    const at = join(k.root, 'dl');
    const t = shipThree(a.dir, at, a.name);
    cpSync(a.dir, join(at, a.name), { recursive: true }); // 이미 풀었다(-Check 는 풀지 않는다)
    const o = await pkg('dump-old', { commit: 'abcdef0'.padEnd(40, '0') });
    writeFileSync(join(o.dir, '.env'), 'HUB_HOST=0.0.0.0\n');
    mkdirSync(join(k.root, 'pm2home'), { recursive: true });
    writeFileSync(join(k.root, 'pm2home', 'dump.pm2'), JSON.stringify([{ name: 'mcp-hub', pm_cwd: o.dir }, { name: 'hub-ui', pm_cwd: o.dir }]));
    const env = k.env({ pm2 });
    const r = await runNav(t.nav, ['-Check'], env);
    assert.equal(r.code, 5, both(r));
    assert.match(r.out, /⚠️ +6 이미 깔렸나 — pm2 에 앱이 없다 · 저장된 pm2 목록\(dump\)의 허브는 옛 꾸러미 /, `저장된 목록을 안 봤다:\n${r.out}`);
    assert.ok(r.out.includes(`옛 꾸러미 ${o.dir}(${PKG_VERSION} · abcdef0)의 것이다`), r.out);
    assert.ok(r.out.includes(`--upgrade-from ${o.dir})`), `할 일에 판 올리기가 없다:\n${r.out}`);
    assert.match(r.out, /✅ +7 설치 꼴 — 건너뜀 — 옛 \.env 그대로\(받는 주소 0\.0\.0\.0\)/, '옛 .env 를 잇는다');
    assert.doesNotMatch(r.out, /새 설치 — pm2 에 허브가 없다/);
    assert.deepEqual([...new Set(pm2.read().calls.map((c) => c[0]))], ['jlist'], 'pm2 를 읽기 말고 불렀다');
    assert.ok(!existsSync(join(at, a.name, '.env')), '-Check 가 설치기를 불렀다');

    // 저장된 목록의 폴더에 도장이 없다 — 옛 길(새 설치) 그대로
    rmSync(join(o.dir, 'stamp.json'));
    const r2 = await runNav(t.nav, ['-Check'], env);
    assert.match(r2.out, /6 이미 깔렸나 — 새 설치 — pm2 에 허브가 없다 · 이 폴더에 설정이 없다/, both(r2));
  });
});
