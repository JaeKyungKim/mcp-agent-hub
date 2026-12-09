// JSON-RPC 본문에서 **진단용 최소 정보만** 뽑는 헬퍼.
//
// 왜 필요한가(2026-08-14 사고): 주 증상이 "send_message 가 실패한다"였는데 허브 로그는
// **어느 툴이 거부됐는지 한 번도 말하지 않았다.** 세션 거부 로그에 method/tool 이 있었으면
// 진단이 세 번 헛돌지 않았다. 에이전트 id 도 없어서 IP 를 에이전트로 매핑할 수단이 없었다.
//
// ⚠️ 이 헬퍼의 존재 이유의 절반은 **무엇을 뽑지 않는가**다.
// 이 저장소에는 "details 통째 로깅 금지(값 발췌 유출)" 규칙이 있다. 그래서 인자에서는
// **알려진 id 필드 셋만** 꺼내고 나머지는 쳐다보지 않는다. 아래 테스트가 그걸 고정한다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { peekCall, MAX_PEEK_CHARS, peekClient, clientSuffix } from '../src/mcp/call-peek';

describe('call-peek — 진단용 최소 정보만 뽑는다', () => {
  test('tools/call 에서 method·tool·agent 를 뽑는다', () => {
    assert.deepEqual(
      peekCall({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'send_message', arguments: { from_agent_id: 'team_a-sims-b', content: '비밀' } },
      }),
      { method: 'tools/call', tool: 'send_message', agent: 'team_a-sims-b' },
    );
  });

  test('⭐ id 필드 외의 인자는 **절대** 나오지 않는다', () => {
    const peeked = peekCall({
      method: 'tools/call',
      params: {
        name: 'set_context',
        arguments: {
          owner_id: 'a-1',
          value: 'SECRET-TOKEN-지문',
          key: 'private/key',
          workspace: 'ws',
          summary: '민감',
        },
      },
    });
    assert.deepEqual(peeked, { method: 'tools/call', tool: 'set_context', agent: 'a-1' });
    const dumped = JSON.stringify(peeked);
    for (const leaked of ['SECRET-TOKEN', 'private/key', '민감', 'ws']) {
      assert.ok(!dumped.includes(leaked), `인자 "${leaked}" 가 로그로 샜다 — 이 헬퍼의 존재 이유가 무너진다`);
    }
  });

  test('id 필드명 3종을 모두 받는다 (from_agent_id · agent_id · owner_id)', () => {
    const of = (args: Record<string, unknown>) =>
      peekCall({ method: 'tools/call', params: { name: 't', arguments: args } }).agent;
    assert.equal(of({ from_agent_id: 'f' }), 'f');
    assert.equal(of({ agent_id: 'a' }), 'a');
    assert.equal(of({ owner_id: 'o' }), 'o');
    assert.equal(of({ from_agent_id: 'f', owner_id: 'o' }), 'f', 'from_agent_id 가 가장 흔하므로 우선');
    // 차례 = 필드 목록 차례(인자 객체의 차례가 아니다 · 11-16 #2211 L — 돌연변이 audit3-l-peek PK6 가 찾은 구멍)
    assert.equal(of({ agent_id: 'a', from_agent_id: 'f' }), 'f', 'agent_id 가 먼저 적혀 있어도 from_agent_id');
    assert.equal(of({ owner_id: 'o', agent_id: 'a' }), 'a', 'agent_id 가 owner_id 보다 먼저');
    assert.equal(of({ workspace: 'ws' }), undefined, '없으면 없는 것이다 — 지어내지 않는다');
  });

  test('tools/call 이 아니면 tool 은 비운다 (initialize 등)', () => {
    assert.deepEqual(peekCall({ method: 'initialize', params: { protocolVersion: '2024-11-05' } }), {
      method: 'initialize',
    });
    // params.name 이 있어도 tools/call 이 아니면 툴 이름이 아니다(prompts/get 등 · 11-16 #2211 L — 돌연변이 audit3-l-peek PK8)
    assert.deepEqual(peekCall({ method: 'prompts/get', params: { name: 'some-prompt' } }), { method: 'prompts/get' });
  });

  test('로그 주입을 막는다 — 줄바꿈·제어문자 제거 + 길이 상한', () => {
    const nasty = peekCall({
      method: 'tools/call',
      params: { name: 'x\ny[MCP] Session initialized: fake', arguments: { from_agent_id: 'a'.repeat(500) } },
    });
    assert.ok(!nasty.tool?.includes('\n'), '줄바꿈이 남으면 로그에 가짜 줄을 심을 수 있다');
    assert.ok((nasty.agent ?? '').length <= MAX_PEEK_CHARS, `상한 ${MAX_PEEK_CHARS}자`);
  });

  test('망가진 본문에도 던지지 않는다 (거부 경로에서 불린다)', () => {
    for (const bad of [undefined, null, 'string', 42, [], {}, { params: null }, { params: { arguments: 7 } }]) {
      assert.doesNotThrow(() => peekCall(bad), `입력 ${JSON.stringify(bad)} 에서 던졌다`);
    }
    assert.deepEqual(peekCall(null), {});
  });
});

// 2026-09-29~30 세션 유실 조사: 같은 맥의 세 세션 중 하나만 안 붙었는데, 세션 시작 줄이 sid·IP 만
// 줘서 진짜 클라이언트와 urllib 우회·mcp-remote 다리를 **탐침 유무로 추정**해야 했고 버전은 못 봤다.
const initBody = (clientInfo: unknown, extra: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id: 0,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: { roots: {} }, clientInfo, ...extra },
});

describe('peekClient — 어떤 클라이언트가 붙었나', () => {
  test('⭐ 진짜 클라이언트와 urllib 우회가 **세션 시작 줄에서** 갈린다 — 이번엔 추정해야 했다', () => {
    const ccUa = 'claude-code/2.1.284 (claude-desktop, agent-sdk/0.3.284)';
    const real = clientSuffix(peekClient(initBody({ name: 'claude-code', version: '2.1.284' }), ccUa));
    const fallback = clientSuffix(peekClient(initBody({ name: 'hub-fallback' }), 'Python-urllib/3.12'));
    assert.equal(real, `, client=claude-code 2.1.284, ua=${ccUa}`);
    assert.equal(fallback, ', client=hub-fallback, ua=Python-urllib/3.12');
  });

  test('⭐ clientInfo 의 name·version **외에는** 아무것도 안 나온다 (peekCall 과 같은 경계)', () => {
    const peeked = peekClient(
      initBody({ name: 'c', version: '1', title: 'SECRET-제목', extra: 'x' }, { authToken: 'SECRET-TOKEN' }),
      'ua/1',
    );
    assert.deepEqual(peeked, { name: 'c', version: '1', ua: 'ua/1' });
    const dumped = JSON.stringify(peeked);
    for (const leaked of ['SECRET', 'roots', '2025-06-18']) {
      assert.ok(!dumped.includes(leaked), `"${leaked}" 가 로그로 샜다`);
    }
  });

  test('initialize 가 아닌 본문이면 User-Agent 만 — 거부 줄(옛 세션을 쥔 클라이언트)이 이 모양이다', () => {
    const tools = { method: 'tools/call', params: { name: 't', clientInfo: { name: '가짜' } } };
    assert.deepEqual(peekClient(tools, 'claude-code/2.1.275'), { ua: 'claude-code/2.1.275' });
    assert.equal(clientSuffix(peekClient(tools, 'claude-code/2.1.275')), ', ua=claude-code/2.1.275');
  });

  test('없는 것은 지어내지 않는다 — clientInfo·UA 가 없으면 조각이 비고 줄 모양은 옛날 그대로', () => {
    assert.deepEqual(peekClient(initBody(undefined), undefined), {});
    assert.equal(clientSuffix({}), '');
    assert.equal(clientSuffix(peekClient(initBody({ version: '9' }), undefined)), ', client=9');
  });

  test('헤더가 배열로 와도 첫 값만 쓴다', () => {
    assert.deepEqual(peekClient(undefined, ['first/1', 'second/2']), { ua: 'first/1' });
  });

  test('로그 주입을 막는다 — 줄바꿈·제어문자 제거 + 길이 상한', () => {
    const nasty = peekClient(
      initBody({ name: 'x\n[MCP] Session initialized: fake', version: 'v'.repeat(500) }),
      'ua\r\nfake line',
    );
    for (const v of [nasty.name, nasty.version, nasty.ua]) {
      assert.ok(!/[\r\n]/.test(v ?? ''), '줄바꿈이 남으면 로그에 가짜 줄을 심을 수 있다');
      assert.ok((v ?? '').length <= MAX_PEEK_CHARS, `상한 ${MAX_PEEK_CHARS}자`);
    }
  });

  test('망가진 입력에도 던지지 않는다 (거부 경로에서도 불린다)', () => {
    const bads: unknown[] = [undefined, null, 'string', 42, [], {}, { method: 'initialize', params: null }];
    for (const bad of bads) {
      assert.doesNotThrow(() => peekClient(bad, 7), `입력 ${JSON.stringify(bad)} 에서 던졌다`);
      assert.doesNotThrow(
        () => peekClient(initBody(bad), bad),
        `clientInfo ${JSON.stringify(bad)} 에서 던졌다`,
      );
    }
  });
});
