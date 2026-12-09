// 툴 응답 글의 언어(다국어 2단계 C · 리포트 #2374 · src/i18n tr) — HUB_LANG=en 이면 응답에 한국어가 새지 않는다:
//   ① 모든 툴을 인자 꼴에서 만든 여러 판(빈 인자 · 필수만 · 전부 · 없는 대상 · 다른 워크스페이스 · 모르는 인자)과 몇 깊은 길로 부르고
//      응답 글에 한글이 없다(씨앗 내용은 ASCII · 툴 설명 · 로그는 따로) — 태그(tr)를 빠뜨린 글 · 영어 표에 없는 글이 여기서 드러난다
//   ② 같은 호출을 한국어(HUB_LANG 없음)로 — 한국어 글이 실제로 실린다(빈손 금지: 고친 길이 응답을 안 낸 게 아니다)
//   ③ 허브 알림 글(경고판 · 툴 응답 둘째 덩어리 — src/auth/notices.ts)은 허브 언어 — 만든 요청의 언어(REST 범위)가 달라도 · 알려진 다리 이름은 표의 그 언어 칸
//      (인증된 세션에만 실리는 덩어리라 ① 의 메모리 클라이언트로는 안 보인다 → 함수로 본다)
// ⛔ 아직 한국어로 남긴 것(3단계): ALLOW 의 툴은 ① 에서 빼고 까닭을 적는다.
// 돌연변이 = npm run mutate -- i18n-p2-msgs
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { registerAllTools } from '../src/tools/registry';
import { setHubLangForTest, type HubLang } from '../src/i18n/lang';
import { sqlite } from '../src/db';
import { withLang } from '../src/i18n';
import { clientText, deviceText, ipTail, noticeBlock, noticeText, NOTICE_HEAD } from '../src/auth/notices';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

/** ① 에서 빼는 툴 — 까닭(고칠 곳 · 언제) · 11-14 = 없음(search_hub 는 small-fix-2 가 dev 에 들어간 판 위에서 태그) */
export const ALLOW: Readonly<Record<string, string>> = {};

type Json = Record<string, any>;

function sampleFor(name: string, prop: Json, tool: string, seed: Json): unknown {
  const n = name.toLowerCase();
  if (prop.enum) return prop.enum[0];
  if (prop.anyOf) return sampleFor(name, prop.anyOf[0], tool, seed);
  const t = Array.isArray(prop.type) ? prop.type[0] : prop.type;
  if (t === 'string') {
    if (n === 'workspace' || n === 'workspace_id') return seed.ws;
    if (n.endsWith('agent_id') || n === 'agent') return seed.agent;
    if (n === 'key') return 'k/one';
    if (n === 'name') return tool.includes('machine') ? 'mac' : 'r-one';
    if (n.includes('fingerprint') || n.includes('sha256')) return 'a'.repeat(64);
    if (n === 'since' || n === 'until') return 'not-a-date';
    if (n === 'remote_url') return 'file:///nope';
    if (n === 'mode') return 'exclusive';
    return 'x';
  }
  if (t === 'integer' || t === 'number') return n.includes('version') || n.endsWith('id') ? 999 : 1;
  if (t === 'boolean') return false;
  if (t === 'array') {
    if (n === 'targets') return [seed.agent2];
    if (n === 'machines') return ['mac'];
    if (n === 'blocks') return [{ type: 'callout', kind: 'info', text: 'x' }];
    if (n === 'ops') return [{ op: 'remove', i: 99 }];
    if (n === 'key_files') return [{ path: 'README.md' }];
    return [];
  }
  if (t === 'object') return {};
  return undefined;
}

function argsFrom(schema: Json, tool: string, seed: Json, all: boolean): Json {
  const out: Json = {};
  const req = new Set<string>(schema?.required ?? []);
  for (const [k, p] of Object.entries<Json>(schema?.properties ?? {})) {
    if (!all && !req.has(k)) continue;
    const v = sampleFor(k, p, tool, seed);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** 그 언어로 툴을 다 부른 응답 — [툴, 판, 글] */
async function runAll(lang: HubLang, ws: string): Promise<[string, string, string][]> {
  const restore = setHubLangForTest(lang);
  try {
    const server = new McpServer({ name: 'mcp-agent-hub', version: '1.0.0' }, { capabilities: { logging: {} } });
    registerAllTools(server);
    const c = new Client({ name: 'i18n-responses', version: '1' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    await c.connect(ct);
    const out: [string, string, string][] = [];
    const call = async (name: string, args: Json, label: string) => {
      try {
        const r = (await c.callTool({ name, arguments: args })) as { content?: { text?: string }[] };
        out.push([name, label, (r.content ?? []).map((x) => x.text ?? '').join('\n')]);
      } catch (e) {
        out.push([name, label, `THROW ${(e as Error).message}`]);
      }
    };
    const seed = { ws, agent: `${ws}-p-a`, agent2: `${ws}-p-b` };
    await call('register_agent', { workspace: ws, project: 'p', laptop: 'a', name: 'A', role: 'dev' }, 'seed');
    await call('register_agent', { workspace: ws, project: 'p', laptop: 'b', name: 'B', role: 'dev' }, 'seed');
    await call('send_message', { from_agent_id: seed.agent, targets: [seed.agent2], content: 'hello', workspace: ws }, 'seed');
    await call('set_context', { workspace: ws, key: 'k/one', value: '{"a":1}', owner_id: seed.agent }, 'seed');
    await call('register_report', { workspace: ws, from_agent_id: seed.agent, name: 'r-one', title: 'R', blocks: [{ type: 'callout', kind: 'info', text: 'x' }] }, 'seed');
    const tools = (await c.listTools()).tools as { name: string; inputSchema: Json }[];
    for (const t of tools) {
      await call(t.name, argsFrom(t.inputSchema, t.name, seed, false), 'required');
      await call(t.name, argsFrom(t.inputSchema, t.name, seed, true), 'all');
      await call(t.name, argsFrom(t.inputSchema, t.name, { ws: 'nope-ws', agent: 'nope-agent', agent2: 'nope-b' }, false), 'missing');
      await call(t.name, { ...argsFrom(t.inputSchema, t.name, seed, false), bogus_arg: 1 }, 'unknown-arg');
    }
    await call('read_messages', { agent_id: seed.agent2 }, 'deep');
    await call('read_messages', { agent_id: seed.agent2 }, 'deep-empty');
    await call('list_report_templates', {}, 'deep');
    await call('get_context', { workspace: ws, key: 'k/one', keys_only: true }, 'deep');
    await call('patch_context', { workspace: ws, key: 'k/one', old_text: '"A":1', new_text: '"a":2', expected_count: 1, owner_id: seed.agent }, 'deep');
    await call('set_report_status', { workspace: ws, name: 'r-one', status: 'on_hold', from_agent_id: seed.agent }, 'deep');
    await call('get_session_summary', { agent_id: seed.agent }, 'deep');
    // search_hub 글의 갈래(11-14 small-fix-2 ⑤ 뒤 · 위 판들은 적중 + workspace 없음 글만 낸다) — 0건 · 0건 + 다른 워크스페이스 · 적중 + 다른 워크스페이스 · 질의 오류
    await call('search_hub', { query: 'qqqnothing' }, 'deep-zero');
    await call('search_hub', { query: 'x', workspace: 'nope-ws' }, 'deep-zero-elsewhere');
    await call('register_agent', { workspace: `${ws}-b`, project: 'p', laptop: 'a', name: 'A', role: 'dev' }, 'seed');
    await call('register_report', { workspace: `${ws}-b`, from_agent_id: `${ws}-b-p-a`, name: 'r-b', title: 'R', blocks: [{ type: 'callout', kind: 'info', text: 'x' }] }, 'seed');
    await call('search_hub', { query: 'x', workspace: ws }, 'deep-elsewhere');
    await call('search_hub', { query: '   ' }, 'deep-bad-query'); // 빈 질의 = SearchQueryError → search_query_invalid(질의 오류 글 + 쓰는 법)
    await c.close();
    return out;
  } finally {
    restore();
  }
}

test('① HUB_LANG=en — 모든 툴의 응답 글에 한글이 없다(ALLOW 빼고)', async () => {
  const res = await runAll('en', 'ien');
  assert.ok(res.length > 250, `호출 ${res.length}`);
  const leaks = new Map<string, number>();
  for (const [tool, label, text] of res) {
    if (Object.hasOwn(ALLOW, tool)) continue;
    for (const line of text.split('\n')) if (HANGUL.test(line)) leaks.set(`${tool} · ${label} · ${line.trim().slice(0, 140)}`, (leaks.get(`${tool} · ${label} · ${line.trim().slice(0, 140)}`) ?? 0) + 1);
  }
  assert.deepEqual([...leaks.keys()], [], '한국어가 샌 응답 — 그 글에 tr 태그 · 영어 표(npx tsx scripts/i18n-msgs.ts missing)');
});

test('② 같은 호출을 한국어로 — 한국어 글이 실제로 실린다(빈손 금지)', async () => {
  const res = await runAll('ko', 'iko');
  const withHangul = res.filter(([, , text]) => HANGUL.test(text)).length;
  assert.ok(withHangul > 150, `한국어가 실린 응답 ${withHangul} — 고친 길이 응답을 안 내면 ① 이 헛초록이 된다`);
});

test('③ 허브 알림 글 = 허브 언어 — 만든 요청의 언어(REST 범위)가 달라도 · 알려진 다리 이름 = 표의 그 언어 칸', () => {
  const samples = (): string[] => [
    noticeText.reuse(clientText('cid-0123456789ab', 'MCP CLI Proxy', '127.0.0.1')),
    noticeText.deviceOtherIp(deviceText('dvt_x', 'box', '::1'), '192.168.1.5', '192.168.1.9'),
    noticeText.scriptOtherIp('L', '192.168.1.5', '127.0.0.1'),
    noticeText.pickupOtherIp('L', '192.168.1.5', '192.168.1.9'),
    noticeText.pairOtherIp('box', '192.168.1.5', '192.168.1.9'),
    noticeText.agentTwoDevices('agent-a', 'now-dev', 'before-dev'),
    noticeText.endingSoon('L', 0, true),
    noticeText.endingSoon('L', 0),
    noticeText.loginEnded('L', 0),
    noticeText.deviceEndingSoon('L', 0),
    noticeText.deviceEnded('L', 0),
    noticeText.newDevice(),
    noticeText.notReturned('L', 0),
    noticeBlock([{ text: 'x' }]),
    clientText('cid-0123456789ab', 'MCP CLI Proxy', null),
    ipTail('::1'),
  ];
  const hangul = (xs: string[]) => xs.filter((s) => HANGUL.test(s));
  const restore = setHubLangForTest('en');
  try {
    const en = withLang('ko', samples); // 한국어 요청(대시보드 ko)이 만들어도
    assert.deepEqual(hangul(en), [], '허브 언어(en) 알림 글에 한국어 — 요청 언어를 따랐거나 tr · 영어 표가 빠졌다');
    assert.ok(en[0].includes('mcp-remote bridge (desktop app etc.)') && en[0].includes('hub PC'), en[0]);
    assert.ok(en[13].startsWith('[Hub notice] '), en[13]);
  } finally {
    restore();
  }
  const ko = withLang('en', samples); // 허브 언어 ko · 영어 요청(대시보드 en)이 만들어도
  assert.equal(hangul(ko).length, ko.length, '허브 언어(ko) 알림 글이 요청 언어(en)를 따랐다');
  assert.ok(ko[0].includes('mcp-remote 다리(데스크톱 앱 등)(이 PC · 자기신고 이름 MCP CLI Proxy)'), ko[0]);
  assert.equal(ko[13], `${NOTICE_HEAD}\n- x`);
});
