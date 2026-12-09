// 시험 전용 TLS 파일(CA · 서버 인증서 · 폐기 목록)을 시험이 그때 만든다 — 저장소에 개인 키를 두지 않는다
// (공개 저장소의 비밀 스캐너가 경보한다 · 리포트 hub-open-source-readiness #2202 §03 · 11-07).
// 옛 고정 파일(test/fixtures/tls · make-hub-tls --loopback-only)과 같은 모양 · 같은 쓸모:
//   CA = P-256 · CA:TRUE(pathlen 0) · 이름 제한 없음 · 서버 = 127.0.0.1 · localhost · serverAuth · 폐기 목록 = v2 · DER
// - 날짜는 고정(셋 다 FIXTURE_TLS_NOT_AFTER) — 만료 시험(test/hub-tls.test.ts ⑥ ~ ⑧)이 시계를 주입해 본다.
// - openssl 없이 node:crypto 만 — 대시보드 시험(hub-ui/test)도 openssl 없이 돈다(고정 파일 때와 같게).
// - 프로세스마다 한 번 임시 폴더에 만들고(node --test 는 시험 파일마다 제 프로세스) 그 프로세스가 끝날 때 지운다.
// - Windows curl(Schannel)처럼 폐기 목록을 실제로 받으러 가는 시험은 test/tls-helper.ts(make-hub-tls · 그 시험 허브의 포트)를 쓴다.
// ⛔ 이 CA 를 어디에도 신뢰 목록에 넣지 마라 — 시험 프로세스 안에서만 쓴다.
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const FIXTURE_TLS_NOT_BEFORE = '2026-10-20T02:00:13.000Z';
export const FIXTURE_TLS_NOT_AFTER = '2036-10-17T02:00:13.000Z';
/** 서버 인증서에 적는 폐기 목록 주소 — 닿지 않는 포트(옛 고정 파일과 같게 · node 는 폐기 목록을 받으러 가지 않는다) */
const CRL_URL = 'http://127.0.0.1:1/tls/ca.crl';

// ─── DER 조각 ───────────────────────────────────────
const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
};
const seq = (...x: Buffer[]): Buffer => der(0x30, ...x);
const set = (...x: Buffer[]): Buffer => der(0x31, ...x);
const oid = (dotted: string): Buffer => {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const bytes = [40 * a + b];
  for (const v of rest) {
    const chunk = [v & 0x7f];
    for (let x = v >>> 7; x > 0; x >>>= 7) chunk.unshift((x & 0x7f) | 0x80);
    bytes.push(...chunk);
  }
  return der(0x06, Buffer.from(bytes));
};
/** 음이 아닌 정수(큰 자리부터) — 맨 앞 비트가 서면 0 을 덧댄다 */
const uint = (b: Buffer): Buffer => der(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const small = (n: number): Buffer => uint(Buffer.from(n < 0x100 ? [n] : [n >> 8, n & 0xff]));
const utcTime = (iso: string): Buffer => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return der(0x17, Buffer.from(s, 'latin1'));
};
const octets = (b: Buffer): Buffer => der(0x04, b);
const bits = (b: Buffer, unused = 0): Buffer => der(0x03, Buffer.from([unused]), b);
const explicit = (n: number, ...x: Buffer[]): Buffer => der(0xa0 | n, ...x);
const TRUE = der(0x01, Buffer.from([0xff]));
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const cnName = (cn: string): Buffer => seq(set(seq(oid('2.5.4.3'), der(0x0c, Buffer.from(cn, 'utf8')))));
const ext = (id: string, critical: boolean, value: Buffer): Buffer =>
  seq(oid(id), ...(critical ? [TRUE] : []), octets(value));
/** 키 식별자 = 공개 키 비트열(P-256 비압축 점 65바이트)의 SHA-1(RFC 5280 4.2.1.2 방법 1 · openssl 과 같다) */
const keyId = (spki: Buffer): Buffer => createHash('sha1').update(spki.subarray(spki.length - 65)).digest();
/** 일련번호 — 16바이트 · 양수 · 맨 앞이 0 이 아니게(DER 최소 꼴) */
const serial = (): Buffer => {
  const b = randomBytes(16);
  b[0] = (b[0] & 0x3f) | 0x40;
  return b;
};
const pem = (label: string, body: Buffer): string =>
  `-----BEGIN ${label}-----\n${body.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END ${label}-----\n`;

function certificate(o: { issuer: Buffer; subject: Buffer; spki: Buffer; exts: Buffer[]; signer: KeyObject }): Buffer {
  const tbs = seq(
    explicit(0, small(2)), // v3
    uint(serial()),
    ECDSA_SHA256,
    o.issuer,
    seq(utcTime(FIXTURE_TLS_NOT_BEFORE), utcTime(FIXTURE_TLS_NOT_AFTER)),
    o.subject,
    o.spki,
    explicit(3, seq(...o.exts)),
  );
  return seq(tbs, ECDSA_SHA256, bits(sign('sha256', tbs, o.signer)));
}

let made: string | undefined;

/** 시험 전용 TLS 폴더(ca.key · ca.pem · hub.key · hub.pem · ca.crl) — 이 프로세스에서 처음 부를 때 만든다 · 끝나면 지운다. */
export function fixtureTlsDir(): string {
  if (made) return made;
  const ca = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const hub = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const caSpki = ca.publicKey.export({ type: 'spki', format: 'der' });
  const hubSpki = hub.publicKey.export({ type: 'spki', format: 'der' });
  const caName = cnName('mcp-agent-hub CA test');
  const caKid = keyId(caSpki);
  const caDer = certificate({
    issuer: caName,
    subject: caName,
    spki: caSpki,
    signer: ca.privateKey,
    exts: [
      ext('2.5.29.19', true, seq(TRUE, small(0))), // basicConstraints CA:TRUE, pathlen:0
      ext('2.5.29.15', true, bits(Buffer.from([0x06]), 1)), // keyUsage keyCertSign · cRLSign
      ext('2.5.29.14', false, octets(caKid)), // subjectKeyIdentifier
    ],
  });
  const hubDer = certificate({
    issuer: caName,
    subject: cnName('mcp-agent-hub test'),
    spki: hubSpki,
    signer: ca.privateKey,
    exts: [
      ext('2.5.29.19', true, seq()), // basicConstraints CA:FALSE
      ext('2.5.29.15', true, bits(Buffer.from([0x80]), 7)), // keyUsage digitalSignature
      ext('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))), // extKeyUsage serverAuth
      ext('2.5.29.17', false, seq(der(0x87, Buffer.from([127, 0, 0, 1])), der(0x82, Buffer.from('localhost', 'latin1')))), // SAN
      ext('2.5.29.35', false, seq(der(0x80, caKid))), // authorityKeyIdentifier
      ext('2.5.29.31', false, seq(seq(explicit(0, explicit(0, der(0x86, Buffer.from(CRL_URL, 'latin1'))))))), // CRL 배포 지점
      ext('2.5.29.14', false, octets(keyId(hubSpki))), // subjectKeyIdentifier
    ],
  });
  const tbsList = seq(
    small(1), // v2
    ECDSA_SHA256,
    caName,
    utcTime(FIXTURE_TLS_NOT_BEFORE),
    utcTime(FIXTURE_TLS_NOT_AFTER),
    explicit(0, seq(ext('2.5.29.20', false, small(4096)))), // cRLNumber
  );
  const crl = seq(tbsList, ECDSA_SHA256, bits(sign('sha256', tbsList, ca.privateKey)));

  // 만든 것을 스스로 맞춰 본다 — 엉뚱하면 시험이 엉뚱한 자리에서 실패하지 않게 여기서 던진다
  const caX = new X509Certificate(caDer);
  const hubX = new X509Certificate(hubDer);
  const ok =
    caX.ca &&
    caX.verify(ca.publicKey) &&
    hubX.verify(ca.publicKey) &&
    hubX.checkIssued(caX) &&
    hubX.checkIP('127.0.0.1') !== undefined &&
    hubX.checkHost('localhost') !== undefined &&
    new Date(hubX.validTo).toISOString() === FIXTURE_TLS_NOT_AFTER &&
    new Date(caX.validTo).toISOString() === FIXTURE_TLS_NOT_AFTER;
  if (!ok) throw new Error('시험 인증서를 잘못 만들었다(test/tls-fixture.ts)');

  const dir = mkdtempSync(join(tmpdir(), 'hub-fixture-tls-'));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'ca.key'), ca.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(join(dir, 'ca.pem'), pem('CERTIFICATE', caDer));
  writeFileSync(join(dir, 'hub.key'), hub.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(join(dir, 'hub.pem'), pem('CERTIFICATE', hubDer));
  writeFileSync(join(dir, 'ca.crl'), crl);
  made = dir;
  return dir;
}
