// 조건부 GET(ETag/304) — 2026-09-18 측정이 드러낸 중복 전송을 막는다.
//
// 측정: 대시보드가 5초마다 같은 것을 묻는데 실제 이벤트는 시간당 약 2건이다.
// 720번 중 약 718번이 **직전과 완전히 같은 바이트**다:
//   GET /conversations 764,599B (content 88.3%) · GET /messages 250,916B (content 95.5%)
// content 를 빼면 부피는 사라지지만 **기능이 망가진다**. 조건부 GET 은 응답 내용을
// 하나도 안 바꾸고 안 바뀐 경우만 304(본문 0바이트)로 만든다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { computeEtag, isNotModified } from '../src/api/etag';
import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

describe('ETag 계산 — 바이트가 같을 때만 같다', () => {
  test('같은 본문 → 같은 태그', () => {
    assert.equal(computeEtag('{"a":1}'), computeEtag('{"a":1}'));
  });

  test('⭐ 한 글자만 달라도 다른 태그 — 아니면 낡은 판을 304 로 돌려준다', () => {
    assert.notEqual(computeEtag('{"a":1}'), computeEtag('{"a":2}'));
  });

  test('한글이 섞여도 안정적이다(바이트 기준)', () => {
    assert.equal(computeEtag('{"m":"안녕"}'), computeEtag('{"m":"안녕"}'));
    assert.notEqual(computeEtag('{"m":"안녕"}'), computeEtag('{"m":"안녕하"}'));
  });

  test('따옴표로 감싼 강한 태그 형식', () => {
    assert.match(computeEtag('x'), /^"[A-Za-z0-9_-]+"$/);
  });
});

describe('If-None-Match 해석 — 목록으로 다룬다', () => {
  const tag = computeEtag('payload');

  test('헤더가 없으면 항상 새로 보낸다', () => {
    assert.equal(isNotModified(undefined, tag), false);
  });

  test('같으면 304', () => {
    assert.equal(isNotModified(tag, tag), true);
  });

  test('다르면 새로 보낸다', () => {
    assert.equal(isNotModified(computeEtag('other'), tag), false);
  });

  test('⭐ 여러 태그를 보내도 하나만 맞으면 304 — 문자열 비교 하나로 끝내면 조용히 안 먹는다', () => {
    assert.equal(isNotModified(`${computeEtag('other')}, ${tag}`, tag), true);
  });

  test('`*` 는 무엇이든 맞는 것으로 본다(RFC 9110)', () => {
    assert.equal(isNotModified('*', tag), true);
  });

  test('약한 검증자 W/ 로 되돌아와도 같은 판으로 본다', () => {
    assert.equal(isNotModified(`W/${tag}`, tag), true);
  });
});

describe('⭐ 배선 — 실제 라우트에서 304 가 나오는가', () => {
  let app: FastifyInstance;

  before(async () => {
    const { call } = makeToolHarness([registerRegisterAgent]);
    await call('register_agent', { workspace: 'ew', project: 'p', laptop: 'a' });
    app = await buildApiApp();
    await app.ready();
  });
  after(async () => {
    try {
      await app?.close();
      sqlite.close();
      rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('GET 200 응답에 etag 와 cache-control 이 붙는다', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces' });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers.etag as string, /^"/, 'etag 헤더가 없다');
    assert.equal(res.headers['cache-control'], 'no-cache', '재검증을 지시하지 않으면 조건부 요청이 안 온다');
  });

  test('⭐ 같은 태그를 되돌려 보내면 304 · 본문 0바이트', async () => {
    const first = await app.inject({ method: 'GET', url: '/workspaces' });
    const etag = first.headers.etag as string;
    const second = await app.inject({
      method: 'GET',
      url: '/workspaces',
      headers: { 'if-none-match': etag },
    });
    assert.equal(second.statusCode, 304);
    assert.equal(second.body, '', '304 는 본문을 가지지 않는다');
    assert.ok(first.body.length > 0, '첫 응답은 본문이 있어야 한다(비교 대상이 없으면 공허한 초록)');
  });

  test('태그가 다르면 200 과 본문을 그대로 준다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/workspaces',
      headers: { 'if-none-match': '"stale-tag"' },
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.length > 0);
  });

  test('⛔ 내용이 바뀌면 같은 태그로도 200 — 낡은 판을 304 로 돌려주면 안 된다', async () => {
    const before = await app.inject({ method: 'GET', url: '/workspaces' });
    const etag = before.headers.etag as string;

    const { call } = makeToolHarness([registerRegisterAgent]);
    await call('register_agent', { workspace: 'ew2', project: 'p', laptop: 'a' }); // 새 워크스페이스

    const after = await app.inject({
      method: 'GET',
      url: '/workspaces',
      headers: { 'if-none-match': etag },
    });
    assert.equal(after.statusCode, 200, '내용이 바뀌었는데 304 면 화면이 영원히 낡는다');
    assert.notEqual(after.headers.etag, etag);
  });
});
