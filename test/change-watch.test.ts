// 변경 감시 — `write_gen` 을 보고 대시보드에 `changed` 를 보낸다 (폴링 비용 2순위, 2026-09-18).
//
// ── 왜 쓰기 훅이 아니라 표를 보나 ────────────────────────────────────────
// 4단계의 이름 있는 이벤트(new_message·context_updated·agent_online/offline)는 호출부에서
// 손으로 쐈고, 실제로 빠진 곳이 있었다 — `read_messages` 의 pending→read(읽음 표시·엣지 상태),
// entries 의 create/ack. 그 화면들은 60초 백스톱 전엔 안 바뀌었다. `write_gen` 은 트리거가
// 세므로(drizzle/0025) 어떤 경로로 쓰든 오른다 — 그걸 보면 빠뜨릴 훅이 없다.
//
// 이 테스트가 지키는 것:
//   ① 첫 눈금은 **기준선만** 잡는다 (연결 직후 "전부 바뀜" 헛깨움 없음)
//   ② 쓰기가 있으면 **그 표 이름만** 보내고, 없으면 **아무것도** 안 보낸다
//   ③ ⭐ 훅이 없던 축(pending→read 전이)도 잡는다 — 이 기제의 존재 이유
//   ④ 모니터가 0이면 타이머가 멈춘다 (아무도 안 보는데 도는 것이 폴링의 병이었다)
//   ⑤ write_gen 이 없으면 던지지 않고 조용하다 (fail-open — 백스톱이 산다)
//   ⑥ 행 몇 개만 없어도(0035 미적용 DB + 새 코드) 있는 표의 이벤트는 간다 — 옛 8표까지 멎지 않는다
//   ⑦ Reports · Tech · Files 목록의 쓰기(대시보드 ★ 포함)도 changed 로 간다 (0035 · 그 전엔 5초 · 15초 폴링)
//   ⑧ 기준선은 감시를 세우는 순간 잡는다 — 모니터 0 → 1 직후(첫 눈금 전)의 쓰기도 이벤트가 나간다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';

import {
  pollChanges,
  tickChangeWatch,
  startChangeWatch,
  stopChangeWatch,
  changeWatchActive,
} from '../src/sse/change-watch';
import { monitorConnect, monitorResetAll, monitorCount } from '../src/sse/monitor';
import type { SseSink } from '../src/sse/frame';
import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

const WS = 'cw2';
const A = 'cw2-p-a';
const B = 'cw2-p-b';

let app: FastifyInstance;

function fakeSink(): SseSink & { frames: string[] } {
  return {
    frames: [] as string[],
    write(chunk: string) {
      this.frames.push(chunk);
      return true;
    },
  };
}

/** 모아진 프레임에서 `changed` 의 tables 만 뽑는다. */
const changedTables = (frames: string[]): string[][] => {
  const out: string[][] = [];
  for (const m of frames.join('').matchAll(/event: changed\ndata: (.+)\n\n/g)) {
    out.push((JSON.parse(m[1]) as { tables: string[] }).tables);
  }
  return out;
};

before(async () => {
  const { call } = makeToolHarness([registerRegisterAgent]);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  try {
    stopChangeWatch();
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

beforeEach(() => {
  stopChangeWatch(); // 기준선(last) 도 같이 지워져 각 테스트가 첫 눈금부터 시작한다
  monitorResetAll();
});

describe('눈금 — 무엇이 바뀌었나만 말한다', () => {
  test('① 첫 눈금은 기준선만 잡고 아무것도 보고하지 않는다', () => {
    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('before-baseline');
    assert.deepEqual(pollChanges(), [], '연결 직후 "전부 바뀜"을 쏘면 대시보드가 헛되이 전부 다시 가져온다');
  });

  test('② 쓰기가 있으면 그 표 이름만 · 없으면 빈 배열', () => {
    pollChanges(); // 기준선
    assert.deepEqual(pollChanges(), [], '아무 쓰기도 없는데 바뀌었다고 하면 대시보드가 헛돈다');

    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('x');
    assert.deepEqual(pollChanges(), ['messages']);
    assert.deepEqual(pollChanges(), [], '같은 쓰기를 두 번 보고하면 안 된다');
  });

  test('여러 표가 함께 바뀌면 전부, 이름순으로', async () => {
    pollChanges();
    const { call } = makeToolHarness([registerSendMessage]);
    await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: 'hi' });
    // send_message 는 messages + message_targets + flow_edges(+ agents.last_seen touch) 를 쓴다.
    const changed = pollChanges();
    assert.ok(changed.includes('messages'), `messages 가 빠졌다: ${changed.join(',')}`);
    assert.ok(changed.includes('message_targets'), `message_targets 가 빠졌다: ${changed.join(',')}`);
    assert.deepEqual(changed, [...changed].sort(), '정렬돼 있어야 클라이언트가 안정적으로 비교한다');
  });

  test('⭐ ③ 훅이 없던 축 — read_messages 의 pending→read 전이를 잡는다', async () => {
    const { call } = makeToolHarness([registerSendMessage, registerReadMessages]);
    await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: 'to-read' });
    pollChanges(); // 기준선 (보낸 뒤)

    const res = (await call('read_messages', { agent_id: B })) as { count: number };
    assert.ok(res.count > 0, '셋업이 아무것도 안 읽었다 — 그러면 이 테스트는 공허하다');

    const changed = pollChanges();
    assert.ok(
      changed.includes('message_targets'),
      `읽음 전이가 안 잡혔다(${changed.join(',')}) — 4단계엔 이 축에 훅이 없어 대화창 읽음 표시가 60초 백스톱 전엔 안 바뀌었다`,
    );
  });

  test('⭐ ⑥ 0035 의 행이 없어도(새 코드가 마이그레이션보다 먼저 뜬 DB) 옛 표의 이벤트는 간다', () => {
    const NEW = ['reports', 'report_status', 'report_favorites', 'tech_nodes', 'tech_categories',
      'tech_node_categories', 'tech_usage', 'hub_files', 'hub_file_versions'];
    const marks = NEW.map(() => '?').join(', ');
    const saved = sqlite.prepare(`SELECT name, gen FROM write_gen WHERE name IN (${marks})`).all(...NEW) as {
      name: string;
      gen: number;
    }[];
    assert.equal(saved.length, NEW.length, '셋업: 0035 의 시드가 없다 — 그러면 이 시험은 공허하다');
    sqlite.prepare(`DELETE FROM write_gen WHERE name IN (${marks})`).run(...NEW);
    try {
      pollChanges(); // 기준선
      sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('old-table-still-wakes');
      assert.deepEqual(
        pollChanges(),
        ['messages'],
        '행 하나만 없어도 감시자가 통째로 멎었다 — 감시 대상을 늘린 배포가 Explorer · Flow 까지 60초 안전망으로 떨어뜨린다',
      );
    } finally {
      const ins = sqlite.prepare('INSERT OR REPLACE INTO write_gen (name, gen) VALUES (?, ?)');
      for (const r of saved) ins.run(r.name, r.gen);
    }
  });

  test('⑦ 대시보드의 ★ 쓰기(REST)가 report_favorites 로 간다 · 파일 · 기술 쓰기도', async () => {
    pollChanges(); // 기준선
    const res = await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/favorites`,
      payload: { name: 'cw2-report' },
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(pollChanges(), ['report_favorites'], 'Reports 탭의 ★ 가 이벤트를 안 낸다 — 그 목록은 안전망 전엔 안 바뀐다');

    sqlite.prepare('INSERT INTO tech_categories (id, slug) VALUES (?, ?)').run('tc_cw2', 'cw2-cat');
    sqlite
      .prepare(
        'INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('f_cw2', WS, 'a.txt', 'workspace', A, A, '2026-10-23T00:00:00.000Z');
    assert.deepEqual(pollChanges(), ['hub_files', 'tech_categories']);
  });

  test('⑤ write_gen 표가 없어도 던지지 않고 빈 배열 — 대시보드는 백스톱으로 산다', () => {
    const saved = sqlite.prepare('SELECT name, gen FROM write_gen').all() as { name: string; gen: number }[];
    sqlite.exec('DROP TABLE write_gen');
    try {
      assert.deepEqual(pollChanges(), []);
      assert.deepEqual(pollChanges(), []);
    } finally {
      sqlite.exec(
        'CREATE TABLE IF NOT EXISTS write_gen (name text PRIMARY KEY NOT NULL, gen integer DEFAULT 0 NOT NULL)',
      );
      const ins = sqlite.prepare('INSERT OR REPLACE INTO write_gen (name, gen) VALUES (?, ?)');
      for (const r of saved) ins.run(r.name, r.gen);
    }
  });
});

describe('브로드캐스트 — 모니터에게 changed 가 닿는다', () => {
  test('바뀐 표가 있을 때만 프레임이 나간다', () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    startChangeWatch(60_000); // 타이머는 안 쓰고 눈금을 손으로 밟는다
    assert.equal(tickChangeWatch(), 0, '시작 직후 변화가 없는데 보내면 안 된다(기준선 = 시작할 때의 세대)');
    assert.equal(tickChangeWatch(), 0, '변화가 없는데 보내면 안 된다');

    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('y');
    assert.equal(tickChangeWatch(), 1);
    assert.deepEqual(changedTables(s.frames), [['messages']]);
  });

  test('⭐ ⑧ 모니터 0 → 1 직후(첫 눈금 전)의 쓰기도 이벤트가 나간다 — 기준선을 시작할 때 잡는다', () => {
    // 대시보드는 연결 `open` 에 즉시 다시 가져온다. 기준선을 첫 눈금(약 1초 뒤)에 잡으면 그 사이의 쓰기가
    // 기준선에 삼켜져 이 프레임이 안 나가고, 화면은 그 쓰기 전의 응답을 들고 60초 안전망까지 낡는다
    // (사용자 동작마다 EventSource 를 다시 열던 화면이 매번 그 창을 밟았다 — 2026-10-23 검토 지적).
    assert.equal(changeWatchActive(), false, '셋업: 감시가 멈춘 상태(모니터 0)에서 시작해야 한다');
    const s = fakeSink();
    monitorConnect('ws', s);
    startChangeWatch(60_000); // 라우트가 하는 순서 그대로 — 연결 → 감시 시작
    sqlite.prepare('INSERT INTO report_favorites (workspace_id, name) VALUES (?, ?)').run(WS, 'right-after-open');
    assert.equal(tickChangeWatch(), 1, '시작 직후의 쓰기가 기준선에 삼켜졌다');
    assert.deepEqual(changedTables(s.frames), [['report_favorites']]);
  });

  test('④ 모니터가 0이면 눈금이 감시를 멈춘다', () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    startChangeWatch(60_000);
    assert.equal(changeWatchActive(), true);
    monitorResetAll(); // 마지막 구독자가 사라졌다(브로드캐스트 실패 정리와 같은 경로)
    assert.equal(monitorCount(), 0);
    assert.equal(tickChangeWatch(), 0);
    assert.equal(changeWatchActive(), false, '아무도 안 보는데 도는 것이 폴링의 병이었다');
  });

  test('멈췄다 다시 켜면 기준선을 새로 잡는다 — 그 사이 변화를 "지금 바뀜"으로 오보하지 않는다', () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    startChangeWatch(60_000);
    tickChangeWatch(); // 기준선
    stopChangeWatch();
    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('while-stopped');
    startChangeWatch(60_000);
    assert.equal(tickChangeWatch(), 0, '재연결한 대시보드는 open 에 스스로 가져온다 — 여기서 쏘면 두 번 가져온다');
  });

  test('⭐ 실제 타이머로 끝까지 — 쓰기 뒤 주기 안에 프레임이 도착한다', async () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    startChangeWatch(15);
    startChangeWatch(15); // 멱등 — 두 번 켜도 타이머는 하나
    await sleep(40); // 기준선 눈금이 지나가게
    sqlite.prepare('INSERT INTO messages (content) VALUES (?)').run('timer');
    await sleep(80);
    const got = changedTables(s.frames);
    assert.ok(got.length >= 1, `타이머가 프레임을 안 보냈다(${got.length})`);
    assert.ok(got.every((t) => t.includes('messages')), `엉뚱한 표: ${JSON.stringify(got)}`);
    assert.equal(got.length, 1, `같은 쓰기가 ${got.length}번 보고됐다 — 타이머가 여러 개다`);
    stopChangeWatch();
    assert.equal(changeWatchActive(), false);
  });
});

describe('진단 — 세는 자리', () => {
  test('/sse/monitor/status 가 monitors 와 watching 을 준다', async () => {
    const res = await app.inject({ method: 'GET', url: '/sse/monitor/status' });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { monitors: number; watching: boolean };
    assert.equal(typeof body.monitors, 'number');
    assert.equal(typeof body.watching, 'boolean', '구독자는 있는데 아무도 깨우지 않는 고장을 볼 자리');
  });
});
