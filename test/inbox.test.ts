// 받은편지함 확인(`GET /agents/:id/inbox`)과, 에이전트가 그것을 **스스로 찾는** 자리들 — 계약을 고정한다:
//   ① inbox 는 **읽기만** 한다 — 쓰기 0(준비된 SQL 로 직접 본다) · write_gen 불변 · 쓰기 락을 안 잡는다(행동으로 본다)
//   ② ⛔ 온라인 표시를 갱신하지 않는다(touchAgent 없음 — 소유자 2026-10-06)
//   ③ 없는 id 는 404 — 0 으로 위장하지 않는다
//   ④ 개수 = read_messages 기본 모드가 받아 갈 수 · latestMsgId 는 읽음 여부 무관
//   ⑤ read_messages 의 **0건 응답에만** 완성 주소(next_check) — 그 주소가 실제로 열린다
//   ⑥ 안내문·루트 색인은 접속한 호스트로 주소를 만들고 NFKC 를 견딘다
// 진짜 허브 프로세스(MCP initialize 의 instructions · 4000 의 루트 색인)는 test/hub-discovery.test.ts.
import './setup-testdb';
import { TEST_DB_PATH, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';

import { buildApiApp } from '../src/api/index';
import { hubIndex } from '../src/api/hub-index';
import { serverInstructions, PEER_CONTENT_NOTICE } from '../src/mcp/instructions';
import { AGENT_ID_PLACEHOLDER, INBOX_FACTS, INBOX_REPLY_FACT, WAIT_HOWTO, inboxUrl } from '../src/messaging/inbox';
import { WAIT_INBOX_SCRIPT } from '../src/agent-scripts/catalog';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { makeToolHarness, type ToolResult } from './helpers';
import { db, sqlite } from '../src/db';
import { agents } from '../src/db/schema';
import { signalAt } from '../src/machines/signals';

const WS = 'inbox-ws';
const X = `${WS}-p-x`;
const Y = `${WS}-p-y`;

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerSendMessage,
  registerReadMessages,
]);
/** SDK 가 실제로 주는 `extra.requestInfo.url` 자리를 채워 부른다. */
const callAt = async (url: string, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (
      await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {
        requestInfo: { url: new URL(url) },
      })
    ).content[0].text,
  );
const send = (to: string, content: string) =>
  call('send_message', { from_agent_id: X, targets: [to], content, type: 'notify', workspace: WS });

let app: FastifyInstance;
const inbox = (id: string) =>
  app.inject({ method: 'GET', url: `/agents/${encodeURIComponent(id)}/inbox` });

/** 요청 동안 준비된 SQL 을 전부 기록한다(test/change-token.test.ts 와 같은 방식). */
async function withSqlRecording<T>(fn: () => Promise<T>): Promise<{ result: T; sql: string[] }> {
  const seen: string[] = [];
  const original = sqlite.prepare;
  const patched = function (this: unknown, source: string) {
    seen.push(source);
    return original.call(sqlite, source);
  } as unknown as typeof sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = patched;
  try {
    return { result: await fn(), sql: seen };
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
}
const gens = () => sqlite.prepare('SELECT name, gen FROM write_gen ORDER BY name').all();

before(async () => {
  for (const laptop of ['x', 'y']) {
    const r = await call('register_agent', { workspace: WS, project: 'p', laptop });
    assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
  }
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

describe('GET /agents/:id/inbox — 개수만', () => {
  test('없는 에이전트는 404 — 0 으로 위장하지 않는다', async () => {
    const res = await inbox('no-such-agent');
    assert.equal(res.statusCode, 404);
    assert.match(res.json().error, /not found/);
  });

  test('받은 게 없으면 pending 0 · latestMsgId null', async () => {
    const res = await inbox(Y);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { agentId: Y, pending: 0, latestMsgId: null });
  });

  test('개수 = read_messages 가 받아 갈 수 · 읽은 뒤 0 · latestMsgId 는 그대로', async () => {
    const m1 = await send(Y, 'one');
    const m2 = await send(Y, 'two');
    assert.ok(m1.msg_id && m2.msg_id, `셋업 실패: ${JSON.stringify([m1, m2])}`);

    const before = (await inbox(Y)).json();
    assert.deepEqual(before, { agentId: Y, pending: 2, latestMsgId: m2.msg_id });

    const got = await call('read_messages', { agent_id: Y });
    assert.equal(got.count, before.pending, 'inbox 가 말한 수와 read_messages 가 준 수가 다르다');

    const afterRead = (await inbox(Y)).json();
    assert.equal(afterRead.pending, 0);
    assert.equal(
      afterRead.latestMsgId,
      m2.msg_id,
      '읽었다고 latestMsgId 가 사라지면 last_n 루프가 새 것을 못 본다',
    );
  });

  test('last_n 으로 읽으면 pending 은 그대로 · 새 메시지는 latestMsgId 로 보인다', async () => {
    const m3 = await send(Y, 'three');
    try {
      await call('read_messages', { agent_id: Y, last_n: 5 }); // 상태를 안 바꾼다
      const a = (await inbox(Y)).json();
      assert.equal(a.pending, 1);
      assert.equal(a.latestMsgId, m3.msg_id);
    } finally {
      await call('read_messages', { agent_id: Y }); // 정리 — 실패해도 다음 테스트로 새지 않게
    }
  });

  test('보낸 메시지는 세지 않는다 — 받은편지함이다', async () => {
    const res = (await inbox(X)).json();
    assert.equal(res.pending, 0);
    assert.equal(res.latestMsgId, null);
  });

  test('message_id 가 없는 target 은 세지 않는다 — read_messages 가 영영 못 받는 것을 "1건" 이라 하지 않는다', async () => {
    // read_messages 는 messages 와 inner join 해서 받는다 — 이 행은 받지도 읽음 처리하지도 못한다.
    const t = sqlite
      .prepare(
        "INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (NULL, ?, 'pending')",
      )
      .run(Y);
    try {
      const res = (await inbox(Y)).json();
      const got = await call('read_messages', { agent_id: Y });
      assert.equal(got.count, 0);
      assert.equal(
        res.pending,
        got.count,
        'inbox 가 read_messages 가 못 받는 행을 셌다 — 루프가 영원히 부른다',
      );
    } finally {
      sqlite.prepare('DELETE FROM message_targets WHERE id = ?').run(t.lastInsertRowid);
    }
  });

  test('⭐ 읽기만 한다 — 준비된 SQL 에 쓰기·트랜잭션이 0개 · write_gen 불변', async () => {
    await send(Y, 'four'); // pending 이 있는 상태에서 잰다(0건 경로만 보면 공허하다)
    try {
      const g0 = gens();
      const rec = await withSqlRecording(() => inbox(Y));
      assert.equal(rec.result.statusCode, 200);
      // 하한: 계측이 실제로 듣는가 — message_targets 를 읽은 문장이 기록돼야 아래 "0개" 가 공허하지 않다.
      assert.ok(
        rec.sql.some((s) => /from\s+"?message_targets"?/i.test(s)),
        `message_targets 조회가 기록되지 않았다 — 계측이 안 듣는다: ${rec.sql.join(' | ')}`,
      );
      const writes = rec.sql.filter((s) => /^\s*(insert|update|delete|replace)\b/i.test(s));
      assert.deepEqual(writes, [], `inbox 가 쓰기를 준비했다: ${writes.join(' | ')}`);
      assert.deepEqual(gens(), g0, 'inbox 뒤에 write_gen 이 올랐다 — 어디선가 썼다');
    } finally {
      await call('read_messages', { agent_id: Y }); // 정리
    }
  });

  test('⭐ 쓰기 락을 잡지 않는다 — 다른 연결이 쓰는 중에도 기다리지 않고 답한다', async () => {
    // ⚠️ 위의 준비된 SQL 기록으로는 **트랜잭션을 못 본다** — drizzle 의 db.transaction() 은 better-sqlite3 의
    //    네이티브 경로로 BEGIN 을 내서 prepare 를 안 거친다(돌연변이로 확인: inbox 를 immediate 트랜잭션으로
    //    감싸도 위 테스트는 초록이었다). 그래서 행동으로 본다 — WAL 읽기는 쓰기 락에 안 막히고, 트랜잭션
    //    (immediate)을 씌우면 busy_timeout 만큼 기다리다 실패한다(test/context-write-busy.test.ts 와 같은 방식).
    const cur = sqlite.pragma('busy_timeout') as { timeout: number }[];
    const saved = cur?.[0]?.timeout ?? 5000;
    sqlite.pragma('busy_timeout = 1000');
    const blocker = new Database(TEST_DB_PATH);
    try {
      blocker.pragma('journal_mode = WAL');
      blocker.exec('BEGIN IMMEDIATE');
      blocker.prepare('UPDATE agents SET status = status WHERE id = ?').run(Y);
      const t0 = Date.now();
      const res = await inbox(Y);
      const elapsed = Date.now() - t0;
      assert.equal(res.statusCode, 200, `쓰기 락에 막혔다: ${res.body}`);
      assert.ok(elapsed < 500, `${elapsed}ms 기다렸다 — 확인용 조회가 쓰기 락을 기다리면 안 된다`);
    } finally {
      try {
        blocker.exec('ROLLBACK');
      } finally {
        blocker.close();
        sqlite.pragma(`busy_timeout = ${saved}`);
      }
    }
  });

  test('⛔ 온라인 표시를 갱신하지 않는다 — offline 에이전트가 확인만으로 online 이 되지 않는다', async () => {
    const stale = '2026-01-01T00:00:00.000Z';
    db.update(agents).set({ status: 'offline', lastSeen: stale }).where(eq(agents.id, Y)).run();
    const res = await inbox(Y);
    assert.equal(res.statusCode, 200);
    const row = db.select().from(agents).where(eq(agents.id, Y)).get();
    assert.equal(row?.status, 'offline', 'inbox 가 touchAgent 처럼 online 으로 바꿨다');
    assert.equal(row?.lastSeen, stale, 'inbox 가 last_seen 을 건드렸다');
  });
});

describe('read_messages — 0건 응답에만 기다리는 법(next_check)', () => {
  test('0건이면 next_check.url = 접속 호스트의 REST 주소 · 그 주소가 실제로 열린다', async () => {
    const r = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', { agent_id: Y });
    assert.equal(r.count, 0);
    assert.equal(r.next_check?.url, `http://192.168.1.200:4001/agents/${Y}/inbox`);
    assert.equal(r.next_check?.how, WAIT_HOWTO);
    // 주소가 가리키는 라우트가 정말 있다(힌트가 404 를 가리키면 "여기서 기다리라" 가 거짓이 된다).
    const res = await app.inject({ method: 'GET', url: new URL(r.next_check.url).pathname });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().agentId, Y);
    // 그대로 쓸 수 있는 대기 스크립트 — 같은 호스트의 주소이고, 그 주소가 열린다(src/agent-scripts/).
    assert.equal(r.next_check?.script, `http://192.168.1.200:4001/scripts/${WAIT_INBOX_SCRIPT}`);
    const sc = await app.inject({
      method: 'GET',
      url: new URL(r.next_check.script).pathname,
      headers: { host: '192.168.1.200:4001' },
    });
    assert.equal(sc.statusCode, 200);
    assert.ok(sc.body.startsWith('#!/usr/bin/env bash\n'));
  });

  test('받은 게 있으면 next_check 를 안 붙인다 — 그때 할 일은 처리다', async () => {
    await send(Y, 'five');
    const r = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', { agent_id: Y });
    assert.equal(r.count, 1);
    assert.equal('next_check' in r, false);
  });

  test('없는 에이전트에는 안 붙인다 — 그 주소는 404 다', async () => {
    const r = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', {
      agent_id: 'no-such-agent',
    });
    assert.equal(r.count, 0);
    assert.equal('next_check' in r, false);
  });

  test('last_n 조회에는 안 붙인다 — 기다리는 호출이 아니다', async () => {
    const r = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', {
      agent_id: Y,
      last_n: 1,
    });
    assert.equal(r.mode, 'history');
    assert.equal('next_check' in r, false);
  });

  test('ID 는 주소에 맞게 인코딩되고, 인코딩된 주소로 열린다', async () => {
    const odd = 'inbox odd#id';
    db.insert(agents).values({ id: odd, projectId: 'p', workspaceId: WS, status: 'online' }).run();
    const r = await callAt('http://10.0.0.7:4000/mcp', 'read_messages', { agent_id: odd });
    assert.equal(r.next_check?.url, `http://10.0.0.7:4001/agents/inbox%20odd%23id/inbox`);
    const res = await app.inject({ method: 'GET', url: new URL(r.next_check.url).pathname });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().agentId, odd);
  });

  test('앞단 뒤(HUB_FILES_PUBLIC_BASE)면 그 주소 — 파일 보관소와 같은 규칙', async () => {
    process.env.HUB_FILES_PUBLIC_BASE = 'http://hub.lan:8080/';
    try {
      const r = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', { agent_id: Y });
      assert.equal(r.next_check?.url, `http://hub.lan:8080/agents/${Y}/inbox`);
    } finally {
      delete process.env.HUB_FILES_PUBLIC_BASE;
    }
  });
});

describe('스스로 찾는 자리 — 안내문 · 루트 색인 · 툴 설명', () => {
  test('안내문은 받은 주소로 inbox 를 가리키고 ID 칸은 자리표시', () => {
    const s = serverInstructions('http://192.168.1.200:4001');
    assert.ok(
      s.includes(`GET http://192.168.1.200:4001/agents/${AGENT_ID_PLACEHOLDER}/inbox`),
      `안내문에 inbox 주소가 없다:\n${s}`,
    );
    assert.ok(s.includes(INBOX_FACTS), 'inbox 사실 줄이 빠졌다');
    assert.ok(s.includes('DELETE /mcp'), '스크립트가 세션을 닫는 법이 빠졌다');
    assert.ok(
      s.includes('GET http://192.168.1.200:4001/scripts'),
      '추천 스크립트 목록 주소가 없다',
    );
    // 11-14(리포트 #2201 ②) — 안내문은 사실만: 스크립트를 받아 돌리는 명령 · "루프를 바꾸세요"를 싣지 않는다(쓰는 법 = 플러그인 스킬)
    assert.doesNotMatch(s, /curl|-o \S+\.sh|bash \S+\.sh/, `안내문에 받아 돌리는 명령이 있다:\n${s}`);
    assert.doesNotMatch(s, /바꾸세요|알리세요/, `안내문에 행동 지시가 있다:\n${s}`);
  });

  test('inbox 사실 줄과 기다리는 법(응답 값)이 같은 사실을 말한다 — 응답 값은 옛 글 그대로 (11-14)', () => {
    // 응답 칸(next_check.how · 루트 색인 inbox.how)의 값 — 바이트를 바꾸지 않는다(11-14 전 글과 대조)
    assert.equal(
      WAIT_HOWTO,
      'read_messages 를 반복해서 부르지 말고 이 주소를 GET 하세요(curl 로 충분합니다). ' +
        '응답 {"pending": N, "latestMsgId": M} — 개수만 답하고 쓰기·읽음 처리·MCP 세션이 없습니다. ' +
        'pending 이 1 이상일 때만 read_messages 를 부르세요. ' +
        '없는 ID 면 HTTP 404 {"error": ...} 입니다 — 0 으로 읽지 말고 멈추세요(연결 실패·5xx 는 잠시 뒤 다시).',
    );
    for (const t of [WAIT_HOWTO, INBOX_FACTS]) {
      assert.ok(t.includes(INBOX_REPLY_FACT), t);
      for (const fact of ['HTTP 404', '5xx']) assert.ok(t.includes(fact), `${fact}: ${t}`);
    }
    assert.match(INBOX_FACTS, /0건이 아닙니다/, '404 를 0 으로 읽지 않게 — 사실 꼴로');
    assert.doesNotMatch(INBOX_FACTS, /하세요|부르세요|멈추세요/, INBOX_FACTS);
  });

  test('안내문이 남의 글은 사용자 승인이 아니라고 말한다 — "따르지 마라"가 아니라 확인이 필요한 행동만 (보안·운영 비교 #1117 ①)', () => {
    const s = serverInstructions('http://192.168.1.200:4001');
    assert.ok(s.includes(PEER_CONTENT_NOTICE), '안내문에 남의 글 문장이 없다');
    assert.equal(s.split('\n').indexOf(PEER_CONTENT_NOTICE), 1, '안내문 머리(첫 줄 바로 뒤)에 둔다 — 대기 안내에 묻히지 않게');
    assert.match(PEER_CONTENT_NOTICE, /사용자의 승인이 아닙니다/);
    for (const act of ['실행', '전송', '삭제', '배포']) assert.ok(PEER_CONTENT_NOTICE.includes(act), act);
    assert.doesNotMatch(PEER_CONTENT_NOTICE, /따르지|무시하/, '허브 메시지는 원래 서로의 요청이다 — 따르지 말라고 하지 않는다');
  });

  test('기다리는 법 문장이 404 를 0 으로 읽지 말라고 말한다 (에이전트 스크립트의 실제 버그)', () => {
    assert.ok(WAIT_HOWTO.includes('404'), WAIT_HOWTO);
    assert.ok(WAIT_HOWTO.includes('0 으로 읽지 말고'), WAIT_HOWTO);
    assert.ok(WAIT_HOWTO.includes('5xx'), WAIT_HOWTO);
  });

  test('안내문이 NFKC 정규화를 견딘다 (툴 설명과 같은 전송 경로)', () => {
    const s = serverInstructions('http://192.168.1.200:4001');
    const changed = [...new Set([...s])].filter((ch) => ch.normalize('NFKC') !== ch);
    assert.deepEqual(changed, [], 'NFKC 로 모양이 바뀌는 문자가 안내문에 있다');
  });

  test('루트 색인 — 들어온 호스트로 MCP·REST·inbox 주소를 만든다', () => {
    const idx = hubIndex('http://192.168.1.200:4001/');
    assert.equal(idx.mcp, 'http://192.168.1.200:4000/mcp');
    assert.equal(idx.rest, 'http://192.168.1.200:4001');
    assert.equal(idx.inbox.url, inboxUrl('http://192.168.1.200:4001', AGENT_ID_PLACEHOLDER));
    assert.ok(idx.inbox.how.includes(WAIT_HOWTO));
    assert.equal(idx.inbox.script, `http://192.168.1.200:4001/scripts/${WAIT_INBOX_SCRIPT}`);
    assert.equal(idx.scripts.url, 'http://192.168.1.200:4001/scripts');
    assert.ok(idx.endpoints['GET /scripts'], '색인의 endpoints 에 스크립트 목록이 없다');
  });

  test('루트 색인 — 포트 env · IPv6 호스트', () => {
    const idx = hubIndex('http://[fe80::1]:4100/', { PORT_MCP: '4100', PORT_API: '4101' });
    assert.equal(idx.mcp, 'http://[fe80::1]:4100/mcp');
    assert.equal(idx.rest, 'http://[fe80::1]:4101');
  });

  test('REST 4001 의 GET / 가 색인을 답한다 (그동안 404)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/',
      headers: { host: '192.168.1.200:4001' },
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), hubIndex('http://192.168.1.200:4001/'));
  });

  test('read_messages 설명에 inbox 가 있다 (툴 목록만 보는 에이전트도 찾게)', async () => {
    const res = await app.inject({ method: 'GET', url: '/tools' });
    const rm = (res.json().tools as { name: string; description: string }[]).find(
      (t) => t.name === 'read_messages',
    );
    assert.ok(
      rm?.description.includes('/agents/<agent_id>/inbox'),
      'read_messages 설명에 inbox 가 없다',
    );
    assert.ok(
      rm?.description.includes('대기 스크립트(script)'),
      'read_messages 설명에 스크립트가 없다',
    );
  });
});

describe('지운 에이전트(delete_agent) — 기다리게 하지 않는다(리포트 #2211 메시지-4)', () => {
  test('⭐ inbox 는 없는 ID 와 같은 404 · read_messages 는 agent_deleted(next_check 없음 · 읽음 처리 없음) · 생존 신호를 적지 않는다', async () => {
    const r = await call('register_agent', { workspace: WS, project: 'p', laptop: 'z' });
    const Z = r.agent_id as string;
    assert.ok(Z, JSON.stringify(r));
    await send(Z, 'before delete');
    // delete_agent 와 같은 꼴(soft delete — 행 · 메시지는 남는다)
    db.update(agents).set({ status: 'deleted' }).where(eq(agents.id, Z)).run();
    const res = await inbox(Z);
    assert.equal(res.statusCode, 404, '고치기 전: pending 1 · 그 뒤로 영원히 0 을 기다렸다');
    assert.deepEqual(res.json(), { error: `Agent ${Z} not found` }, '없는 ID 와 같은 말');
    assert.equal(signalAt(Z), undefined, '404 인 ID 는 머신 잠금 생존 신호로 적지 않는다');
    for (const args of [{ agent_id: Z }, { agent_id: Z, last_n: 5 }]) {
      const rm = await callAt('http://192.168.1.200:4000/mcp', 'read_messages', args);
      assert.equal(rm.error, 'agent_deleted', JSON.stringify(rm));
      assert.equal('next_check' in rm, false);
    }
    const pending = sqlite
      .prepare("SELECT COUNT(*) AS n FROM message_targets WHERE to_agent_id = ? AND status = 'pending'")
      .get(Z) as { n: number };
    assert.equal(pending.n, 1, '거절은 아무것도 안 쓴다(읽음 처리 없음)');
  });
});
