// 응답 예산(2026-10-15 · 보안·운영 비교 #1117 ②③) — 클라이언트가 그대로 싣지 못할 크기를 보내지 않는다.
//   ① 가드(src/tools/response-budget.ts): 넘는 응답 → response_too_large · 모든 툴(registerAllTools) · src/index.ts 가 그 길로만
//   ② read_messages(src/messaging/read-budget.ts): 한도 안이면 예전 그대로 · 넘으면 앞에서부터 + 이어 받기 ·
//      미읽은 **실은 것만 읽음 처리** · 한 건만으로 넘으면 본문 앞부분 + get_message offset
//   ③ list_reports · list_report_versions · list_agents: 긴 글은 앞 160자 · 그래도 넘으면 자르고 이어 받기/좁히기
// 큰 응답은 실제로 만든다(본문 2,000자 × 수십 건) — 한도는 운영과 같은 값(REPORT_SAFE_CHARS 기본 40,000).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { sqlite } from '../src/db';
import { TOOL_REGISTRARS, registerAllTools } from '../src/tools/registry';
import {
  RESPONSE_SAFE_CHARS,
  guardHandler,
  headText,
  largestFitting,
  oversizeError,
  renderedSize,
  shapeRows,
  withResponseBudget,
} from '../src/tools/response-budget';
import { fitMessages } from '../src/messaging/read-budget';
import { TOOL_EFFECTS, isWriteTool } from '../src/tools/tool-effects';

type Handler = (...a: unknown[]) => Promise<{ content: { type: string; text: string }[] }>;
const LIMIT = RESPONSE_SAFE_CHARS;

/** 툴 설정까지 잡는 가짜 서버 — raw = 가드 없이(툴 자체의 모양) · guarded = registerAllTools(라이브와 같은 길) */
function harness(guarded: boolean) {
  const handlers: Record<string, Handler> = {};
  const configs: Record<string, { inputSchema?: unknown }> = {};
  const server = {
    registerTool(name: string, cfg: { inputSchema?: unknown }, h: Handler) {
      handlers[name] = h;
      configs[name] = cfg;
    },
  } as unknown as McpServer;
  if (guarded) registerAllTools(server);
  else for (const r of TOOL_REGISTRARS) r(server);
  const text = async (name: string, args: Record<string, unknown> = {}) =>
    (await handlers[name](args, {})).content[0].text;
  const call = async (name: string, args: Record<string, unknown> = {}) => JSON.parse(await text(name, args));
  return { handlers, configs, call, text };
}
const raw = harness(false);
const live = harness(true);
const { call } = raw;

const WS = 'rb';
const A = 'rb-p-a'; // 받는 쪽
const B = 'rb-p-b'; // 보내는 쪽
const body = (i: number, n = 2000) => `#${i} ` + '가'.repeat(n);
const pendingOf = (agent: string) =>
  (sqlite.prepare("SELECT COUNT(*) c FROM message_targets WHERE to_agent_id = ? AND status = 'pending'").get(agent) as { c: number }).c;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('순수 함수', () => {
  test('largestFitting — 단조 조건에서 가장 큰 k · 하나도 안 맞으면 0', () => {
    assert.equal(largestFitting(10, (k) => k <= 7), 7);
    assert.equal(largestFitting(10, () => true), 10);
    assert.equal(largestFitting(10, () => false), 0);
    assert.equal(largestFitting(0, () => true), 0);
    assert.equal(largestFitting(1, () => true), 1);
  });

  test('headText — 코드포인트 단위(이모지를 반으로 자르지 않는다) · 잘렸을 때만 …', () => {
    assert.equal(headText('😀'.repeat(5), 3), '😀😀😀…');
    assert.equal(headText('짧다', 160), '짧다');
    assert.equal(headText(null), null);
  });

  test('shapeRows — 한도 안이면 예전 응답 객체 그대로 · 넘으면 앞 k 줄(최소 1)', () => {
    const legacy = { rows: [1, 2, 3] };
    const small = shapeRows({ legacy, n: 3, build: () => ({}) , limit: 1000 });
    assert.equal(small.mode, 'full');
    assert.equal(small.payload, legacy);
    const big = shapeRows({
      legacy: { rows: 'x'.repeat(2000) },
      n: 50,
      build: (k) => ({ rows: 'y'.repeat(k * 40) }),
      limit: 1000,
    });
    assert.equal(big.mode, 'rows');
    assert.ok(renderedSize(big.payload) <= 1000);
    assert.ok(renderedSize({ rows: 'y'.repeat((big.k + 1) * 40) }) > 1000, '한 줄 더 실을 수 있었으면 안 된다');
    const none = shapeRows({ legacy: { r: 'x'.repeat(2000) }, n: 3, build: () => ({ r: 'z'.repeat(5000) }), limit: 1000 });
    assert.equal(none.k, 1, '최소 1줄 — 0줄이면 이어 받기가 제자리를 돈다');
  });

  test('fitMessages — 한 건만으로 넘으면 본문 앞부분 + content_size·next_offset (서로게이트 쌍 보존)', () => {
    const items = [{ msg_id: 1, content: '😀'.repeat(3000) }, { msg_id: 2, content: 'b' }];
    const build = (list: readonly unknown[], shaped: boolean) => ({ shaped, list });
    const fit = fitMessages(items, build, 2000);
    assert.equal(fit.shaped, true);
    assert.equal(fit.list.length, 1);
    const m = fit.list[0] as { content: string; content_truncated: boolean; content_size: number; next_offset: number };
    assert.equal(m.content_truncated, true);
    assert.equal(m.content_size, 6000);
    assert.equal(m.next_offset, m.content.length);
    assert.equal(m.next_offset % 2, 0, '이모지(2 코드 단위)를 반으로 자르지 않는다');
    assert.ok(renderedSize(build(fit.list, true)) <= 2000);
    assert.ok(m.content.length > 1000, '들어갈 수 있는 만큼은 싣는다');
  });
});

describe('① 가드 — 넘는 응답은 보내지 않고 response_too_large', () => {
  test('넘으면 오류 envelope(툴·크기·한도·좁히는 법) · 오류 자체는 작다 · 로그에 인자 값 없음', async () => {
    const big = 'x'.repeat(5000);
    const h = guardHandler('list_agents', async () => ({ content: [{ type: 'text', text: big }] }), true, 1000) as Handler;
    const logs: string[] = [];
    const orig = console.log;
    console.log = (m: string) => logs.push(m);
    let out;
    try {
      out = JSON.parse((await h({ agent_id: 'who-p-a', secret: 'SHOULD_NOT_LOG' }, {})).content[0].text);
    } finally {
      console.log = orig;
    }
    assert.equal(out.error, 'response_too_large');
    assert.equal(out.tool, 'list_agents');
    assert.equal(out.rendered_size, 5000);
    assert.equal(out.limit, 1000);
    assert.match(out.hint, /workspace·project/);
    assert.equal(out.write_may_have_committed, undefined, '읽기 툴은 예전 모양 그대로');
    assert.ok(JSON.stringify(out).length < 1000);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /Response over budget: tool=list_agents, chars=5000, limit=1000, agent=who-p-a/);
    assert.doesNotMatch(logs[0], /SHOULD_NOT_LOG/);
  });

  test('한도 안이면 결과 객체를 그대로 · 인자 없는 툴(cb(extra))도 extra 를 그대로 받는다', async () => {
    const res = { content: [{ type: 'text', text: 'ok' }] };
    const h = guardHandler('t', async () => res, true, 1000) as Handler;
    assert.equal(await h({}, {}), res);
    let got: unknown;
    const noArgs = guardHandler('t', async (extra: unknown) => ((got = extra), res), false, 1000) as Handler;
    const extra = { sessionId: 's' };
    await noArgs(extra);
    assert.equal(got, extra);
  });

  test('withResponseBudget — registerTool 만 가로챈다(다른 메서드는 원래 서버로)', async () => {
    const seen: string[] = [];
    const target = {
      tag: 'srv',
      registerTool(this: { tag: string }, name: string) {
        seen.push(`${this.tag}:${name}`);
      },
      other(this: { tag: string }) {
        return this.tag;
      },
    };
    const s = withResponseBudget(target as unknown as McpServer, 10) as unknown as typeof target;
    s.registerTool('x');
    assert.deepEqual(seen, ['srv:x']);
    assert.equal(s.other(), 'srv');
  });

  test('라이브 길(registerAllTools) — 큰 get_flow_graph 가 response_too_large 로 바뀐다(툴 자체는 큰 그대로)', async () => {
    await call('register_agent', { workspace: 'flowbig', project: 'p', laptop: 'a' });
    await call('register_agent', { workspace: 'flowbig', project: 'p', laptop: 'b' });
    for (let i = 0; i < 400; i++) {
      await call('send_message', { workspace: 'flowbig', from_agent_id: 'flowbig-p-b', targets: ['flowbig-p-a'], content: 'x', type: 'info' });
    }
    const rawText = await raw.text('get_flow_graph', { workspace: 'flowbig' });
    assert.ok(rawText.length > LIMIT, `시험 전제: 가드 없는 응답이 한도를 넘어야 한다(${rawText.length})`);
    const guarded = await live.call('get_flow_graph', { workspace: 'flowbig' });
    assert.equal(guarded.error, 'response_too_large');
    assert.equal(guarded.rendered_size, rawText.length);
    assert.match(guarded.hint, /flow-graph\?workspace=/);
    // 작은 응답은 가드를 지나도 바이트까지 같다
    assert.equal(await live.text('list_report_templates'), await raw.text('list_report_templates'));
  });

  test('쓰기 툴이 걸리면 "다시 부르지 말고 먼저 확인" + write_may_have_committed · 로그에 표시 — 좁혀 다시 부르라고 하지 않는다', async () => {
    const h = guardHandler('create_entry', async () => ({ content: [{ type: 'text', text: 'y'.repeat(5000) }] }), true, 1000) as Handler;
    const logs: string[] = [];
    const orig = console.log;
    console.log = (m: string) => logs.push(m);
    let out;
    try {
      out = JSON.parse((await h({ from_agent_id: 'who-p-a' }, {})).content[0].text);
    } finally {
      console.log = orig;
    }
    assert.equal(out.error, 'response_too_large');
    assert.equal(out.write_may_have_committed, true);
    assert.match(out.message, /쓰기는 이미 반영됐을 수 있습니다/);
    assert.match(out.message, /다시 하지 말고 먼저 확인/);
    assert.match(out.hint, /list_entries/);
    assert.doesNotMatch(out.message, /다시 부르세요/, '쓰기 툴에 "좁혀 다시 부르라"를 싣지 않는다');
    assert.match(logs[0], /tool=create_entry, chars=5000, limit=1000, agent=who-p-a, write=may-have-committed · code=mcp\.over_budget$/);
  });

  // register_report 의 긴 제목은 2026-10-23 부터 응답이 스스로 줄인다(test/report-title-budget.test.ts) — 라이브 길의 쓰기 툴 예는
  // 입력을 그대로 되돌려주는 set_context_summary(요약 · 직전 요약 · 라이브 최대 753자라 고치지 않았다)로 본다.
  test('라이브 길 — 요약이 아주 긴 set_context_summary 는 저장된 뒤 가드에 걸린다 → 오류가 그 사실을 말한다', async () => {
    await call('register_agent', { workspace: 'rbw', project: 'p', laptop: 'a' }); // ③ 의 리포트 수를 건드리지 않게 따로
    await live.call('set_context', { key: 'huge-summary', workspace: 'rbw', value: 'v' });
    const summary = 'S ' + '요'.repeat(LIMIT);
    const out = await live.call('set_context_summary', { key: 'huge-summary', workspace: 'rbw', summary });
    assert.equal(out.error, 'response_too_large');
    assert.equal(out.write_may_have_committed, true);
    assert.match(out.hint, /get_\* · list_\*/);
    const row = sqlite.prepare("SELECT summary FROM shared_context WHERE key = 'huge-summary' AND workspace_id = 'rbw'").get() as { summary: string };
    assert.equal(row.summary, summary, '요약은 실제로 바뀌었다 — 그래서 오류가 "반영됐을 수 있다"고 말해야 한다');
  });

  test('⛔ 모든 툴이 읽기/쓰기로 분류돼 있다(새 툴은 태어날 때 고른다) · 이름이 말하는 것과 어긋나지 않는다', () => {
    const registered = Object.keys(live.handlers).sort();
    assert.deepEqual(Object.keys(TOOL_EFFECTS).sort(), registered);
    for (const [name, effect] of Object.entries(TOOL_EFFECTS)) {
      assert.ok(['read', 'append', 'change'].includes(effect), `${name}: ${effect}`);
      assert.equal(isWriteTool(name), effect !== 'read', name);
      if (/^(get|list|search)_/.test(name)) assert.equal(effect, 'read', name);
      if (/^(set|create|delete|register|update|rename|remove|link|move|request|cancel|claim|extend|release|join|leave|send|reply|patch|disconnect|draft|ack|sync|verify|issue)_/.test(name)) {
        assert.ok(isWriteTool(name), name);
      }
    }
    assert.equal(TOOL_EFFECTS.read_messages, 'change', '읽음 처리를 한다');
    assert.equal(isWriteTool('no_such_tool'), false, '표에 없는 이름은 쓰기가 아니다(예전 === "write" 와 같은 판정)');
  });

  test('가드의 "이미 반영됐을 수 있다"는 쓰기 두 갈래(append · change) 모두에 · 읽기에는 예전 안내', () => {
    for (const tool of ['send_message', 'delete_context']) {
      const out = JSON.parse(oversizeError(tool, 2000, 1000).content[0].text);
      assert.equal(out.write_may_have_committed, true, tool);
    }
    const r = JSON.parse(oversizeError('list_agents', 2000, 1000).content[0].text);
    assert.equal(r.write_may_have_committed, undefined);
    assert.match(r.hint, /workspace·project/);
  });

  test('⛔ src/index.ts 는 registerAllTools 로만 툴을 건다(TOOL_REGISTRARS 를 직접 돌리면 가드가 빠진다)', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    assert.match(src, /registerAllTools\(server\)/);
    assert.doesNotMatch(src, /for \(const \w+ of TOOL_REGISTRARS\)/);
    assert.doesNotMatch(src, /import \{[^}]*TOOL_REGISTRARS[^}]*\} from '\.\/tools\/registry'/);
  });
});

describe('② read_messages — 받을 수 있는 만큼 + 이어 받기', () => {
  const ids: number[] = [];
  before(async () => {
    for (let i = 0; i < 40; i++) {
      const r = await call('send_message', { workspace: WS, from_agent_id: B, targets: [A], content: body(i), type: 'info' });
      ids.push(r.msg_id);
    }
  });

  test('한도 안이면 예전 모양 그대로(too_large 칸 없음)', async () => {
    const r = await call('read_messages', { agent_id: A, last_n: 3 });
    assert.deepEqual(Object.keys(r), ['mode', 'count', 'marked_read', 'messages']);
    assert.equal(r.count, 3);
  });

  test('조회(last_n=0)가 넘으면 최신부터 실은 만큼 · before_id 로 끝까지 이어 받으면 빠짐·겹침 없음', async () => {
    const seen: number[] = [];
    let before: number | undefined;
    for (let guard = 0; guard < 20; guard++) {
      const text = await raw.text('read_messages', { agent_id: A, last_n: 0, ...(before !== undefined && { before_id: before }) });
      assert.ok(text.length <= LIMIT, `응답 ${text.length}자 > 한도`);
      const r = JSON.parse(text);
      seen.push(...r.messages.map((m: { msg_id: number }) => m.msg_id));
      if (!r.truncated) break;
      assert.equal(r.too_large, true);
      assert.equal(r.next_before_id, r.messages[r.messages.length - 1].msg_id);
      assert.match(r.note, /before_id=/);
      before = r.next_before_id;
    }
    assert.deepEqual(seen, [...ids].reverse(), '최신순으로 전부 · 한 번씩');
    assert.equal(pendingOf(A), 40, '조회는 상태를 안 바꾼다');
  });

  test('last_n=N 이 잘리면 안내의 last_n 은 남은 수 · mark_read 는 실린 것만', async () => {
    const r = await call('read_messages', { agent_id: A, last_n: 30, mark_read: true });
    assert.equal(r.truncated, true);
    assert.equal(r.total, 30);
    assert.equal(r.marked_read, r.count, '실린 것만 읽음');
    assert.equal(pendingOf(A), 40 - r.count);
    assert.ok(r.messages.every((m: { status: string }) => m.status === 'read'));
    assert.match(r.note, new RegExp(`last_n=${30 - r.count}, before_id=${r.next_before_id}, mark_read=true`));
    assert.match(r.note, /실린 것만 읽음 처리/);
  });

  test('미읽이 넘으면 오래된 것부터 · 실은 것만 읽음 처리 · 다시 부르면 이어서(빠짐·겹침 없음)', async () => {
    const left = pendingOf(A);
    const got: number[] = [];
    for (let guard = 0; guard < 20; guard++) {
      const text = await raw.text('read_messages', { agent_id: A });
      assert.ok(text.length <= LIMIT, `응답 ${text.length}자 > 한도`);
      const r = JSON.parse(text);
      got.push(...r.messages.map((m: { msg_id: number }) => m.msg_id));
      assert.equal(pendingOf(A), r.remaining ?? 0, '남은 미읽 = DB 의 pending');
      if (!r.truncated) break;
      assert.equal(r.too_large, true);
      assert.match(r.note, /그것만 읽음 처리/);
    }
    assert.equal(got.length, left);
    assert.deepEqual(got, [...got].sort((a, b) => a - b), '오래된 것부터');
    assert.equal(new Set(got).size, got.length);
    assert.equal(pendingOf(A), 0);
  });

  test('한 건만으로 넘으면 본문 앞부분 · get_message(offset) 로 나머지 · 그 건은 받은 것으로 친다', async () => {
    const huge = 'H'.repeat(LIMIT + 5000);
    const sent = await call('send_message', { workspace: WS, from_agent_id: B, targets: [A], content: huge, type: 'info' });
    const text = await raw.text('read_messages', { agent_id: A });
    assert.ok(text.length <= LIMIT);
    const r = JSON.parse(text);
    const m = r.messages[0];
    assert.equal(m.msg_id, sent.msg_id);
    assert.equal(m.content_truncated, true);
    assert.equal(m.content_size, huge.length);
    assert.equal(m.next_offset, m.content.length);
    assert.match(r.note, new RegExp(`get_message\\(msg_id=${sent.msg_id}, workspace="${WS}", offset=${m.next_offset}\\)`));
    assert.equal(pendingOf(A), 0);
    const rest = await call('get_message', { msg_id: sent.msg_id, workspace: WS, offset: m.next_offset });
    assert.equal(m.content + rest.content, huge.slice(0, m.content.length + rest.content.length));
  });

  test('before_id 는 last_n 과 함께만', async () => {
    const r = await call('read_messages', { agent_id: A, before_id: 5 });
    assert.equal(r.error, 'before_id_requires_last_n');
  });
});

describe('③ 목록 툴 — 긴 글은 앞 160자 · 그래도 넘으면 이어 받기/좁히기', () => {
  const longTitle = (i: number) => `R${i} ` + '제목'.repeat(1500);
  before(async () => {
    for (let i = 0; i < 30; i++) {
      await call('register_report', {
        workspace: WS,
        from_agent_id: A,
        name: `big-${i}`,
        title: longTitle(i),
        blocks: [{ type: 'callout', kind: 'info', text: 'x' }],
      });
    }
    for (let v = 0; v < 25; v++) {
      await call('register_report', {
        workspace: WS,
        from_agent_id: A,
        name: 'many-versions',
        title: longTitle(100 + v),
        blocks: [{ type: 'callout', kind: 'info', text: `v${v}` }],
      });
    }
  });

  test('list_reports — 넘으면 제목 앞 160자(too_large) · limit 을 키우면 잘라 next_before_id · 이어 받으면 전부', async () => {
    const text = await raw.text('list_reports', { workspace: WS, limit: 200 });
    assert.ok(text.length <= LIMIT);
    const r = JSON.parse(text);
    assert.equal(r.mode, 'rows');
    assert.equal(r.too_large, true);
    assert.ok(r.rendered_size > LIMIT);
    assert.ok(r.reports.every((x: { title: string }) => [...x.title].length <= 161 && x.title.endsWith('…')));
    // 이어 받기 — 31개 name(big-0..29 + many-versions) 이 빠짐·겹침 없이
    const names: string[] = [];
    let before: number | undefined;
    for (let guard = 0; guard < 20; guard++) {
      const p = await call('list_reports', { workspace: WS, limit: 5, ...(before !== undefined && { before_id: before }) });
      names.push(...p.reports.map((x: { name: string }) => x.name));
      // 잘렸으면 next_before_id · 한도 안(예전 모양)인데 limit 에 꽉 찼으면 마지막 id 로 이어 간다
      const next = p.next_before_id ?? (p.count === 5 ? p.reports[p.reports.length - 1].id : undefined);
      if (next === undefined) break;
      before = next;
    }
    assert.equal(new Set(names).size, names.length);
    assert.equal(names.length, 31);
  });

  test('list_reports — 작으면 예전 모양 그대로', async () => {
    const r = await call('list_reports', { workspace: WS, limit: 2, status: ['active'] });
    assert.deepEqual(Object.keys(r), ['workspace', 'count', 'reports']);
  });

  test('list_report_versions — 넘으면 제목 앞 160자 · 이어 받기는 before_id · deltaPct 는 전체 기준 그대로', async () => {
    const full = sqlite.prepare("SELECT COUNT(*) c FROM reports WHERE workspace_id = ? AND name = 'many-versions'").get(WS) as { c: number };
    const text = await raw.text('list_report_versions', { workspace: WS, name: 'many-versions' });
    assert.ok(text.length <= LIMIT);
    const r = JSON.parse(text);
    assert.equal(r.mode, 'rows');
    assert.equal(r.total, full.c);
    assert.ok(r.versions.every((v: { title: string }) => v.title.endsWith('…')));
    if (r.truncated) {
      const rest = await call('list_report_versions', { workspace: WS, name: 'many-versions', before_id: r.next_before_id });
      assert.equal(rest.versions[0].id < r.next_before_id, true);
      assert.equal(rest.total, full.c);
    }
    // 작은 이어 받기 응답에는 total·before_id 가 실린다(예전 응답엔 없다)
    const tail = await call('list_report_versions', { workspace: WS, name: 'many-versions', before_id: r.versions[r.versions.length - 1].id });
    assert.equal(tail.total, full.c);
  });

  test('list_agents — 넘으면 role_desc 앞 160자 · 그래도 넘으면 잘라 truncated·total + 좁히는 법', async () => {
    for (let i = 0; i < 70; i++) {
      await call('register_agent', { workspace: 'agbig', project: `p${i}`, laptop: 'a', role_desc: '설명'.repeat(600) });
    }
    const text = await raw.text('list_agents', { workspace: 'agbig' });
    assert.ok(text.length <= LIMIT);
    const r = JSON.parse(text);
    assert.equal(r.too_large, true);
    assert.equal(r.total, 70);
    assert.ok(r.agents.every((a: { role_desc: string }) => a.role_desc.endsWith('…')));
    if (r.truncated) assert.match(r.note, /workspace·project 로 좁혀/);
    const one = await call('list_agents', { workspace: 'agbig', project: 'p1' });
    assert.deepEqual(Object.keys(one), ['count', 'agents'], '좁히면 예전 모양');
  });
});
