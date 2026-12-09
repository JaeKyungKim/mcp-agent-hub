// setup-hub-tls.sh — 한 기기가 허브 둘(이상)에 붙는다(D17 · ADR-005 05b R6 · 11-27). 허브마다 CA 하나(~/.claude/mcphub-ca.d/<이름표>.pem ·
// 기록 <이름표>.hub) → 묶음 ~/.claude/mcphub-ca.pem 을 다시 만든다 · MCP 항목 이름은 허브마다 · 남의 CA 는 지금처럼 안 건드린다.
// 허브 둘 = 따로 만든 시험 CA · 임시 포트(test/setup-hub-tls-hubs-kit.ts) · 가짜 HOME · claude CLI 없음(직접 쓰기) 또는 가짜.
//   ① 한 허브 기기에서 다시 돌림 = 무변화(묶음 = 받은 바이트 · 다시 쓰지 않는다 · 줄도 옛 판 그대로)
//   ② 옛 한 파일(옛 판) → 허브별로 옮김 — 묶음 바이트 · settings · 항목 그대로 · --check 0
//   ③ 둘째 허브 추가 — 두 CA 묶음 · 첫 허브 항목 · TLS 그대로 · 항목 둘(mcp-agent-hub-<이름표>) · 다른 허브의 옛 http 데스크톱 항목은 그대로 ·
//      첫 허브를 다시 돌려도 · 둘째를 다시 돌려도 그대로 · 꺼진 첫 허브(기록으로 안다) · CLI 판(가짜 claude)도 그 이름
//   ④ 둘 중 하나 CA 바뀜 — 같은 MCP 주소의 옛 CA 를 뺀다 · 이름은 이어 쓴다 · 다른 허브 그대로
//   ⑤ 남의 것 — 있던 NODE_EXTRA_CA_CERTS(사내 묶음) 덮지 않음(같은 파일로 잇는 명령은 .new 를 거쳐) · 이 스크립트가 묶지 않은 인증서가 든 묶음 = 5 · 그대로
//   ⑥ --check 허브 둘 — 허브마다 줄 · 0 · 묶음이 허브별 파일과 어긋나면 ⚠️ 5 · 다시 돌리면 0
//   ⑦ 영어 판 — 한글 0 · 같은 파일
//   ⑧ 이름 — HUB_SETUP_NAME 이 이긴다 · 그 이름이 기록돼 다음에도 · 다른 허브의 http 옛 주소(지문이 다르다)도 다른 허브로 본다
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { freePort } from './tls-helper';
import {
  CAD,
  HANGUL,
  PEM,
  bundleOf,
  cad,
  healthWith,
  home,
  json,
  oldDesktop,
  oldLayout,
  plainOther,
  posix,
  readCj,
  rec,
  runSh,
  snapshot,
  startHub,
  type FakeHub,
} from './setup-hub-tls-hubs-kit';

const root = mkdtempSync(join(tmpdir(), 'setup-hubs-test-'));
let A: FakeHub;
let B: FakeHub;
before(async () => {
  A = await startHub(root);
  B = await startHub(root);
  assert.notEqual(A.label, B.label, '두 시험 CA 의 이름표가 다르다');
});
after(async () => {
  await A?.close();
  await B?.close();
  rmSync(root, { recursive: true, force: true });
});

const step = (out: string, n: number) => out.slice(out.indexOf(`${n}) `), out.indexOf(`${n + 1}) `));
const relays = (out: string) => out.split('\n').filter((l) => l.startsWith('👉'));
const old = (p: string) => utimesSync(p, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'));
const mtime = (p: string) => statSync(p).mtimeMs;

test('① 한 허브 기기에서 다시 돌림 = 무변화 — 묶음 = 받은 바이트 · 허브별 파일 · 기록 · 두 번째는 묶음을 다시 쓰지 않는다', async () => {
  const h = home(root, 'one');
  const r = await runSh(A, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), A.tls.ca.toString('latin1'), '묶음 = 그 허브 CA 의 받은 바이트(옛 판과 같은 파일)');
  assert.deepEqual(cad(h), { [`${A.label}.hub`]: rec(A, 'mcp-agent-hub'), [`${A.label}.pem`]: A.tls.ca.toString('latin1') });
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl } }, '기본 이름');
  assert.doesNotMatch(r.out, /허브 \d곳|다른 허브|옛 CA/, '허브 하나면 여러 허브 줄이 없다');
  old(PEM(h));
  const before = snapshot(h);
  const r2 = await runSh(A, h);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.equal(mtime(PEM(h)), new Date('2020-01-01T00:00:00Z').getTime(), '바꿀 게 없으면 묶음을 안 쓴다');
  const after = snapshot(h);
  for (const [p, v] of before) if (!p.includes('settings.json')) assert.equal(after.get(p), v, `${p} 가 바뀌었다`);
  assert.match(step(r2.out, 4), /✅ 이미 이 주소다 — 그대로 둔다/);
  const c = await runSh(A, h, {}, ['--check']);
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.doesNotMatch(c.out, /허브 \d곳/);
});

test('② 옛 한 파일 → 허브별로 옮김 — 묶음 바이트 그대로(다시 쓰지 않는다) · settings · 항목 그대로 · --check 앞뒤 0', async () => {
  const h = oldLayout(root, 'migrate', A);
  const c0 = await runSh(A, h, {}, ['--check']);
  assert.equal(c0.code, 0, `옛 판 머신의 --check 는 지금처럼 0\n${c0.out}\n${c0.err}`);
  old(PEM(h));
  const cj = readFileSync(join(h, '.claude.json'), 'latin1');
  const s0 = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
  const r = await runSh(A, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(mtime(PEM(h)), new Date('2020-01-01T00:00:00Z').getTime(), '같은 바이트라 묶음을 안 썼다');
  assert.equal(readFileSync(PEM(h), 'latin1'), A.tls.ca.toString('latin1'));
  assert.deepEqual(cad(h), { [`${A.label}.hub`]: rec(A, 'mcp-agent-hub'), [`${A.label}.pem`]: A.tls.ca.toString('latin1') });
  assert.equal(readFileSync(join(h, '.claude.json'), 'latin1'), cj, '항목 그대로(이미 그 주소)');
  assert.deepEqual(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')), s0, 'settings 같은 값');
  const c1 = await runSh(A, h, {}, ['--check']);
  assert.equal(c1.code, 0, `${c1.out}\n${c1.err}`);
});

test('③ 둘째 허브 추가 — 두 CA 묶음 · 첫 허브 항목 · TLS 그대로 · 항목 둘 · 다른 허브의 옛 http 데스크톱 항목 그대로 · 다시 돌려도 그대로', async () => {
  const h = oldLayout(root, 'two', A);
  const desk = oldDesktop(h, A, 'hub-a-old');
  // 첫 허브가 다른 PC 에서 같은 MCP 포트(실제는 둘 다 4000)인 옛 http 주소 — 데스크톱 · user 다른 이름에(둘째 허브의 5) 가 본다)
  const lan = await plainOther(A, B.mcp);
  if (lan) {
    const d = JSON.parse(readFileSync(desk, 'utf8'));
    d.mcpServers['hub-a-lan'] = { command: 'npx', args: ['-y', 'mcp-remote', lan.url, '--allow-http'] };
    writeFileSync(desk, json(d));
    const cj = readCj(h);
    cj.mcpServers['hub-a-lan'] = { type: 'http', url: lan.url };
    writeFileSync(join(h, '.claude.json'), json(cj));
  }
  const deskBytes = readFileSync(desk, 'latin1');
  const r = await runSh(B, h);
  await lan?.close();
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  const nameB = `mcp-agent-hub-${B.label}`;
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'), '묶음 = 두 CA(이름표 차례)');
  assert.deepEqual(cad(h), {
    [`${A.label}.hub`]: rec(A, 'mcp-agent-hub', '-'), // 옛 판에서 옮긴 것 — REST 주소는 모른다 · 그 CA 로 통하는 항목이 그 허브
    [`${A.label}.pem`]: A.tls.ca.toString('latin1'),
    [`${B.label}.hub`]: rec(B, nameB),
    [`${B.label}.own-tokens`]: '', // 나중에 더한 허브 = 토큰도 허브별(setup-hub-tls-tokens.test.ts)
    [`${B.label}.pem`]: B.tls.ca.toString('latin1'),
  });
  const lanEntry = lan ? { 'hub-a-lan': { type: 'http', url: lan.url } } : {};
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl }, ...lanEntry, [nameB]: { type: 'http', url: B.mcpUrl } });
  const s4 = step(r.out, 4);
  assert.ok(s4.includes(`ℹ️ mcp-agent-hub 은 다른 허브(${A.label} · ${A.mcpUrl})를 가리킨다 — 덮지 않는다`), s4);
  assert.ok(s4.includes(`ℹ️ 이 허브 = ${nameB}(이름을 고르려면 HUB_SETUP_NAME=<이름> bash setup-hub-tls.sh)`), s4);
  const s2 = step(r.out, 2);
  assert.ok(s2.includes(`ℹ️ 허브 2곳의 CA 를 한 파일로 묶는다`), s2);
  assert.ok(s2.includes(`${A.label} · ${A.mcpUrl} · mcp-agent-hub`) && s2.includes(`${B.label} · ${B.mcpUrl} · (이 허브)`), s2);
  if (lan) {
    const s5 = step(r.out, 5);
    assert.ok(s5.includes(`ℹ️ desktop · hub-a-lan · ${lan.url} — 다른 허브(CA 지문이 다르다)의 옛 주소 · 그대로 둔다(그 허브의 설정 스크립트가 고친다)`), s5);
    assert.ok(s5.includes(`ℹ️ user · hub-a-lan · ${lan.url} — 다른 허브(CA 지문이 다르다)의 옛 주소 · 그대로 둔다`), s5);
    assert.match(s5, /쓰이는 옛 주소 없음/, '다른 허브의 옛 주소는 이 허브의 할 일로 세지 않는다');
  }
  assert.equal(readFileSync(desk, 'latin1'), deskBytes, '다른 허브의 데스크톱 항목은 그대로(백업도 안 만든다)');
  assert.ok(!readdirSync(join(desk, '..')).some((f) => f.includes('.bak-hubtls-')), '백업 없음');
  assert.ok(relays(r.out)[0].includes(`/mcp → ${nameB} → 인증`), relays(r.out).join('\n'));
  // 첫 허브의 TLS 그대로 — 합친 CA 로 두 허브 모두
  assert.equal(await healthWith(A, PEM(h)), 200, '첫 허브 TLS');
  assert.equal(await healthWith(B, PEM(h)), 200, '둘째 허브 TLS');
  assert.equal(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).env.NODE_EXTRA_CA_CERTS, posix(PEM(h)));

  // 첫 허브를 다시 — 묶음 · 둘째 항목 그대로 · 이름 그대로 · 이번엔 첫 허브의 데스크톱 옛 주소를 고친다(제 것)
  const bundle = readFileSync(PEM(h), 'latin1');
  const ra = await runSh(A, h);
  assert.equal(ra.code, 0, `${ra.out}\n${ra.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), bundle);
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl }, ...lanEntry, [nameB]: { type: 'http', url: B.mcpUrl } });
  assert.doesNotMatch(step(ra.out, 4), /다른 허브/, '첫 허브는 제 이름 그대로 — 알림 없음');
  assert.equal(readFileSync(join(CAD(h), `${A.label}.hub`), 'utf8'), rec(A, 'mcp-agent-hub'), '첫 허브가 돌면 REST 주소도 적는다');
  assert.deepEqual(JSON.parse(readFileSync(desk, 'utf8')).mcpServers['hub-a-old'].args, ['-y', 'mcp-remote', A.mcpUrl], '제 데스크톱 항목은 고친다');
  // 둘째를 다시 — 그대로(기록 이름)
  const snap = snapshot(h);
  const rb = await runSh(B, h);
  assert.equal(rb.code, 0, `${rb.out}\n${rb.err}`);
  for (const [p, v] of snap) if (!p.includes('settings.json')) assert.equal(snapshot(h).get(p), v, `${p} 가 바뀌었다`);
  assert.match(step(rb.out, 4), /✅ 이미 이 주소다/);
});

test('③-b 꺼진 첫 허브 — 옛 판의 user 항목(https · 이 허브가 아닌 곳)으로 그 허브라 보고 CA · 항목을 남긴다', async () => {
  const dead = `https://127.0.0.1:${await freePort()}/mcp`;
  const h = oldLayout(root, 'offline', A, dead);
  const r = await runSh(B, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  const nameB = `mcp-agent-hub-${B.label}`;
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'), '꺼진 허브의 CA 도 묶음에');
  assert.equal(readFileSync(join(CAD(h), `${A.label}.hub`), 'utf8'), `-\t${dead}\tmcp-agent-hub\n`);
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: dead }, [nameB]: { type: 'http', url: B.mcpUrl } });
  // 다시 — 기록 주소로 안다(여전히 꺼져 있어도)
  const r2 = await runSh(B, h);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.ok(step(r2.out, 4).startsWith(`4) MCP 서버 ${nameB}(user 범위)`), r2.out); // 기록 이름이 먼저 — 다시는 알림 없이
  assert.equal(readFileSync(join(CAD(h), `${A.label}.hub`), 'utf8'), `-	${dead}	mcp-agent-hub
`, '꺼진 허브의 기록 그대로');
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'));
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: dead }, [nameB]: { type: 'http', url: B.mcpUrl } });
});

test('③-c CLI 판(가짜 claude) — 둘째 허브는 claude mcp add 에 mcp-agent-hub-<이름표> · 첫 허브 항목은 안 건드린다', async () => {
  const h = oldLayout(root, 'cli', A);
  const fake = join(root, 'fake-claude-log.sh');
  writeFileSync(fake, '#!/usr/bin/env bash\necho "$*" >> "$FAKE_LOG"\n', { mode: 0o755 });
  const r = await runSh(B, h, { HUB_SETUP_CLAUDE: posix(fake) });
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  const log = readFileSync(join(h, 'claude.log'), 'utf8');
  assert.equal(log, `mcp remove -s user mcp-agent-hub-${B.label}\nmcp add -s user --transport http mcp-agent-hub-${B.label} ${B.mcpUrl}\n`);
});

test('④ 둘 중 하나 CA 바뀜 — 같은 MCP 주소의 옛 CA 를 뺀다 · 항목 이름은 이어 쓴다 · 다른 허브 그대로', async () => {
  const C = await startHub(root);
  let D: FakeHub | undefined;
  try {
    D = await startHub(root);
    const h = oldLayout(root, 'rotate', C);
    assert.equal((await runSh(D, h)).code, 0);
    const nameD = `mcp-agent-hub-${D.label}`;
    const oldD = D;
    await D.close();
    D = await startHub(root, { rest: oldD.rest, mcp: oldD.mcp }); // 같은 주소 · 새 CA
    assert.notEqual(D.label, oldD.label);
    assert.notEqual(await healthWith(D, PEM(h)), 200, '바뀐 CA 는 아직 묶음에 없다');
    const r = await runSh(D, h);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.ok(step(r.out, 2).includes(`ℹ️ 이 허브의 옛 CA 를 뺐다 — ${oldD.label}(같은 MCP 주소인데 CA 가 바뀌었다)`), r.out);
    assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(C, D).toString('latin1'), '묶음 = 다른 허브 + 새 CA(옛 CA 없음)');
    assert.deepEqual(Object.keys(cad(h)), [`${C.label}.hub`, `${C.label}.pem`, `${D.label}.hub`, `${D.label}.own-tokens`, `${D.label}.pem`].sort(), '토큰 표시도 새 이름표로');
    assert.equal(readFileSync(join(CAD(h), `${D.label}.hub`), 'utf8'), rec(D, nameD), '이름 = 옛 CA 의 이름(툴 이름이 안 바뀐다)');
    assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: C.mcpUrl }, [nameD]: { type: 'http', url: D.mcpUrl } });
    assert.equal(await healthWith(C, PEM(h)), 200);
    assert.equal(await healthWith(D, PEM(h)), 200);
    // 첫 허브(기본 이름)의 CA 가 바뀌어도 — 그 이름 그대로
    const oldC = C;
    await C.close();
    const C2 = await startHub(root, { rest: oldC.rest, mcp: oldC.mcp });
    try {
      const r2 = await runSh(C2, h);
      assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
      assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(C2, D).toString('latin1'));
      assert.equal(readFileSync(join(CAD(h), `${C2.label}.hub`), 'utf8'), rec(C2, 'mcp-agent-hub'));
      assert.ok(!existsSync(join(CAD(h), `${oldC.label}.pem`)));
      assert.equal(await healthWith(C2, PEM(h)), 200);
      assert.equal(await healthWith(D, PEM(h)), 200);
    } finally {
      await C2.close();
    }
  } finally {
    // 단언이 가운데서 실패해도 흉내 허브를 모두 닫는다 — 안 닫힌 서버가 시험 프로세스를 붙잡아 npm test 가 끝나지 않았다(D17 후속 · 11-30)
    // C 는 가운데서 이미 닫았을 수 있다(두 번 닫아도 된다 — close 콜백은 서버가 꺼져 있어도 불린다)
    await D?.close().catch(() => {});
    await C.close().catch(() => {});
  }
});

test('⑤ 남의 것 — 사내 묶음(NODE_EXTRA_CA_CERTS)은 덮지 않는다(같은 파일로 잇는 명령은 .new 를 거쳐) · 이 스크립트가 묶지 않은 인증서가 든 묶음 = 5 · 그대로', async () => {
  // (a) 사내 CA + 첫 허브 CA 를 이은 사용자 묶음(11-13 안내대로 만든 것) — 둘째 허브를 더하면 그 파일은 그대로 · ⚠️ + 5
  const h = home(root, 'corp');
  const corp = join(h, '.claude', 'mcphub-ca-bundle.pem');
  writeFileSync(corp, Buffer.concat([B.tls.cert, A.tls.ca])); // 사내 CA 흉내 = 시험 서버 인증서
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: { NODE_EXTRA_CA_CERTS: posix(corp) } }));
  const corpBytes = readFileSync(corp, 'latin1');
  const r = await runSh(B, h);
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(corp, 'latin1'), corpBytes, '사용자 묶음 그대로');
  assert.equal(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).env.NODE_EXTRA_CA_CERTS, posix(corp));
  assert.ok(r.err.includes(`mcphub-ca.pem" > "${posix(corp)}.new" && mv "${posix(corp)}.new" "${posix(corp)}" → 다시 bash setup-hub-tls.sh`), r.err);
  assert.ok(!r.err.includes(`> "${posix(corp)}" `), '같은 파일로 바로 잇는 명령(셸이 먼저 비운다)을 알리지 않는다');
  // (b) 옛 판 자리에 인증서 둘(이 스크립트는 한 장만 썼다) — 덮지 않는다 · 허브별 자리도 안 만든다
  const h2 = home(root, 'foreign-old');
  writeFileSync(PEM(h2), Buffer.concat([B.tls.cert, A.tls.ca]));
  const b2 = readFileSync(PEM(h2), 'latin1');
  const r2 = await runSh(A, h2);
  assert.equal(r2.code, 5, `${r2.out}\n${r2.err}`);
  assert.match(r2.err, /🔴 .*mcphub-ca\.pem 에 이 스크립트가 묶지 않은 인증서가 있다\(2장\) — 덮지 않는다/);
  assert.equal(readFileSync(PEM(h2), 'latin1'), b2);
  assert.ok(!existsSync(CAD(h2)), '허브별 자리도 안 만든다');
  // (c) 허브별 자리가 있는데 묶음에 모르는 장(손으로 이었다) — 5 · 그대로 · --check 도 ⚠️
  const h3 = home(root, 'foreign-new');
  assert.equal((await runSh(A, h3)).code, 0);
  appendFileSync(PEM(h3), B.tls.cert);
  const b3 = readFileSync(PEM(h3), 'latin1');
  const r3 = await runSh(A, h3);
  assert.equal(r3.code, 5, `${r3.out}\n${r3.err}`);
  assert.match(r3.err, /묶지 않은 인증서가 있다\(1장\)/);
  assert.equal(readFileSync(PEM(h3), 'latin1'), b3);
  const c3 = await runSh(A, h3, {}, ['--check']);
  assert.equal(c3.code, 5, `${c3.out}\n${c3.err}`);
  assert.match(step(c3.out, 2), /⚠️ 묶음에 이 스크립트가 묶지 않은 인증서 1장/);
});

test('⑥ --check 허브 둘 — 허브마다 줄 · 0 · 아무것도 안 쓴다 · 묶음이 허브별 파일과 어긋나면 ⚠️ 5 · 다시 돌리면 0', async () => {
  const h = oldLayout(root, 'check2', A);
  assert.equal((await runSh(B, h)).code, 0);
  assert.equal((await runSh(A, h)).code, 0);
  const snap = snapshot(h);
  const nameB = `mcp-agent-hub-${B.label}`;
  for (const [hub, me] of [
    [A, 'mcp-agent-hub'],
    [B, nameB],
  ] as const) {
    const c = await runSh(hub, h, {}, ['--check']);
    assert.equal(c.code, 0, `${c.out}\n${c.err}`);
    const s2 = step(c.out, 2);
    assert.ok(s2.includes('ℹ️ 허브 2곳의 CA 를 한 파일로 묶는다'), s2);
    const other = hub === A ? B : A;
    assert.ok(s2.includes(`${hub.label} · ${hub.mcpUrl} · (이 허브)`), s2);
    assert.ok(s2.includes(`${other.label} · ${other.mcpUrl} · ${other === A ? 'mcp-agent-hub' : nameB}`), s2);
    assert.match(step(c.out, 4), new RegExp(`4\\) MCP 서버 ${me}\\(user 범위\\)[^\\n]*\\n {3}✅ `));
  }
  assert.deepEqual(snapshot(h), snap, '--check 는 아무것도 안 쓴다');
  // 묶음에서 둘째 CA 가 빠졌다(손으로 덮었다) — 두 허브 모두 ⚠️ 5
  writeFileSync(PEM(h), A.tls.ca);
  const ca = await runSh(A, h, {}, ['--check']);
  assert.equal(ca.code, 5, `${ca.out}\n${ca.err}`);
  assert.match(step(ca.out, 2), /⚠️ 묶음이 허브별 파일과 어긋난다\(묶음에 없는 허브 CA 1장\) — bash setup-hub-tls\.sh 가 다시 묶는다/);
  const cb = await runSh(B, h, {}, ['--check']);
  assert.equal(cb.code, 5, `${cb.out}\n${cb.err}`);
  assert.match(step(cb.out, 2), /⚠️ 없거나 이 허브 CA 가 아니다/);
  // 다시 돌리면 다시 묶는다
  assert.equal((await runSh(A, h)).code, 0);
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'));
  assert.equal((await runSh(B, h, {}, ['--check'])).code, 0);
});

test('⑦ 영어 판 — 한글 0 · 같은 파일 · 같은 종료 코드', async () => {
  const h = oldLayout(root, 'en', A);
  const lan = await plainOther(A, B.mcp);
  if (lan) {
    const cj = readCj(h);
    cj.mcpServers['hub-a-lan'] = { type: 'http', url: lan.url };
    writeFileSync(join(h, '.claude.json'), json(cj));
  }
  const r = await runSh(B, h, { HUB_SCRIPT_LANG: 'en' });
  await lan?.close();
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(!HANGUL.test(r.out + r.err), (r.out + r.err).match(/.{0,40}[가-힣].{0,40}/)?.[0]);
  const nameB = `mcp-agent-hub-${B.label}`;
  assert.ok(r.out.includes(`ℹ️ mcp-agent-hub points to another hub (${A.label} · ${A.mcpUrl}) — not overwritten`), r.out);
  assert.ok(r.out.includes(`ℹ️ This hub = ${nameB} (to choose the name: HUB_SETUP_NAME=<name> bash setup-hub-tls.sh)`), r.out);
  assert.ok(r.out.includes('ℹ️ Bundling the CAs of 2 hubs into one file'), r.out);
  assert.ok(r.out.includes(`${B.label} · ${B.mcpUrl} · (this hub)`), r.out);
  if (lan) assert.ok(r.out.includes(`ℹ️ user · hub-a-lan · ${lan.url} — an old address of another hub (different CA fingerprint) · left as is (that hub's setup script fixes it)`), r.out);
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'));
  const c = await runSh(B, h, { HUB_SCRIPT_LANG: 'en' }, ['--check']);
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.ok(!HANGUL.test(c.out + c.err));
  // 어긋난 묶음 · 남의 묶음 · 옛 CA 뺌의 영어 줄
  writeFileSync(PEM(h), A.tls.ca);
  const cm = await runSh(A, h, { HUB_SCRIPT_LANG: 'en' }, ['--check']);
  assert.equal(cm.code, 5);
  assert.match(cm.out, /⚠️ The bundle does not match the per-hub files \(1 hub CAs missing from the bundle\)/);
  assert.ok(!HANGUL.test(cm.out + cm.err));
  const h2 = home(root, 'en-foreign');
  writeFileSync(PEM(h2), Buffer.concat([B.tls.cert, A.tls.ca]));
  const r2 = await runSh(A, h2, { HUB_SCRIPT_LANG: 'en' });
  assert.equal(r2.code, 5);
  assert.match(r2.err, /has certificates this script did not bundle \(2\) — not overwritten/);
  assert.ok(!HANGUL.test(r2.out + r2.err));
});

test('⑧ 이름 — HUB_SETUP_NAME 이 이기고 기록돼 다음에도 그 이름 · 다른 허브를 가리키던 이름이면 알리고 바꾼다 · http 옛 주소(지문 다름)도 다른 허브', async () => {
  // 첫 허브가 아직 옛 http 주소(HTTPS 로 옮기기 전)인 머신 — 둘째 허브는 그 이름을 덮지 않는다(안내의 지문이 다르다)
  const h = home(root, 'names');
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${A.mcp}/mcp` } } }));
  const r = await runSh(B, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(step(r.out, 4).includes(`ℹ️ mcp-agent-hub 은 다른 허브(지문이 다른 허브 · http://127.0.0.1:${A.mcp}/mcp)를 가리킨다 — 덮지 않는다`), r.out);
  assert.deepEqual(Object.keys(readCj(h).mcpServers), ['mcp-agent-hub', `mcp-agent-hub-${B.label}`]);
  // 고른 이름 — 기록되어 다음엔 HUB_SETUP_NAME 없이도
  const h2 = home(root, 'names2');
  const r2 = await runSh(B, h2, { HUB_SETUP_NAME: 'hub-b' });
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.equal(readFileSync(join(CAD(h2), `${B.label}.hub`), 'utf8'), rec(B, 'hub-b'));
  const r3 = await runSh(B, h2);
  assert.equal(r3.code, 0, `${r3.out}\n${r3.err}`);
  assert.deepEqual(Object.keys(readCj(h2).mcpServers), ['hub-b'], '다음에도 그 이름(mcp-agent-hub 를 새로 만들지 않는다)');
  // HUB_SETUP_NAME 이 다른 허브의 이름이면 — 알리고 이 허브로 바꾼다(고른 대로)
  const h3 = oldLayout(root, 'names3', A);
  const r4 = await runSh(B, h3, { HUB_SETUP_NAME: 'mcp-agent-hub' });
  assert.equal(r4.code, 0, `${r4.out}\n${r4.err}`);
  assert.ok(step(r4.out, 4).includes(`ℹ️ mcp-agent-hub 은 다른 허브(${A.label} · ${A.mcpUrl})를 가리켰다 — HUB_SETUP_NAME 대로 이 허브 주소로 바꾼다`), r4.out);
  assert.deepEqual(readCj(h3).mcpServers, { 'mcp-agent-hub': { type: 'http', url: B.mcpUrl } });
});

test('③-d 옛 판에서 다른 이름(HUB_SETUP_NAME)으로 둔 첫 허브 — 그 CA 로 통하는 항목으로 그 허브를 안다 · 둘째 허브는 빈 기본 이름', async () => {
  const h = oldLayout(root, 'custom', A);
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'hub-a': { type: 'http', url: A.mcpUrl } } }));
  const r = await runSh(B, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'));
  assert.equal(readFileSync(join(CAD(h), `${A.label}.hub`), 'utf8'), `-\t${A.mcpUrl}\thub-a\n`);
  assert.deepEqual(readCj(h).mcpServers, { 'hub-a': { type: 'http', url: A.mcpUrl }, 'mcp-agent-hub': { type: 'http', url: B.mcpUrl } });
  assert.equal(await healthWith(A, PEM(h)), 200);
  assert.equal(await healthWith(B, PEM(h)), 200);
});

test('①-b 한 허브 기기(옛 판 자리) · 그 허브가 CA 를 새로 만들었다 — 옛 판처럼 새 CA 하나만 · 같은 이름 · 옛 CA 는 남기지 않는다', async () => {
  const C = await startHub(root);
  let h: string;
  try {
    h = oldLayout(root, 'rot-old', C);
  } finally {
    await C.close(); // 옛 자리를 만들다 실패해도 닫는다(④ 와 같은 까닭)
  }
  const C2 = await startHub(root, { rest: C.rest, mcp: C.mcp });
  try {
    const r = await runSh(C2, h);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.equal(readFileSync(PEM(h), 'latin1'), C2.tls.ca.toString('latin1'), '묶음 = 새 CA 하나(옛 판의 cp 와 같은 결과)');
    assert.deepEqual(cad(h), { [`${C2.label}.hub`]: rec(C2, 'mcp-agent-hub'), [`${C2.label}.pem`]: C2.tls.ca.toString('latin1') });
    assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: C2.mcpUrl } });
    assert.equal(await healthWith(C2, PEM(h)), 200);
  } finally {
    await C2.close();
  }
});
