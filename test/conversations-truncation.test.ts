// GET /agents/:id/conversations — 잘린 것을 총계처럼 말하지 않는다.
//
// ── 무엇이 문제였나 (2026-09-18 실측) ─────────────────────────────────────
// Explorer 에이전트 상세가 `CONVERSATION · 200 messages` 라고 표시했는데, 그 에이전트의
// 실제 메시지는 **약 1,489건**이었다(보낸 575 + 받은 타깃 914). 서버가 `.slice(-n)` 한
// **뒤의** 수를 `count` 로 돌려줬고 UI 는 그걸 그대로 찍었다. 잘렸다는 표시가 없었다.
//
// 이 저장소는 같은 병을 다른 곳에서 전부 고쳤다 — get_context 의 `too_large`/`unmatched`,
// get_report 의 블록 색인, search_hub 의 `not_indexed`. 원칙은 하나다:
// **부재나 절단을 조용히 결과로 바꾸지 않는다.**
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

let app: FastifyInstance;
const WS = 'cw';
const A = 'cw-p-a';
const B = 'cw-p-b';

/** 서버 기본 상한. 이 값을 넘겨야 절단이 일어난다. */
const DEFAULT_LIMIT = 200;

interface ConvBody {
  count: number;
  total: number;
  limit: number;
  truncated: boolean;
  messages: unknown[];
}

const conv = async (qs = ''): Promise<ConvBody> => {
  const res = await app.inject({ method: 'GET', url: `/agents/${A}/conversations${qs}` });
  assert.equal(res.statusCode, 200, `조회가 실패하면 아무것도 못 잰다: ${res.body.slice(0, 120)}`);
  return res.json() as ConvBody;
};

before(async () => {
  const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage]);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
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

describe('대화 조회 — 잘렸으면 잘렸다고 말한다', () => {
  test('상한 아래면 truncated=false 이고 count === total', async () => {
    const { call } = makeToolHarness([registerSendMessage]);
    for (let i = 0; i < 3; i++) {
      await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: `m${i}` });
    }
    const body = await conv();
    assert.equal(body.truncated, false);
    assert.equal(body.count, body.total, '안 잘렸으면 둘이 같아야 한다');
    assert.equal(body.count, 3);
  });

  test('⛔ truncated 는 **항상** 실린다 — false 여도(옵션 부재와 구분 가능해야 한다)', async () => {
    const body = await conv();
    assert.ok('truncated' in body, 'truncated 키가 응답에 없다');
    assert.ok('total' in body, 'total 키가 응답에 없다');
    assert.ok('limit' in body, 'limit 키가 응답에 없다');
    assert.equal(typeof body.truncated, 'boolean');
  });

  test('⭐ 상한을 넘기면 truncated=true 이고 total 이 **자르기 전** 수를 말한다', async () => {
    const { call } = makeToolHarness([registerSendMessage]);
    const target = DEFAULT_LIMIT + 7;
    const before = (await conv()).total;
    for (let i = before; i < target; i++) {
      await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: `bulk${i}` });
    }
    const body = await conv();
    assert.equal(body.total, target, '전체 수가 자르기 전 값이어야 한다');
    assert.equal(body.count, DEFAULT_LIMIT, '돌려준 수는 상한이어야 한다');
    assert.equal(body.messages.length, DEFAULT_LIMIT);
    assert.equal(body.truncated, true);
    assert.notEqual(body.count, body.total, '⭐ 이 둘이 같으면 화면이 다시 거짓말을 한다');
  });

  test('limit 을 명시하면 그 값이 적용되고 응답이 그걸 밝힌다', async () => {
    const body = await conv('?limit=5');
    assert.equal(body.limit, 5);
    assert.equal(body.count, 5);
    assert.equal(body.truncated, true);
    assert.ok(body.total > 5);
  });

  test('하드 상한 500 을 넘겨 요청해도 500 으로 묶인다', async () => {
    const body = await conv('?limit=99999');
    assert.equal(body.limit, 500, '하드 상한을 넘기면 서버가 묶어야 한다');
  });
});
