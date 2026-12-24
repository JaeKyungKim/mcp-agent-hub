// 허브 HTTPS(src/util/hub-tls.ts · scripts/make-hub-tls.ts) — 계약을 고정한다:
//   ① 파일 둘 다 있으면 읽는다 · 둘 다 없으면 null(HTTP) · 하나만 있으면 던진다(조용히 HTTP 로 뜨지 않는다) · HUB_TLS=off 면 null
//   ② 스킴은 **기동이 정한다**(startHubTls) — 파일이 있어도 리스너 없이 부르는 restBase 는 http 그대로
//   ③ 만들기 스크립트 — CA + 서버 + 폐기 목록 · SAN 127.0.0.1 · 키 짝 · 같은 자리 덮어쓰기 거부(--force 만)
//   ③-b CA 이름 제한 — 같은 CA 가 서명해도 제한 밖 이름(www.google.com)이면 클라이언트가 거절 · renew 로 이름을 늘리면 3
//   ③-c a hub made for this PC only moves to the LAN with a plain --renew-server: the PC's name, which that CA does not allow, is left
//        out and the LAN addresses go in · same CA · a name asked for with --dns still stops with 3
//   ③-d nothing of its working folder stays in the temporary folder, whether it succeeds or stops with 3 (it holds a copy of the CA key)
//   ⑥~⑨ 만료 — 폐기 목록 nextUpdate 읽기 · 가장 가까운 것 · 남은 날(내림) · 기동 경고(60일 · 현지 날짜 · 갱신 명령 · 던지지 않음)
//        · /health.tls_expiry(TLS 일 때만 · 못 만들면 칸만 뺀다) · 30일짜리 인증서로 진짜 허브가 뜨고 경고 한 줄
//   ⑩ 이 PC 의 주소 ↔ 서버 인증서 SAN(12-08 실기기 — DHCP 로 주소가 바뀌어 SAN 에 없었다) — 판정(루프백 · 이름 · 모든 주소 = 기본 경로 ·
//        특정 IP = 그것) · 경고 글 · 다시 재기(새로 빠진 주소만 한 번) · /health.tls_san(LAN · HTTPS 일 때만 · 맨 뒤) · 기본 경로 재기(진짜)
//   ⑪ 진짜 허브 · LAN · SAN 루프백만 — 기동 경고 한 줄(code=tls.san_missing) · /health.tls_san = 기본 경로 주소 · in_san false
//   ⑩-e new certificate address order (make-hub-tls) — default-route address first (revocation-list URLs too) · 127.0.0.1 last
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)
import './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { X509Certificate, createPrivateKey } from 'node:crypto';

import {
  loadHubTls,
  startHubTls,
  hubScheme,
  setHubTlsForTest,
  tlsDir,
  TLS_CERT_FILE,
  TLS_KEY_FILE,
  crlNextUpdate,
  tlsExpiries,
  nearestTlsExpiry,
  tlsExpiryWarnings,
  sanIps,
  orderSanIps,
  tlsSanCheck,
  tlsSanWarning,
  refreshTlsSan,
  currentTlsSan,
  resetTlsSanForTest,
  routeAddress,
} from '../src/util/hub-tls';
import { networkInterfaces } from 'node:os';
import https from 'node:https';
import http from 'node:http';
import { filesConfig, restBase, uploadCommands, downloadCommands, CLIENT_CA_BASH, CLIENT_CA_PS } from '../src/files/store';
import { buildApiApp } from '../src/api/index';
import { serverInstructions } from '../src/mcp/instructions';
import { HubInstance, makeFreshDb, type HubLine } from './reconnect/hub';
import { makeTestTls } from './tls-helper';
import { fixtureTlsDir } from './tls-fixture';
import { tempDir } from './temp-dir';
import { freePort } from './free-port';

const FX = fixtureTlsDir();
const REPO = join(__dirname, '..');
const root = mkdtempSync(join(tmpdir(), 'hub-tls-test-'));
after(() => {
  setHubTlsForTest(null);
  rmSync(root, { recursive: true, force: true });
});
const dirWith = (name: string, files: string[]) => {
  const d = join(root, name);
  spawnSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(d)},{recursive:true})`]);
  for (const f of files) copyFileSync(join(FX, f), join(d, f));
  return d;
};

test('① 읽기 — 둘 다 · 없음 · 반쪽 · off', () => {
  const both = dirWith('both', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']);
  const t = loadHubTls({ HUB_TLS_DIR: both });
  assert.ok(t);
  assert.match(t.fingerprint256, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.match(t.subjectAltName, /IP Address:127\.0\.0\.1/);
  assert.equal(loadHubTls({ HUB_TLS_DIR: join(root, 'none') }), null, '없으면 HTTP');
  const half = dirWith('half', [TLS_CERT_FILE]);
  assert.throws(() => loadHubTls({ HUB_TLS_DIR: half }), /hub\.key · ca\.pem 가 없다/);
  const noCa = dirWith('noca', [TLS_CERT_FILE, TLS_KEY_FILE]);
  assert.throws(() => loadHubTls({ HUB_TLS_DIR: noCa }), /ca\.pem 가 없다/, 'CA 없이 뜨지 않는다(클라이언트가 믿을 것이 없다)');
  assert.ok(t.crl && t.crl.length > 0, '폐기 목록');
  assert.equal(t.fingerprint256, new X509Certificate(t.ca).fingerprint256, '지문 = CA 지문');
  assert.equal(loadHubTls({ HUB_TLS_DIR: both, HUB_TLS: 'off' }), null);
  assert.equal(loadHubTls({ HUB_TLS_DIR: both, HUB_TLS: 'OFF' }), null);
  assert.ok(tlsDir({}).endsWith('mcphub-tls'), '기본 자리 = 저장소 옆 mcphub-tls');
});

test('② 스킴은 기동이 정한다 — restBase 가 따른다', () => {
  setHubTlsForTest(null);
  assert.equal(hubScheme(), 'http');
  const cfg = filesConfig({});
  assert.equal(restBase(cfg, 'http://192.168.0.9:4000/mcp'), 'http://192.168.0.9:4001');
  const both = dirWith('both2', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem']);
  // 이 PC 에 인증서 파일이 있어도(기본 자리 = env) 리스너가 안 떴으면 http — 시험 · 스크립트가 https 주소를 내지 않게
  const saved = process.env.HUB_TLS_DIR;
  process.env.HUB_TLS_DIR = both;
  try {
    assert.equal(hubScheme(), 'http', '파일만으로는 스킴이 안 바뀐다');
    assert.equal(restBase(cfg, 'http://192.168.0.9:4000/mcp'), 'http://192.168.0.9:4001');
  } finally {
    if (saved === undefined) delete process.env.HUB_TLS_DIR;
    else process.env.HUB_TLS_DIR = saved;
  }
  assert.ok(startHubTls({ HUB_TLS_DIR: both }));
  assert.equal(hubScheme(), 'https');
  assert.equal(restBase(cfg, 'http://192.168.0.9:4000/mcp'), 'https://192.168.0.9:4001', 'Host 헤더의 호스트 · 스킴은 리스너');
  assert.equal(startHubTls({ HUB_TLS_DIR: both, HUB_TLS: 'off' }), null);
  assert.equal(hubScheme(), 'http');
});

test('③ 만들기 스크립트 — CA + 서버 + 폐기 목록 · SAN · 폐기 목록 주소 · 덮어쓰기 거부 · --renew-server 는 CA 그대로', (t) => {
  const dir = join(root, 'made');
  const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');
  const env = { ...process.env, HUB_TLS_DIR: dir };
  const r = spawnSync(process.execPath, [tsx, script, '--days', '30', '--dns', 'hub.test', '--crl-port', '4999'], { env, encoding: 'utf8' });
  if (r.status === 2) return t.skip('openssl 없음');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /CA 지문\(SHA-256\) ([0-9A-F]{2}:){31}[0-9A-F]{2}/);
  assert.doesNotMatch(r.stdout, /PRIVATE KEY/, '개인 키를 찍지 않는다');
  const ca = new X509Certificate(readFileSync(join(dir, 'ca.pem')));
  const leaf = new X509Certificate(readFileSync(join(dir, TLS_CERT_FILE)));
  assert.ok(leaf.checkPrivateKey(createPrivateKey(readFileSync(join(dir, TLS_KEY_FILE)))));
  assert.ok(leaf.checkIssued(ca) && leaf.verify(ca.publicKey), '서버 인증서는 CA 가 서명');
  assert.equal(ca.ca, true);
  assert.equal(leaf.ca, false);
  assert.match(leaf.subjectAltName ?? '', /IP Address:127\.0\.0\.1/);
  assert.match(leaf.subjectAltName ?? '', /DNS:hub\.test/);
  assert.match(r.stdout, /http:\/\/127\.0\.0\.1:4999\/tls\/ca\.crl/, '폐기 목록 주소 = 허브 REST 포트의 평문 갈래');
  assert.ok(existsSync(join(dir, 'ca.crl')) && existsSync(join(dir, 'ca.key')));
  const again = spawnSync(process.execPath, [tsx, script], { env, encoding: 'utf8' });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /이미 있다/);
  const renew = spawnSync(process.execPath, [tsx, script, '--renew-server', '--days', '30'], { env, encoding: 'utf8' });
  assert.equal(renew.status, 0, renew.stderr);
  const ca2 = new X509Certificate(readFileSync(join(dir, 'ca.pem')));
  const leaf2 = new X509Certificate(readFileSync(join(dir, TLS_CERT_FILE)));
  assert.equal(ca2.fingerprint256, ca.fingerprint256, '--renew-server 는 CA 를 안 바꾼다(클라이언트 무변화)');
  assert.notEqual(leaf2.fingerprint256, leaf.fingerprint256, '서버 인증서는 새로');
  assert.ok(leaf2.checkIssued(ca2));
  assert.ok((leaf2.subjectAltName ?? '').includes(`DNS:${hostname()}`), 'a name the CA allows stays in the renewed certificate');
});

test('③-b CA 이름 제한 — 허브 이름(DNS)만 · IP 제한 없음 · 같은 CA 가 서명해도 제한 밖 이름이면 클라이언트가 거절 · renew 로 이름을 늘리면 3', async (t) => {
  // 10-20 소유자 "사설 IP · 허브 이름만": ca.key 가 새도 그 CA 로 다른 사이트(www.google.com)를 흉내 낼 수 없어야 한다.
  const dir = join(root, 'nc');
  const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');
  const env = { ...process.env, HUB_TLS_DIR: dir };
  const r = spawnSync(process.execPath, [tsx, script, '--loopback-only', '--days', '30', '--dns', 'hub.test', '--crl-port', '4999'], { env, encoding: 'utf8' });
  if (r.status === 2) return t.skip('openssl 없음');
  assert.equal(r.status, 0, r.stderr);
  // DNS 만 — IP 제한은 Claude Code(Bun)가 "unsupported name constraint type" 으로 서버 인증서를 통째로 거절한다(10-20 실측)
  assert.match(r.stdout, /CA 이름 제한 DNS:localhost · DNS:hub\.test\n/);
  assert.doesNotMatch(r.stdout, /CA 이름 제한 .*IP:/, 'IP 제한을 넣으면 Claude Code 가 못 붙는다');
  const openssl = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'].find(
    (c) => spawnSync(c, ['version'], { encoding: 'utf8' }).status === 0,
  )!;
  // 같은 CA 로 제한 밖 이름을 섞은 서버 인증서(흉내) — SAN 에 127.0.0.1 이 있어도 www.google.com 때문에 사슬 전체가 무효
  writeFileSync(join(dir, 'bad.cnf'), ['[e]', 'subjectAltName = IP:127.0.0.1,DNS:www.google.com', 'extendedKeyUsage = serverAuth', ''].join('\n'));
  const mk = (args: string[]) => {
    const o = spawnSync(openssl, args, { cwd: dir, encoding: 'utf8' });
    assert.equal(o.status, 0, `${args.join(' ')}: ${o.stderr}`);
  };
  mk(['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'bad.key', '-out', 'bad.csr', '-subj', '/CN=www.google.com']);
  mk(['x509', '-req', '-in', 'bad.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'bad.pem', '-days', '1', '-extfile', 'bad.cnf', '-extensions', 'e']);
  const ca = readFileSync(join(dir, 'ca.pem'));
  const tryServe = async (cert: string, key: string) => {
    const srv = https.createServer({ cert: readFileSync(join(dir, cert)), key: readFileSync(join(dir, key)) }, (_q, s) => s.end('ok'));
    await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res));
    const port = (srv.address() as { port: number }).port;
    try {
      return await new Promise<string>((res) => {
        const q = https.get({ host: '127.0.0.1', port, path: '/', ca, timeout: 3000 }, (s) => {
          s.resume();
          s.on('end', () => res('ok'));
        });
        q.on('error', (e: NodeJS.ErrnoException) => res(`${e.code ?? ''} ${e.message}`));
      });
    } finally {
      srv.close();
    }
  };
  assert.equal(await tryServe(TLS_CERT_FILE, TLS_KEY_FILE), 'ok', '허브 서버 인증서(제한 안)는 붙는다');
  assert.match(await tryServe('bad.pem', 'bad.key'), /subtree|name constraint/i, '같은 CA 가 서명해도 제한 밖 이름이면 거절');
  // renew 로 제한 밖 이름을 더하면 3 · 서버 인증서는 그대로
  const before = readFileSync(join(dir, TLS_CERT_FILE), 'utf8');
  const renew = spawnSync(process.execPath, [tsx, script, '--renew-server', '--loopback-only', '--dns', 'evil.example', '--days', '30'], { env, encoding: 'utf8' });
  assert.equal(renew.status, 3, renew.stdout + renew.stderr);
  assert.match(renew.stderr, /이름 제한 밖/);
  assert.equal(readFileSync(join(dir, TLS_CERT_FILE), 'utf8'), before, '실패한 renew 는 파일을 안 바꾼다');
});

test('③-c a hub made for this PC only moves to the LAN — --renew-server leaves out the PC name its CA does not allow', async (t) => {
  // The install default (this PC only) makes a CA limited to "localhost". The hint after `install.cjs --lan` is a plain --renew-server,
  // which adds this PC's name: outside the CA's name limits, so it used to stop with 3 and other PCs could never connect.
  if (hostname().toLowerCase() === 'localhost') return t.skip('this PC is called localhost');
  const dir = join(root, 'to-lan');
  const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');
  const env = { ...process.env, HUB_TLS_DIR: dir };
  const make = (...args: string[]) => spawnSync(process.execPath, [tsx, script, ...args, '--days', '30'], { env, encoding: 'utf8' });
  const first = make('--loopback-only');
  if (first.status === 2) return t.skip('openssl 없음');
  assert.equal(first.status, 0, first.stderr);
  const ca = readFileSync(join(dir, 'ca.pem'), 'utf8');
  const lan = Object.values(networkInterfaces()).flatMap((l) => (l ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address));

  const renew = make('--renew-server');
  assert.equal(renew.status, 0, renew.stdout + renew.stderr);
  assert.equal(readFileSync(join(dir, 'ca.pem'), 'utf8'), ca, 'same CA — the clients that trust it keep working');
  const names = (new X509Certificate(readFileSync(join(dir, TLS_CERT_FILE))).subjectAltName ?? '').split(', ');
  for (const a of lan) assert.ok(names.includes(`IP Address:${a}`), `LAN address missing: ${names.join(' ')}`);
  assert.deepEqual(names.filter((n) => n.startsWith('DNS:')), ['DNS:localhost']);
  assert.ok(renew.stdout.includes(`뺀 이름   ${hostname()} `), `says which name was left out: ${renew.stdout}`);

  const before = readFileSync(join(dir, TLS_CERT_FILE), 'utf8');
  const asked = make('--renew-server', '--dns', 'other.example');
  assert.equal(asked.status, 3, 'a name asked for by hand is not dropped in silence');
  assert.match(asked.stderr, /이름 제한 밖/);
  assert.equal(readFileSync(join(dir, TLS_CERT_FILE), 'utf8'), before);
});

test('③-d the folder it works in is gone at the end, also when it stops with 3 — a renewal works on a copy of the CA key', async (t) => {
  const dir = join(root, 'work');
  const temp = tempDir('hub-tls-work-');
  const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');
  const env = { ...process.env, HUB_TLS_DIR: dir, TEMP: temp, TMP: temp, TMPDIR: temp };
  const make = (...args: string[]) => spawnSync(process.execPath, [tsx, script, ...args, '--days', '30'], { env, encoding: 'utf8' });
  const left = () => readdirSync(temp).filter((n) => !/^(tsx-|node-compile-cache)/.test(n));
  const first = make('--loopback-only');
  if (first.status === 2) return t.skip('openssl 없음');
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(left(), []);
  assert.equal(make('--renew-server', '--dns', 'other.example').status, 3);
  assert.deepEqual(left(), [], 'a run that failed left its folder, with the CA key in it');
});

test('④ REST 가 같은 포트에서 HTTPS 로 — CA 로 붙으면 200 · 같은 포트에 HTTP 는 실패 · /health.tls', async () => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('serve', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem']) })!;
  setHubTlsForTest(tls);
  const app = await buildApiApp({ tls });
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const port = (app.server.address() as { port: number }).port;
    const body = await new Promise<string>((resolve, reject) => {
      https
        .get({ host: '127.0.0.1', port, path: '/health', ca: tls.ca }, (res) => {
          let s = '';
          res.on('data', (d) => (s += d));
          res.on('end', () => (res.statusCode === 200 ? resolve(s) : reject(new Error(`status ${res.statusCode}`))));
        })
        .on('error', reject);
    });
    assert.equal(JSON.parse(body).tls, true);
    const plain = await new Promise<string>((resolve) => {
      http
        .get({ host: '127.0.0.1', port, path: '/health', timeout: 3000 }, (res) => resolve(`status ${res.statusCode}`))
        .on('error', (e) => resolve(`error ${(e as NodeJS.ErrnoException).code ?? e.message}`))
        .on('timeout', function (this: import('node:http').ClientRequest) {
          this.destroy(new Error('timeout'));
        });
    });
    assert.doesNotMatch(plain, /status 200/, `같은 포트의 HTTP 는 열리지 않는다(${plain})`);
    const insecure = await new Promise<string>((resolve) => {
      https
        .get({ host: '127.0.0.1', port, path: '/health' }, (res) => resolve(`status ${res.statusCode}`))
        .on('error', (e) => resolve(`error ${(e as NodeJS.ErrnoException).code ?? e.message}`));
    });
    assert.match(insecure, /error/, 'CA 없이 붙으면 인증서 검증에서 실패');
  } finally {
    await app.close();
    setHubTlsForTest(null);
  }
});

test('⑤ HTTPS 주소면 명령 · 안내문에 클라이언트 인증서 — HTTP 면 옛 명령 그대로', () => {
  const hs = 'https://192.168.0.9:4001/files/download/t';
  const up = uploadCommands(hs.replace('download', 'upload'));
  const down = downloadCommands(hs);
  for (const c of [up, down]) {
    assert.ok(c.curl.includes(`--cacert ${CLIENT_CA_BASH}`), c.curl);
    assert.ok(c.windows_curl.includes(`--cacert ${CLIENT_CA_PS}`), c.windows_curl);
    assert.equal(c.powershell, c.windows_curl, 'PowerShell 5 는 curl.exe 로');
    assert.match(c.python3, /cafile=os\.environ\.get\('NODE_EXTRA_CA_CERTS'\)/);
    assert.match(c.python3, /context=c/);
  }
  const plain = downloadCommands('http://192.168.0.9:4001/files/download/t');
  assert.doesNotMatch(JSON.stringify(plain), /cacert|cafile/, 'HTTP 허브면 옛 명령');
  assert.match(plain.powershell, /^Invoke-WebRequest /);
  // 안내문은 받은 주소(https · http)로 스크립트 목록을 가리킨다 — 받아 돌리는 curl 명령은 11-14 부터 싣지 않는다(리포트 #2201 ②)
  assert.ok(serverInstructions('https://hub.test:4001').includes('GET https://hub.test:4001/scripts'));
  assert.ok(serverInstructions('http://hub.test:4001').includes('GET http://hub.test:4001/scripts'));
  assert.doesNotMatch(serverInstructions('https://hub.test:4001'), /curl/);
});

// ─── 만료(⑥~⑧) — 시험 인증서(test/tls-fixture.ts · 셋 다 FIXTURE_TLS_NOT_AFTER = 2036-10-17T02:00:13Z) + 손으로 만든 폐기 목록 DER + 시계 주입 ───
const FX_AT = Date.parse('2036-10-17T02:00:13.000Z');
const DAY = 86_400_000;
const der = (tag: number, body: Buffer) => {
  const n = body.length;
  const len = n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
};
const seq = (...xs: Buffer[]) => der(0x30, Buffer.concat(xs));
const utc = (s: string) => der(0x17, Buffer.from(s, 'latin1'));
const gen = (s: string) => der(0x18, Buffer.from(s, 'latin1'));
const ALG = seq(der(0x06, Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]))); // ecdsa-with-SHA256
/** 이 파일은 제 프로세스에서 돈다(node --test) — 시간대를 잠시 바꿔 현지 날짜를 본다. */
const withTz = (tz: string, fn: () => void) => {
  const saved = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
};
/** CertificateList — tbs 머리(version? · signature · issuer · 나머지) + 서명 자리 */
const crlDer = (v2: boolean, ...rest: Buffer[]) =>
  seq(seq(...(v2 ? [der(0x02, Buffer.from([1]))] : []), ALG, seq(), ...rest), ALG, der(0x03, Buffer.from([0])));

test('⑥ 폐기 목록 nextUpdate — 시험 파일 · v1/v2 · UTCTime 세기 · GeneralizedTime · 없음 · 깨짐', () => {
  assert.equal(crlNextUpdate(readFileSync(join(FX, 'ca.crl')))?.toISOString(), '2036-10-17T02:00:13.000Z', 'openssl crl -nextupdate 와 같다');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'), utc('270101000000Z')))?.toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(crlNextUpdate(crlDer(false, utc('261020000000Z'), gen('20500101120000Z')))?.toISOString(), '2050-01-01T12:00:00.000Z', 'v1(version 없음)');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'), utc('491231235959Z')))?.toISOString(), '2049-12-31T23:59:59.000Z');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'), utc('500101000000Z')))?.toISOString(), '1950-01-01T00:00:00.000Z', 'RFC 5280: 50 이상 = 19xx');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'))), null, 'nextUpdate 없음');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'), seq())), null, 'thisUpdate 뒤가 폐기 항목(SEQUENCE)이면 nextUpdate 없음');
  assert.equal(crlNextUpdate(crlDer(true, utc('261020000000Z'), utc('2701010000Z'))), null, '초가 빠진 시각은 DER 이 아니다');
  const whole = crlDer(true, utc('261020000000Z'), utc('270101000000Z'));
  assert.equal(crlNextUpdate(whole.subarray(0, whole.length - 8)), null, '잘린 파일');
  assert.equal(crlNextUpdate(Buffer.from('-----BEGIN X509 CRL-----\n')), null, 'PEM · 쓰레기');
  assert.equal(crlNextUpdate(Buffer.alloc(0)), null);
});

test('⑦ 가장 가까운 만료 · 남은 날(내림) · 기동 경고(60일 안 · 무엇을 · 언제 · 갱신 명령)', () => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('exp', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']) })!;
  assert.deepEqual(
    tlsExpiries(tls).map((e) => `${e.what}:${e.file}:${e.at.toISOString()}`),
    ['server:hub.pem:2036-10-17T02:00:13.000Z', 'ca:ca.pem:2036-10-17T02:00:13.000Z', 'crl:ca.crl:2036-10-17T02:00:13.000Z'],
  );
  assert.deepEqual(nearestTlsExpiry(tls, FX_AT - 30.5 * DAY), { what: 'server', file: 'hub.pem', at: '2036-10-17T02:00:13.000Z', days_left: 30 });
  assert.equal(nearestTlsExpiry(tls, FX_AT + 3_600_000)?.days_left, -1, '지나면 음수');
  assert.equal(nearestTlsExpiry(null), undefined, 'TLS 가 아니면 칸 없음');
  // 폐기 목록이 먼저 끝나면 그것이 가장 가깝다
  const early = { ...tls, crl: crlDer(true, utc('261020000000Z'), utc('270101000000Z')) };
  assert.deepEqual(nearestTlsExpiry(early, Date.parse('2026-12-01T00:00:00Z')), { what: 'crl', file: 'ca.crl', at: '2027-01-01T00:00:00.000Z', days_left: 31 });
  assert.equal(tlsExpiries({ ...tls, crl: null }).length, 2, '폐기 목록이 없으면 둘');

  // 날짜는 허브 현지 날짜(다른 로그 줄 · *_local 칸과 같게) — 시간대를 고정해 본다(이 파일은 제 프로세스에서 돈다)
  withTz('Asia/Seoul', () => {
    assert.deepEqual(tlsExpiryWarnings(tls, FX_AT - 100 * DAY), [], '멀면 조용');
    assert.deepEqual(tlsExpiryWarnings(tls, FX_AT - 61 * DAY), [], '61일 = 밖');
    assert.deepEqual(tlsExpiryWarnings(null, FX_AT), []);
    const all = tlsExpiryWarnings(tls, FX_AT - 60 * DAY);
    assert.equal(all.length, 1);
    const w = all[0];
    assert.match(w, /^\[TLS\] ⚠️ 만료 60일 안 — /);
    assert.ok(w.includes('서버 인증서(hub.pem) 2036-10-17 60일 남음 · CA(ca.pem) 2036-10-17 60일 남음 · 폐기 목록(ca.crl) 2036-10-17 60일 남음 → '), w);
    // CA 가 들면 --force 하나(서버 · 폐기 목록도 새로 만든다) + 읽히는 단계 + 클라이언트
    assert.ok(
      w.endsWith(
        '→ CA = 허브 PC 에서 npx tsx scripts/make-hub-tls.ts --force(CA · 서버 인증서 · 폐기 목록 모두 새로) → bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기 → 클라이언트마다 setup-hub-tls 다시(새 CA 지문 확인)',
      ),
      w,
    );
    assert.ok(!w.includes('--renew-server'), 'CA 를 새로 만들면 --renew-server 는 군더더기');
    assert.ok(!w.includes('\n'), '한 줄');
    assert.match(tlsExpiryWarnings(tls, FX_AT + 3_600_000)[0], /서버 인증서\(hub\.pem\) 2036-10-17 만료됨/);
    const onlyCrl = tlsExpiryWarnings(early, Date.parse('2026-12-01T00:00:00Z'));
    assert.equal(onlyCrl.length, 1);
    assert.ok(
      onlyCrl[0].endsWith(
        '폐기 목록(ca.crl) 2027-01-01 31일 남음 → 서버 인증서 · 폐기 목록 = 허브 PC 에서 npx tsx scripts/make-hub-tls.ts --renew-server → bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기(클라이언트 무변화)',
      ),
      onlyCrl[0],
    );
    assert.ok(!onlyCrl[0].includes('CA(') && !onlyCrl[0].includes('--force'), '든 것만 · 그에 맞는 명령만');
    assert.equal(tlsExpiryWarnings(tls, FX_AT - 100 * DAY, 120)[0]?.includes('만료 120일 안'), true, '기준은 인자');
    // UTC 로는 1월 1일 20시 = 서울 1월 2일 — 경고 줄은 현지 날짜를 쓴다
    const late = { ...tls, crl: crlDer(true, utc('261020000000Z'), utc('270101200000Z')) };
    assert.match(tlsExpiryWarnings(late, Date.parse('2026-12-01T00:00:00Z'))[0], /폐기 목록\(ca\.crl\) 2027-01-02 /);
  });
  withTz('UTC', () => {
    const late = { ...tls, crl: crlDer(true, utc('261020000000Z'), utc('270101200000Z')) };
    assert.match(tlsExpiryWarnings(late, Date.parse('2026-12-01T00:00:00Z'))[0], /폐기 목록\(ca\.crl\) 2027-01-01 /);
  });
});

test('⑦-b 기동 경고는 던지지 않는다 — 폐기 목록 날짜를 못 읽음 · 만료 계산 실패도 줄로', () => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('exp-bad', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']) })!;
  const pem = { ...tls, crl: Buffer.from('-----BEGIN X509 CRL-----\nMIIB\n-----END X509 CRL-----\n') };
  const w = tlsExpiryWarnings(pem, FX_AT - 100 * DAY);
  assert.equal(w.length, 1, '만료는 멀고 폐기 목록만 못 읽었다');
  assert.ok(
    w[0].startsWith('[TLS] ⚠️ 폐기 목록(ca.crl)의 nextUpdate 를 읽지 못했다(DER 이 아니거나 깨졌거나 없다) — 만료를 셀 수 없어 /health 의 tls_expiry 에서 빠진다 → '),
    w[0],
  );
  assert.ok(w[0].includes('--renew-server → bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기'), w[0]);
  assert.equal(tlsExpiryWarnings(pem, FX_AT - 10 * DAY).length, 2, '임박 + 못 읽음 = 두 줄');
  assert.deepEqual(tlsExpiryWarnings({ ...tls, crl: null }, FX_AT - 100 * DAY), [], '폐기 목록 파일이 없으면 이 줄은 없다(기동 줄이 따로 말한다)');
  const broken = { ...tls, cert: Buffer.from('not a certificate') };
  const b = tlsExpiryWarnings(broken, FX_AT);
  assert.equal(b.length, 1);
  assert.match(b[0], /^\[TLS\] ⚠️ 인증서 만료를 읽지 못했다 — /);
});

test('⑧ /health.tls_expiry — HTTPS 일 때만 · 기존 칸 순서 그대로 맨 뒤', async () => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('exp-health', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']) })!;
  const app = await buildApiApp();
  const BASE = ['status', 'port', 'commit', 'dirty', 'started_at', 'boot', 'tools', 'tls', 'version']; // version = 10-29(옛 칸 뒤)
  try {
    setHubTlsForTest(tls);
    const before = Date.now();
    const j = (await app.inject({ method: 'GET', url: '/health' })).json();
    const after = Date.now();
    assert.deepEqual(Object.keys(j), [...BASE, 'tls_expiry']);
    assert.equal(j.tls, true);
    assert.deepEqual(Object.keys(j.tls_expiry), ['what', 'file', 'at', 'days_left']);
    assert.equal(j.tls_expiry.what, 'server');
    assert.equal(j.tls_expiry.at, '2036-10-17T02:00:13.000Z');
    const lo = Math.floor((FX_AT - after) / DAY);
    const hi = Math.floor((FX_AT - before) / DAY);
    assert.ok(j.tls_expiry.days_left >= lo && j.tls_expiry.days_left <= hi, `days_left=${j.tls_expiry.days_left} (${lo}~${hi})`);
    setHubTlsForTest(null);
    const p = (await app.inject({ method: 'GET', url: '/health' })).json();
    assert.deepEqual(Object.keys(p), BASE, 'HTTP 면 칸 없음(null 도 아니다)');
    assert.equal(p.tls, false);
  } finally {
    setHubTlsForTest(null);
    await app.close();
  }
});

test('⑧-b /health 방어 — 만료를 못 읽는 TLS 객체여도 200 · 칸만 빠진다 · 로그 한 번(배포 확인 고리)', async (t) => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('exp-broken', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']) })!;
  const errors = t.mock.method(console, 'error', () => {});
  const app = await buildApiApp();
  try {
    setHubTlsForTest({ ...tls, cert: Buffer.from('not a certificate') });
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(res.statusCode, 200, res.body);
      const j = res.json();
      assert.equal(j.tls, true);
      assert.equal('tls_expiry' in j, false, '못 만든 칸은 뺀다(지어내지 않는다)');
    }
    const lines = errors.mock.calls.map((c) => String(c.arguments[0])).filter((s) => s.startsWith('[TLS] /health 의 tls_expiry 를 뺀다'));
    assert.equal(lines.length, 1, `로그는 한 번 — ${JSON.stringify(lines)}`);
  } finally {
    setHubTlsForTest(null);
    await app.close();
  }
});

test('⑨ 30일짜리 인증서로 진짜 허브(격리 · 임시 DB)가 뜬다 — 기동 경고 한 줄(out 로그 · code=tls.expiry_warning · 10-28 로거) · /health.tls_expiry', async (t) => {
  const [mcpPort, apiPort] = [await freePort(), await freePort()];
  const fxDir = join(root, 'boot-tls');
  let tls: ReturnType<typeof makeTestTls>;
  try {
    tls = makeTestTls(fxDir, apiPort); // --days 30
  } catch (e) {
    if (/종료 2/.test((e as Error).message)) return t.skip('openssl 없음');
    throw e;
  }
  const db = join(root, 'boot.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({
    tag: 'tls30', repoDir: REPO, dbPath: db, filesDir: join(root, 'boot-files'), mcpPort, apiPort, now: Date.now, sink,
    env: { HUB_TLS: '', HUB_TLS_DIR: fxDir, FEATURE_GUIDE_REPOS: '{}' },
  });
  await hub.start(120_000);
  try {
    const warns = sink.filter((l) => l.text.startsWith('[TLS] ⚠️'));
    assert.equal(warns.length, 1, sink.map((l) => l.text).join('\n'));
    assert.match(warns[0].text, /^\[TLS\] ⚠️ 만료 60일 안 — 서버 인증서\(hub\.pem\) \d{4}-\d{2}-\d{2} (29|30)일 남음 · /);
    assert.match(warns[0].text, / · code=tls\.expiry_warning$/);
    assert.match(warns[0].text, /--renew-server → bash scripts\/deploy-live\.sh <라이브 커밋> --restart · hub-ui 다시 띄우기/);
    const body = await new Promise<string>((resolve, reject) => {
      https
        .get({ host: '127.0.0.1', port: apiPort, path: '/health', ca: tls.ca }, (res) => {
          let s = '';
          res.on('data', (d) => (s += d));
          res.on('end', () => (res.statusCode === 200 ? resolve(s) : reject(new Error(`status ${res.statusCode}: ${s}`))));
        })
        .on('error', reject);
    });
    const j = JSON.parse(body);
    assert.equal(j.tls, true);
    assert.equal(j.tls_expiry.what, 'server');
    assert.ok(j.tls_expiry.days_left === 29 || j.tls_expiry.days_left === 30, JSON.stringify(j.tls_expiry));
  } finally {
    await hub.stop();
  }
});

// ─── ⑩ 이 PC 의 주소 ↔ 서버 인증서 SAN ───
// 주소는 예시 대역(RFC 5737)만 — 이 PC 의 사설 대역을 저장소에 적지 않는다(scripts/hygiene-scan.ts)
const SAN_OLD = 'IP Address:192.0.2.10, IP Address:198.51.100.7, IP Address:127.0.0.1, DNS:localhost, DNS:hubpc';
const RENEW = '허브 PC 에서 npx tsx scripts/make-hub-tls.ts --renew-server → bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기(클라이언트 무변화)';

test('⑩ 주소 ↔ SAN 판정 — 루프백 · 이름 = 안 봄 · 모든 주소 = 기본 경로 · 특정 IP = 그것 · 경고 글', () => {
  assert.deepEqual(sanIps(SAN_OLD), ['192.0.2.10', '198.51.100.7', '127.0.0.1']);
  assert.deepEqual(sanIps('DNS:localhost'), []);
  // 루프백 받기 = 이 PC 만(클라이언트는 127.0.0.1) — 경로가 있어도 안 본다
  for (const b of ['127.0.0.1', 'localhost', '::1']) assert.equal(tlsSanCheck(SAN_OLD, b, '203.0.113.5'), null, b);
  // 모든 주소 = 기본 경로의 주소
  for (const b of ['0.0.0.0', '::', '[::]', '0:0:0:0:0:0:0:0']) {
    assert.deepEqual(tlsSanCheck(SAN_OLD, b, '203.0.113.5'), { address: '203.0.113.5', in_san: false }, b);
    assert.deepEqual(tlsSanCheck(SAN_OLD, b, '192.0.2.10'), { address: '192.0.2.10', in_san: true }, b);
    assert.equal(tlsSanCheck(SAN_OLD, b, null), null, `${b} · 경로를 못 잼 = 안 본다(지어내지 않는다)`);
    assert.equal(tlsSanCheck(SAN_OLD, b, '127.0.0.1'), null, `${b} · 경로가 루프백`);
  }
  // 특정 IP 로 받기 = 그 주소(경로는 안 쓴다)
  assert.deepEqual(tlsSanCheck(SAN_OLD, '198.51.100.7', '203.0.113.5'), { address: '198.51.100.7', in_san: true });
  assert.deepEqual(tlsSanCheck(SAN_OLD, ' 203.0.113.9 ', '192.0.2.10'), { address: '203.0.113.9', in_san: false });
  // 0 이 아닌 IPv6 · 0 이 섞인 IPv4 는 모든 주소가 아니다(그 주소 자체)
  assert.deepEqual(tlsSanCheck(SAN_OLD, '2001:db8::5', '192.0.2.10'), { address: '2001:db8::5', in_san: false });
  assert.deepEqual(tlsSanCheck(SAN_OLD, '0.0.0.1', '192.0.2.10'), { address: '0.0.0.1', in_san: false });
  // 이름 = 안 본다(DNS SAN 은 CA 이름 제한이 지킨다)
  assert.equal(tlsSanCheck(SAN_OLD, 'hub.lan', '192.0.2.10'), null);
  // SAN 의 앞부분만 같은 주소는 다른 주소다(192.0.2.1 ≠ 192.0.2.10)
  assert.deepEqual(tlsSanCheck(SAN_OLD, '0.0.0.0', '192.0.2.1'), { address: '192.0.2.1', in_san: false });

  assert.equal(tlsSanWarning(null, SAN_OLD), null);
  assert.equal(tlsSanWarning({ address: '192.0.2.10', in_san: true }, SAN_OLD), null);
  assert.equal(
    tlsSanWarning({ address: '203.0.113.5', in_san: false }, SAN_OLD),
    `[TLS] ⚠️ 이 PC 의 주소 203.0.113.5 가 서버 인증서(hub.pem) SAN 에 없다(SAN 의 LAN 주소 = 192.0.2.10 · 198.51.100.7) — ` +
      `다른 PC 가 https://203.0.113.5 로 붙으면 TLS 이름 검사에서 거절된다(주소가 바뀌었나 — DHCP · 다른 망) → ${RENEW}`,
  );
  assert.match(tlsSanWarning({ address: '203.0.113.5', in_san: false }, 'IP Address:127.0.0.1, DNS:localhost')!, /\(SAN 의 LAN 주소 = 없음\)/);
});

test('⑩-b 다시 재기 — 새로 빠진 주소만 한 번 · 돌아왔다 다시 빠지면 또 · 루프백 · 특정 IP 는 경로를 안 잰다 · 경로 실패는 던지지 않는다', async () => {
  const t = { subjectAltName: SAN_OLD };
  let probes = 0;
  const at = (a: string | null) => async () => {
    probes++;
    return a;
  };
  try {
    resetTlsSanForTest();
    assert.equal(await refreshTlsSan(t, '0.0.0.0', at('192.0.2.10')), null, 'SAN 에 있다 = 경고 없음');
    assert.deepEqual(currentTlsSan(), { address: '192.0.2.10', in_san: true });
    const w1 = await refreshTlsSan(t, '0.0.0.0', at('203.0.113.5'));
    assert.ok(w1?.startsWith('[TLS] ⚠️ 이 PC 의 주소 203.0.113.5 가 '), String(w1));
    assert.deepEqual(currentTlsSan(), { address: '203.0.113.5', in_san: false });
    assert.equal(await refreshTlsSan(t, '0.0.0.0', at('203.0.113.5')), null, '같은 주소는 한 번만(10분마다 같은 줄을 쌓지 않는다)');
    const w2 = await refreshTlsSan(t, '0.0.0.0', at('203.0.113.6'));
    assert.ok(w2?.includes(' 203.0.113.6 가 '), '다른 주소로 바뀌면 또');
    assert.equal(await refreshTlsSan(t, '0.0.0.0', at('192.0.2.10')), null);
    assert.ok((await refreshTlsSan(t, '0.0.0.0', at('203.0.113.6')))?.includes(' 203.0.113.6 가 '), '돌아왔다 다시 빠지면 또');
    // 경로를 못 잼 · 던짐 = 칸을 비운다(던지지 않는다)
    assert.equal(await refreshTlsSan(t, '0.0.0.0', at(null)), null);
    assert.equal(currentTlsSan(), null);
    assert.equal(await refreshTlsSan(t, '0.0.0.0', () => Promise.reject(new Error('boom'))), null);
    assert.equal(currentTlsSan(), null);
    // 루프백 · 특정 IP · TLS 없음 = 경로를 안 잰다
    probes = 0;
    assert.equal(await refreshTlsSan(t, '127.0.0.1', at('203.0.113.5')), null);
    assert.equal(currentTlsSan(), null);
    assert.ok((await refreshTlsSan(t, '203.0.113.9', at('192.0.2.10')))?.includes(' 203.0.113.9 가 '), '특정 IP = 그 주소');
    assert.equal(await refreshTlsSan(null, '0.0.0.0', at('203.0.113.5')), null);
    assert.equal(currentTlsSan(), null);
    assert.equal(probes, 0, '루프백 · 특정 IP · TLS 없음이 경로를 쟀다');
  } finally {
    resetTlsSanForTest();
  }
});

test('⑩-c /health.tls_san — 잰 값이 있고 HTTPS 일 때만 · tls_expiry 뒤 맨 끝', async () => {
  const tls = loadHubTls({ HUB_TLS_DIR: dirWith('san-health', [TLS_CERT_FILE, TLS_KEY_FILE, 'ca.pem', 'ca.crl']) })!;
  const app = await buildApiApp();
  const BASE = ['status', 'port', 'commit', 'dirty', 'started_at', 'boot', 'tools', 'tls', 'version', 'tls_expiry'];
  try {
    setHubTlsForTest(tls);
    resetTlsSanForTest();
    await refreshTlsSan(tls, '0.0.0.0', async () => '203.0.113.5');
    const j = (await app.inject({ method: 'GET', url: '/health' })).json();
    assert.deepEqual(Object.keys(j), [...BASE, 'tls_san']);
    assert.deepEqual(j.tls_san, { address: '203.0.113.5', in_san: false });
    await refreshTlsSan(tls, '127.0.0.1');
    assert.deepEqual(Object.keys((await app.inject({ method: 'GET', url: '/health' })).json()), BASE, '루프백 받기 = 칸 없음');
    await refreshTlsSan(tls, '0.0.0.0', async () => '203.0.113.5');
    setHubTlsForTest(null);
    assert.equal('tls_san' in (await app.inject({ method: 'GET', url: '/health' })).json(), false, 'HTTP 면 칸 없음');
  } finally {
    setHubTlsForTest(null);
    resetTlsSanForTest();
    await app.close();
  }
});

test('⑩-d 기본 경로 재기(진짜) — 이 PC 의 IPv4 중 하나 또는 null · 패킷을 보내지 않는 UDP connect', async () => {
  const a = await routeAddress();
  if (a === null) return; // 경로 없는 PC(오프라인 CI) — null 이 맞는 답
  const mine = Object.values(networkInterfaces())
    .flatMap((l) => l ?? [])
    .filter((x) => x.family === 'IPv4' && !x.internal)
    .map((x) => x.address);
  assert.ok(mine.includes(a), `${a} 가 이 PC 의 주소(${mine.join(' · ')})가 아니다`);
});

test('⑩-e new certificate address order (make-hub-tls) — default-route address first, then the listed order, --ip, 127.0.0.1 last', async (t) => {
  // 12-13 on the hub PC: Windows listed a WireGuard adapter before Wi-Fi, so the tunnel address came first in the SAN and in the
  // revocation-list URLs, and Windows curl (Schannel) asks those URLs in order. Example ranges only (RFC 5737).
  const tunnel = '198.51.100.3';
  const lan = '192.0.2.10';
  const vm = '203.0.113.1';
  assert.deepEqual(orderSanIps([tunnel, lan, vm], ['198.51.100.9'], lan), [lan, tunnel, vm, '198.51.100.9', '127.0.0.1']);
  assert.deepEqual(orderSanIps([tunnel, lan], [], null), [tunnel, lan, '127.0.0.1'], 'no route measured: listed order');
  assert.deepEqual(orderSanIps([tunnel, lan], [], '203.0.113.99'), [tunnel, lan, '127.0.0.1'], 'a route that is not this PC is not added');
  assert.deepEqual(orderSanIps([lan], ['127.0.0.1', lan, vm], lan), [lan, vm, '127.0.0.1'], 'duplicates once · 127.0.0.1 last even from --ip');
  assert.deepEqual(orderSanIps([], [], null), ['127.0.0.1'], '--loopback-only');
  // The real script: its child-node measurement gives the same default-route address as the hub, and it comes first
  const route = await routeAddress();
  if (!route) return t.skip('no default route');
  const dir = join(root, 'order');
  const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = join(__dirname, '..', 'scripts', 'make-hub-tls.ts');
  const r = spawnSync(process.execPath, [tsx, script, '--days', '30', '--crl-port', '4999'], { env: { ...process.env, HUB_TLS_DIR: dir }, encoding: 'utf8' });
  if (r.status === 2) return t.skip('openssl 없음');
  assert.equal(r.status, 0, r.stderr);
  const ips = sanIps(new X509Certificate(readFileSync(join(dir, TLS_CERT_FILE))).subjectAltName ?? '');
  assert.equal(ips[0], route, ips.join(' '));
  assert.equal(ips[ips.length - 1], '127.0.0.1', ips.join(' '));
  assert.ok(r.stdout.includes(`http://${route}:4999/tls/ca.crl,`), r.stdout);
  assert.ok(r.stdout.indexOf(`http://${route}:4999/`) < r.stdout.indexOf('http://127.0.0.1:4999/'), r.stdout);
});

test('⑪ 진짜 허브 · LAN(HUB_HOST=0.0.0.0) · SAN = 루프백만 — 기동 경고 한 줄(code=tls.san_missing) · /health.tls_san = 기본 경로 주소', async (t) => {
  const route = await routeAddress();
  if (!route) return t.skip('기본 경로 없음 — 이 PC 의 주소를 못 잰다');
  const [mcpPort, apiPort] = [await freePort(), await freePort()];
  const fxDir = join(root, 'boot-san');
  let tls: ReturnType<typeof makeTestTls>;
  try {
    tls = makeTestTls(fxDir, apiPort); // --loopback-only = SAN 127.0.0.1 · localhost
  } catch (e) {
    if (/종료 2/.test((e as Error).message)) return t.skip('openssl 없음');
    throw e;
  }
  const db = join(root, 'boot-san.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({
    tag: 'tlssan', repoDir: REPO, dbPath: db, filesDir: join(root, 'boot-san-files'), mcpPort, apiPort, now: Date.now, sink,
    env: { HUB_TLS: '', HUB_TLS_DIR: fxDir, HUB_HOST: '0.0.0.0', HUB_KEYS_DIR: join(root, 'boot-san-keys'), FEATURE_GUIDE_REPOS: '{}' },
  });
  await hub.start(120_000);
  try {
    const san = () => sink.filter((l) => l.text.endsWith(' · code=tls.san_missing'));
    for (let i = 0; i < 50 && san().length === 0; i++) await new Promise((r) => setTimeout(r, 100)); // 기동 뒤 비동기(UDP connect)
    assert.equal(san().length, 1, sink.map((l) => l.text).join('\n'));
    assert.ok(
      san()[0].text.startsWith(`[TLS] ⚠️ 이 PC 의 주소 ${route} 가 서버 인증서(hub.pem) SAN 에 없다(SAN 의 LAN 주소 = 없음) — 다른 PC 가 https://${route} 로 붙으면 `),
      san()[0].text,
    );
    const body = await new Promise<string>((resolve, reject) => {
      https
        .get({ host: '127.0.0.1', port: apiPort, path: '/health', ca: tls.ca }, (res) => {
          let s = '';
          res.on('data', (d) => (s += d));
          res.on('end', () => (res.statusCode === 200 ? resolve(s) : reject(new Error(`status ${res.statusCode}: ${s}`))));
        })
        .on('error', reject);
    });
    assert.deepEqual(JSON.parse(body).tls_san, { address: route, in_san: false }, body);
  } finally {
    await hub.stop();
  }
});
