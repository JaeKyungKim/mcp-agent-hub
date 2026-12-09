// 개발자용 설치 내비게이터(scripts/package/install-hub.ps1 · 리포트 #3346 · 11-28 소유자 "권고대로 시작") — Windows PowerShell 5.1 로 진짜로 돌린다 — 앞 조건(Node · openssl · pm2)
//   ③ Node 없음 · pm2 없음 · -Yes — winget 에서 도장과 같은 큰 판의 최신 판(이름 OpenJS.NodeJS.<큰 판> 먼저 · show → install --version · 12-02 Q4) ·
//      레지스트리 PATH 를 다시 읽어 이어 감 · npm.cmd install -g pm2 ·
//      Run 키에 pm2-windows-startup 꼴이 있으면 그대로
//   ④ Node 판 — winget 에 같은 큰 판이 없음(다른 큰 판만) · 이름 차례(큰 판 이름 없으면 LTS) · winget 없음 · N · 이 PC 의 Node 가 다른 ABI = 4
//      (공식 설치 파일 · 설치기 안 부름) · -Lang en · 지원 목록(12-05) — 목록 밖 = 새 글로 4 · 목록 안 = ABI 가 달라도 ✅ · 글자 목록 = 옛 규칙
//   ⑨ openssl 없음(인증서도 없음) — N = 4 · 설치기 안 부름 → Git.Git 을 winget 으로 → 설치기와 같은 검사(--check-openssl)로 다시 → 이어 감
//   나눈 까닭 = 돌연변이마다 지키는 시험 파일만 돌린다(test/mutations/package-nav.ts) · 도구 = test/package-nav-kit.ts
//   ① ⑤ ⑧ = test/package-navigator.test.ts · ② ⑫ = -flow · ③ ④ ⑨ = -prereq · ⑥ ⑦ = -guard
// ⛔ 진짜 pm2 · winget · Run 키 · 신뢰 저장소 · 브라우저 · %LOCALAPPDATA%\mcphub · ~/.claude 를 부르지 않는다(test/package-nav-kit.ts 머리).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAPI_MIN, nodeInfo, packageName } from '../scripts/build-package';
import { miniPackage, oldNode, restamp } from './package-kit';
import { both, fakeOpensslCheck, navHooks, navKit, newPm2, pkg, portArgs, runNav, shipThree, WIN } from './package-nav-kit';

navHooks();

/** 이 PC 의 Node(= 시험 꾸러미 도장의 판)와 그 큰 판 — 시험에 판을 박지 않는다(26 으로 옮겨도 그대로) */
const VER = process.versions.node;
const MAJOR = Number(VER.split('.')[0]);
const reEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

describe('설치 내비게이터(install-hub.ps1)', { skip: !WIN && 'Windows PowerShell 5.1 만' }, () => {
  test('③ Node 없음 · pm2 없음 · -Yes — winget = 큰 판 이름 · 같은 큰 판의 최신 판 · PATH 다시 읽기 · npm.cmd install -g pm2 · 있는 Run 키는 그대로', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const a = await pkg('nonode');
    const t = shipThree(a.dir, join(k.root, 'dl'), a.name);
    // winget 에 큰 판 이름이 있고 판이 여럿(다른 큰 판 · 같은 큰 판의 옛 판 · 도장의 판 · 더 새 판) — 같은 큰 판의 가장 새 판을 고른다(12-02 Q4)
    const newest = `${MAJOR}.99.0`;
    const env = k.env({ pm2, pm2OnPath: false, nodeOnPath: false, extra: { NAVFAKE_WINGET_IDS: `OpenJS.NodeJS.${MAJOR},OpenJS.NodeJS.LTS,Git.Git`, NAVFAKE_WINGET_VERSIONS: `${MAJOR + 2}.1.0,${newest},${VER},${MAJOR}.0.0` } });
    const seeded = JSON.stringify({ PM2: 'wscript.exe "C:\\x\\invisible.vbs" "C:\\x\\pm2-windows-startup\\pm2_startup.bat"' });
    writeFileSync(k.runFile, seeded);
    const r = await runNav(t.nav, ['-Yes', ...(await portArgs())], env);
    // 허브는 가짜(listen) — 설정 스크립트를 못 받고(11) /health 가 없다(14) → 5
    assert.equal(r.code, 5, both(r));
    assert.match(r.out, /➡️ +3 Node — Node 가 없다/);
    assert.match(r.out, new RegExp(`\\? Node ${reEsc(newest)} 을 winget 으로 깔까요\\?\\(OpenJS\\.NodeJS\\.${MAJOR} · 꾸러미의 판 ${reEsc(VER)} 과 같은 큰 판의 최신 판.*\\[Y/n\\] → Y \\(-Yes\\)`));
    assert.match(r.out, new RegExp(`✅ +3 Node — 깔았다 v${process.versions.node}`));
    assert.match(r.out, /✅ +5 pm2 — 깔았다 pm2/);
    assert.deepEqual(k.calls().filter((c) => c[0] === 'winget'), [
      ['winget', 'show', '--id', `OpenJS.NodeJS.${MAJOR}`, '-e', '--versions', '--source', 'winget', '--accept-source-agreements'],
      ['winget', 'install', '--id', `OpenJS.NodeJS.${MAJOR}`, '--version', newest, '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements'],
    ], 'winget = 큰 판 이름 · 같은 큰 판의 가장 새 판(다른 큰 판 · 옛 판이 아니다)');
    assert.deepEqual(k.calls().filter((c) => c[0] === 'npm'), [['npm', 'install', '-g', 'pm2']]);
    assert.match(r.out, /✅ +9 로그온 띄우기 — 있다\(사용자 Run 키 PM2\)/);
    assert.equal(readFileSync(k.runFile, 'utf8'), seeded, '있는 로그온 띄우기를 바꿨다');
    assert.match(r.out, /⚠️ +11 이 PC 의 Claude Code — 허브에서 설정 스크립트를 못 받았다/);
    assert.ok(existsSync(join(k.root, 'dl', a.name, '.env')), '설치까지는 갔다');
    // 같은 창(옛 PATH — node · pm2 폴더 없음)에서 다시 — 레지스트리 PATH 를 시작할 때 읽어 앞 실행이 깐 것을 본다(손 확인 11-28: 또 깔았다)
    const before = k.calls().length;
    const again = await runNav(t.nav, ['-Check', ...(await portArgs())], env);
    assert.match(again.out, new RegExp(`✅ +3 Node — v${MAJOR}\\.`), both(again));
    assert.match(again.out, /✅ +5 pm2 — pm2 /);
    assert.equal(k.calls().length, before, `다시 돌렸더니 winget · npm 을 또 불렀다: ${JSON.stringify(k.calls().slice(before))}`);
  });
  test('④ Node 판 — winget 에 같은 큰 판이 없음 · 이름 차례(LTS 로 내려감) · winget 없음 · N · 다른 ABI = 4(설치기 안 부름 · 공식 설치 파일) · -Lang en', async () => {
    const k = navKit();
    const a = await pkg('pin');
    const t = shipThree(a.dir, join(k.root, 'dl'), a.name);
    const ver = process.versions.node;
    const msi = `https://nodejs.org/dist/v${ver}/node-v${ver}-x64.msi`;
    const noNode = (extra: Record<string, string> = {}) => k.env({ nodeOnPath: false, extra });

    // 다른 큰 판만 있다(위 · 아래) — 같은 큰 판이 아니면 ABI 가 달라 못 뜬다
    const r1 = await runNav(t.nav, [], noNode({ NAVFAKE_WINGET_VERSIONS: `${MAJOR + 2}.0.0,${MAJOR - 2}.9.9` }));
    assert.equal(r1.code, 4, both(r1));
    assert.match(r1.out, new RegExp(`🔴 +3 Node — winget 에 Node ${MAJOR}\\.x 가 없다.*${msi.replace(/[./]/g, '\\$&')}`));
    assert.ok(!k.calls().some((c) => c[1] === 'install'), 'winget 에 같은 큰 판이 없는데 깔았다');
    assert.deepEqual(
      k.calls().filter((c) => c[0] === 'winget').map((c) => c[3]),
      [`OpenJS.NodeJS.${MAJOR}`, 'OpenJS.NodeJS.LTS', 'OpenJS.NodeJS'],
      '이름 차례 = 큰 판 › LTS › NodeJS',
    );
    assert.ok(!existsSync(join(k.root, 'dl', a.name, '.env')), '설치기를 불렀다');

    const r2 = await runNav(t.nav, ['-Lang', 'en'], noNode({ NAVFAKE_WINGET_VERSIONS: `${MAJOR + 2}.0.0` }));
    assert.equal(r2.code, 4, both(r2));
    assert.match(r2.out, new RegExp(`🔴 +3 Node — winget has no Node ${MAJOR}\\.x .*only the same major works`));
    assert.match(r2.out, /✅ +2 Extract — Already extracted/);

    // 큰 판 이름이 없으면 LTS 로 내려가 같은 큰 판을 찾는다(옛 이름 차례) — 묻는 데서 N
    const before3 = k.calls().length;
    const r3 = await runNav(t.nav, [], noNode(), 'n\n');
    assert.equal(r3.code, 4, both(r3));
    assert.deepEqual(
      k.calls().slice(before3).filter((c) => c[0] === 'winget').map((c) => c[3]),
      [`OpenJS.NodeJS.${MAJOR}`, 'OpenJS.NodeJS.LTS'],
      '큰 판 이름이 없으면 LTS 에서 찾고 거기서 멈춘다',
    );
    assert.match(r3.out, new RegExp(`\\? Node ${reEsc(VER)} 을 winget 으로 깔까요\\?\\(OpenJS\\.NodeJS\\.LTS · `));
    assert.match(r3.out, /\? Node .*\[Y\/n\] → N/);
    assert.match(r3.out, /🔴 +3 Node — Node 를 깔지 않았다/);
    assert.ok(!k.calls().some((c) => c[1] === 'install'), 'N 인데 깔았다');

    rmSync(join(k.tools, 'winget.cmd'));
    const r4 = await runNav(t.nav, [], noNode());
    assert.equal(r4.code, 4, both(r4));
    assert.match(r4.out, /🔴 +3 Node — winget 이 없다 — 공식 설치 파일 https:\/\/nodejs\.org\/dist\//);

    // 이 PC 의 Node(진짜 24)가 도장과 다른 ABI — 설치기 ⓪ 까지 가지 않는다
    const b = await pkg('abi', { node: oldNode({ version: 'v22.11.0', major: 22, abi: '127', napi: '9' }) });
    const tb = shipThree(b.dir, join(k.root, 'dl2'), b.name);
    const r5 = await runNav(tb.nav, ['-Yes'], k.env({}));
    assert.equal(r5.code, 4, both(r5));
    assert.match(r5.out, new RegExp(`➡️ +3 Node — Node v${MAJOR}\\.\\d+\\.\\d+\\(ABI \\d+\\) — 꾸러미는 Node v22\\.11\\.0\\(ABI 127\\)로`));
    assert.match(r5.out, /🔴 +3 Node — winget 이 없다/);
    assert.ok(!existsSync(join(k.root, 'dl2', b.name, '.env')), 'ABI 가 다른데 설치기를 불렀다');

    // 12-05 지원 목록(#3566 ②) — 이 PC 의 큰 판이 목록 밖이면 새 글(목록 · 만든 판 · N-API)로 멈춘다(정본 = start.cjs machineProblem)
    const c = await pkg('sup-out', { node: { ...nodeInfo(), version: 'v99.0.0', major: 99, abi: '1', supported: [99, 98] } });
    const tc = shipThree(c.dir, join(k.root, 'dl3'), c.name);
    const r6 = await runNav(tc.nav, ['-Yes'], k.env({}));
    assert.equal(r6.code, 4, both(r6));
    assert.match(r6.out, new RegExp(`➡️ +3 Node — Node v${MAJOR}\\.\\d+\\.\\d+\\(N-API \\d+\\) — 꾸러미는 Node 98\\.x · 99\\.x 에서 돈다\\(만든 판 v99\\.0\\.0 · N-API ${NAPI_MIN} 이상\\)`));
    assert.ok(!existsSync(join(k.root, 'dl3', c.name, '.env')), '목록 밖인데 설치기를 불렀다');
    // 목록 안이면 ABI 가 달라도 맞다(24 PC 가 26 으로 만든 꾸러미를 받는 꼴) · 꼴이 틀린 목록(글자)은 옛 규칙 = ABI
    const d = await pkg('sup-in', { node: { ...nodeInfo(), version: 'v99.0.0', major: 99, abi: '1', supported: [MAJOR, 99] } });
    const r7 = await runNav(shipThree(d.dir, join(k.root, 'dl4'), d.name).nav, ['-Check'], k.env({}));
    assert.match(r7.out, new RegExp(`✅ +3 Node — v${MAJOR}\\.`), both(r7));
    const e = await pkg('sup-str', { node: { ...nodeInfo(), version: 'v99.0.0', major: 99, abi: '1', supported: [String(MAJOR)] as unknown as number[] } });
    const r8 = await runNav(shipThree(e.dir, join(k.root, 'dl5'), e.name).nav, ['-Check'], k.env({}));
    assert.match(r8.out, /⚠️ +3 Node — Node v\d+\.\d+\.\d+\(ABI \d+\) — 꾸러미는 Node v99\.0\.0\(ABI 1\)로/, both(r8));
  });
  test('⑨ openssl 없음(인증서도 없음) — N = 4(설치기 안 부름) → Git for Windows 를 winget 으로 → 설치기와 같은 검사로 다시 봄 → 이어 감', async () => {
    const k = navKit();
    const pm2 = newPm2();
    const { dir } = await miniPackage('openssl', { hub: true });
    fakeOpensslCheck(dir, k.opensslMark);
    const stamp = restamp(dir);
    const name = packageName(stamp);
    const t = shipThree(dir, join(k.root, 'dl'), name);
    const env = k.env({ pm2 });
    const ports = await portArgs();
    const r1 = await runNav(t.nav, ports, env, '\nn\n');
    assert.equal(r1.code, 4, both(r1));
    assert.match(r1.out, /➡️ +4 openssl — openssl 이 없다/);
    assert.match(r1.out, /🔴 +4 openssl — Git for Windows 를 깔지 않았다/);
    assert.ok(!existsSync(join(k.root, 'dl', name, '.env')), 'openssl 이 없는데 설치기를 불렀다');
    assert.ok(!k.calls().some((c) => c[0] === 'winget'), 'N 인데 winget 을 불렀다');
    const r2 = await runNav(t.nav, ['-Yes', ...ports], env);
    assert.deepEqual(k.calls().filter((c) => c[0] === 'winget'), [['winget', 'install', '--id', 'Git.Git', '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements']]);
    assert.match(r2.out, /✅ +4 openssl — 깔았다 — openssl: \(가짜\) Git for Windows/, both(r2));
    assert.match(r2.out, /✅ +8 설치 — 설치기 끝/);
    assert.ok(existsSync(join(k.localAppData, 'mcphub', 'data', 'tls', 'hub.pem')), '인증서를 만들지 않았다(진짜 도구로 넘기기)');
  });
});
