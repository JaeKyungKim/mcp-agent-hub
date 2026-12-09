// 한 기기 · 허브 여럿의 토큰(D17 남은 것 · 11-28) + 허브 빼기(--forget) — setup-hub-tls.sh · wait-inbox.sh · run-on-machine.sh · 받는 명령(issue_script_token).
// 규칙: 그 기기의 첫 허브 = 옛 한 파일 그대로(~/.claude/mcphub-device-token · hub-script-token · 도우미 mcphub-auth-header.sh — 허브 하나뿐인 기기는
//   무변화) · 다른 허브가 이미 있는 기기에 처음 두는 허브 = 표시 mcphub-ca.d/<이름표>.own-tokens + 제 파일(.device-token · .script-token · .auth-header.sh) ·
//   스크립트 · 받는 명령은 그 표시로 고른다(옛 한 파일을 다른 허브에 보내지 않는다).
// 허브 둘 = 따로 만든 시험 CA · 임시 포트(test/setup-hub-tls-hubs-kit.ts) — 흉내 짝짓기(바로 허용) · 흉내 받는 주소 · 받은 머리를 기록하는 받은편지함.
//   진짜 짝짓기 · 받는 주소는 test/setup-hub-tls-pair.test.ts · auth-script-token.test.ts 가 본다. 가짜 HOME · claude CLI 없음(직접 쓰기).
//   ① 허브 하나뿐인 기기 = 무변화(옛 한 파일 · 짝짓기 · 받는 명령 · 스크립트가 고르는 파일)
//   ② 둘째 허브 = 허브별(짝짓기 · 도우미 · 받는 명령 · wait-inbox · run-on-machine) · 첫 허브의 옛 한 파일 그대로 · 표시만 있고 토큰이 없으면 머리 없이
//   ③ 허브별 허브가 CA 를 새로 만듦 — 표시 · 토큰 · 도우미를 새 이름표로 · headersHelper 도
//   ④ --forget — 둘째 허브(옛 판과 같은 상태) · 첫 허브(옛 한 파일도) · 마지막 허브(설정 전처럼) · 못 찾음 · 같은 이름 둘 · 남의 항목 · 남의 묶음 · 영어
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pickupCommand } from '../src/tools/script-token';
import { CAD, HANGUL, PEM, bundleOf, cad, home, json, posix, readCj, runBash, runSh, snapshot, startHub, type FakeHub } from './setup-hub-tls-hubs-kit';

const root = mkdtempSync(join(tmpdir(), 'setup-tokens-test-'));
let A: FakeHub;
let B: FakeHub;
before(async () => {
  A = await startHub(root);
  B = await startHub(root);
});
after(async () => {
  await A?.close();
  await B?.close();
  rmSync(root, { recursive: true, force: true });
});

const D = (h: string) => join(h, '.claude');
const LEGACY = ['hub-script-token', 'mcphub-device-token', 'mcphub-auth-header.sh'];
const legacy = (h: string) => Object.fromEntries(LEGACY.filter((f) => existsSync(join(D(h), f))).map((f) => [f, readFileSync(join(D(h), f), 'latin1')]));
const relays = (out: string) => out.split('\n').filter((l) => l.startsWith('👉'));
const nameB = () => `mcp-agent-hub-${B.label}`;

/** 짝짓기(흉내 허브는 바로 허용) — 0 이어야 */
async function pair(hub: FakeHub, h: string, env: Record<string, string> = {}) {
  const r = await runSh(hub, h, { HUB_PAIR_NAME: `box-${hub.label}`, ...env }, ['--pair']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  return r;
}
/** 그 허브의 받는 명령(issue_script_token 이 주는 것)을 가짜 HOME 에서 */
async function pickup(hub: FakeHub, h: string) {
  const r = await runBash(h, ['-c', pickupCommand(hub.restUrl, 'hubsp_TEST', hub.label)]);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  return r.out.trim();
}
/** 마지막으로 그 경로에 온 Authorization 머리 */
const lastAuth = (hub: FakeHub, re: RegExp) => [...hub.seen].reverse().find((x) => re.test(x.url))?.auth;
/** wait-inbox(그 허브가 내준 것 · 1건 → 0) → 그 허브가 받은 머리 */
async function inboxAuth(hub: FakeHub, h: string, script = hub.wait, env: Record<string, string> = {}) {
  const r = await runBash(h, [posix(script), 'agent-x', '1', '5'], env);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  return lastAuth(hub, /^\/agents\/agent-x\/inbox$/);
}
/** run-on-machine(잡기 401 → 4) → 그 허브가 받은 머리 */
async function romAuth(hub: FakeHub, h: string) {
  const r = await runBash(h, [posix(hub.rom), 'agent-x', 'box', 'dds', '1', '--', 'true']);
  assert.equal(r.code, 4, `${r.out}\n${r.err}`);
  return lastAuth(hub, /^\/machines\/box\/claims$/);
}
/** user 항목의 headersHelper 를 기본 셸로 돌린 머리 JSON */
const helperOut = (h: string, name: string) => JSON.parse(execSync(readCj(h).mcpServers[name].headersHelper, { encoding: 'utf8' }));

/** 허브 둘(A = 첫 허브 · 짝지음 + 스크립트 토큰 — 옛 한 파일 · B = 나중에 더한 허브 · 짝지음 + 스크립트 토큰 — 허브별) */
let BASE = '';
async function twoHubs(): Promise<string> {
  if (BASE) return BASE;
  const h = home(root, 'base-two');
  await pair(A, h);
  assert.equal(await pickup(A, h), 'saved ~/.claude/hub-script-token');
  await pair(B, h);
  assert.equal(await pickup(B, h), `saved ~/.claude/mcphub-ca.d/${B.label}.script-token`);
  BASE = h;
  return h;
}
/** 상태를 복사한 새 HOME — settings 의 NODE_EXTRA_CA_CERTS 는 그 HOME 의 묶음으로(설정 스크립트가 쓰는 꼴) · 도우미 안의 경로는 원래 HOME 그대로(빼기는 도우미를 돌리지 않는다) */
function copyOf(h: string, name: string) {
  const t = join(root, name);
  cpSync(h, t, { recursive: true });
  const sp = join(D(t), 'settings.json');
  const s = JSON.parse(readFileSync(sp, 'utf8'));
  s.env.NODE_EXTRA_CA_CERTS = posix(PEM(t));
  writeFileSync(sp, json(s));
  return t;
}

test('⭐ ① 허브 하나뿐인 기기 = 무변화 — 옛 한 파일 그대로 · 다시 짝지어도 · 받아도 옛 자리 · 스크립트도 옛 차례', async () => {
  const h = home(root, 'one');
  const r = await pair(A, h);
  assert.equal(readFileSync(join(D(h), 'mcphub-device-token'), 'utf8').trim(), A.devToken, '첫 허브의 기기 토큰 = 옛 자리');
  assert.match(readCj(h).mcpServers['mcp-agent-hub'].headersHelper, /\/\.claude\/mcphub-auth-header\.sh"$/, '도우미 = 옛 자리');
  assert.deepEqual(helperOut(h, 'mcp-agent-hub'), { Authorization: `Bearer ${A.devToken}` });
  assert.deepEqual(Object.keys(cad(h)), [`${A.label}.hub`, `${A.label}.pem`], '허브별 표시 · 토큰 파일 없음');
  assert.doesNotMatch(r.out, /허브별 자리/);
  assert.equal(await pickup(A, h), 'saved ~/.claude/hub-script-token', '받는 명령 = 옛 자리');
  assert.equal(readFileSync(join(D(h), 'hub-script-token'), 'utf8'), A.scriptToken);
  assert.equal(await inboxAuth(A, h), `Bearer ${A.scriptToken}`, 'wait-inbox = 옛 hub-script-token');
  assert.equal(await romAuth(A, h), `Bearer ${A.scriptToken}`, 'run-on-machine = 옛 hub-script-token');
  // 다시 설정 · 점검 — 옛 한 파일 바이트 그대로 · 표시 안 생김
  const before = legacy(h);
  const r2 = await runSh(A, h);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.deepEqual(legacy(h), before);
  assert.deepEqual(Object.keys(cad(h)), [`${A.label}.hub`, `${A.label}.pem`]);
  assert.equal((await runSh(A, h, {}, ['--check'])).code, 0);
  // 옛 한 파일만 있는(허브별 자리 · 기록이 없는) 옛 판 기기도 스크립트는 옛 자리를 읽는다
  const old = home(root, 'one-old');
  writeFileSync(PEM(old), A.tls.ca);
  writeFileSync(join(D(old), 'mcphub-device-token'), `${A.devToken}\n`);
  assert.equal(await inboxAuth(A, old), `Bearer ${A.devToken}`);
});

test('⭐ ② 둘째 허브 = 허브별 — 짝짓기 · 도우미 · 받는 명령 · wait-inbox · run-on-machine 이 제 파일 · 첫 허브의 옛 한 파일 그대로', async () => {
  const h = await twoHubs();
  // 첫 허브 — 옛 한 파일 · 도우미 · 항목 그대로(B 를 더해도)
  assert.deepEqual(Object.keys(legacy(h)), LEGACY);
  assert.equal(readFileSync(join(D(h), 'mcphub-device-token'), 'utf8').trim(), A.devToken, 'B 짝짓기가 A 의 기기 토큰을 덮지 않았다');
  assert.equal(readFileSync(join(D(h), 'hub-script-token'), 'utf8'), A.scriptToken, 'B 받기가 A 의 스크립트 토큰을 덮지 않았다');
  // 둘째 허브 — 표시 · 제 파일
  const c = cad(h);
  assert.deepEqual(Object.keys(c), [
    `${A.label}.hub`,
    `${A.label}.pem`,
    `${B.label}.auth-header.sh`,
    `${B.label}.device-token`,
    `${B.label}.hub`,
    `${B.label}.own-tokens`,
    `${B.label}.pem`,
    `${B.label}.script-token`,
  ].sort());
  assert.equal(c[`${B.label}.own-tokens`], '');
  assert.equal(c[`${B.label}.device-token`].trim(), B.devToken);
  assert.equal(c[`${B.label}.script-token`], B.scriptToken);
  const cj = readCj(h).mcpServers;
  assert.match(cj['mcp-agent-hub'].headersHelper, /\/\.claude\/mcphub-auth-header\.sh"$/);
  assert.match(cj[nameB()].headersHelper, new RegExp(`/\\.claude/mcphub-ca\\.d/${B.label}\\.auth-header\\.sh"$`));
  assert.ok(!readFileSync(join(h, '.claude.json'), 'utf8').includes('hubdev_'), '토큰은 ~/.claude.json 에 없다');
  assert.deepEqual(helperOut(h, 'mcp-agent-hub'), { Authorization: `Bearer ${A.devToken}` }, 'A 항목 → A 토큰');
  assert.deepEqual(helperOut(h, nameB()), { Authorization: `Bearer ${B.devToken}` }, 'B 항목 → B 토큰');
  // 스크립트 — 부르는 허브로 고른다(렌더된 지문 · 다른 허브 주소면 기록의 REST 주소)
  assert.equal(await inboxAuth(A, h), `Bearer ${A.scriptToken}`);
  assert.equal(await inboxAuth(B, h), `Bearer ${B.scriptToken}`);
  assert.equal(await inboxAuth(B, h, A.wait, { HUB: B.restUrl }), `Bearer ${B.scriptToken}`, 'A 가 내준 사본으로 B 를 불러도(기록의 REST 주소)');
  assert.equal(await inboxAuth(A, h, B.wait, { HUB: A.restUrl }), `Bearer ${A.scriptToken}`);
  assert.equal(await romAuth(B, h), `Bearer ${B.scriptToken}`);
  assert.equal(await romAuth(A, h), `Bearer ${A.scriptToken}`);
  // 표시만 있고 토큰이 없으면 — 기기 토큰 → 그것도 없으면 머리 없이(첫 허브의 옛 한 파일을 보내지 않는다)
  const h2 = copyOf(h, 'two-notoken');
  rmSync(join(CAD(h2), `${B.label}.script-token`));
  assert.equal(await inboxAuth(B, h2), `Bearer ${B.devToken}`);
  rmSync(join(CAD(h2), `${B.label}.device-token`));
  assert.equal(await inboxAuth(B, h2), '', '머리 없음 — A 의 토큰이 B 로 가지 않는다');
  // 점검 — B 는 허브별 줄 · A 는 없음 · 둘 다 0
  const cb = await runSh(B, h, {}, ['--check']);
  assert.equal(cb.code, 0, `${cb.out}\n${cb.err}`);
  assert.match(cb.out, new RegExp(`ℹ️ 이 허브의 토큰 = 허브별 자리 .*mcphub-ca\\.d/${B.label}\\.\\*`));
  const ca = await runSh(A, h, {}, ['--check']);
  assert.equal(ca.code, 0, `${ca.out}\n${ca.err}`);
  assert.doesNotMatch(ca.out, /허브별 자리/);
  // 다시 짝지어도 제 자리
  const snapA = legacy(h);
  const h3 = copyOf(h, 'two-repair');
  await pair(B, h3);
  assert.deepEqual(legacy(h3), snapA, 'B 를 다시 짝지어도 A 의 옛 한 파일 그대로');
});

test('③ 허브별 허브가 CA 를 새로 만듦 — 표시 · 토큰 · 도우미를 새 이름표로(도우미 안의 토큰 자리 · headersHelper 도) · 첫 허브 그대로', async () => {
  const C = await startHub(root);
  let E = await startHub(root);
  try {
    const h = home(root, 'rotate-split');
    await pair(C, h);
    await pair(E, h);
    assert.equal(await pickup(E, h), `saved ~/.claude/mcphub-ca.d/${E.label}.script-token`);
    const nameE = `mcp-agent-hub-${E.label}`;
    const oldE = E;
    await E.close();
    E = await startHub(root, { rest: oldE.rest, mcp: oldE.mcp });
    const r = await runSh(E, h);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.ok(r.out.includes(`ℹ️ 옛 CA 의 허브별 토큰 · 도우미를 새 이름표로 옮겼다 — ${oldE.label} → ${E.label}`), r.out);
    assert.ok(r.out.includes(`ℹ️ headersHelper 가 옛 CA 의 도우미(${oldE.label})다 — 새 이름표(${E.label})의 도우미로 바꾼다`), r.out);
    const c = cad(h);
    assert.ok(!Object.keys(c).some((f) => f.startsWith(oldE.label)), Object.keys(c).join(' '));
    assert.equal(c[`${E.label}.own-tokens`], '');
    assert.equal(c[`${E.label}.device-token`].trim(), oldE.devToken, '기기 토큰은 허브의 것이라 그대로 옮긴다');
    assert.equal(c[`${E.label}.script-token`], oldE.scriptToken);
    assert.ok(c[`${E.label}.auth-header.sh`].includes(`${E.label}.device-token`) && !c[`${E.label}.auth-header.sh`].includes(oldE.label));
    const cj = readCj(h).mcpServers;
    assert.match(cj[nameE].headersHelper, new RegExp(`mcphub-ca\\.d/${E.label}\\.auth-header\\.sh"$`), '이름 그대로 · 도우미 새 자리');
    assert.deepEqual(helperOut(h, nameE), { Authorization: `Bearer ${oldE.devToken}` });
    assert.equal(readFileSync(join(D(h), 'mcphub-device-token'), 'utf8').trim(), C.devToken, '첫 허브 그대로');
    assert.equal(await inboxAuth(E, h), `Bearer ${oldE.scriptToken}`);
  } finally {
    await C.close();
    await E.close().catch(() => {});
  }
});

test('⭐ ④ --forget 둘째 허브 — 옛 판과 같은 상태(묶음 = 첫 허브 CA 의 받은 바이트 · 항목 · 옛 한 파일 그대로) · 허브에 닿지 않는다', async () => {
  const h = copyOf(await twoHubs(), 'forget-second');
  const leg = legacy(h);
  const r = await runSh(B, h, { HUB: 'https://127.0.0.1:1' }, ['--forget', B.label]);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), A.tls.ca.toString('latin1'), '묶음 = 남은 허브 CA 의 받은 바이트(옛 판과 같은 파일)');
  assert.deepEqual(Object.keys(cad(h)), [`${A.label}.hub`, `${A.label}.pem`]);
  assert.deepEqual(legacy(h), leg);
  assert.deepEqual(Object.keys(readCj(h).mcpServers), ['mcp-agent-hub'], 'B 항목만 지웠다');
  assert.equal(readCj(h).mcpServers['mcp-agent-hub'].url, A.mcpUrl);
  assert.match(readCj(h).mcpServers['mcp-agent-hub'].headersHelper, /\/\.claude\/mcphub-auth-header\.sh"$/);
  assert.equal(JSON.parse(readFileSync(join(D(h), 'settings.json'), 'utf8')).env.NODE_EXTRA_CA_CERTS, posix(PEM(h)), 'settings 그대로');
  assert.equal(readCj(h).numStartups, 3, '다른 칸 그대로');
  assert.ok(r.out.includes(`✅ user 항목 ${nameB()} 을 지웠다(${B.mcpUrl})`), r.out);
  assert.equal(relays(r.out).length, 1);
  assert.match(relays(r.out)[0], new RegExp(`👉 사용자에게 전한다: 이 기기에서 허브 ${nameB()}\\(${B.label} · `));
  assert.equal(await inboxAuth(A, h), `Bearer ${A.scriptToken}`, '첫 허브는 그대로 돈다');
  assert.equal((await runSh(A, h, {}, ['--check'])).code, 0, '남은 허브 점검 0');
  // 이름으로도
  const h2 = copyOf(await twoHubs(), 'forget-second-name');
  const r2 = await runSh(B, h2, {}, ['--forget', nameB()]);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.deepEqual(Object.keys(cad(h2)), Object.keys(cad(h)));
  assert.deepEqual(Object.keys(readCj(h2).mcpServers), ['mcp-agent-hub']);
});

test('④-b --forget 첫 허브 — 그 허브의 옛 한 파일도(남은 허브가 모두 허브별) · 남은 허브는 그대로 · 마지막 허브 = 설정 전처럼', async () => {
  const h = copyOf(await twoHubs(), 'forget-first');
  const bFiles = Object.fromEntries(Object.entries(cad(h)).filter(([f]) => f.startsWith(B.label)));
  const r = await runSh(A, h, {}, ['--forget', 'mcp-agent-hub']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.deepEqual(legacy(h), {}, '첫 허브의 옛 한 파일(토큰 · 도우미)도 지웠다');
  assert.ok(r.out.includes('✅ 이 허브가 쓰던 옛 한 파일(토큰 · 도우미)도 지웠다 — hub-script-token mcphub-device-token mcphub-auth-header.sh'), r.out);
  assert.deepEqual(cad(h), bFiles, 'B 의 파일 그대로');
  assert.equal(readFileSync(PEM(h), 'latin1'), B.tls.ca.toString('latin1'));
  assert.deepEqual(Object.keys(readCj(h).mcpServers), [nameB()]);
  assert.equal(await inboxAuth(B, h), `Bearer ${B.scriptToken}`);
  // 마지막 허브 — 묶음 · 자리 · settings env(그 칸만 · 백업)
  const r2 = await runSh(B, h, {}, ['--forget', B.label]);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.ok(!existsSync(PEM(h)) && !existsSync(CAD(h)));
  const s = JSON.parse(readFileSync(join(D(h), 'settings.json'), 'utf8'));
  assert.deepEqual(s, { model: 'x', env: { FOO: '한글 값' } }, 'env.NODE_EXTRA_CA_CERTS 만 뺐다');
  assert.ok(readdirSync(D(h)).some((f) => f.startsWith('settings.json.bak-hubtls-')));
  assert.deepEqual(readCj(h).mcpServers, {});
  assert.ok(r2.out.includes('✅ 마지막 허브 — 묶음'), r2.out);
});

test('④-c --forget 지켜야 할 것 — 못 찾음 · 같은 이름 둘 = 1 · 남이 바꾼 항목은 그대로 · 남의 묶음 = 5 · 모두 아무것도 안 바꾼다(앞 둘)', async () => {
  const base = await twoHubs();
  // 못 찾음 · 사용법
  const h = copyOf(base, 'forget-guard');
  const snap = snapshot(h);
  const r = await runSh(A, h, {}, ['--forget', 'nope']);
  assert.equal(r.code, 1, `${r.out}\n${r.err}`);
  assert.ok(r.err.includes('🔴 이 기기에 그런 허브가 없다(nope)') && r.err.includes(`${B.label} · ${B.mcpUrl} · ${nameB()}`), r.err);
  for (const args of [['--forget'], ['--forget', 'x', '--check'], ['--forget', 'x', '--pair'], ['--forget', 'x', '--trust-browser']]) {
    assert.equal((await runSh(A, h, {}, args)).code, 1, args.join(' '));
  }
  // 같은 이름 둘 — 이름표로 고르라고
  writeFileSync(join(CAD(h), `${B.label}.hub`), `${B.restUrl}\t${B.mcpUrl}\tmcp-agent-hub\n`);
  const r2 = await runSh(A, h, {}, ['--forget', 'mcp-agent-hub']);
  assert.equal(r2.code, 1, `${r2.out}\n${r2.err}`);
  assert.match(r2.err, /🔴 그 이름의 허브가 둘 이상이다/);
  writeFileSync(join(CAD(h), `${B.label}.hub`), `${B.restUrl}\t${B.mcpUrl}\t${nameB()}\n`);
  assert.deepEqual(snapshot(h), snap, '못 찾음 · 사용법 · 같은 이름 둘은 아무것도 안 바꾼다');
  // 남이 바꾼 항목(다른 주소) — 그 항목은 그대로 · 파일은 뺀다
  const h3 = copyOf(base, 'forget-moved');
  const cj = readCj(h3);
  cj.mcpServers[nameB()] = { type: 'http', url: 'https://elsewhere.example:4000/mcp' };
  writeFileSync(join(h3, '.claude.json'), json(cj));
  const r3 = await runSh(B, h3, {}, ['--forget', B.label]);
  assert.equal(r3.code, 0, `${r3.out}\n${r3.err}`);
  assert.ok(r3.out.includes(`ℹ️ user 항목 ${nameB()} 은 다른 곳(https://elsewhere.example:4000/mcp)을 가리킨다 — 그대로 둔다`), r3.out);
  assert.deepEqual(readCj(h3).mcpServers[nameB()], { type: 'http', url: 'https://elsewhere.example:4000/mcp' });
  assert.ok(!existsSync(join(CAD(h3), `${B.label}.pem`)));
  // 남의 묶음(이 스크립트가 묶지 않은 장) — 5 · 아무것도 안 지운다
  const h4 = copyOf(base, 'forget-foreign');
  writeFileSync(PEM(h4), Buffer.concat([readFileSync(PEM(h4)), B.tls.cert]));
  const snap4 = snapshot(h4);
  const r4 = await runSh(B, h4, {}, ['--forget', B.label]);
  assert.equal(r4.code, 5, `${r4.out}\n${r4.err}`);
  assert.match(r4.err, /이 스크립트가 묶지 않은 인증서가 있다 — 아무것도 안 지웠다/);
  assert.deepEqual(snapshot(h4), snap4);
  assert.equal(readFileSync(PEM(base), 'latin1'), bundleOf(A, B).toString('latin1'), '바탕 상태는 두 CA 묶음');
  // 남은 허브도 옛 한 파일을 쓸 수 있으면(허브별 표시 없음 — 1955e97 로 허브 둘을 둔 기기) 첫 허브를 빼도 옛 한 파일은 남긴다
  const h5 = copyOf(base, 'forget-shared');
  rmSync(join(CAD(h5), `${B.label}.own-tokens`));
  const leg5 = Object.fromEntries(['hub-script-token', 'mcphub-device-token', 'mcphub-auth-header.sh'].map((f) => [f, readFileSync(join(D(h5), f), 'latin1')]));
  const r5 = await runSh(A, h5, {}, ['--forget', 'mcp-agent-hub']);
  assert.equal(r5.code, 0, `${r5.out}\n${r5.err}`);
  assert.ok(r5.out.includes('ℹ️ 옛 한 파일(토큰 · 도우미)은 남긴다 — 남은 허브도 쓸 수 있다'), r5.out);
  for (const [f, v] of Object.entries(leg5)) assert.equal(readFileSync(join(D(h5), f), 'latin1'), v, `${f} 그대로`);
});

test('④-d 영어 판 — 한글 0(빼기 · 허브별 줄 · 옮김 줄)', async () => {
  const h = copyOf(await twoHubs(), 'forget-en');
  const c = await runSh(B, h, { HUB_SCRIPT_LANG: 'en' }, ['--check']);
  assert.equal(c.code, 0);
  assert.ok(c.out.includes(`ℹ️ This hub's tokens = per-hub files`), c.out);
  const r = await runSh(B, h, { HUB_SCRIPT_LANG: 'en' }, ['--forget', B.label]);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(!HANGUL.test(r.out + r.err), (r.out + r.err).match(/.{0,40}[가-힣].{0,40}/)?.[0]);
  assert.match(r.out, /👉 Tell the user: Removed the hub /);
  const n = await runSh(B, h, { HUB_SCRIPT_LANG: 'en' }, ['--forget', 'nope']);
  assert.equal(n.code, 1);
  assert.ok(!HANGUL.test(n.out + n.err));
});
