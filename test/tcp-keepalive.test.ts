// TCP keepalive(B5 · src/util/dual-port.ts) — 계약:
//   ① HUB_TCP_KEEPALIVE_MS 읽기 — 없거나 비었거나 이상하면 30초 · 0 = 끔
//   ② 같은 포트 가르기(listenDual)는 받은 원래 소켓에 건다(TLS 로 감싸기 전) — https · http 둘 다 · 0 이면 안 건다
//   ③ HTTPS 를 끈 평문 리스너(keepAliveOnConnection)도 받은 소켓마다 건다 · 0 이면 안 건다
//   ④ 배선 — 4000(src/index.ts) · 4001(src/api/index.ts) 의 평문 갈래가 keepAliveOnConnection 을 부른다(TLS 갈래는 listenDual)
// 커널이 정말 프로브로 끊는지는 단위 시험으로 못 본다(반쯤 열린 연결은 localhost 로 못 만든다) → test/reconnect/half-open-wsl.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { keepAliveOnConnection, listenDual, tcpKeepAliveMs, TCP_KEEPALIVE_DEFAULT_MS } from '../src/util/dual-port';
import { fixtureTlsDir } from './tls-fixture';

// 서버 쪽 소켓의 setKeepAlive 호출을 적는다(지역 포트로 서버 쪽을 가른다 — 클라이언트 라이브러리도 keepalive 를 걸 수 있다)
const calls: { localPort: number | undefined; enable: boolean | undefined; delay: number | undefined }[] = [];
const orig = net.Socket.prototype.setKeepAlive;
net.Socket.prototype.setKeepAlive = function (this: net.Socket, enable?: boolean, delay?: number) {
  calls.push({ localPort: this.localPort, enable, delay });
  return orig.call(this, enable, delay);
};
after(() => {
  net.Socket.prototype.setKeepAlive = orig;
});
const serverSide = (port: number) => calls.filter((c) => c.localPort === port);

const FX = fixtureTlsDir();
const cert = readFileSync(join(FX, 'hub.pem'));
const key = readFileSync(join(FX, 'hub.key'));
const ca = readFileSync(join(FX, 'ca.pem'));

/** 평문 요청 한 번(원래 소켓 — keepalive 를 거는 라이브러리를 안 쓴다) */
function rawGet(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1', () => s.write('GET / HTTP/1.0\r\nHost: x\r\n\r\n'));
    let out = '';
    s.setEncoding('utf8');
    s.on('data', (c: string) => (out += c));
    s.on('end', () => resolve(out));
    s.on('error', reject);
  });
}
const tlsGet = (port: number) =>
  new Promise<string>((resolve, reject) => {
    https
      .get({ host: '127.0.0.1', port, path: '/', ca, servername: 'localhost', agent: false }, (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve(b));
      })
      .on('error', reject);
  });

test('① HUB_TCP_KEEPALIVE_MS — 기본 30초 · 0 = 끔 · 이상한 값은 기본', () => {
  assert.equal(TCP_KEEPALIVE_DEFAULT_MS, 30_000);
  assert.equal(tcpKeepAliveMs({}), 30_000);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: '' }), 30_000);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: '0' }), 0);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: '15000' }), 15_000);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: '1500.7' }), 1500);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: 'abc' }), 30_000);
  assert.equal(tcpKeepAliveMs({ HUB_TCP_KEEPALIVE_MS: '-5' }), 30_000);
});

test('② listenDual — 받은 원래 소켓에 keepalive(https · http 둘 다) · 0 이면 안 건다', async () => {
  const tlsSrv = https.createServer({ key, cert }, (_req, res) => res.end('tls'));
  const plainSrv = http.createServer((_req, res) => res.end('plain'));
  const on = await listenDual({ port: 0, host: '127.0.0.1', tls: tlsSrv, plain: plainSrv, keepAliveMs: 30_000 });
  const off = await listenDual({ port: 0, host: '127.0.0.1', tls: tlsSrv, plain: plainSrv, keepAliveMs: 0 });
  try {
    const pOn = (on.address() as net.AddressInfo).port;
    const pOff = (off.address() as net.AddressInfo).port;
    assert.match(await rawGet(pOn), /plain$/);
    assert.equal(await tlsGet(pOn), 'tls');
    const got = serverSide(pOn);
    assert.equal(got.length, 2, `평문 · TLS 연결 하나씩: ${JSON.stringify(got)}`);
    for (const c of got) assert.deepEqual([c.enable, c.delay], [true, 30_000]);
    assert.match(await rawGet(pOff), /plain$/);
    assert.equal(await tlsGet(pOff), 'tls');
    assert.equal(serverSide(pOff).length, 0, '0 = 끔');
  } finally {
    on.close();
    off.close();
  }
});

test('③ keepAliveOnConnection — HTTPS 를 끈 평문 리스너도 받은 소켓마다 · 0 이면 안 건다', async () => {
  const mk = (ms: number) =>
    new Promise<{ s: http.Server; port: number }>((resolve) => {
      const s = http.createServer((_req, res) => res.end('ok'));
      keepAliveOnConnection(s, ms);
      s.listen(0, '127.0.0.1', () => resolve({ s, port: (s.address() as net.AddressInfo).port }));
    });
  const a = await mk(30_000);
  const b = await mk(0);
  try {
    assert.match(await rawGet(a.port), /ok$/);
    assert.deepEqual(
      serverSide(a.port).map((c) => [c.enable, c.delay]),
      [[true, 30_000]],
    );
    assert.match(await rawGet(b.port), /ok$/);
    assert.equal(serverSide(b.port).length, 0);
  } finally {
    a.s.close();
    b.s.close();
  }
});

test('④ 배선 — 4000 · 4001 의 평문 갈래가 keepAliveOnConnection 을 listen 앞에서 부른다', () => {
  const mcp = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
  assert.match(mcp, /keepAliveOnConnection\(mcpServer\);[^\n]*\n\s*mcpServer\.listen\(/, 'src/index.ts 평문 갈래');
  const api = readFileSync(join(__dirname, '..', 'src', 'api', 'index.ts'), 'utf8');
  assert.match(api, /keepAliveOnConnection\(app\.server\);[^\n]*\n\s*await app\.listen\(/, 'src/api/index.ts 평문 갈래');
  // TLS 갈래는 listenDual 이 건다 — keepAliveMs 를 0 으로 넘기지 않는다
  for (const src of [mcp, api]) assert.doesNotMatch(src, /listenDual\(\{[^}]*keepAliveMs:\s*0/);
});
