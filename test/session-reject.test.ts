// 세션 거부 응답 — **상태 코드와 문구가 둘 다** 클라이언트의 복구 신호라 둘 다 고정한다.
//
// 2026-09-30 격리 실험: 데스크톱 앱 채팅의 다리 `npx mcp-remote`(0.14.3)는 **404 에만** 재초기화하고
// (400 이면 허브 재기동·부재 뒤 영구 실패 — 09-10·17·19 운영 오류 그대로), Claude Code 2.1.284 는
// **문구** `No valid session ID` 로 판정한다. 한쪽만 지키면 다른 쪽 클라이언트가 조용히 고립된다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { rejectPost, rejectGet, isDiscoverProbe, isGetProbe } from '../src/mcp/session-reject';

/** Claude Code 2.1.284 바이너리의 세션 만료 판정 정규식 그대로. */
const CLAUDE_CODE_EXPIRED =
  /Server not initialized|No valid session ID|Mcp-Session-Id header is required/;

describe('세션 거부 — 모르는 id 는 404, 없으면 400', () => {
  test('⭐ 모르는 세션 id → 404 / -32001 (mcp-remote 는 404 에만 재초기화한다)', () => {
    const r = rejectPost(true);
    assert.equal(r.status, 404);
    assert.equal(r.body.error.code, -32001);
  });

  test('세션 id 없음 → 400 / -32000 (규격 그대로)', () => {
    const r = rejectPost(false);
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, -32000);
  });

  test('⭐ 두 문구 모두 Claude Code 의 판정 정규식에 걸린다 — 문구로 판정하는 클라이언트도 산다', () => {
    for (const hadSid of [true, false]) {
      assert.match(rejectPost(hadSid).body.error.message, CLAUDE_CODE_EXPIRED);
    }
  });

  test('JSON-RPC 오류 본문 모양 — jsonrpc 2.0 · id null', () => {
    for (const hadSid of [true, false]) {
      const { body } = rejectPost(hadSid);
      assert.equal(body.jsonrpc, '2.0');
      assert.equal(body.id, null);
    }
  });

  test('GET(SSE 스트림)도 같은 판정', () => {
    assert.equal(rejectGet(true).status, 404);
    assert.equal(rejectGet(false).status, 400);
  });
});

// 11-02 소음 조정 — Claude Code 가 initialize 전에 세션 없이 먼저 묻는 server/discover 는 거절 줄을 정보로(경고로 안 셈).
// 응답(400)은 그대로 · 세션 id 를 실은 거절과 다른 메서드는 여전히 경고.
describe('server/discover 탐침 — 로그 수준만 가른다', () => {
  test('⭐ 세션 없음 + server/discover 만 탐침', () => {
    assert.equal(isDiscoverProbe(false, 'server/discover'), true);
    assert.equal(isDiscoverProbe(true, 'server/discover'), false, '옛 세션 id 를 실었으면 진짜 거절');
    assert.equal(isDiscoverProbe(false, 'tools/call'), false);
    assert.equal(isDiscoverProbe(false, undefined), false);
    assert.equal(isDiscoverProbe(false, 'server/discover/x'), false);
  });

  test('응답은 그대로 400 — 바꾸는 것은 로그뿐', () => {
    assert.equal(rejectPost(false).status, 400);
  });
});

// 11-04 소음 조정 — 세션 없는 GET 은 mcp-remote 가 initialize 전에 찔러 보는 전송 탐침(10-07 ~ 11-04 124 중 123 이 5초 안에
// 같은 IP 의 initialize) → 거절 줄을 정보로. 응답(400)은 그대로 · 모르는 세션 id 를 실은 GET 거절(404)은 여전히 경고.
describe('GET 탐침 — 로그 수준만 가른다', () => {
  test('⭐ 세션 없는 GET 만 탐침 · 세션 id 를 실었으면 진짜 거절', () => {
    assert.equal(isGetProbe(false), true);
    assert.equal(isGetProbe(true), false, '옛 세션 id 를 실은 GET 은 재기동 · 수거 뒤 다시 붙는 신호');
  });

  test('응답은 그대로 — 탐침 400 · 모르는 세션 404', () => {
    assert.equal(rejectGet(false).status, 400);
    assert.equal(rejectGet(true).status, 404);
  });
});

describe('배선 — index.ts 는 거부를 이 모듈로만 만든다', () => {
  // 판정이 맞아도 index.ts 에 옛 `res.status(400)` 거부가 되살아나면 조용히 옛 동작으로 돌아간다 —
  // 이 모듈의 단위 테스트로는 못 잡는다(tx-immediate-gate 선례의 정적 게이트).
  const src = readFileSync(join('src', 'index.ts'), 'utf8');

  test('POST·GET 거부가 rejectPost·rejectGet 를 거친다', () => {
    assert.match(src, /rejectPost\(!!sessionId\)/);
    assert.match(src, /rejectGet\(!!sessionId\)/);
  });

  test('⭐ POST · GET 거부는 탐침이면 정보 사건 · 아니면 경고 사건 — 둘 다 IP 로 묶는다(11-02 · GET 11-04)', () => {
    assert.match(src, /isDiscoverProbe\(!!sessionId, peekCall\(req\.body\)\.method\) \? EV\.mcp\.discoverProbe : EV\.mcp\.postRejected,/);
    assert.match(
      src,
      /log\(isGetProbe\(!!sessionId\) \? EV\.mcp\.getProbe : EV\.mcp\.getRejected, \{ ip: rejectedIp, known: !!sessionId \}, \{ group: rejectedIp \}\);/,
      'GET 거부도 탐침이면 정보 사건 · 아니면 경고 사건(11-04)',
    );
    const post = src.slice(src.indexOf('EV.mcp.discoverProbe : EV.mcp.postRejected'), src.indexOf('rejectPost(!!sessionId)'));
    assert.match(post, /\{ group: rejectedIp \},\n\s*\);/);
  });

  test('거부 문구 리터럴이 index.ts 에 다시 나타나지 않는다', () => {
    assert.doesNotMatch(src, /No valid session ID'/);
    assert.doesNotMatch(src, /Invalid or missing session ID'/);
  });
});
