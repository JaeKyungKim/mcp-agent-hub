// setup-hub-tls.ps1 — 한 기기 · 허브 여럿의 토큰 · -Forget(D17 남은 것 · 11-28) — sh 판(test/setup-hub-tls-tokens.test.ts)과 같은 뜻 · 같은 바이트 · 섞어 돌리기.
// 허브 둘 = test/setup-hub-tls-hubs-kit.ts(흉내 짝짓기 · 받는 주소 · 받은편지함) · 가짜 HOME(HUB_SETUP_HOME) · claude CLI 없음(node 로 직접 쓰기) · Windows 만.
//   ① 허브 하나뿐인 기기 = 옛 한 파일(mcphub-device-token · mcphub-auth-header.ps1)
//   ② 둘째 허브 = 허브별(<이름표>.device-token · .auth-header.ps1 · 표시) · sh 받는 명령 · wait-inbox 도 그 자리
//   ③ -Forget — sh --forget 과 같은 바이트(둘째 허브 · 첫 허브 · 마지막 허브) · 못 찾음 · 사용법 · 위치 인자 거절
//   ④ 허브별 허브가 CA 를 새로 만듦 — 표시 · 토큰 · 도우미(.ps1 · BOM 그대로)를 새 이름표로 · headersHelper 도
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pickupCommand } from '../src/tools/script-token';
import { CAD, PEM, cad, home, json, posix, readCj, runBash, runPs, runSh, snapshot, startHub, type FakeHub } from './setup-hub-tls-hubs-kit';

const WIN = process.platform !== 'win32';
const root = mkdtempSync(join(tmpdir(), 'setup-tokens-ps1-'));
let A: FakeHub;
let B: FakeHub;
before(async () => {
  if (WIN) return;
  A = await startHub(root);
  B = await startHub(root);
});
after(async () => {
  await A?.close();
  await B?.close();
  rmSync(root, { recursive: true, force: true });
});

const D = (h: string) => join(h, '.claude');
const LEGACY = ['hub-script-token', 'mcphub-auth-header.ps1', 'mcphub-device-token'];
const legacy = (h: string) => Object.fromEntries(LEGACY.filter((f) => existsSync(join(D(h), f))).map((f) => [f, readFileSync(join(D(h), f), 'latin1')]));
const nameB = () => `mcp-agent-hub-${B.label}`;
async function pairPs(hub: FakeHub, h: string) {
  const r = await runPs(hub, h, { HUB_PAIR_NAME: `box-${hub.label}` }, ['-Pair']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  return r;
}
async function pickup(hub: FakeHub, h: string) {
  const r = await runBash(h, ['-c', pickupCommand(hub.restUrl, 'hubsp_TEST', hub.label)]);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  return r.out.trim();
}
const helperOut = (h: string, name: string) => JSON.parse(execSync(readCj(h).mcpServers[name].headersHelper, { encoding: 'utf8' }));
/** 같은 상태의 두 사본(sh · ps1 로 같은 일을 시켜 바이트를 견준다) — settings 의 묶음 자리는 그 HOME 으로 */
function copyOf(h: string, name: string) {
  const t = join(root, name);
  cpSync(h, t, { recursive: true });
  const sp = join(D(t), 'settings.json');
  const s = JSON.parse(readFileSync(sp, 'utf8'));
  s.env.NODE_EXTRA_CA_CERTS = posix(PEM(t));
  writeFileSync(sp, json(s));
  return t;
}
/** 견줄 바이트 — 묶음 · 허브별 파일 · ~/.claude.json · 옛 한 파일 · settings(백업 이름의 시각은 뺀다) */
function state(h: string) {
  return {
    pem: existsSync(PEM(h)) ? readFileSync(PEM(h), 'latin1') : null,
    cad: cad(h),
    cj: readFileSync(join(h, '.claude.json'), 'utf8').split(posix(h)).join('<H>'),
    legacy: legacy(h),
    settings: readFileSync(join(D(h), 'settings.json'), 'utf8').split(posix(h)).join('<H>'),
  };
}

let BASE = '';
async function twoHubs(): Promise<string> {
  if (BASE) return BASE;
  const h = home(root, 'base-two');
  await pairPs(A, h);
  assert.equal(await pickup(A, h), 'saved ~/.claude/hub-script-token');
  await pairPs(B, h);
  assert.equal(await pickup(B, h), `saved ~/.claude/mcphub-ca.d/${B.label}.script-token`);
  BASE = h;
  return h;
}

test('⭐ ① ps1 허브 하나뿐인 기기 = 옛 한 파일(mcphub-device-token · mcphub-auth-header.ps1) · 표시 없음', { skip: WIN }, async () => {
  const h = home(root, 'one');
  const r = await pairPs(A, h);
  assert.equal(readFileSync(join(D(h), 'mcphub-device-token'), 'utf8').trim(), A.devToken);
  assert.match(readCj(h).mcpServers['mcp-agent-hub'].headersHelper, /\/\.claude\/mcphub-auth-header\.ps1"$/);
  assert.deepEqual(helperOut(h, 'mcp-agent-hub'), { Authorization: `Bearer ${A.devToken}` });
  assert.deepEqual(Object.keys(cad(h)), [`${A.label}.hub`, `${A.label}.pem`]);
  assert.doesNotMatch(r.out, /허브별 자리/);
});

test('⭐ ② ps1 둘째 허브 = 허브별 — 기기 토큰 · 도우미(.ps1) · 표시 · 첫 허브의 옛 한 파일 그대로 · sh 받는 명령 · wait-inbox 도 그 자리', { skip: WIN }, async () => {
  const h = await twoHubs();
  assert.equal(readFileSync(join(D(h), 'mcphub-device-token'), 'utf8').trim(), A.devToken, 'B 짝짓기가 A 를 덮지 않았다');
  assert.equal(readFileSync(join(D(h), 'hub-script-token'), 'utf8'), A.scriptToken);
  const c = cad(h);
  assert.equal(c[`${B.label}.own-tokens`], '');
  assert.equal(c[`${B.label}.device-token`].trim(), B.devToken);
  assert.equal(c[`${B.label}.script-token`], B.scriptToken);
  assert.ok(c[`${B.label}.auth-header.ps1`].startsWith('\xef\xbb\xbf'), '도우미 = UTF-8 BOM(옛 도우미와 같은 꼴)');
  assert.match(readCj(h).mcpServers[nameB()].headersHelper, new RegExp(`mcphub-ca\\.d/${B.label}\\.auth-header\\.ps1"$`));
  assert.deepEqual(helperOut(h, 'mcp-agent-hub'), { Authorization: `Bearer ${A.devToken}` });
  assert.deepEqual(helperOut(h, nameB()), { Authorization: `Bearer ${B.devToken}` });
  const r = await runBash(h, [posix(B.wait), 'agent-x', '1', '5']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal([...B.seen].reverse().find((x) => x.url === '/agents/agent-x/inbox')?.auth, `Bearer ${B.scriptToken}`);
  const ck = await runPs(B, h, {}, ['-Check']);
  assert.equal(ck.code, 0, `${ck.out}\n${ck.err}`);
  assert.match(ck.out, new RegExp(`ℹ️ 이 허브의 토큰 = 허브별 자리 .*mcphub-ca\\.d/${B.label}\\.\\*`));
});

test('⭐ ③ -Forget = sh --forget 과 같은 바이트 — 둘째 허브 · 첫 허브(옛 한 파일 · .ps1 도우미도) · 마지막 허브', { skip: WIN }, async () => {
  const base = await twoHubs();
  for (const [who, target, hub] of [
    ['second', () => B.label, () => B],
    ['first', () => 'mcp-agent-hub', () => A],
  ] as const) {
    const hs = copyOf(base, `fg-${who}-sh`);
    const hp = copyOf(base, `fg-${who}-ps`);
    const rs = await runSh(hub(), hs, {}, ['--forget', target()]);
    const rp = await runPs(hub(), hp, {}, ['-Forget', target()]);
    assert.equal(rs.code, 0, `${rs.out}\n${rs.err}`);
    assert.equal(rp.code, 0, `${rp.out}\n${rp.err}`);
    assert.deepEqual(state(hp), state(hs), `${who} — sh · ps1 같은 결과`);
    assert.equal(rp.out.replace(/\\/g, '/').split(posix(hp)).join('<H>'), rs.out.split(posix(hs)).join('<H>'), `${who} — 같은 줄`);
    if (who === 'second') {
      assert.equal(readFileSync(PEM(hp), 'latin1'), A.tls.ca.toString('latin1'));
      assert.deepEqual(Object.keys(legacy(hp)), LEGACY);
    } else {
      assert.deepEqual(legacy(hp), {}, '첫 허브의 옛 한 파일(.ps1 도우미 포함)');
      // 마지막 허브까지
      const rs2 = await runSh(B, hs, {}, ['--forget', B.label]);
      const rp2 = await runPs(B, hp, {}, ['-Forget', B.label]);
      assert.equal(rs2.code, 0, `${rs2.out}\n${rs2.err}`);
      assert.equal(rp2.code, 0, `${rp2.out}\n${rp2.err}`);
      assert.ok(!existsSync(PEM(hp)) && !existsSync(CAD(hp)));
      assert.deepEqual(state(hp), state(hs), '마지막 허브 — 같은 결과');
      assert.deepEqual(JSON.parse(readFileSync(join(D(hp), 'settings.json'), 'utf8')), { model: 'x', env: { FOO: '한글 값' } });
    }
  }
});

test('③-b -Forget 지켜야 할 것 — 못 찾음 = 1 · -Check 와 함께 = 1 · 빈 값 = 1 · 위치 인자 = 거절 · 모두 아무것도 안 바꾼다', { skip: WIN }, async () => {
  const h = copyOf(await twoHubs(), 'fg-guard');
  const snap = snapshot(h);
  const r = await runPs(A, h, {}, ['-Forget', 'nope']);
  assert.equal(r.code, 1, `${r.out}\n${r.err}`);
  assert.ok(r.err.includes('🔴 이 기기에 그런 허브가 없다(nope)') && r.err.includes(`${B.label} · ${B.mcpUrl} · ${nameB()}`), r.err);
  for (const args of [['-Forget', 'x', '-Check'], ['-Forget', 'x', '-Pair'], ['-Forget', ''], [B.label]]) {
    const x = await runPs(A, h, {}, args);
    assert.notEqual(x.code, 0, `${args.join(' ')}\n${x.out}\n${x.err}`);
    assert.doesNotMatch(x.out, /허브 빼기 —|1\) 허브 CA/, `${args.join(' ')} — 본문이 돌지 않았다`);
  }
  assert.deepEqual(snapshot(h), snap);
  // 남은 허브도 옛 한 파일을 쓸 수 있으면(허브별 표시 없음) 첫 허브를 빼도 옛 한 파일은 남긴다(sh 판과 같다)
  const h2 = copyOf(await twoHubs(), 'fg-shared');
  rmSync(join(CAD(h2), `${B.label}.own-tokens`));
  const leg = legacy(h2);
  const r2 = await runPs(A, h2, {}, ['-Forget', 'mcp-agent-hub']);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.ok(r2.out.includes('ℹ️ 옛 한 파일(토큰 · 도우미)은 남긴다 — 남은 허브도 쓸 수 있다'), r2.out);
  assert.deepEqual(legacy(h2), leg);
});

test('④ ps1 허브별 허브가 CA 를 새로 만듦 — 표시 · 토큰 · 도우미(.ps1 · BOM 그대로)를 새 이름표로 · headersHelper 도', { skip: WIN }, async () => {
  const C = await startHub(root);
  let E = await startHub(root);
  try {
    const h = home(root, 'rotate');
    await pairPs(C, h);
    await pairPs(E, h);
    const nameE = `mcp-agent-hub-${E.label}`;
    const oldE = E;
    await E.close();
    E = await startHub(root, { rest: oldE.rest, mcp: oldE.mcp });
    const r = await runPs(E, h);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.ok(r.out.includes(`ℹ️ 옛 CA 의 허브별 토큰 · 도우미를 새 이름표로 옮겼다 — ${oldE.label} → ${E.label}`), r.out);
    const c = cad(h);
    assert.ok(!Object.keys(c).some((f) => f.startsWith(oldE.label)), Object.keys(c).join(' '));
    assert.equal(c[`${E.label}.device-token`].trim(), oldE.devToken);
    assert.ok(c[`${E.label}.auth-header.ps1`].startsWith('\xef\xbb\xbf'), 'BOM 그대로');
    assert.match(readCj(h).mcpServers[nameE].headersHelper, new RegExp(`mcphub-ca\\.d/${E.label}\\.auth-header\\.ps1"$`));
    assert.deepEqual(helperOut(h, nameE), { Authorization: `Bearer ${oldE.devToken}` });
  } finally {
    await C.close();
    await E.close().catch(() => {});
  }
});
