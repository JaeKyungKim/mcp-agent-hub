// REST 4001 의 HTTP 갈래(src/api/plain-guide.ts)와 HTTPS 쪽 GET /tls/hub.pem(src/api/routes/misc.ts) — 계약:
//   ① HTTP 로 오면 공개 인증서만 내준다(머리에 지문) · 그 밖의 경로는 426 + 안내 JSON(데이터 0 — 리포트 · 메시지 경로도)
//   ② 설정 스크립트 말고는 HTTP 로 스크립트를 안 준다(wait-inbox 등 = 426)
//   ③ HTTPS 쪽 /tls/hub.pem — TLS 로 떴으면 같은 파일 · 아니면 404
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)
import './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { createPlainRestGuide } from '../src/api/plain-guide';
import { buildApiApp } from '../src/api/index';
import { loadHubTls, setHubTlsForTest } from '../src/util/hub-tls';
import { fixtureTlsDir } from './tls-fixture';

const tls = loadHubTls({ HUB_TLS_DIR: fixtureTlsDir() })!;
const srv = http.createServer(
  createPlainRestGuide(() => ({ mcpPort: 4000, apiPort: 4001, fingerprint: tls.fingerprint256, caPem: tls.ca, crl: tls.crl })),
);
const ready = new Promise<number>((r) => srv.listen(0, '127.0.0.1', () => r((srv.address() as AddressInfo).port)));
after(() => {
  srv.close();
  setHubTlsForTest(null);
});

test('① HTTP — 공개 인증서만 · 그 밖은 426 안내(데이터 0)', async () => {
  const port = await ready;
  const pem = await fetch(`http://127.0.0.1:${port}/tls/ca.pem`);
  assert.equal(pem.status, 200);
  assert.equal(pem.headers.get('x-hub-ca-sha256'), tls.fingerprint256);
  assert.equal(await pem.text(), tls.ca.toString(), 'CA 를 준다(서버 인증서가 아니라)');
  const crl = await fetch(`http://127.0.0.1:${port}/tls/ca.crl`);
  assert.equal(crl.status, 200, '폐기 목록도 HTTP 로(서버 인증서의 폐기 목록 주소)');
  assert.equal(crl.headers.get('content-type'), 'application/pkix-crl');
  assert.deepEqual(Buffer.from(await crl.arrayBuffer()), tls.crl);
  for (const path of ['/agents', '/reports/1', '/messages?agent_id=x', '/health', '/']) {
    const r = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.equal(r.status, 426, path);
    const j = (await r.json()) as { error: string; https_rest: string; cert_url: string };
    assert.equal(j.error, 'https_required', path);
    assert.equal(j.https_rest, 'https://127.0.0.1:4001');
    assert.equal(j.cert_url, 'http://127.0.0.1:4001/tls/ca.pem');
  }
  const post = await fetch(`http://127.0.0.1:${port}/files/upload/x`, { method: 'PUT', body: 'abc' });
  assert.equal(post.status, 426, '올리기도 HTTP 로는 안 받는다');
});

test('② HTTP 로 주는 스크립트는 설정 스크립트뿐 — wait-inbox 등은 426', async () => {
  const port = await ready;
  for (const f of ['wait-inbox.sh', 'run-on-machine.sh', 'machine-id.sh']) {
    const r = await fetch(`http://127.0.0.1:${port}/scripts/${f}`);
    assert.equal(r.status, 426, f);
  }
});

test('③ HTTPS 쪽 /tls/ca.pem · /tls/ca.crl — TLS 로 떴으면 같은 파일 · 아니면 404', async () => {
  const app = await buildApiApp();
  try {
    setHubTlsForTest(null);
    assert.equal((await app.inject({ method: 'GET', url: '/tls/ca.pem' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: '/tls/ca.crl' })).statusCode, 404);
    setHubTlsForTest(tls);
    const r = await app.inject({ method: 'GET', url: '/tls/ca.pem' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['x-hub-ca-sha256'], tls.fingerprint256);
    assert.equal(r.body, tls.ca.toString());
    const c = await app.inject({ method: 'GET', url: '/tls/ca.crl' });
    assert.equal(c.statusCode, 200);
    assert.deepEqual(c.rawPayload, tls.crl);
  } finally {
    setHubTlsForTest(null);
    await app.close();
  }
});
