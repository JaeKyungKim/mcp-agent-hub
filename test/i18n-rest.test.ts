// REST 표시 글의 언어(다국어 2단계 D · 리포트 #2374 · docs/claude/i18n.md "2단계" · src/api/req-lang.ts):
//   ① 요청의 Accept-Language 로 고른다 — 오류 message · 리포트 상태 표 · Tools 탭 설명이 영어/한국어 · 머리 없음 = 허브 언어(HUB_LANG)
//   ② ⭐ 한국어(머리 없음 · HUB_LANG 없음)는 예전과 같은 글 · 변경 토큰 태그도 예전 그대로(배포 뒤 첫 요청도 304)
//   ③ 언어가 다르면 태그가 다르다(옛 언어의 태그로 304 를 받지 않는다) · GET 에 Vary: Accept-Language
//   ④ ⭐ 에이전트에게 저장해 두는 글(허브 알림)은 요청한 사람의 언어가 아니라 허브 언어 — 대시보드(영어)의 강제 해제가 만든 알림도 ·
//      ④b 그 강제 해제가 부른 쓸기의 넘겨줌(M1 · notify — 줄에서 기다린 MCP 잠금)도
//   ⑤ 대시보드는 고른 화면 언어를 Accept-Language 로 보낸다(hub-ui authClient — 소스 게이트)
// 돌연변이 = npm run mutate -- i18n-p2-rest
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { hostPolicy } from '../src/util/host-check';
import { sqlite } from '../src/db';
import { setHubLangForTest } from '../src/i18n/lang';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { claimMachine, joinMachine } from '../src/machines/store';
import { TOOL_TEXT_EN } from '../src/i18n/tools';
import { makeToolHarness } from './helpers';

const HANGUL = /[가-힯]/;
const EN = { 'accept-language': 'en-US,en;q=0.9' };
const KO = { 'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8' };
const { call } = makeToolHarness([registerRegisterAgent]);
const FP = createHash('sha256').update(FINGERPRINT_PREFIX + 'MAC-UUID-I18N', 'utf8').digest('hex');
const LAN = '192.168.1.7';

let app: FastifyInstance;
before(async () => {
  await call('register_agent', { workspace: 'ir', project: 'p', laptop: 'a' });
  assert.ok(joinMachine({ agentId: 'ir-p-a', fingerprint: FP, name: 'mac' }).ok);
  app = await buildApiApp({ hostPolicy: hostPolicy({ tls: false, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'hub.lan' } }) });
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

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, remoteAddress: LAN, headers: { host: 'hub.lan:4001', ...headers } });

test('① 오류 message · 상태 표 · Tools 탭 설명이 요청 언어 · 머리 없음 = 허브 언어', async () => {
  const ko = (await get('/files?workspace=nope-ws')).json() as { message: string };
  assert.match(ko.message, /워크스페이스 nope-ws가 없습니다/);
  const en = (await get('/files?workspace=nope-ws', EN)).json() as { message: string };
  assert.ok(!HANGUL.test(en.message), en.message);
  assert.match(en.message, /nope-ws/);
  const states = (await get('/reports/status-states', EN)).json() as { states: { state: string; label: string; meaning: string }[] };
  const draft = states.states.find((s) => s.state === 'draft')!;
  assert.ok(!HANGUL.test(draft.label + draft.meaning), JSON.stringify(draft));
  const statesKo = (await get('/reports/status-states', KO)).json() as { states: { state: string; label: string }[] };
  assert.equal(statesKo.states.find((s) => s.state === 'draft')!.label, '초안');
  const tools = (await get('/tools', EN)).json() as { tools: { name: string; description: string }[] };
  assert.equal(tools.tools.find((t) => t.name === 'send_message')!.description, TOOL_TEXT_EN.send_message.description);
  const toolsKo = (await get('/tools')).json() as { tools: { name: string; description: string }[] };
  assert.match(toolsKo.tools.find((t) => t.name === 'send_message')!.description, /타겟 지정 메시지를 발송합니다/);
  // 머리 없음 = 허브 언어
  const restore = setHubLangForTest('en');
  try {
    const hub = (await get('/files?workspace=nope-ws')).json() as { message: string };
    assert.ok(!HANGUL.test(hub.message), `HUB_LANG=en · 머리 없음 → 영어: ${hub.message}`);
    const forced = (await get('/files?workspace=nope-ws', KO)).json() as { message: string };
    assert.match(forced.message, /워크스페이스 nope-ws가 없습니다/, '머리가 있으면 머리(브라우저 · 대시보드)');
  } finally {
    restore();
  }
});

test('② · ③ 변경 토큰 — 한국어는 예전 태그 그대로(304) · 영어는 다른 태그(옛 태그로 304 안 됨) · Vary', async () => {
  const url = '/workspaces/ir/agents';
  const first = await get('/agents?workspace=ir');
  assert.equal(first.statusCode, 200);
  const tagKo = String(first.headers.etag);
  assert.equal(first.headers.vary, 'Accept-Language');
  const again = await get('/agents?workspace=ir', { 'if-none-match': tagKo });
  assert.equal(again.statusCode, 304, '한국어 = 같은 태그로 304');
  const enRes = await get('/agents?workspace=ir', { ...EN, 'if-none-match': tagKo });
  assert.equal(enRes.statusCode, 200, '영어 요청은 한국어 태그로 304 를 받지 않는다');
  assert.notEqual(String(enRes.headers.etag), tagKo);
  const enAgain = await get('/agents?workspace=ir', { ...EN, 'if-none-match': String(enRes.headers.etag) });
  assert.equal(enAgain.statusCode, 304, '영어끼리는 304');
  void url;
  // 한국어 태그 = 언어를 섞기 전과 같은 꼴(언어 칸이 없다) — 소스로
  const src = readFileSync(join(__dirname, '..', 'src', 'api', 'change-token.ts'), 'utf8');
  assert.match(src, /formatChangeToken\(lang === 'ko' \? identity : `\$\{identity\}\|lang=\$\{lang\}`, gens, BUILD\.startedAt\)/);
});

test('④ ⭐ 허브 알림은 허브 언어 — 영어 대시보드의 강제 해제가 만든 알림도 한국어(HUB_LANG 없음)', async () => {
  const claim = await app.inject({
    method: 'POST',
    url: '/machines/mac/claims',
    remoteAddress: LAN,
    headers: { host: 'hub.lan:4001', ...EN },
    payload: { agentId: 'ir-p-a', mode: 'exclusive' },
  });
  assert.equal(claim.statusCode, 200, claim.body);
  const f = await app.inject({
    method: 'POST',
    url: `/machines/mac/claims/${claim.json().claimId}/force-release`,
    remoteAddress: LAN,
    headers: { host: 'hub.lan:4001', ...EN },
    payload: { reason: 'test' },
  });
  assert.equal(f.statusCode, 200, f.body);
  const row = sqlite
    .prepare("SELECT content FROM messages WHERE from_system = 'hub:machines' ORDER BY id DESC LIMIT 1")
    .get() as { content: string } | undefined;
  assert.ok(row, '알림이 없다');
  assert.match(row.content, /^\[허브 알림 · 머신 잠금\] mac 잠금을 사용자가 강제로 풀었습니다/);
  assert.match(row.content, /\n할 일: /);
});

test('④b ⭐ 줄에서 기다린 MCP 잠금의 넘겨줌(M1 — 쓸기의 notify)도 허브 언어 — 영어 대시보드의 강제 해제가 부른 쓸기 안에서 만들어도', async () => {
  await call('register_agent', { workspace: 'ir', project: 'p', laptop: 'b' });
  assert.ok(joinMachine({ agentId: 'ir-p-b', fingerprint: FP, name: 'mac' }).ok);
  const held = await app.inject({
    method: 'POST',
    url: '/machines/mac/claims',
    remoteAddress: LAN,
    headers: { host: 'hub.lan:4001', ...EN },
    payload: { agentId: 'ir-p-a', mode: 'exclusive' },
  });
  assert.equal(held.statusCode, 200, held.body);
  // MCP 길(주소 없음 = via mcp) — 넘겨줌 알림은 MCP 잠금에만 · 줄에서 "기다린" 것만(요청 < 잡힘)
  const queued = claimMachine({ agentId: 'ir-p-b', machines: ['mac'], mode: 'exclusive' });
  assert.ok(queued.ok && queued.status === 'queued', JSON.stringify(queued));
  await new Promise((r) => setTimeout(r, 5));
  const f = await app.inject({
    method: 'POST',
    url: `/machines/mac/claims/${held.json().claimId}/force-release`,
    remoteAddress: LAN,
    headers: { host: 'hub.lan:4001', ...EN },
    payload: { reason: 'test' },
  });
  assert.equal(f.statusCode, 200, f.body);
  const row = sqlite
    .prepare(
      "SELECT m.content FROM messages m JOIN message_targets t ON t.message_id = m.id WHERE m.from_system = 'hub:machines' AND t.to_agent_id = 'ir-p-b' ORDER BY m.id DESC LIMIT 1",
    )
    .get() as { content: string } | undefined;
  assert.ok(row, '넘겨줌 알림이 없다(줄의 MCP 잠금이 안 잡혔다)');
  assert.match(row.content, /^\[허브 알림 · 머신 잠금\] mac 잠금이 잡혔습니다/);
  assert.match(row.content, /\n할 일: 실행을 시작하세요/);
});

test('⑤ 대시보드는 고른 화면 언어를 Accept-Language 로 보낸다(axios 요청 처리 한 곳)', () => {
  const src = readFileSync(join(__dirname, '..', 'hub-ui', 'src', 'auth', 'authClient.ts'), 'utf8');
  assert.match(src, /cfg\.headers\.set\('Accept-Language', lang\(\)\)/);
  assert.match(src, /import \{ lang \} from '\.\.\/i18n\/state'/);
});
