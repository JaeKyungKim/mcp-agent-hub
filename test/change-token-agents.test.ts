// 변경 토큰 셋에서 agents 를 뺀다(리포트 #2211 뼈대-3 ⓑ · 소유자 결정 ⑩ · 묶음 K · 2026-11-14 · src/api/CLAUDE.md "대시보드 갱신").
//   touchAgent 는 MCP 툴 호출마다 agents 행(last_seen · status)을 쓴다 → agents 를 토큰에 넣은 응답은 어느 에이전트가 무엇을 하든 304 를 못 냈다.
//   그런데 이 셋은 agents 의 바뀌는 칸을 안 읽는다 — 대화창 = 그 에이전트의 워크스페이스 · 인계 = 워크스페이스 · 역할(둘 다 바뀌지 않는 칸 —
//   update_agent 는 role 을 안 바꾸고 register_agent 는 다른 워크스페이스를 거절한다) · 줄기 = 그 워크스페이스 구성원(받는 쪽 판정).
//   → 표에서 agents 를 빼고 읽는 값은 identity 에 싣는다(env 를 identity 에 싣는 /files 선례 · 직접 고친 DB 에도 거짓 304 가 없게).
//   ① touchAgent(아무 에이전트 · 다른 워크스페이스 포함) 뒤에도 셋 다 304(본문 0) — 옛 판 = 200(본문 전체)
//   ② 그래도 응답이 읽는 것이 바뀌면 200 — 메시지 · 받는 쪽 · 엔트리 쓰기 / 워크스페이스 · 역할 · 구성원(직접 고친 DB 로 흉내)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { touchAgent } from '../src/agents/liveness';
import { readGenerations } from '../src/api/change-token';

let app: FastifyInstance;
const A = 'kt-p-a';
const B = 'kt-p-b';
const Z = 'kz-p-z'; // 다른 워크스페이스
const URLS = () => [`/agents/${A}/conversations`, `/agents/${A}/entries`, '/workspaces/kt/threads'];

function msg(from: string, to: string, ws = 'kt') {
  const id = Number(
    sqlite
      .prepare("INSERT INTO messages (from_agent_id, workspace_id, content, type, is_direct, created_at) VALUES (?, ?, '본문', 'question', 0, ?)")
      .run(from, ws, new Date().toISOString()).lastInsertRowid,
  );
  sqlite.prepare("INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, 'pending')").run(id, to);
  return id;
}

before(async () => {
  const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
  for (const w of ['kt', 'kz', 'ky']) run('INSERT INTO workspaces (id, name) VALUES (?, ?)', w, w);
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('p', 'kt', 'p'), ('pz', 'kz', 'pz'), ('py', 'ky', 'py')");
  for (const [id, ws, p] of [[A, 'kt', 'p'], [B, 'kt', 'p'], [Z, 'kz', 'pz']])
    run("INSERT INTO agents (id, project_id, workspace_id, status, last_seen, registered_at, role) VALUES (?, ?, ?, 'online', ?, ?, 'default')", id, p, ws, new Date().toISOString(), new Date().toISOString());
  msg(A, B);
  msg(B, A);
  msg(Z, A, 'kz');
  run("INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, status) VALUES ('kt', 'handoff', ?, 'default', '인계', 'active')", B);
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

const get = (url: string, tag?: string) => app.inject({ method: 'GET', url, headers: tag ? { 'if-none-match': tag } : {} });
async function tagOf(url: string): Promise<string> {
  const r = await get(url);
  assert.equal(r.statusCode, 200, `${url} → ${r.statusCode} ${r.body.slice(0, 200)}`);
  const tag = String(r.headers.etag ?? '');
  assert.ok(tag, `${url}: 태그`);
  return tag;
}
const agentsGen = () => readGenerations(['agents'])?.[0]?.[1] ?? -1;

describe('① touchAgent 뒤에도 304 — 이 셋은 agents 의 바뀌는 칸(last_seen · status)을 안 읽는다', () => {
  for (const url of URLS()) {
    test(url, async () => {
      const tag = await tagOf(url);
      const before = agentsGen();
      touchAgent(A);
      touchAgent(B);
      touchAgent(Z);
      assert.ok(agentsGen() > before, '시험 전제: touchAgent 가 agents 세대를 올렸다');
      const r = await get(url, tag);
      assert.equal(r.statusCode, 304, `${url}: touchAgent 만으로 200(본문 전체) — 옛 판은 agents 를 토큰에 넣어 MCP 호출마다 304 가 깨졌다`);
      assert.equal(r.body, '');
    });
  }
});

describe('② 응답이 읽는 것이 바뀌면 200 — 쓰기 · 워크스페이스 · 역할 · 구성원', () => {
  test('메시지 · 받는 쪽 · 엔트리 쓰기 → 그 응답은 200', async () => {
    const [conv, ent, thr] = await Promise.all(URLS().map(tagOf));
    msg(B, A);
    assert.equal((await get(URLS()[0], conv)).statusCode, 200, '대화창 — 새 메시지');
    assert.equal((await get(URLS()[2], thr)).statusCode, 200, '줄기 — 새 메시지');
    sqlite.prepare("UPDATE entries SET status = 'acked' WHERE workspace_id = 'kt'").run();
    assert.equal((await get(URLS()[1], ent)).statusCode, 200, '인계 — 받음');
  });

  test('대화창 — 그 에이전트의 워크스페이스가 바뀌면(직접 고친 DB) 200 · 응답의 workspaceId 가 새 값', async () => {
    const tag = await tagOf(URLS()[0]);
    sqlite.prepare("UPDATE agents SET workspace_id = 'ky' WHERE id = ?").run(A);
    try {
      const r = await get(URLS()[0], tag);
      assert.equal(r.statusCode, 200);
      assert.equal(r.json().workspaceId, 'ky');
    } finally {
      sqlite.prepare("UPDATE agents SET workspace_id = 'kt' WHERE id = ?").run(A);
    }
  });

  test('인계 — 그 에이전트의 역할이 바뀌면(직접 고친 DB) 200 · 그 역할의 목록', async () => {
    const tag = await tagOf(URLS()[1]);
    sqlite.prepare("UPDATE agents SET role = 'reviewer' WHERE id = ?").run(A);
    try {
      const r = await get(URLS()[1], tag);
      assert.equal(r.statusCode, 200);
      assert.equal(r.json().role, 'reviewer');
    } finally {
      sqlite.prepare("UPDATE agents SET role = 'default' WHERE id = ?").run(A);
    }
  });

  test('줄기 — 구성원이 바뀌면(새 에이전트 · 직접 고친 DB) 200 — 받는 쪽 판정(cross)이 구성원에 기댄다', async () => {
    const tag = await tagOf(URLS()[2]);
    sqlite
      .prepare("INSERT INTO agents (id, project_id, workspace_id, status, last_seen, registered_at) VALUES ('kt-p-new', 'p', 'kt', 'online', ?, ?)")
      .run(new Date().toISOString(), new Date().toISOString());
    assert.equal((await get(URLS()[2], tag)).statusCode, 200);
    const tag2 = await tagOf(URLS()[2]);
    sqlite.prepare("UPDATE agents SET workspace_id = 'kz' WHERE id = 'kt-p-new'").run();
    assert.equal((await get(URLS()[2], tag2)).statusCode, 200, '구성원이 나가도');
  });
});
