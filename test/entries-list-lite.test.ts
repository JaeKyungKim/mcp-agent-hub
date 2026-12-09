// 대시보드 인계 목록은 요약만, 본문은 펼칠 때(10-28 · 소유자 "엔트리부터 진행" · 백로그 서랍 "목록은 요약만, 본문은 펼칠 때").
// 실측(라이브 · 가장 무거운 role): 목록 응답 800,221B 중 본문 칸(decided · pending · next_actions · pointers)이 약 80% —
// 화면 목록은 요약 두 줄만 그리고 본문은 팝업에서만 쓴다. 그래서 목록(기본 · ?month=)은 목록 줄(요약 앞 160자 · MCP 목록 줄과
// 같은 머리)만 싣고, 팝업이 열릴 때 GET /entries/:id?workspace= 로 한 건을 받는다(MCP get_entry 와 같은 조회 · src/entries/read.ts).
// ?all=1 은 예전처럼 본문째(화면은 안 쓴다 · 소유자 "그대로").
//
// §1 목록 줄 — 본문 칸 없음 · 요약 160자(이모지 안 자름) · 머리 칸 그대로 · bodyVia · 달 서랍도 · 크기
// §2 한 건 — 본문 그대로(예전 목록의 엔트리 모양) · 격리 · 없는 번호 · 잘못된 인자 · MCP get_entry 와 같은 판정
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerCreateEntry, registerGetEntry } from '../src/tools/entries';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerCreateEntry, registerGetEntry]);
let app: FastifyInstance;

const BODY_FIELDS = ['decided', 'pending', 'nextActions', 'pointers'];
const LONG_SUMMARY = 'a'.repeat(159) + '😀' + 'tail'; // 코드포인트 164 — 160번째가 이모지(서로게이트 쌍)
const ids: number[] = [];

before(async () => {
  for (const ws of ['el', 'eo']) {
    const r = await call('register_agent', { workspace: ws, project: 'p', laptop: 'a', role: 'rr' });
    assert.ok(!r.error, `셋업: ${JSON.stringify(r)}`);
  }
  const big = (k: string) => Array.from({ length: 4 }, (_, i) => `${k} ${i} ` + '본문'.repeat(1_200));
  for (let i = 0; i < 6; i++) {
    const out = await call('create_entry', {
      workspace: 'el',
      kind: i % 2 ? 'report' : 'handoff',
      from_agent_id: 'el-p-a',
      to_role: 'rr',
      summary: i === 0 ? LONG_SUMMARY : `요약 ${i}`,
      decided: big('decided'),
      pending: big('pending'),
      next_actions: ['다음 ' + i],
      pointers: { commit: `c${i}`, docs: ['x'.repeat(2_000)] },
    });
    assert.ok(out.entry_id, `셋업 create_entry: ${JSON.stringify(out).slice(0, 300)}`);
    ids.push(out.entry_id);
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

const getJson = async (url: string) => {
  const res = await app.inject({ method: 'GET', url });
  return { status: res.statusCode, body: res.body, json: res.json() };
};

describe('§1 목록 줄 — 본문은 싣지 않는다', () => {
  test('⭐ 기본(접기) 보기의 엔트리에 본문 칸이 없다 · 머리 칸은 그대로 · bodyVia', async () => {
    const { status, json } = await getJson('/agents/el-p-a/entries');
    assert.equal(status, 200);
    assert.equal(json.view, 'folded');
    assert.equal(json.count, 6);
    for (const e of json.entries) {
      for (const f of BODY_FIELDS) assert.equal(e[f], undefined, `목록 줄에 본문 칸 ${f} 가 실렸다(#${e.id})`);
      for (const f of ['id', 'workspaceId', 'kind', 'fromAgentId', 'toRole', 'status', 'createdAt'])
        assert.notEqual(e[f], undefined, `머리 칸 ${f} 가 빠졌다`);
      assert.ok('supersedesId' in e && 'ackedAt' in e && 'ackedBy' in e, '계보 · 인수 확인 칸은 있다(null 이어도)');
    }
    assert.equal(json.bodyVia, '/entries/{id}?workspace=el');
  });

  test('⭐ 요약은 앞 160자(코드포인트) + … · 이모지를 반으로 자르지 않는다 · 짧은 요약은 그대로', async () => {
    const { json } = await getJson('/agents/el-p-a/entries');
    const byId = new Map(json.entries.map((e: { id: number; summary: string }) => [e.id, e.summary]));
    assert.equal(byId.get(ids[0]), 'a'.repeat(159) + '😀…');
    assert.equal(byId.get(ids[1]), '요약 1');
  });

  test('?month= 달 서랍도 목록 줄 · ?all=1 은 예전처럼 본문째', async () => {
    const month = new Date().toISOString().slice(0, 7);
    // 서랍 키는 허브 현지 달 — 이 시험의 엔트리는 방금 만들어 이번 달이다(자정 · 달 경계에 돌면 UTC 달과 다를 수 있어 둘 다 본다)
    const local = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    })();
    const m = (await getJson(`/agents/el-p-a/entries?month=${local}`)).json;
    assert.equal(m.view, 'month');
    assert.equal(m.count, 6, `${local}(UTC ${month}) 서랍에 6건이어야`);
    for (const e of m.entries) for (const f of BODY_FIELDS) assert.equal(e[f], undefined, `달 서랍에 ${f}`);
    const all = (await getJson('/agents/el-p-a/entries?all=1')).json;
    assert.equal(all.view, 'all');
    for (const e of all.entries) for (const f of BODY_FIELDS) assert.notEqual(e[f], undefined, `?all=1 에 ${f} 가 없다`);
    assert.equal(all.entries.find((e: { id: number }) => e.id === ids[0]).summary, LONG_SUMMARY, '?all=1 요약은 자르지 않는다');
  });

  test('크기 — 목록 줄은 본문째(?all=1)의 15% 아래', async () => {
    const lite = (await getJson('/agents/el-p-a/entries')).body.length;
    const full = (await getJson('/agents/el-p-a/entries?all=1')).body.length;
    assert.ok(lite * 100 < full * 15, `목록 ${lite}B · 본문째 ${full}B`);
  });
});

describe('§2 한 건 — GET /entries/:id?workspace=', () => {
  test('⭐ 본문 그대로 = 예전 목록이 싣던 엔트리 모양(?all=1 의 그 줄과 같다)', async () => {
    const all = (await getJson('/agents/el-p-a/entries?all=1')).json;
    for (const id of ids) {
      const { status, json } = await getJson(`/entries/${id}?workspace=el`);
      assert.equal(status, 200);
      assert.deepEqual(json, all.entries.find((e: { id: number }) => e.id === id));
    }
  });

  test('⭐ 격리 — 다른 워크스페이스로는 못 연다(404 entry_workspace_mismatch) · MCP get_entry 와 같은 판정 · 같은 문구', async () => {
    const r = await getJson(`/entries/${ids[0]}?workspace=eo`);
    assert.equal(r.status, 404);
    assert.equal(r.json.error, 'entry_workspace_mismatch');
    assert.equal(r.json.decided, undefined, '거절에 본문이 실렸다');
    const mcp = await call('get_entry', { entry_id: ids[0], workspace: 'eo' });
    assert.equal(mcp.error, 'entry_workspace_mismatch');
    assert.equal(mcp.message, r.json.message, 'REST 와 MCP 가 다른 함수를 탄다');
  });

  test('없는 번호 404 entry_not_found · workspace 없음 · 잘못된 번호 400', async () => {
    const nf = await getJson('/entries/999999?workspace=el');
    assert.equal(nf.status, 404);
    assert.equal(nf.json.error, 'entry_not_found');
    assert.equal((await getJson(`/entries/${ids[0]}`)).status, 400);
    for (const bad of ['0', '-3', '1.5', 'abc']) assert.equal((await getJson(`/entries/${bad}?workspace=el`)).status, 400, bad);
  });

  test('응답 시각은 ISO+Z(REST 공통 정규화)', async () => {
    const { json } = await getJson(`/entries/${ids[1]}?workspace=el`);
    assert.match(json.createdAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
  });
});
