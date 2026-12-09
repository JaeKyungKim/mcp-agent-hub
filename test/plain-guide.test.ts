// HTTP 로 온 쪽에 안내만(src/util/https-guide.ts · src/mcp/plain-guide.ts · docs/DESIGN-hub-auth.md 0-1) — 계약:
//   ① 안내 글 — 설정 명령(bash · PowerShell)은 http 로 받고 새 MCP 주소는 https · 지문은 "허브가 알린 값" ·
//      Host 헤더가 엄격한 모양이 아니면 명령에 넣지 않는다(셸 주입 방지)
//   ② MCP 로 붙으면 서버 안내문(instructions) 첫 줄이 안내 · 툴 목록은 진짜와 같은 이름 · **모든 툴 호출이 안내 오류**(데이터 0)
//   ③ /mcp 밖의 경로 · GET 스트림은 안내 JSON(426 · 405)
//   ④ 평문 로그는 IP · 클라이언트 종류마다 처음 한 번(B3)
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)
import './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { httpsGuide, safeHostOf } from '../src/util/https-guide';
import { createPlainMcpGuideApp, uaKind } from '../src/mcp/plain-guide';
import { TOOL_MANIFEST } from '../src/tools/manifest';

const FP = 'AA:BB:CC';
const srv = http.createServer(createPlainMcpGuideApp(() => ({ mcpPort: 4000, apiPort: 4001, fingerprint: FP })));
const ready = new Promise<number>((r) => srv.listen(0, '127.0.0.1', () => r((srv.address() as AddressInfo).port)));
after(() => srv.close());

async function rpc(port: number, body: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  });
  const t = await res.text();
  const data = t.trim().startsWith('{') ? t : t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop()!;
  return JSON.parse(data);
}

test('① 안내 글 — http 로 받는 설정 명령 · https 새 주소 · 지문 · 나쁜 Host 는 자리표시', () => {
  const g = httpsGuide('192.168.0.9:4000', { mcpPort: 4000, apiPort: 4001, fingerprint: FP });
  assert.equal(g.setup.bash, 'curl -fsS http://192.168.0.9:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh');
  assert.match(g.setup.powershell, /^curl\.exe -fsS http:\/\/192\.168\.0\.9:4001\/scripts\/setup-hub-tls\.ps1 /);
  assert.equal(g.https_mcp, 'https://192.168.0.9:4000/mcp');
  assert.equal(g.cert_url, 'http://192.168.0.9:4001/tls/ca.pem');
  assert.ok(g.text.includes(FP) && g.text.includes('허브 PC'), '지문은 사용자가 허브 PC 값과 대조');
  assert.ok(g.text.includes('사용자의 허락'), '스크립트 실행은 사용자 허락 뒤');
  // B3: 데스크톱 채팅 모델은 명령을 못 돌린다 — 같은 머신의 Claude Code 에서 돌리면 데스크톱 설정까지 고친다 · 데스크톱 앱도 다시 시작
  assert.match(g.text, /명령을 실행할 수 없는 곳\(데스크톱 채팅 등\).*Claude Code.*claude_desktop_config\.json/);
  assert.match(g.text, /데스크톱 앱도 트레이에서 완전히 종료/);
  for (const bad of ['x$(touch /tmp/p)', 'a;b', 'a b', '`id`', 'h|x']) {
    assert.equal(safeHostOf(bad), null, bad);
    const gb = httpsGuide(bad, { mcpPort: 4000, apiPort: 4001, fingerprint: FP });
    assert.ok(!gb.setup.bash.includes(bad.split(':')[0]) || bad === 'a b', bad);
    assert.ok(gb.setup.bash.includes('<허브 주소>'), bad);
  }
  assert.equal(safeHostOf('[fe80::1]:4000'), '[fe80::1]');
  assert.equal(safeHostOf('hub.lan'), 'hub.lan');
});

test('② MCP 로 붙으면 — 안내문 · 진짜와 같은 툴 이름 · 모든 툴 호출이 안내 오류', async () => {
  const port = await ready;
  const init = await rpc(port, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } },
  });
  assert.match(init.result.instructions, /^⚠️ MCP Agent Hub 가 HTTPS 로 옮겼습니다/);
  // fetch 는 Host 헤더를 못 바꾼다 — 요청한 주소(127.0.0.1)의 호스트로 새 주소를 만든다
  assert.ok(init.result.instructions.includes('https://127.0.0.1:4000/mcp'), init.result.instructions);
  const list = await rpc(port, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const names = list.result.tools.map((t: { name: string }) => t.name).sort();
  assert.deepEqual(names, TOOL_MANIFEST.map((t) => t.name).sort(), '툴 이름은 진짜와 같다');
  for (const name of ['send_message', 'read_messages', 'get_report']) {
    const r = await rpc(port, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: { agent_id: 'x', id: 1 } } });
    assert.equal(r.result.isError, true, name);
    const body = JSON.parse(r.result.content[0].text);
    assert.equal(body.error, 'https_required');
    assert.match(body.guide, /설정 스크립트/);
    assert.equal(body.fingerprint_sha256, FP);
  }
});

test('④ 평문 로그 — IP · 클라이언트 종류마다 처음 한 번(같은 기계의 데스크톱 채팅도 남는다 · B3) · initialize 면 클라이언트 이름', async () => {
  assert.equal(uaKind('claude-code/2.1.299 (claude-desktop, agent-sdk/0.3.299)'), 'claude-code');
  assert.equal(uaKind('undici'), 'undici');
  assert.equal(uaKind('curl/8.18.0'), 'curl');
  assert.equal(uaKind(''), '(없음)');
  const port = await ready;
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
  try {
    const init = (ua: string, name: string) =>
      fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': ua },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name, version: '1' } } }),
      }).then((r) => r.text());
    await init('kind-a/1.0 (x)', 'claude-code');
    await init('kind-a/1.1', 'claude-code');
    await init('kind-b', 'claude-ai (via mcp-remote 0.15.1)');
  } finally {
    console.log = orig;
  }
  const tls = lines.filter((l) => l.startsWith('[TLS] 옛 http 주소로 온 MCP'));
  assert.equal(tls.length, 2, tls.join('\n'));
  assert.match(tls[0], /ip=127\.0\.0\.1, client=claude-code, ua=kind-a\/1\.0 \(x\)/);
  assert.match(tls[1], /ip=127\.0\.0\.1, client=claude-ai \(via mcp-remote 0\.15\.1\), ua=kind-b/, '같은 IP 라도 다른 종류면 남는다');
});

test('③ /mcp 밖 · GET 스트림 — 안내 JSON(426 · 405)', async () => {
  const port = await ready;
  for (const [path, method, code] of [
    ['/health', 'GET', 426],
    ['/', 'GET', 426],
    ['/agents', 'GET', 426],
    ['/mcp', 'GET', 405],
    ['/mcp', 'DELETE', 405],
  ] as const) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method });
    assert.equal(res.status, code, `${method} ${path}`);
    const j = (await res.json()) as { error: string; setup: { bash: string } };
    assert.equal(j.error, 'https_required');
    assert.ok(j.setup.bash.includes('setup-hub-tls.sh'));
  }
});
