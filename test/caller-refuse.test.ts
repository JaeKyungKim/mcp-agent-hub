// 세션 신원 대조 — 다섯 툴도 **거절**(리포트 #2211 리포트-6 · 결정 ② · 11-16 묶음 L 은 기록만 → 11-21 거절 · src/tools/caller-check.ts refuseCaller).
// 대조가 없던 다섯 툴(create_entry · ack_entry · set_tech_usage · register_report 저자 · verify_feature_guide)이 callerRefusal 과 같은 판정으로 거절한다.
//   ① 남의 ID(세션 신원과 다름) = identity_mismatch 거절 · 쓰기 0 · 경고 한 줄(mcp.caller_refused) ② 자기 ID · 파생 역할(자손) · 세션 신원이 없는 세션 = 통과
//   ③ register_report 저자가 그 워크스페이스 구성원이 아님 = agent_not_in_workspace 거절 · 저자 없이 = 그대로 ④ 거절하는 툴(set_report_status)은 그대로
//   ⑤ verify_feature_guide 배선(소스 — git 저장소가 있어야 부를 수 있어 여기선 소스로)
//   ⑥ remove_tech_usage(12-03 툴 설명 감사 C3 — 대조가 없어 남의 ID 로 남의 usage 를 지웠다) = 남의 ID 거절 · 그 줄 그대로 · 자기 ID 는 지운다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { setLogSinksForTest } from '../src/util/log';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerAckEntry, registerCreateEntry } from '../src/tools/entries';
import { registerSetTech } from '../src/tools/tech/curate';
import { registerRemoveTechUsage, registerSetTechUsage } from '../src/tools/tech/usage';
import { registerRegisterReport, registerSetReportStatus } from '../src/tools/report';
import { makeToolHarness, type ToolResult } from './helpers';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerCreateEntry,
  registerAckEntry,
  registerSetTech,
  registerSetTechUsage,
  registerRemoveTechUsage,
  registerRegisterReport,
  registerSetReportStatus,
]);
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid })).content[0].text);
const WS = 'cro';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const A_REVIEWER = `${A}-reviewer`;
const OTHER = 'crox-p-x';
const lines: string[] = [];
const refusedLines = () => lines.filter((l) => l.includes('신원 대조 거절:'));
const count = (sql: string, ...a: unknown[]) => (sqlite.prepare(sql).get(...a) as { n: number }).n;

before(async () => {
  for (const l of ['a', 'b']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a', role: 'reviewer', parent_agent_id: A });
  await call('register_agent', { workspace: 'crox', project: 'p', laptop: 'x' });
  await call('set_tech', { tech_key: 'sqlite-wal', title: 'SQLite WAL' });
  assert.equal(count('SELECT COUNT(*) AS n FROM agents WHERE id = ? AND parent_agent_id = ?', A_REVIEWER, A), 1, '파생 역할 셋업');
  pinSessionAgent('sid-a', { method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: A } } });
});
const restoreSinks = setLogSinksForTest({ out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) });
after(() => {
  restoreSinks();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('다섯 툴 — 세션 신원 대조 거절', () => {
  test('⭐ ① 남의 ID = identity_mismatch 거절 · 쓰기 0 · 경고 한 줄(create_entry · ack_entry · set_tech_usage · register_report)', async () => {
    const mine = await callIn('sid-a', 'create_entry', { workspace: WS, kind: 'handoff', from_agent_id: A, to_role: 'default', summary: '받을 인계' });
    assert.ok(mine.entry_id, JSON.stringify(mine));
    const before = {
      entries: count('SELECT COUNT(*) AS n FROM entries'),
      usage: count('SELECT COUNT(*) AS n FROM tech_usage'),
      reports: count('SELECT COUNT(*) AS n FROM reports'),
    };
    // a refused call must not mark the other agent alive (liveness only after the checks — audit #3780 C1-4)
    sqlite.prepare("UPDATE agents SET status = 'offline', last_seen = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(B);
    lines.length = 0;
    const e = await callIn('sid-a', 'create_entry', { workspace: WS, kind: 'handoff', from_agent_id: B, to_role: 'default', summary: '남의 ID 로' });
    const ack = await callIn('sid-a', 'ack_entry', { entry_id: mine.entry_id, by_agent_id: B });
    const u = await callIn('sid-a', 'set_tech_usage', { tech_key: 'sqlite-wal', from_agent_id: B });
    const r = await callIn('sid-a', 'register_report', { workspace: WS, title: 't', blocks: [{ type: 'hero', title: 't' }], from_agent_id: B });
    for (const res of [e, ack, u, r]) {
      assert.equal(res.error, 'identity_mismatch', JSON.stringify(res));
      assert.match(res.message, new RegExp(`이 세션은 ${A} 로 일하고 있습니다`));
    }
    assert.deepEqual(
      {
        entries: count('SELECT COUNT(*) AS n FROM entries'),
        usage: count('SELECT COUNT(*) AS n FROM tech_usage'),
        reports: count('SELECT COUNT(*) AS n FROM reports'),
      },
      before,
      '거절된 호출은 아무것도 안 쓴다',
    );
    assert.deepEqual(
      sqlite.prepare('SELECT status, last_seen AS lastSeen FROM agents WHERE id = ?').get(B),
      { status: 'offline', lastSeen: '2000-01-01T00:00:00.000Z' },
      '거절된 호출은 남의 에이전트를 online 으로 만들지 않는다',
    );
    assert.equal((sqlite.prepare('SELECT status FROM entries WHERE id = ?').get(mine.entry_id) as { status: string }).status, 'active', '남의 ID 로 인수 확인 안 됨');
    const w = refusedLines();
    assert.deepEqual(
      w.map((l) => /tool=(\S+) code=(\S+) claimed=(\S+) session=(\S+) ws=(\S+)/.exec(l)!.slice(1)),
      [
        ['create_entry', 'identity_mismatch', B, A, WS],
        ['ack_entry', 'identity_mismatch', B, A, '-'],
        ['set_tech_usage', 'identity_mismatch', B, A, '-'],
        ['register_report', 'identity_mismatch', B, A, WS],
      ],
      w.join('\n'),
    );
    assert.ok(w.every((l) => l.includes('code=mcp.caller_refused')), '경고 줄(code=)');
  });

  test('② 자기 ID · 파생 역할(자손) · 세션 신원이 없는 세션 = 통과 · 줄 없음', async () => {
    lines.length = 0;
    for (const [sid, who] of [
      ['sid-a', A],
      ['sid-a', A_REVIEWER],
      ['sid-fresh', B],
    ] as const) {
      const e = await callIn(sid, 'create_entry', { workspace: WS, kind: 'report', from_agent_id: who, to_role: 'default', summary: `${who} 것` });
      assert.ok(e.entry_id, JSON.stringify(e));
      const ack = await callIn(sid, 'ack_entry', { entry_id: e.entry_id, by_agent_id: who });
      assert.equal(ack.error, undefined, JSON.stringify(ack));
      const u = await callIn(sid, 'set_tech_usage', { tech_key: 'sqlite-wal', from_agent_id: who });
      assert.equal(u.error, undefined, JSON.stringify(u));
      const r = await callIn(sid, 'register_report', { workspace: WS, title: 't', blocks: [{ type: 'hero', title: 't' }], from_agent_id: who });
      assert.ok(r.id, JSON.stringify(r));
    }
    assert.deepEqual(refusedLines(), []);
  });

  test('③ register_report 저자가 구성원이 아님 = agent_not_in_workspace 거절 · 저자 없이 = 그대로', async () => {
    lines.length = 0;
    const r = await call('register_report', { workspace: WS, title: 't', blocks: [{ type: 'hero', title: 't' }], from_agent_id: OTHER });
    assert.equal(r.error, 'agent_not_in_workspace', JSON.stringify(r));
    const ok = await call('register_report', { workspace: WS, title: 't', blocks: [{ type: 'hero', title: 't' }] });
    assert.ok(ok.id, JSON.stringify(ok));
    assert.deepEqual(refusedLines().map((l) => /code=(\S+) claimed=(\S+)/.exec(l)!.slice(1)), [['agent_not_in_workspace', OTHER]]);
  });

  test('④ 거절하는 툴은 그대로 거절(set_report_status identity_mismatch) · 그쪽 기록 그대로', async () => {
    lines.length = 0;
    await call('register_report', { workspace: WS, name: 'cro-doc', title: 't', blocks: [{ type: 'hero', title: 't' }], from_agent_id: A });
    const r = await callIn('sid-a', 'set_report_status', { workspace: WS, name: 'cro-doc', state: 'draft', from_agent_id: B });
    assert.equal(r.error, 'identity_mismatch');
    assert.deepEqual(refusedLines(), []);
    assert.ok(lines.some((l) => /identity mismatch: set_report_status/.test(l)), '그쪽 기록(reports.identity_mismatch) 그대로');
  });

  test('⑤ verify_feature_guide 배선 — 검증 도장 쓰기 바로 앞에서 거절 · 워크스페이스 규칙', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'tools', 'feature-guide', 'patch.ts'), 'utf8').replace(/\r\n/g, '\n');
    const i = src.indexOf("const refused = refuseCaller({ tool: 'verify_feature_guide', agentId: from_agent_id, extra, ws: workspace });\n      if (refused) return refused;");
    assert.ok(i > 0, '배선이 없다');
    assert.ok(i < src.indexOf('const stamped = db', i), '검증 도장 쓰기보다 먼저');
  });

  test('⑥ remove_tech_usage — 남의 ID = identity_mismatch 거절 · 남의 usage 그대로 · 자기 세션은 지운다', async () => {
    const has = () => count('SELECT COUNT(*) AS n FROM tech_usage u JOIN tech_nodes t ON t.id = u.tech_id WHERE t.tech_key = ? AND u.workspace_id = ?', 'sqlite-wal', WS);
    const set = await callIn('sid-b6', 'set_tech_usage', { tech_key: 'sqlite-wal', from_agent_id: B });
    assert.equal(set.error, undefined, JSON.stringify(set));
    const before = has();
    assert.ok(before >= 1, 'B 의 usage 셋업');
    lines.length = 0;
    const r = await callIn('sid-a', 'remove_tech_usage', { tech_key: 'sqlite-wal', from_agent_id: B });
    assert.equal(r.error, 'identity_mismatch', JSON.stringify(r));
    assert.equal(has(), before, '거절된 호출은 남의 usage 를 지우지 않는다');
    assert.deepEqual(refusedLines().map((l) => /tool=(\S+) code=(\S+) claimed=(\S+) session=(\S+)/.exec(l)!.slice(1)), [['remove_tech_usage', 'identity_mismatch', B, A]]);
    const own = await callIn('sid-b6', 'remove_tech_usage', { tech_key: 'sqlite-wal', from_agent_id: B });
    assert.equal(own.action, 'removed', JSON.stringify(own));
  });
});
