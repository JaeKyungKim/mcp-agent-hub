// 허브 HTTPS 인증서 만들기 — **허브 PC 에서 한 번**(docs/DESIGN-hub-auth.md 0-0 · src/util/hub-tls.ts).
//
// 구성 = **CA + 서버 인증서 + 폐기 목록(CRL)** (10-20 실측으로 정했다):
//   · 자체 서명 한 장(CA 아님)은 Claude Code(Bun)가 keyCertSign 이 없으면 거절하고, 넣으면 RFC 5280 위반이다(브라우저 위험).
//   · CA + 서버 인증서만 두면 Windows curl(Schannel)이 폐기 확인을 못 해 `--ssl-no-revoke` 가 필요하다.
//   · 서버 인증서에 폐기 목록 주소(http://<허브>:4001/tls/ca.crl — 허브의 평문 갈래가 내준다)를 넣으면 Claude Code · curl.exe ·
//     Git Bash curl · node 가 모두 **옵션 없이** 붙는다. 클라이언트가 믿는 것은 CA(ca.pem) 하나 — 서버 인증서를 다시 만들어도
//     (IP 변경 · 만료) 클라이언트는 그대로다.
//   · CA 에는 **이름 제한(DNS = 허브 이름만)**을 넣는다 — ca.key 가 새도 그 CA 로 다른 도메인을 흉내 낼 수 없게. IP 제한은
//     Claude Code(Bun)가 못 받아 뺐다(아래 permitted 머리 · 10-20 격리 실측 test/auth-client/name-constraints.ts).
// 결과(`HUB_TLS_DIR` 또는 저장소 옆 mcphub-tls/): ca.pem(공개 · 클라이언트가 믿는 것) · ca.key(CA 개인 키) · hub.pem · hub.key(서버) ·
// ca.crl(폐기 목록 DER). 허브는 다음 기동(배포)부터 HTTPS 로 뜬다.
//
// 실행: npx tsx scripts/make-hub-tls.ts [--force | --renew-server] [--days 825] [--ip a,b] [--dns h1,h2] [--crl-port 4001] [--loopback-only]
//   (없음)          처음 만들기 — 이미 있으면 거절
//   --renew-server  CA 는 그대로 서버 인증서 · 폐기 목록만 새로(IP 가 바뀌었을 때 · 만료 전 · 이 PC 만 쓰던 허브를 LAN 으로) — 클라이언트 무변화
//                   이 PC 의 이름이 그 CA 의 이름 제한 밖이면 이름만 빼고 만든다(주소로 붙는 데는 지장 없다)
//   --force         CA 까지 새로 — ⚠️ 모든 클라이언트가 새 ca.pem 을 다시 받아야 한다
//   --loopback-only SAN · 폐기 목록 주소를 127.0.0.1 · localhost 만(시험 · 격리 허브용)
//   --check-openssl openssl 만 찾고 끝(0 있음 · 2 없음 · 아무것도 안 만든다 — 설치 꾸러미 install.cjs 의 앞 조건)
// 설치 꾸러미에선 tools/make-hub-tls.cjs 로 묶여 실린다(scripts/build-package.ts) — 자리 = HUB_TLS_DIR › HUB_DATA_DIR/tls(install.cjs 가 준다).
// 출력: CA 지문(SHA-256 — 클라이언트가 받은 파일과 맞춰 볼 값) · SAN · 만료. ⛔ 개인 키는 찍지 않는다.
// 종료: 0 만듦 · 1 이미 있음 / 사용법 · 2 openssl 없음 · 3 만든 결과가 이상함
import './use-hub-env'; // first: the hub's settings from .env (pm2), before anything reads DB_PATH · HUB_DATA_DIR · ports
import { spawnSync } from 'node:child_process';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces, tmpdir } from 'node:os';
import { isIP } from 'node:net';
import path from 'node:path';
import { ROUTE_PROBE, TLS_CA_FILE, TLS_CA_KEY_FILE, TLS_CERT_FILE, TLS_CRL_FILE, TLS_KEY_FILE, orderSanIps, tlsDir } from '../src/util/hub-tls';
import { hubApiPort } from '../src/util/ports';
import { IN_PACKAGE } from '../src/util/package-mode';

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const OPENSSL_CANDIDATES = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
const findOpenssl = () => OPENSSL_CANDIDATES.find((c) => spawnSync(c, ['version'], { encoding: 'utf8' }).status === 0);
// --check-openssl = openssl 만 찾고 끝(0 있음 · 2 없음) — 설치 꾸러미의 install.cjs 가 아무것도 쓰기 전에 앞 조건으로 본다(ADR-005 D9 · 같은 후보 목록)
if (flag('--check-openssl')) {
  const found = findOpenssl();
  if (found) console.log(`openssl: ${found}`);
  else console.error('🔴 openssl 을 찾지 못했다(PATH · Git for Windows)');
  process.exit(found ? 0 : 2);
}
const days = Number(opt('--days') ?? 825); // 825 = 사설 루트 아래 TLS 인증서를 애플 기기가 받는 상한
// 폐기 목록 주소의 포트 = --crl-port › 허브 REST 포트(src/util/ports.ts — 허브와 같은 읽기 · 옛 `?? 4001` 꼴은 PORT_API 가 빈 값이면 :0 이었다 · #2211 §06 묶음 G2)
const crlPort = Number(opt('--crl-port') ?? hubApiPort());
const loopbackOnly = flag('--loopback-only');
const renew = flag('--renew-server');
const dir = tlsDir();
const P = (f: string) => path.join(dir, f);

const anyExists = [TLS_CA_FILE, TLS_CA_KEY_FILE, TLS_CERT_FILE, TLS_KEY_FILE].some((f) => existsSync(P(f)));
if (renew && !(existsSync(P(TLS_CA_FILE)) && existsSync(P(TLS_CA_KEY_FILE)))) {
  console.error(`🔴 --renew-server 인데 ${dir} 에 CA(ca.pem · ca.key)가 없다 — 처음이면 옵션 없이`);
  process.exit(1);
}
if (anyExists && !renew && !flag('--force')) {
  console.error(`🔴 ${dir} 에 인증서가 이미 있다 — 서버 인증서만 새로 = --renew-server · CA 까지 새로 = --force(클라이언트가 전부 다시 받아야 한다)`);
  process.exit(1);
}

const openssl = findOpenssl();
if (!openssl) {
  console.error('🔴 openssl 을 찾지 못했다(PATH · Git for Windows) — 설치 위치를 확인하라');
  process.exit(2);
}

const local: string[] = [];
if (!loopbackOnly)
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) local.push(a.address);
const extraIps = (opt('--ip') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
// The default-route address, measured like the hub's SAN check (routeAddress: UDP connect, no packet sent). This script is CommonJS
// (no top-level await), so a child node measures it; no answer within 3 s = null (orderSanIps then keeps the listed order).
const routeNow = (): string | null => {
  if (loopbackOnly) return null;
  const js = `const s=require('dgram').createSocket('udp4');s.on('error',()=>process.exit(0));s.connect(9,'${ROUTE_PROBE}',()=>{try{process.stdout.write(s.address().address)}catch{}s.close()})`;
  const r = spawnSync(process.execPath, ['-e', js], { encoding: 'utf8', timeout: 3000 });
  const a = (r.stdout || '').trim();
  return isIP(a) === 4 ? a : null;
};
// Order = default-route address (the LAN address clients use) · the rest of this PC · --ip · 127.0.0.1 last — the revocation-list URLs follow it
const ips = orderSanIps(local, extraIps, routeNow());
const dns = new Set<string>(['localhost']);
// DNS names the CA in use allows (its name constraints) · null = no limit. A CA made for this PC only allows just "localhost".
const caNames = (): string[] | null => {
  const r = spawnSync(openssl, ['x509', '-in', P(TLS_CA_FILE), '-noout', '-ext', 'nameConstraints'], { encoding: 'utf8' });
  const allowed = [...(r.stdout || '').split('Excluded')[0].matchAll(/DNS:([^\s,]+)/g)].map((m) => m[1].toLowerCase());
  return allowed.length ? allowed : null;
};
// A renewal keeps the CA, so this PC's name goes in only when that CA allows it: with a name outside, every client refuses the whole
// certificate. Clients connect by address, which is not limited. A name asked for with --dns is never left out — the check below stops.
const leftOut: string[] = [];
if (!loopbackOnly) {
  const allowed = renew ? caNames() : null;
  const name = hostname().toLowerCase();
  if (!allowed || allowed.some((a) => name === a || name.endsWith(`.${a}`))) dns.add(hostname());
  else leftOut.push(hostname());
}
for (const d of (opt('--dns') ?? '').split(',').map((s) => s.trim()).filter(Boolean)) dns.add(d);
const san = [...[...ips].map((i) => `IP:${i}`), ...[...dns].map((d) => `DNS:${d}`)].join(',');
const cdp = [...ips].map((i) => `URI:http://${i}:${crlPort}/tls/ca.crl`).join(',');
// CA 이름 제한(10-20 소유자 "사설 IP · 허브 이름만"): 신뢰 루트로 등록한 CA 는 원래 **어떤 사이트든** 서명할 수 있다 — ca.key 가
// 새면 그 CA 를 믿는 PC 에서 다른 사이트(도메인)를 흉내 낸다. 제한을 넣으면 허브 이름 밖의 DNS 이름이 든 인증서는 클라이언트가
// 거절한다(www.google.com 을 섞으면 127.0.0.1 이 같이 있어도 사슬 전체가 무효).
// ⚠️ **DNS 만 제한한다 — IP 는 못 한다**(10-20 격리 실측 · test/auth-client/name-constraints.ts): IP 제한을 넣으면 Claude Code(Bun ·
// BoringSSL)가 IP SAN 이 있는 서버 인증서를 맞든 틀리든 "unsupported name constraint type"(UNSUPPORTED_CONSTRAINT_TYPE)으로
// 거절한다 — curl(Schannel) · node(OpenSSL)는 IP 제한도 지켰다. 그래서 IP SAN 은 제한 밖(어떤 IP 든)이다 — 흉내 낼 수 있는 것은
// IP 로 직접 붙는 곳뿐이고 도메인으로 붙는 사이트는 막힌다.
// --dns 로 제한 밖 이름을 더하면 아래 확인이 3 으로 멈춘다 → --force(CA 새로) · 이 PC 의 이름은 위에서 뺀다(leftOut).
const permitted = [...dns].map((d) => `permitted;DNS:${d}`).join(',');

const work = mkdtempSync(path.join(tmpdir(), 'hub-tls-'));
// It holds the new keys, and a renewal copies the CA key into it — so it goes however this ends. `process.exit` below does not run a
// `finally`: a run that stopped with 3 used to leave the folder, keys and all, in the user's temporary folder.
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
const run = (args: string[]) => {
  const r = spawnSync(openssl, args, { encoding: 'utf8', cwd: work });
  if (r.status !== 0) {
    console.error(`🔴 openssl ${args[0]} 실패: ${(r.stderr || '').trim().slice(0, 400)}`);
    process.exit(3);
  }
};
const W = (f: string) => path.join(work, f);
try {
  // openssl ca(폐기 목록) 가 쓰는 자리
  mkdirSync(W('db'));
  writeFileSync(W('db/index.txt'), '');
  writeFileSync(W('db/crlnumber'), '1000\n');
  writeFileSync(
    W('ca.cnf'),
    [
      '[ca]',
      'default_ca = hubca',
      '[hubca]',
      'database = ./db/index.txt',
      'crlnumber = ./db/crlnumber',
      'default_md = sha256',
      `default_crl_days = ${days}`,
      '[req]',
      'distinguished_name = dn',
      'prompt = no',
      'x509_extensions = v3_ca',
      '[dn]',
      `CN = mcp-agent-hub CA ${loopbackOnly ? 'test' : hostname()}`,
      '[v3_ca]',
      'basicConstraints = critical,CA:TRUE,pathlen:0',
      'keyUsage = critical,keyCertSign,cRLSign',
      'subjectKeyIdentifier = hash',
      `nameConstraints = critical,${permitted}`,
      '',
    ].join('\n'),
  );
  writeFileSync(
    W('srv.cnf'),
    [
      '[req]',
      'distinguished_name = dn',
      'prompt = no',
      '[dn]',
      `CN = mcp-agent-hub ${loopbackOnly ? 'test' : hostname()}`,
      '[ext]',
      'basicConstraints = critical,CA:FALSE',
      'keyUsage = critical,digitalSignature',
      'extendedKeyUsage = serverAuth',
      `subjectAltName = ${san}`,
      'authorityKeyIdentifier = keyid',
      `crlDistributionPoints = ${cdp}`,
      '',
    ].join('\n'),
  );
  if (renew) {
    writeFileSync(W('ca.pem'), readFileSync(P(TLS_CA_FILE)));
    writeFileSync(W('ca.key'), readFileSync(P(TLS_CA_KEY_FILE)));
  } else {
    run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '3650', '-config', 'ca.cnf']);
  }
  run(['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'hub.key', '-out', 'hub.csr', '-config', 'srv.cnf']);
  run(['x509', '-req', '-in', 'hub.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'hub.pem', '-days', String(days), '-extfile', 'srv.cnf', '-extensions', 'ext']);
  run(['ca', '-gencrl', '-config', 'ca.cnf', '-keyfile', 'ca.key', '-cert', 'ca.pem', '-out', 'ca.crl.pem']);
  run(['crl', '-in', 'ca.crl.pem', '-outform', 'DER', '-out', 'ca.crl']);

  // 만든 결과를 확인한다 — 서버 키 짝 · CA 가 서명 · SAN · 폐기 목록 주소
  const ca = new X509Certificate(readFileSync(W('ca.pem')));
  const leaf = new X509Certificate(readFileSync(W('hub.pem')));
  const ok =
    leaf.checkPrivateKey(createPrivateKey(readFileSync(W('hub.key')))) &&
    leaf.checkIssued(ca) &&
    leaf.verify(ca.publicKey) &&
    ca.ca &&
    !leaf.ca &&
    (leaf.subjectAltName ?? '').includes('IP Address:127.0.0.1');
  if (!ok) {
    console.error('🔴 만든 인증서가 이상하다(키 짝 · 발급자 · SAN 중 하나)');
    process.exit(3);
  }
  // 클라이언트처럼 검증한다 — CA 이름 제한 밖의 이름(SAN)이 있으면 여기서 걸린다(--renew-server 로 이름이 늘었을 때)
  const v = spawnSync(openssl, ['verify', '-purpose', 'sslserver', '-CAfile', 'ca.pem', 'hub.pem'], { encoding: 'utf8', cwd: work });
  if (v.status !== 0) {
    console.error(`🔴 서버 인증서가 CA 검증을 못 넘는다: ${(v.stdout + v.stderr).trim().slice(0, 300)}`);
    console.error('   CA 이름 제한 밖의 이름이면(새 --dns) CA 를 새로(--force — 클라이언트가 전부 다시 받는다)');
    process.exit(3);
  }
  const nc = spawnSync(openssl, ['x509', '-in', 'ca.pem', '-noout', '-ext', 'nameConstraints'], { encoding: 'utf8', cwd: work });
  const ncText = (nc.stdout || '').split('\n').slice(1).map((s) => s.trim()).filter((s) => s && !s.endsWith(':')).join(' · ');
  // 이 사용자만(POSIX) — 폴더 0700 · 개인 키 0600(쓰기 mode 는 새 파일에만 → 덮어쓴 옛 파일도 chmod · 12-08 설치 꾸러미 리뷰 I2:
  // 기본 umask 022 아래에선 ca.key · hub.key 가 0644 로 생겼다) · Windows 는 폴더 ACL 그대로(chmod 는 읽기 전용 표시만 바꾼다 — 안 부른다)
  const posix = process.platform !== 'win32';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (posix) chmodSync(dir, 0o700);
  for (const f of [TLS_CA_FILE, TLS_CA_KEY_FILE, TLS_CERT_FILE, TLS_KEY_FILE, TLS_CRL_FILE]) {
    const secret = f === TLS_CA_KEY_FILE || f === TLS_KEY_FILE;
    writeFileSync(P(f), readFileSync(W(f)), secret ? { mode: 0o600 } : {});
    if (posix && secret) chmodSync(P(f), 0o600);
  }
  console.log(`✅ ${dir}${renew ? ' (서버 인증서 · 폐기 목록만 새로 — CA 그대로)' : ''}`);
  console.log(`   CA 지문(SHA-256) ${ca.fingerprint256}   ← 클라이언트가 받은 ca.pem 과 맞춰 볼 값`);
  console.log(`   서버 SAN  ${leaf.subjectAltName}`);
  if (leftOut.length)
    console.log(`   뺀 이름   ${leftOut.join(' · ')} — 지금 CA 가 허용하는 이름이 아니다 · 주소로 붙는 데는 지장 없다(이름으로도 붙으려면 --force = CA 새로)`);
  console.log(`   폐기 목록 ${cdp.replace(/URI:/g, '')}`);
  console.log(
    ncText
      ? `   CA 이름 제한 ${ncText}`
      : '   ⚠️ CA 에 이름 제한이 없다(옛 CA) — 이 CA 는 어떤 사이트든 서명할 수 있다 · --force 로 새로 만들면 생긴다',
  );
  console.log(`   만료      서버 ${leaf.validTo} · CA ${ca.validTo} · 폐기 목록은 서버와 같이(--renew-server 로 함께 새로)`);
  console.log('   개인 키(ca.key · hub.key)는 이 PC 밖으로 내보내지 말 것');
  // 설치 꾸러미(tools/make-hub-tls.cjs)엔 배포가 없다 — install.cjs 가 이어서 띄운다 · 손으로 돌렸으면(--renew-server 등)
  // node install.cjs --relaunch(.env 가 그대로면 install 은 다시 띄우지 않는다 · delete + start · save)
  console.log(
    IN_PACKAGE
      ? '다음: 허브가 다음 기동부터 새 인증서(설치 중이면 install.cjs 가 이어서 띄운다 · 손으로 돌렸으면 node install.cjs --relaunch) · 클라이언트는 설정 스크립트로 ca.pem 을 받아 지문을 위 값과 맞춘다'
      : '다음: 배포(허브가 다음 기동부터 HTTPS) · 클라이언트는 설정 스크립트로 ca.pem 을 받아 지문을 위 값과 맞춘다',
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
