// 개발자용 설치 내비게이터(scripts/package/install-hub.ps1 · 리포트 #3346 · 11-28 소유자 "권고대로 시작") — Windows PowerShell 5.1 로 진짜로 돌린다.
//   ① 시험 전제 — 길(PATH)에 진짜 winget · 진짜 pm2 가 없다 · npm.cmd 는 가짜가 앞 · 진짜 기본 자리(%LOCALAPPDATA%\mcphub)는 시험 앞뒤로 같다
//   ⑤ 대조 · 자리 — sha256 다름 = 2(풀지 않음) · 짝 zip 없음 = 2 · 같은 이름에 다른 도장 폴더 = 3(덮지 않음) · 풀기 전 -Check = 5(아무것도 안 씀)
//   ⑧ 꾸러미를 만들 때 내비게이터 — 이름 자리 한 번 · BOM · 이름 모양(navigatorBytes) · 저장소 파일 모양(BOM · CR 없음 · Main 감싸기)
//   ⑪ PowerShell 7 창에서 불려도 — PS7 의 모듈 자리를 물려받아도 5.1 모듈(Get-FileHash)을 싣는다(12-02 CI 러너의 pwsh · 가짜 PS7 Utility 모듈로 재현)
//   나눈 까닭 = 돌연변이마다 지키는 시험 파일만 돌린다(test/mutations/package-nav.ts) · 도구 = test/package-nav-kit.ts
//   ① ⑤ ⑧ ⑪ = test/package-navigator.test.ts · ② ⑫ = -flow · ③ ④ ⑨ = -prereq · ⑥ ⑦ = -guard
// ⛔ 진짜 pm2 · winget · Run 키 · 신뢰 저장소 · 브라우저 · %LOCALAPPDATA%\mcphub · ~/.claude 를 부르지 않는다(test/package-nav-kit.ts 머리).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { navigatorBytes } from '../scripts/build-package';
import { both, firstOnPath, NAV_SRC, navHooks, navKit, newPm2, NODE_DIR, pkg, POWERSHELL, runNav, shipThree, SYS32, WIN } from './package-nav-kit';

navHooks();

describe('설치 내비게이터(install-hub.ps1)', { skip: !WIN && 'Windows PowerShell 5.1 만' }, () => {
  test('① 시험 전제 — 길에 진짜 winget · pm2 가 없다 · npm.cmd 는 가짜가 앞 · 길 칸 하나 · 시험 자리', () => {
    const k = navKit();
    const pm2 = newPm2();
    const e = k.env({ pm2 });
    assert.deepEqual(Object.keys(e).filter((x) => x.toLowerCase() === 'path'), ['PATH'], '길 칸이 둘이다(원래 Path 가 남았다)');
    const rest = [NODE_DIR, SYS32].join(';');
    assert.equal(firstOnPath('winget', rest), null, 'node 폴더 · System32 에 winget 이 있다 — 진짜 winget 을 부를 수 있다');
    assert.equal(firstOnPath('pm2', rest), null, 'node 폴더 · System32 에 pm2 가 있다 — 진짜 pm2(라이브 데몬)를 부를 수 있다');
    assert.equal(firstOnPath('npm', e.PATH), join(k.tools, 'npm.cmd'), '진짜 npm.cmd 가 가짜보다 앞이다');
    assert.equal(firstOnPath('winget', e.PATH), join(k.tools, 'winget.cmd'));
    assert.equal(firstOnPath('pm2', e.PATH), join(pm2.bin, 'pm2.cmd'));
    for (const key of ['LOCALAPPDATA', 'APPDATA', 'TEMP', 'HUB_SETUP_HOME', 'HUB_NAV_PATH_FILE', 'HUB_NAV_RUN_FILE', 'HUB_NAV_OPEN', 'HUB_TRUST_CMD', 'HUB_TRUST_CHECK_CMD'])
      assert.ok(e[key] && e[key].startsWith(k.root), `${key} 가 시험 자리가 아니다: ${e[key]}`);
    assert.equal(e.HUB_SETUP_CLAUDE, 'none');
    assert.ok(!('HUB' in e) && !('HUB_EXPECT_FP' in e), '셸의 HUB · 지문이 넘어간다');
  });
  test('⑤ 대조 · 자리 — sha256 다름 = 2 · 짝 zip 없음 = 2 · 다른 도장 폴더 = 3(덮지 않음) · 풀기 전 -Check = 5(아무것도 안 씀)', async () => {
    const k = navKit();
    const a = await pkg('verify');
    const at = join(k.root, 'dl');
    const t = shipThree(a.dir, at, a.name);
    const env = k.env({});

    const c = await runNav(t.nav, ['-Check'], env);
    assert.equal(c.code, 5, both(c));
    assert.match(c.out, /⚠️ +2 풀기 — 아직 안 풀었다/);
    assert.ok(!existsSync(join(at, a.name)) && !existsSync(join(at, 'install-hub.log')), '-Check 가 풀었거나 로그를 썼다');

    const good = readFileSync(t.sha, 'utf8');
    writeFileSync(t.sha, `${'0'.repeat(64)}  ${a.name}.zip\n`);
    const r1 = await runNav(t.nav, [], env);
    assert.equal(r1.code, 2, both(r1));
    assert.match(r1.out, /🔴 +1 대조 — sha256 이 다르다.*아무것도 풀지 않았다/);
    assert.ok(!existsSync(join(at, a.name)), 'sha256 이 다른데 풀었다');
    writeFileSync(t.sha, good);

    mkdirSync(join(at, a.name));
    writeFileSync(join(at, a.name, 'stamp.json'), '{}\n');
    const r2 = await runNav(t.nav, [], env);
    assert.equal(r2.code, 3, both(r2));
    assert.match(r2.out, /🔴 +2 풀기 — .* 가 이미 있는데 도장이 이 압축과 다르다/);
    assert.deepEqual(readdirSync(join(at, a.name)), ['stamp.json'], '다른 도장의 폴더를 덮었다');

    const other = join(k.root, 'other');
    mkdirSync(other);
    writeFileSync(join(other, 'install-hub.ps1'), navigatorBytes(readFileSync(NAV_SRC), 'mcphub-9.9.9-0000000-win32-x64'));
    const r3 = await runNav(join(other, 'install-hub.ps1'), [], env);
    assert.equal(r3.code, 2, both(r3));
    assert.match(r3.out, /🔴 +0 꾸러미 — 꾸러미 압축이 없다 — mcphub-9\.9\.9-0000000-win32-x64\.zip/);
  });

  test('⑪ PowerShell 7 창에서 불려도 — PS7 의 모듈 자리(PSModulePath)를 물려받아도 5.1 모듈(Get-FileHash)을 싣는다(12-02 CI 러너의 pwsh)', async () => {
    const k = navKit();
    const a = await pkg('ps7');
    const t = shipThree(a.dir, join(k.root, 'dl'), a.name);
    // PS7 의 Microsoft.PowerShell.Utility 꼴(Core 판 · 5.1 Utility 의 명령을 모두 내보낸다고 적힌 것 — 진짜 PS7 처럼)을 5.1 자리보다 앞에 —
    // 이 PC 에 PS7 이 없어도 러너와 같은 실패가 난다(몇 개만 적으면 내비게이터가 먼저 부른 다른 명령이 5.1 모듈을 실어 실패가 안 난다)
    const names = spawnSync(POWERSHELL, ['-NoProfile', '-Command', "(Get-Module -ListAvailable Microsoft.PowerShell.Utility | Select-Object -First 1).ExportedCommands.Keys -join ','"], {
      encoding: 'utf8',
      windowsHide: true,
    })
      .stdout.trim()
      .split(',')
      .filter(Boolean);
    assert.ok(names.includes('Get-FileHash') && names.length > 50, `5.1 Utility 명령 목록: ${names.length}`);
    const ps7 = join(k.root, 'pwsh', 'PowerShell', '7', 'Modules');
    const util = join(ps7, 'Microsoft.PowerShell.Utility');
    mkdirSync(util, { recursive: true });
    writeFileSync(
      join(util, 'Microsoft.PowerShell.Utility.psd1'),
      [
        '@{',
        'GUID="1DA87E53-152B-403E-98DC-74D7B4D63D59"',
        'ModuleVersion="7.0.0.0"',
        'CompatiblePSEditions = @("Core")',
        'PowerShellVersion="3.0"',
        `CmdletsToExport = ${names.map((n) => `"${n}"`).join(', ')}`,
        'FunctionsToExport = @()',
        'NestedModules="Microsoft.PowerShell.Commands.Utility.dll"',
        '}',
        '',
      ].join('\r\n'),
    );
    const env = k.env({});
    // pwsh 가 자식에게 주는 꼴 = PS7 자리 뒤에 5.1 자리(5.1 자리가 빠져 있으면 5.1 이 제 자리를 앞에 다시 넣어 실패가 안 난다)
    const win = process.env.SystemRoot ?? 'C:\\Windows';
    const ps51 = [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'WindowsPowerShell', 'Modules'), join(win, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules')];
    for (const x of Object.keys(env)) if (x.toLowerCase() === 'psmodulepath') delete env[x];
    env.PSModulePath = [ps7, ...ps51].join(';');
    const c = await runNav(t.nav, ['-Check'], env);
    assert.doesNotMatch(both(c), /Get-FileHash/, `5.1 모듈을 못 실었다:\n${both(c)}`);
    assert.equal(c.code, 5, both(c));
    assert.match(c.out, /✅ +1 대조 — sha256/);
  });
  test('⑧ 꾸러미를 만들 때 — navigatorBytes(이름 자리 한 번 · BOM · 이름 모양) · 저장소 파일(BOM · CR 없음 · Main 감싸기 · 자리 한 번)', () => {
    const src = readFileSync(NAV_SRC);
    assert.deepEqual([...src.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM 이 없다 — Windows PowerShell 5.1 이 한글을 ANSI 로 읽는다');
    const text = src.toString('utf8');
    assert.ok(!text.includes('\r'), 'CR 이 있다(저장소 = LF)');
    assert.equal(text.split("'__HUB_PKG_NAME__'").length - 1, 1, '이름 자리는 한 번');
    const lines = text.trimEnd().split('\n');
    assert.equal(lines.at(-1), 'Main', '맨 끝 줄에서만 Main 을 부른다(잘림 방지)');
    assert.ok(lines.includes('function Main {'));
    const out = navigatorBytes(src, 'mcphub-1.2.3-abcdef0-win32-x64');
    assert.deepEqual([...out.subarray(0, 3)], [0xef, 0xbb, 0xbf], '만든 내비게이터에 BOM 이 없다');
    assert.ok(out.toString('utf8').includes("$PkgName = 'mcphub-1.2.3-abcdef0-win32-x64'"), '짝 이름이 안 들어갔다');
    assert.ok(!out.toString('utf8').includes('__HUB_PKG_NAME__'));
    assert.equal(out.length, src.length - "'__HUB_PKG_NAME__'".length + "'mcphub-1.2.3-abcdef0-win32-x64'".length, '이름 자리 밖을 바꿨다');
    assert.throws(() => navigatorBytes(src, "x'; Remove-Item C:\\ #"), /이름이 이상하다/);
    assert.throws(() => navigatorBytes(src.subarray(3), 'mcphub-x'), /BOM/);
    assert.throws(() => navigatorBytes(Buffer.concat([src, Buffer.from("\n$x = '__HUB_PKG_NAME__'\n")]), 'mcphub-x'), /2번/);
  });
});
