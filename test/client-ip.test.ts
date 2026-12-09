// 요청 주소(src/util/client-ip.ts) — 소켓 주소가 기본 · X-Forwarded-For 는 신뢰 앞단이 넣은 것만 · 오른쪽부터 걷는다.
// (ZeroClaw 비교 ④ · 리포트 #912) 사설망 판정과의 통합은 test/access-gate.test.ts ③ 이 진짜 라우트로 본다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveClientIp,
  trustedProxies,
  normalizeIp,
  forwardedClaim,
  clientIpOf,
  NOT_IP_SHAPE,
} from '../src/util/client-ip';

const none = new Set<string>();
const nginx = new Set(['127.0.0.1']);

describe('resolveClientIp', () => {
  test('헤더가 없으면 소켓 주소', () => {
    assert.deepEqual(resolveClientIp('192.168.0.5', undefined, none), { ip: '192.168.0.5', forwarded: 'none' });
    assert.deepEqual(resolveClientIp('192.168.0.5', '  ', nginx), { ip: '192.168.0.5', forwarded: 'none' });
    assert.deepEqual(resolveClientIp(undefined, undefined, none), { ip: 'unknown', forwarded: 'none' });
  });

  test('⭐ 신뢰 목록 밖에서 온 헤더는 버린다 — 옛 clientIpOf 는 이걸 그대로 믿었다', () => {
    assert.deepEqual(resolveClientIp('192.168.0.5', '10.9.9.9', none), { ip: '192.168.0.5', forwarded: 'ignored' });
    assert.deepEqual(resolveClientIp('192.168.0.5', '10.9.9.9', nginx), { ip: '192.168.0.5', forwarded: 'ignored' });
  });

  test('신뢰 앞단이면 그 앞단이 본 상대(오른쪽에서 처음 만나는 신뢰 밖 주소)', () => {
    assert.deepEqual(resolveClientIp('127.0.0.1', '192.168.0.9', nginx), { ip: '192.168.0.9', forwarded: 'used' });
    // 클라이언트가 직접 써 넣은 왼쪽 값(1.1.1.1)이 아니라 nginx 가 붙인 오른쪽 값
    assert.equal(resolveClientIp('127.0.0.1', '1.1.1.1, 192.168.0.9', nginx).ip, '192.168.0.9');
    // 앞단이 둘이면 둘 다 건너뛴다
    const two = new Set(['127.0.0.1', '10.0.0.2']);
    assert.equal(resolveClientIp('127.0.0.1', '1.1.1.1, 192.168.0.9, 10.0.0.2', two).ip, '192.168.0.9');
    // 배열 헤더(같은 이름 두 번)도 이어 붙여 본다
    assert.equal(resolveClientIp('127.0.0.1', ['1.1.1.1', '192.168.0.9'], nginx).ip, '192.168.0.9');
  });

  test('전부 신뢰 주소이거나 모양이 아니면 소켓 주소(= 앞단)로 남긴다', () => {
    assert.equal(resolveClientIp('127.0.0.1', '127.0.0.1', nginx).ip, '127.0.0.1');
    assert.equal(resolveClientIp('127.0.0.1', 'evil\nline', nginx).ip, '127.0.0.1');
    assert.equal(resolveClientIp('127.0.0.1', '$(id)', nginx).ip, '127.0.0.1');
  });

  test('IPv4-mapped IPv6 는 IPv4 로 맞춘다(소켓·목록·헤더 모두)', () => {
    assert.equal(normalizeIp('::FFFF:192.168.0.5'), '192.168.0.5');
    assert.equal(normalizeIp('::1'), '::1');
    assert.equal(resolveClientIp('::ffff:127.0.0.1', '192.168.0.9', nginx).ip, '192.168.0.9');
    assert.equal(resolveClientIp('::ffff:192.168.0.5', undefined, none).ip, '192.168.0.5');
  });
});

describe('trustedProxies', () => {
  test('비어 있으면 아무도 안 믿는다 · 쉼표 목록을 정규화한다', () => {
    assert.equal(trustedProxies({}).size, 0);
    assert.equal(trustedProxies({ HUB_TRUSTED_PROXIES: '' }).size, 0);
    assert.deepEqual([...trustedProxies({ HUB_TRUSTED_PROXIES: ' 127.0.0.1, ::ffff:10.0.0.2 ,,::1' })], [
      '127.0.0.1',
      '10.0.0.2',
      '::1',
    ]);
  });
});

describe('forwardedClaim — 자기신고(기록용 · 판정에 안 쓴다)', () => {
  test('헤더가 없으면 undefined · 있으면 오른쪽 끝(보낸 쪽이 "나에게 붙은 것"이라고 적은 칸)', () => {
    assert.equal(forwardedClaim(undefined), undefined);
    assert.equal(forwardedClaim('  '), undefined);
    assert.equal(forwardedClaim('192.168.0.50'), '192.168.0.50');
    // 대시보드 프록시(xfwd)는 받은 헤더 **뒤에** 브라우저 소켓 주소를 붙인다 — 왼쪽은 브라우저가 써 넣은 값일 수 있다
    assert.equal(forwardedClaim('10.9.9.9, 192.168.0.50'), '192.168.0.50');
    assert.equal(forwardedClaim(['10.9.9.9', '::FFFF:192.168.0.50']), '192.168.0.50');
  });

  test('모양이 아니면 로그 줄에 그대로 싣지 않는다', () => {
    assert.equal(forwardedClaim('evil\nline'), NOT_IP_SHAPE);
    assert.equal(forwardedClaim('192.168.0.50, $(id)'), NOT_IP_SHAPE);
    assert.equal(forwardedClaim(' , '), NOT_IP_SHAPE);
  });
});

describe('clientIpOf 경고 — 루프백(대시보드 프록시)은 경고하지 않고 LAN 쪽 경고를 가로채지 않는다', () => {
  test('⭐ 루프백이 먼저 와도 그 뒤 LAN 기계가 넣은 헤더는 경고한다(프로세스당 한 번) · 판정은 둘 다 소켓 그대로', () => {
    // 이 파일에서 clientIpOf 를 부르는 곳은 여기뿐이다 — 프로세스당 한 번 플래그를 이 시험이 처음 본다.
    const saved = process.env.HUB_TRUSTED_PROXIES;
    delete process.env.HUB_TRUSTED_PROXIES;
    const warned: string[] = [];
    // 10-28 로거 — 경고는 out 로그(console.log) · 줄 끝 code=net.forwarded_ignored
    const orig = console.log;
    console.log = (m: unknown) => {
      if (String(m).startsWith('[Net]')) warned.push(String(m));
    };
    try {
      // 재기동 뒤 대시보드(5173 프록시 · xfwd)가 먼저 부른다 — IPv4 · IPv4-mapped · IPv6 루프백
      for (const sock of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) {
        const proxied = { socket: { remoteAddress: sock }, headers: { 'x-forwarded-for': '192.168.0.50' } };
        assert.equal(clientIpOf(proxied), normalizeIp(sock), '믿지 않으면 소켓 주소 — 판정 무변화');
      }
      assert.deepEqual(warned, [], '대시보드 프록시는 정상 — 재기동마다 error 쪽에 줄을 만들지 않는다');
      // 그 뒤 LAN 기계가 직접 헤더를 넣는다 — 이것이 경고할 일이다
      const lan = { socket: { remoteAddress: '192.168.0.5' }, headers: { 'x-forwarded-for': '10.9.9.9' } };
      assert.equal(clientIpOf(lan), '192.168.0.5');
      assert.equal(clientIpOf(lan), '192.168.0.5');
    } finally {
      console.log = orig;
      if (saved === undefined) delete process.env.HUB_TRUSTED_PROXIES;
      else process.env.HUB_TRUSTED_PROXIES = saved;
    }
    assert.equal(warned.length, 1, '프로세스당 한 번');
    assert.match(warned[0], /X-Forwarded-For 를 무시합니다 — 보낸 곳 192\.168\.0\.5 /);
    assert.match(warned[0], / · code=net\.forwarded_ignored$/);
  });
});
