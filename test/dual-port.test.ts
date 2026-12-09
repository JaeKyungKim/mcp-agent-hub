// 한 포트에서 HTTPS 와 평문 가르기(src/util/dual-port.ts) — 계약:
//   ① 같은 포트로 https 는 TLS 서버 · http 는 평문 서버 — 요청자 주소(remoteAddress)는 그대로
//   ② keep-alive 로 한 연결에 여러 요청(https)
//   ③ 아무것도 안 보내는 연결은 첫 바이트 시간 초과로 끊는다 · 첫 바이트 전에 끊겨도 서버가 죽지 않는다
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { listenDual } from '../src/util/dual-port';
import { fixtureTlsDir } from './tls-fixture';

const FX = fixtureTlsDir();
const cert = readFileSync(join(FX, 'hub.pem'));
const key = readFileSync(join(FX, 'hub.key'));
const ca = readFileSync(join(FX, 'ca.pem'));
const tlsSrv = https.createServer({ key, cert }, (req, res) => res.end(`tls ${req.socket.remoteAddress}`));
const plainSrv = http.createServer((req, res) => res.end(`plain ${req.socket.remoteAddress}`));
let server: net.Server;
let port = 0;
const ready = listenDual({ port: 0, host: '127.0.0.1', tls: tlsSrv, plain: plainSrv, firstByteTimeoutMs: 300 }).then((s) => {
  server = s;
  port = (s.address() as net.AddressInfo).port;
});
after(() => server?.close());

const get = (mod: typeof http | typeof https, opts: http.RequestOptions & { ca?: Buffer }) =>
  new Promise<string>((resolve, reject) => {
    mod
      .get({ host: '127.0.0.1', port, path: '/', timeout: 3000, ...opts }, (res) => {
        let b = '';
        res.on('data', (d) => (b += d));
        res.on('end', () => resolve(b));
      })
      .on('timeout', function (this: http.ClientRequest) {
        this.destroy(new Error('응답 없음(3초)'));
      })
      .on('error', reject);
  });

test('① 같은 포트 — https 는 TLS 서버 · http 는 평문 서버 · 요청자 주소 그대로', async () => {
  await ready;
  assert.match(await get(https, { ca }), /^tls (::ffff:)?127\.0\.0\.1$/);
  assert.match(await get(http, {}), /^plain (::ffff:)?127\.0\.0\.1$/);
});

test('② keep-alive 로 한 연결에 https 요청 여럿', async () => {
  await ready;
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1, ca });
  const sockets = new Set<unknown>();
  for (let i = 0; i < 3; i++) {
    const body = await new Promise<string>((resolve, reject) => {
      const r = https.get({ host: '127.0.0.1', port, path: '/', agent, timeout: 3000 }, (res) => {
        sockets.add(res.socket);
        let b = '';
        res.on('data', (d) => (b += d));
        res.on('end', () => resolve(b));
      });
      r.on('timeout', () => r.destroy(new Error('응답 없음(3초)')));
      r.on('error', reject);
    });
    assert.match(body, /^tls /);
  }
  assert.equal(sockets.size, 1, '연결을 다시 썼다');
  agent.destroy();
});

test('③ 아무것도 안 보내면 끊는다 · 첫 바이트 전에 끊겨도 서버가 산다', async () => {
  await ready;
  const closedAt = await new Promise<number>((resolve) => {
    const t0 = Date.now();
    const s = net.connect(port, '127.0.0.1');
    const giveUp = setTimeout(() => s.destroy(), 3000); // 끊기지 않으면 3초 뒤 우리가 끊는다(→ 3000ms 이상 = 실패)
    s.on('close', () => {
      clearTimeout(giveUp);
      resolve(Date.now() - t0);
    });
    s.on('error', () => {});
  });
  assert.ok(closedAt >= 250 && closedAt < 3000, `첫 바이트 시간 초과로 끊겨야 한다(${closedAt}ms)`);
  await new Promise<void>((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.destroy();
      resolve();
    });
  });
  assert.match(await get(http, {}), /^plain /, '그 뒤에도 서버가 답한다');
});
