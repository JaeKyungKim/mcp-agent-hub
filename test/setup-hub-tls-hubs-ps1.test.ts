// setup-hub-tls.ps1 — 한 기기가 허브 둘(이상)에 붙는다(D17 · sh 판 시험 test/setup-hub-tls-hubs.test.ts 와 같은 뜻 · 같은 바이트).
// Windows 에서만(PowerShell 5.1). 가짜 HOME(HUB_SETUP_HOME) · claude CLI 없음 = node 로 직접 · 허브 둘 = test/setup-hub-tls-hubs-kit.ts.
//   ① 한 허브 다시 = 무변화 · ② 옛 한 파일 → 허브별(묶음을 다시 쓰지 않는다) · ③ 둘째 허브 — sh 판과 같은 파일(묶음 · 기록 · 항목)
//   · 줄 · 섞어 돌려도(sh 로 첫 허브 → ps1 로 둘째) 같다 · ④ CA 바뀜 · ⑤ 남의 것 · ⑥ -Check 허브 둘 · ⑦ 영어 판
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  runPs,
  runSh,
  snapshot,
  startHub,
  type FakeHub,
} from './setup-hub-tls-hubs-kit';

const WIN = process.platform !== 'win32';
const root = mkdtempSync(join(tmpdir(), 'setup-hubs-ps-test-'));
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

const step = (out: string, n: number) => out.slice(out.indexOf(`${n}) `), out.indexOf(`${n + 1}) `));
const stamp = new Date('2020-01-01T00:00:00Z');
const old = (p: string) => utimesSync(p, stamp, stamp);

test('ps1 ① 한 허브 다시 = 무변화 · ② 옛 한 파일 → 허브별(묶음 바이트 그대로 · 다시 쓰지 않는다) · -Check 0', { skip: WIN }, async () => {
  const h = home(root, 'ps-one');
  const r = await runPs(A, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), A.tls.ca.toString('latin1'));
  assert.deepEqual(cad(h), { [`${A.label}.hub`]: rec(A, 'mcp-agent-hub'), [`${A.label}.pem`]: A.tls.ca.toString('latin1') });
  assert.deepEqual(readCj(h).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl } });
  assert.doesNotMatch(r.out, /허브 \d곳|다른 허브|옛 CA/);
  old(PEM(h));
  const r2 = await runPs(A, h);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.equal(statSync(PEM(h)).mtimeMs, stamp.getTime(), '바꿀 게 없으면 묶음을 안 쓴다');

  const hm = oldLayout(root, 'ps-migrate', A);
  assert.equal((await runPs(A, hm, {}, ['-Check'])).code, 0, '옛 판 머신의 -Check 는 지금처럼 0');
  old(PEM(hm));
  const cj = readFileSync(join(hm, '.claude.json'), 'latin1');
  const rm = await runPs(A, hm);
  assert.equal(rm.code, 0, `${rm.out}\n${rm.err}`);
  assert.equal(statSync(PEM(hm)).mtimeMs, stamp.getTime());
  assert.deepEqual(cad(hm), { [`${A.label}.hub`]: rec(A, 'mcp-agent-hub'), [`${A.label}.pem`]: A.tls.ca.toString('latin1') });
  assert.equal(readFileSync(join(hm, '.claude.json'), 'latin1'), cj);
  assert.equal((await runPs(A, hm, {}, ['-Check'])).code, 0);
});

test('ps1 ③ 둘째 허브 — sh 판과 같은 파일 · 같은 줄 · 두 허브 TLS · 섞어 돌려도 같다 · 다시 돌려도 그대로', { skip: WIN }, async () => {
  const nameB = `mcp-agent-hub-${B.label}`;
  const hs = oldLayout(root, 'mix-sh', A);
  const hp = oldLayout(root, 'mix-ps', A);
  oldDesktop(hs, A, 'hub-a-old');
  const desk = oldDesktop(hp, A, 'hub-a-old');
  // 다른 PC 의 첫 허브(같은 MCP 포트)의 옛 http 주소 — 5) 가 다른 허브로 보고 그대로 둔다(sh 판과 같은 줄)
  const lan = await plainOther(A, B.mcp);
  if (lan) {
    for (const x of [hs, hp]) {
      const cj = readCj(x);
      cj.mcpServers['hub-a-lan'] = { type: 'http', url: lan.url };
      writeFileSync(join(x, '.claude.json'), json(cj));
    }
  }
  const deskBytes = readFileSync(desk, 'latin1');
  const a = await runSh(B, hs, { HUB_SETUP_JSON_TOOL: 'node' });
  const b = await runPs(B, hp);
  await lan?.close();
  assert.equal(a.code, 0, `${a.out}\n${a.err}`);
  assert.equal(b.code, 0, `${b.out}\n${b.err}`);
  assert.equal(readFileSync(PEM(hp), 'latin1'), bundleOf(A, B).toString('latin1'), '묶음 = 두 CA(이름표 차례)');
  assert.deepEqual(cad(hp), cad(hs), '허브별 파일 · 기록 = sh 판과 같은 바이트');
  assert.equal(readFileSync(join(hp, '.claude.json'), 'latin1'), readFileSync(join(hs, '.claude.json'), 'latin1'), '~/.claude.json 같은 바이트(node)');
  const lanEntry = lan ? { 'hub-a-lan': { type: 'http', url: lan.url } } : {};
  assert.deepEqual(readCj(hp).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl }, ...lanEntry, [nameB]: { type: 'http', url: B.mcpUrl } });
  if (lan) assert.ok(step(b.out, 5).includes(`ℹ️ user · hub-a-lan · ${lan.url} — 다른 허브(CA 지문이 다르다)의 옛 주소 · 그대로 둔다`), b.out);
  assert.equal(readFileSync(desk, 'latin1'), deskBytes, '다른 허브의 데스크톱 항목 그대로');
  const norm = (o: string) => o.replace(/mix-sh|mix-ps/g, 'X').replace("HUB_SETUP_NAME=<이름> bash setup-hub-tls.sh", "$env:HUB_SETUP_NAME='<이름>'; setup-hub-tls.ps1");
  assert.equal(norm(step(b.out, 4)), norm(step(a.out, 4)), '4) 줄 = sh 판(명령 꼴만 다르다)');
  assert.equal(norm(step(b.out, 5)), norm(step(a.out, 5)), '5) 줄 = sh 판');
  const two = (o: string) => o.split('\n').filter((l) => /허브 \d곳|^ {6}[0-9a-f]{8} · /.test(l)).join('\n');
  assert.equal(norm(two(b.out)), norm(two(a.out)), '2) 허브마다 줄 = sh 판');
  assert.equal(await healthWith(A, PEM(hp)), 200);
  assert.equal(await healthWith(B, PEM(hp)), 200);
  // 섞어 — sh 로 첫 허브를 설정한 머신에 ps1 로 둘째
  const hx = home(root, 'mix-x');
  assert.equal((await runSh(A, hx, { HUB_SETUP_JSON_TOOL: 'node' })).code, 0);
  const x = await runPs(B, hx);
  assert.equal(x.code, 0, `${x.out}\n${x.err}`);
  assert.equal(readFileSync(PEM(hx), 'latin1'), bundleOf(A, B).toString('latin1'));
  assert.deepEqual(readCj(hx).mcpServers, { 'mcp-agent-hub': { type: 'http', url: A.mcpUrl }, [nameB]: { type: 'http', url: B.mcpUrl } });
  // 다시 — 첫 허브가 한 번 돌면 제 기록에 REST 주소를 적는다(옛 판에서 옮긴 기록은 -) · 그 뒤로는 둘 다 그대로
  assert.equal((await runPs(A, hp)).code, 0);
  assert.equal(readFileSync(join(CAD(hp), `${A.label}.hub`), 'utf8'), rec(A, 'mcp-agent-hub'));
  const snap = snapshot(hp);
  assert.equal((await runPs(B, hp)).code, 0);
  assert.equal((await runPs(A, hp)).code, 0);
  for (const [p, v] of snap) if (!p.includes('settings.json') && !p.includes('claude_desktop_config')) assert.equal(snapshot(hp).get(p), v, `${p} 가 바뀌었다`);
});

test('ps1 ④ CA 바뀜 — 같은 MCP 주소의 옛 CA 를 뺀다 · 이름 이어 쓴다', { skip: WIN }, async () => {
  const C = await startHub(root);
  let D = await startHub(root);
  try {
    const h = oldLayout(root, 'ps-rotate', C);
    assert.equal((await runPs(D, h)).code, 0);
    const nameD = `mcp-agent-hub-${D.label}`;
    const oldD = D;
    await D.close();
    D = await startHub(root, { rest: oldD.rest, mcp: oldD.mcp });
    const r = await runPs(D, h);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.ok(step(r.out, 2).includes(`ℹ️ 이 허브의 옛 CA 를 뺐다 — ${oldD.label}(같은 MCP 주소인데 CA 가 바뀌었다)`), r.out);
    assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(C, D).toString('latin1'));
    assert.equal(readFileSync(join(CAD(h), `${D.label}.hub`), 'utf8'), rec(D, nameD));
    assert.ok(!existsSync(join(CAD(h), `${oldD.label}.pem`)) && !existsSync(join(CAD(h), `${oldD.label}.hub`)));
    assert.equal(await healthWith(C, PEM(h)), 200);
    assert.equal(await healthWith(D, PEM(h)), 200);
  } finally {
    await C.close();
    await D.close().catch(() => {});
  }
});

test('ps1 ⑤ 남의 것 — 사내 묶음 그대로(.new 를 거쳐 잇는 명령) · 묶지 않은 인증서가 든 묶음 = 5 · 그대로 · -Check ⚠️', { skip: WIN }, async () => {
  const h = home(root, 'ps-corp');
  const corp = join(h, '.claude', 'mcphub-ca-bundle.pem');
  writeFileSync(corp, Buffer.concat([B.tls.cert, A.tls.ca]));
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: { NODE_EXTRA_CA_CERTS: posix(corp) } }));
  const corpBytes = readFileSync(corp, 'latin1');
  const r = await runPs(B, h);
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(corp, 'latin1'), corpBytes);
  assert.ok(r.err.includes(`Set-Content -Encoding ascii '${posix(corp)}.new'; Move-Item -Force '${posix(corp)}.new' '${posix(corp)}'`), r.err);

  const h2 = home(root, 'ps-foreign-old');
  writeFileSync(PEM(h2), Buffer.concat([B.tls.cert, A.tls.ca]));
  const b2 = readFileSync(PEM(h2), 'latin1');
  const r2 = await runPs(A, h2);
  assert.equal(r2.code, 5, `${r2.out}\n${r2.err}`);
  assert.match(r2.err, /🔴 .*mcphub-ca\.pem 에 이 스크립트가 묶지 않은 인증서가 있다\(2장\) — 덮지 않는다/);
  assert.equal(readFileSync(PEM(h2), 'latin1'), b2);
  assert.ok(!existsSync(CAD(h2)));

  const h3 = home(root, 'ps-foreign-new');
  assert.equal((await runPs(A, h3)).code, 0);
  appendFileSync(PEM(h3), B.tls.cert);
  const b3 = readFileSync(PEM(h3), 'latin1');
  const r3 = await runPs(A, h3);
  assert.equal(r3.code, 5, `${r3.out}\n${r3.err}`);
  assert.equal(readFileSync(PEM(h3), 'latin1'), b3);
  const c3 = await runPs(A, h3, {}, ['-Check']);
  assert.equal(c3.code, 5);
  assert.match(step(c3.out, 2), /⚠️ 묶음에 이 스크립트가 묶지 않은 인증서 1장/);
});

test('ps1 ⑥ -Check 허브 둘 — 허브마다 줄 · 0 · 아무것도 안 쓴다 · 어긋나면 ⚠️ 5 · ⑦ 영어 판 한글 0', { skip: WIN }, async () => {
  const h = oldLayout(root, 'ps-check2', A);
  assert.equal((await runPs(B, h)).code, 0);
  const snap = snapshot(h);
  const c = await runPs(A, h, {}, ['-Check']);
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.ok(step(c.out, 2).includes(`${A.label} · ${A.mcpUrl} · (이 허브)`) && step(c.out, 2).includes(`${B.label} · ${B.mcpUrl} · mcp-agent-hub-${B.label}`), c.out);
  assert.deepEqual(snapshot(h), snap);
  writeFileSync(PEM(h), A.tls.ca);
  const cm = await runPs(A, h, {}, ['-Check']);
  assert.equal(cm.code, 5, `${cm.out}\n${cm.err}`);
  assert.match(step(cm.out, 2), /⚠️ 묶음이 허브별 파일과 어긋난다\(묶음에 없는 허브 CA 1장\) — setup-hub-tls\.ps1 이 다시 묶는다/);
  // 영어
  const he = oldLayout(root, 'ps-en', A);
  const e = await runPs(B, he, { HUB_SCRIPT_LANG: 'en' });
  assert.equal(e.code, 0, `${e.out}\n${e.err}`);
  assert.ok(!HANGUL.test(e.out + e.err), (e.out + e.err).match(/.{0,40}[가-힣].{0,40}/)?.[0]);
  assert.ok(e.out.includes(`ℹ️ mcp-agent-hub points to another hub (${A.label} · ${A.mcpUrl}) — not overwritten`), e.out);
  assert.ok(e.out.includes(`ℹ️ This hub = mcp-agent-hub-${B.label} (to choose the name: $env:HUB_SETUP_NAME='<name>'; setup-hub-tls.ps1)`), e.out);
  assert.ok(e.out.includes('ℹ️ Bundling the CAs of 2 hubs into one file'), e.out);
  const ec = await runPs(B, he, { HUB_SCRIPT_LANG: 'en' }, ['-Check']);
  assert.equal(ec.code, 0, `${ec.out}\n${ec.err}`);
  assert.ok(!HANGUL.test(ec.out + ec.err));
});

test('ps1 ③-d 다른 이름으로 둔 첫 허브(그 CA 로 안다) · ③-b 꺼진 첫 허브(기록) · ①-b 한 허브가 CA 를 새로 만듦 = 새 CA 하나만', { skip: WIN }, async () => {
  const h = oldLayout(root, 'ps-custom', A);
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'hub-a': { type: 'http', url: A.mcpUrl } } }));
  const r = await runPs(B, h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(PEM(h), 'latin1'), bundleOf(A, B).toString('latin1'));
  assert.equal(readFileSync(join(CAD(h), `${A.label}.hub`), 'utf8'), `-\t${A.mcpUrl}\thub-a\n`);
  assert.deepEqual(readCj(h).mcpServers, { 'hub-a': { type: 'http', url: A.mcpUrl }, 'mcp-agent-hub': { type: 'http', url: B.mcpUrl } });

  const dead = 'https://127.0.0.1:9/mcp'; // 아무것도 안 듣는 포트 — 꺼진 첫 허브
  const ho = oldLayout(root, 'ps-offline', A, dead);
  const ro = await runPs(B, ho);
  assert.equal(ro.code, 0, `${ro.out}\n${ro.err}`);
  assert.equal(readFileSync(PEM(ho), 'latin1'), bundleOf(A, B).toString('latin1'), '꺼진 허브의 CA 도 묶음에');
  assert.equal(readFileSync(join(CAD(ho), `${A.label}.hub`), 'utf8'), `-\t${dead}\tmcp-agent-hub\n`);
  assert.deepEqual(readCj(ho).mcpServers, { 'mcp-agent-hub': { type: 'http', url: dead }, [`mcp-agent-hub-${B.label}`]: { type: 'http', url: B.mcpUrl } });

  const C = await startHub(root);
  const hr = oldLayout(root, 'ps-rot-old', C);
  await C.close();
  const C2 = await startHub(root, { rest: C.rest, mcp: C.mcp });
  try {
    const rr = await runPs(C2, hr);
    assert.equal(rr.code, 0, `${rr.out}\n${rr.err}`);
    assert.equal(readFileSync(PEM(hr), 'latin1'), C2.tls.ca.toString('latin1'));
    assert.deepEqual(cad(hr), { [`${C2.label}.hub`]: rec(C2, 'mcp-agent-hub'), [`${C2.label}.pem`]: C2.tls.ca.toString('latin1') });
    assert.deepEqual(readCj(hr).mcpServers, { 'mcp-agent-hub': { type: 'http', url: C2.mcpUrl } });
  } finally {
    await C2.close();
  }
});
