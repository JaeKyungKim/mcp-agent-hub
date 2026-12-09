// 사람 로그인 코어(1단계 ③ · src/auth/password · totp · secret-box · slowdown · hub-pc) — 돌연변이 묶음 auth-core 가 판별력을 잰다.
// ⛔ 시험도 비밀을 출력하지 않는다(test/auth-client/README.md) — 단언 실패 메시지에 비밀 · 숫자를 싣지 않는다.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { hashPassword, verifyPassword, passwordProblem, PASSWORD_MIN } from '../src/auth/password';
import { base32Encode, base32Decode, hotp, verifyTotp, totpStep, otpauthUri, newTotpSecret } from '../src/auth/totp';
import { seal, open, BoxError, BOX_KEY_FILE, totpAad } from '../src/auth/secret-box';
import { Slowdown, FREE_FAILS, MAX_WAIT_MS } from '../src/auth/slowdown';
import { hubPcDirect, requesterAddress, isLoopbackAddress } from '../src/auth/hub-pc';

const tmp = mkdtempSync(path.join(tmpdir(), 'mcphub-authcore-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

describe('TOTP (RFC 6238 · HMAC-SHA1 · 30초 · 6자리)', () => {
  // RFC 6238 부록 B — SHA1 비밀 "12345678901234567890" · 8자리 값의 끝 6자리
  const rfc = Buffer.from('12345678901234567890', 'ascii');
  const vectors: Array<[number, string]> = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ];
  test('RFC 6238 시험 벡터', () => {
    for (const [t, want] of vectors) assert.equal(hotp(rfc, Math.floor(t / 30)), want, `t=${t}`);
  });

  test('base32 — RFC 4648 벡터 · 왕복 · 소문자 · 공백 허용', () => {
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
    assert.equal(base32Decode('mzxw 6ytb-oi==').toString(), 'foobar');
    const s = newTotpSecret();
    assert.equal(s.length, 20);
    assert.ok(base32Decode(base32Encode(s)).equals(s));
    assert.throws(() => base32Decode('MZ1'), /base32/);
  });

  test('맞는 숫자는 받은 칸을 돌려준다 · 앞뒤 한 칸까지', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    assert.equal(verifyTotp(rfc, hotp(rfc, step), now, null), step);
    assert.equal(verifyTotp(rfc, hotp(rfc, step - 1), now, null), step - 1, '30초 늦은 숫자');
    assert.equal(verifyTotp(rfc, hotp(rfc, step + 1), now, null), step + 1, '30초 이른 숫자');
    assert.equal(verifyTotp(rfc, hotp(rfc, step - 2), now, null), null, '두 칸 어긋남은 거절');
    assert.equal(verifyTotp(rfc, hotp(rfc, step + 2), now, null), null);
  });

  test('같은 칸 두 번 거절 — 받은 칸 이하는 맞아도 안 된다', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    const code = hotp(rfc, step);
    assert.equal(verifyTotp(rfc, code, now, step), null, '같은 칸 다시');
    assert.equal(verifyTotp(rfc, hotp(rfc, step - 1), now, step), null, '옛 칸');
    assert.equal(verifyTotp(rfc, hotp(rfc, step + 1), now, step), step + 1, '다음 칸은 된다');
  });

  test('모양이 아니면 거절(6자리 숫자만 · 공백은 무시)', () => {
    const now = 1_700_000_000_000;
    const code = hotp(rfc, totpStep(now));
    assert.equal(verifyTotp(rfc, `${code.slice(0, 3)} ${code.slice(3)}`, now, null), totpStep(now));
    for (const bad of ['', '12345', '1234567', 'abcdef', undefined, 123456]) assert.equal(verifyTotp(rfc, bad, now, null), null);
  });

  test('otpauth 주소 — 발급자 · ID · base32 비밀 · 30초 · 6자리', () => {
    const u = new URL(otpauthUri(rfc, 'owner'));
    assert.equal(u.protocol, 'otpauth:');
    assert.equal(u.host, 'totp');
    assert.equal(decodeURIComponent(u.pathname), '/MCP Agent Hub:owner');
    assert.equal(u.searchParams.get('secret'), base32Encode(rfc));
    assert.equal(u.searchParams.get('period'), '30');
    assert.equal(u.searchParams.get('digits'), '6');
    assert.equal(u.searchParams.get('issuer'), 'MCP Agent Hub');
  });
});

describe('비밀번호 (scrypt)', () => {
  test('맞으면 true · 틀리면 false · 소금이 달라 같은 비밀번호도 해시가 다르다', async () => {
    const pw = 'correct horse battery';
    const h1 = await hashPassword(pw);
    const h2 = await hashPassword(pw);
    assert.match(h1, /^scrypt\$32768\$8\$1\$[^$]+\$[^$]+$/);
    assert.notEqual(h1, h2);
    assert.equal(await verifyPassword(pw, h1), true);
    assert.equal(await verifyPassword(pw + 'x', h1), false);
    assert.equal(await verifyPassword('', h1), false);
  });

  test('저장 꼴이 이상하면 false(던지지 않는다)', async () => {
    for (const bad of ['', 'plain', 'scrypt$1$2$3', 'bcrypt$32768$8$1$AA==$AA==', 'scrypt$x$8$1$AA==$AA==', 'scrypt$32768$8$1$AA==$'])
      assert.equal(await verifyPassword('whatever-long', bad), false, bad);
  });

  test('규칙 — 길이 하한 · 글자 아님', () => {
    assert.match(passwordProblem('short') ?? '', new RegExp(`${PASSWORD_MIN}자 이상`));
    assert.match(passwordProblem(undefined) ?? '', /없습니다/);
    const atMin = 'k7#Qm2!xZp';
    assert.equal([...atMin].length, PASSWORD_MIN);
    assert.equal(passwordProblem(atMin), null);
  });

  // 11-03 소유자 "aaaaaaaaaaa 가 되는것 같던데 최소한의 밸리데이션"
  const rejects = (pws: string[], why: RegExp, login?: string) => {
    for (const pw of pws) assert.match(passwordProblem(pw, login) ?? '', why, pw);
  };

  test('규칙 — 같은 글자 · 짧은 묶음 되풀이는 거절', () => {
    rejects(['aaaaaaaaaaa', 'abababababab', 'aaaaaaaabbc', 'abcdabcdabcd', 'Pass1Pass1Pass1'], /되풀이/);
  });

  test('규칙 — 이어진 글자(1234 · abcd · 키보드 줄)는 거절', () => {
    rejects(['1234567890', '0123456789', 'abcdefghijk', 'ZYXWVUTSRQ', 'qwertyuiop', 'poiuytrewq', '1qaz2wsx3edc'], /이어진/);
  });

  test('규칙 — 흔한 낱말에 숫자 · 기호만 붙인 것은 거절', () => {
    rejects(['Password123!', 'admin-2026-11', 'mcphub@2026!', 'Qwerty!2026'], /흔한 낱말/);
  });

  test('규칙 — ID 가 든 비밀번호는 거절', () => {
    rejects(['pilot7-2026x', 'PILOT7#2026', 'my.pilot7.pw'], /ID 가/, 'pilot7');
    rejects(['pilot-90210!'], /ID 가/, 'pilot.90');
    assert.equal(passwordProblem('pilot7-2026x'), null, 'ID 를 모르면 ID 규칙은 없다');
    assert.equal(passwordProblem('9283746510', '12345'), null, '숫자만인 ID 는 영문 대조를 하지 않는다');
  });

  test('규칙 — 보통 비밀번호는 받는다', () => {
    for (const ok of ['correct horse battery', 'long-enough-pw', 'gate-test-password', 'Tr0ub4dor&3x', '9283746510', '가나다라마바사아자차'])
      assert.equal(passwordProblem(ok, 'owner'), null, ok);
  });
});

describe('비밀 상자 (AES-256-GCM · 키 파일)', () => {
  const envFor = (name: string) => ({ ...process.env, HUB_KEYS_DIR: path.join(tmp, name) }) as NodeJS.ProcessEnv;

  test('넣고 꺼내기 · 키는 넣을 때 키 폴더에 생긴다 · DB 에 들어갈 꼴', () => {
    const env = envFor('k1');
    const secret = newTotpSecret();
    const box = seal(secret, totpAad('u_1'), env);
    assert.match(box, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.ok(!box.includes(secret.toString('hex')) && !box.includes(base32Encode(secret)), '상자에 평문이 없다');
    assert.ok(existsSync(path.join(tmp, 'k1', BOX_KEY_FILE)));
    assert.equal(readFileSync(path.join(tmp, 'k1', BOX_KEY_FILE), 'utf8').trim().length, 64);
    assert.ok(open(box, totpAad('u_1'), env).equals(secret));
  });

  test('다른 사람 행에 옮겨 붙인 상자는 안 열린다(덧붙인 자료)', () => {
    const env = envFor('k2');
    const box = seal(newTotpSecret(), totpAad('u_1'), env);
    assert.throws(() => open(box, totpAad('u_2'), env), (e: unknown) => e instanceof BoxError && e.code === 'box_unreadable');
  });

  test('키가 없으면 box_key_missing — 열 때 새 키를 만들지 않는다', () => {
    const made = envFor('k3');
    const box = seal(newTotpSecret(), totpAad('u_1'), made);
    const empty = envFor('k3-empty');
    assert.throws(() => open(box, totpAad('u_1'), empty), (e: unknown) => e instanceof BoxError && e.code === 'box_key_missing');
    assert.ok(!existsSync(path.join(tmp, 'k3-empty', BOX_KEY_FILE)), '열기는 키를 만들지 않는다');
  });

  test('손상 · 다른 키면 box_unreadable', () => {
    const env = envFor('k4');
    const box = seal(newTotpSecret(), totpAad('u_1'), env);
    const parts = box.split('.');
    const flipped = Buffer.from(parts[3], 'base64url');
    flipped[0] ^= 1;
    const bad = [parts[0], parts[1], parts[2], flipped.toString('base64url')].join('.');
    assert.throws(() => open(bad, totpAad('u_1'), env), (e: unknown) => e instanceof BoxError && e.code === 'box_unreadable');
    assert.throws(() => open('v2.a.b.c', totpAad('u_1'), env), (e: unknown) => e instanceof BoxError && e.code === 'box_unreadable');
    const other = envFor('k4-other');
    seal(newTotpSecret(), 'x', other);
    assert.throws(() => open(box, totpAad('u_1'), other), (e: unknown) => e instanceof BoxError && e.code === 'box_unreadable');
  });
});

describe('IP 별 늦춤', () => {
  test(`${FREE_FAILS}번까지는 그대로 · 그 뒤 1 · 2 · 4초 … · 상한 15분`, () => {
    const s = new Slowdown();
    const t0 = 1_000_000;
    for (let i = 1; i <= FREE_FAILS; i++) {
      assert.equal(s.fail('ip', t0, false), i);
      assert.equal(s.waitMs('ip', t0, false), 0, `${i}번째 실패 뒤엔 바로 된다`);
    }
    s.fail('ip', t0, false);
    assert.equal(s.waitMs('ip', t0, false), 1000);
    s.fail('ip', t0, false);
    assert.equal(s.waitMs('ip', t0, false), 2000);
    s.fail('ip', t0, false);
    assert.equal(s.waitMs('ip', t0, false), 4000);
    for (let i = 0; i < 40; i++) s.fail('ip', t0, false);
    assert.equal(s.waitMs('ip', t0, false), MAX_WAIT_MS);
    assert.equal(s.waitMs('ip', t0 + MAX_WAIT_MS, false), 0, '기다리면 다시 된다');
    assert.equal(s.waitMs('other', t0, false), 0, '다른 주소는 무관');
  });

  test('성공하면 처음으로 · 하루가 지나면 잊는다', () => {
    const s = new Slowdown();
    for (let i = 0; i < FREE_FAILS + 2; i++) s.fail('ip', 0, false);
    assert.ok(s.waitMs('ip', 0, false) > 0);
    s.success('ip');
    assert.equal(s.waitMs('ip', 0, false), 0);
    assert.equal(s.fail('ip', 0, false), 1, '성공 뒤 첫 실패는 1');
    for (let i = 0; i < FREE_FAILS + 2; i++) s.fail('b', 0, false);
    assert.equal(s.fail('b', 25 * 3600 * 1000, false), 1, '하루 지난 실패는 처음부터');
  });

  test('허브 PC 직접(면제)은 늦추지 않는다 · 주소 수 상한', () => {
    const s = new Slowdown();
    for (let i = 0; i < 20; i++) s.fail('127.0.0.1', 0, true);
    assert.equal(s.waitMs('127.0.0.1', 0, true), 0);
    assert.equal(s.size(), 0);
    for (let i = 0; i < 10_050; i++) s.fail(`10.0.${i >> 8}.${i & 255}`, 0, false);
    assert.equal(s.size(), 10_000);
  });
});

describe('허브 PC 에서 직접 — 루프백 소켓 + 프록시 표시 없음', () => {
  const r = (addr: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress: addr }, headers });
  test('루프백 · 표시 없음만 참', () => {
    assert.equal(hubPcDirect(r('127.0.0.1')), true);
    assert.equal(hubPcDirect(r('::1')), true);
    assert.equal(hubPcDirect(r('::ffff:127.0.0.1')), true);
    assert.equal(hubPcDirect(r('192.168.1.110')), false, 'LAN');
    assert.equal(hubPcDirect(r('127.0.0.1', { 'x-forwarded-for': '192.168.1.110' })), false, '대시보드 프록시 꼴');
    assert.equal(hubPcDirect(r('127.0.0.1', { forwarded: 'for=1.2.3.4' })), false);
    assert.equal(hubPcDirect(r('127.0.0.1', { 'x-real-ip': '1.2.3.4' })), false);
    assert.equal(isLoopbackAddress(undefined), false);
  });
  test('보낸 쪽 — 프록시를 거치면 X-Forwarded-For 오른쪽 끝(왼쪽은 써 넣을 수 있다)', () => {
    assert.equal(requesterAddress(r('127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 192.168.1.110' })), '192.168.1.110');
    assert.equal(requesterAddress(r('192.168.1.115', { 'x-forwarded-for': '127.0.0.1' })), '192.168.1.115', 'LAN 이 직접 넣은 헤더는 안 본다');
    assert.equal(requesterAddress(r('127.0.0.1')), '127.0.0.1');
  });
});
