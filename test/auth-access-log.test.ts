// 사람 로그인 1단계 ⑩ — 사람 열람 기록(G5 의 사람 몫 · src/auth/access-log.ts).
// 지키는 것: 접근 표의 read 줄을 로그인 세션으로 읽어 200 이면 auth_events 에 read 한 줄(누가 · 무엇 · 언제) · 목록 · 상태 줄은 안 적는다 ·
//   같은 세션의 같은 대상은 10분에 한 번 · 다른 대상이면 또 · 실패(404) · 세션 없음 · 운영 토큰은 안 적는다 · 기록은 지울 수 없다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-readlog-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { REST_ACCESS } from '../src/auth/access';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { rotateOpsToken, opsHeaders } from '../src/auth/ops-token';

let app: FastifyInstance;
let cookie = '';
before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  const id = newUserId();
  createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  cookie = `${SESSION_COOKIE}=${createSession(id, '192.0.2.110', 'ua').token}`;
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const reads = () => sqlite.prepare("SELECT detail, user_id, session_ref, ip FROM auth_events WHERE kind = 'read' ORDER BY id").all() as Record<string, string>[];
const get = (url: string, headers: Record<string, string> = { cookie }, remoteAddress = '192.0.2.110') => app.inject({ method: 'GET', url, remoteAddress, headers });

describe('사람 열람 기록', () => {
  test('표의 read 줄 = 본문 읽기(리포트 · 컨텍스트 값 · 메시지 · 엔트리 · 검색 · 가이드 · 대화) — 모두 세션 줄 · GET', () => {
    const marked = Object.entries(REST_ACCESS).filter(([, a]) => a.read).map(([k]) => k).sort();
    assert.deepEqual(marked, [
      'GET /agents/:id/conversations',
      'GET /context/:key',
      'GET /entries/:id',
      'GET /messages',
      'GET /messages/:id',
      'GET /reports/:id',
      'GET /search',
      'GET /threads/:id',
      'GET /workspaces/:ws/feature-guides/*',
      'GET /workspaces/:ws/reports/latest',
    ]);
    for (const k of marked) assert.ok(REST_ACCESS[k].today.includes('session'), `${k}: 세션 줄`);
  });

  test('세션으로 읽으면 한 줄(누가 · 무엇 · 언제) · 목록 줄은 안 적는다', async () => {
    assert.equal((await get('/messages?workspace=ws1')).statusCode, 200);
    assert.equal((await get('/workspaces')).statusCode, 200);
    const r = reads();
    assert.equal(r.length, 1);
    assert.equal(r[0].detail, 'GET /messages workspace=ws1');
    assert.ok(r[0].user_id.startsWith('u_'));
    assert.equal(r[0].session_ref.length, 12);
    assert.equal(r[0].ip, '192.0.2.110');
  });

  test('같은 대상은 10분에 한 번 · 다른 대상이면 또 · 검색어는 앞 60자', async () => {
    await get('/messages?workspace=ws1');
    await get('/messages?workspace=ws2');
    await get(`/search?q=${encodeURIComponent('로그인'.repeat(30))}`);
    const r = reads();
    assert.equal(r.length, 3);
    assert.equal(r[1].detail, 'GET /messages workspace=ws2');
    assert.ok(r[2].detail.startsWith('GET /search q=로그인'));
    assert.ok(r[2].detail.length <= 'GET /search q='.length + 60);
  });

  test('실패(404) · 세션 없음(401) · 운영 토큰은 안 적는다', async () => {
    const before = reads().length;
    assert.equal((await get('/reports/999999')).statusCode, 404);
    assert.equal((await get('/messages?workspace=ws3', {})).statusCode, 401);
    rotateOpsToken();
    assert.equal((await get('/messages?workspace=ws4', opsHeaders(), '127.0.0.1')).statusCode, 200);
    assert.equal(reads().length, before);
  });

  test('기록은 지울 수 없다(append-only)', () => {
    assert.throws(() => sqlite.prepare("DELETE FROM auth_events WHERE kind = 'read'").run(), /auth_event_delete_forbidden/);
  });
});
