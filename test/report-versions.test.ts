// 리포트 버전 목록 (P2a) — `list_report_versions` MCP 툴 + GET .../reports/versions REST.
//
// ■ 왜 이 기능이 있나
// reports 는 append-only 다. 같은 name 으로 다시 등록하면 새 판이 INSERT 되고 옛 판은 그대로
// 남는다(DB 트리거가 UPDATE·DELETE 를 거부한다 — drizzle/0023). 그런데 list_reports 도
// get_report(workspace,name) 도 search_hub 도 전부 **최신본만** 준다. 즉 옛 판은 DB 에 있는데
// 도달 수단이 없었다.
//
// ■ ⭐ 왜 §1 이 맨 위인가
// API 정확성만 재는 통과선은 **`search_hub` 가 5/5 초록인 채로 실패한 것과 같은 모양**이 된다
// (정렬·필드·에러코드가 다 맞는데 정작 찾던 문서를 못 찾았다). 그래서 "찾던 것을 몇 콜에
// 찾는가"를 먼저 단언하고, 필드 계약은 그다음이다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  registerRegisterReport,
  registerGetReport,
  registerListReportVersions,
} from '../src/tools/report';
import { sqlite } from '../src/db';
import { listVersions, REPORT_COLS, VERSION_COLS } from '../src/reports/store';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerGetReport,
  registerListReportVersions,
]);

let app: FastifyInstance;

// 판별 가능한 본문 — 길이는 sizeChars 로, 내용은 marker 로 정한다.
// (랜덤 대신 결정적으로 만들어야 deltaPct 를 정확히 단언할 수 있다)
const body = (marker: string, sizeChars: number) => [
  {
    type: 'section',
    num: '01',
    title: `제목 ${marker}`,
    blocks: [{ type: 'bullets', items: [{ text: marker.repeat(sizeChars) }] }],
  },
];

/** 등록하고 새 판의 id 를 돌려준다. */
async function publish(ws: string, name: string, marker: string, size: number, tag: string | null) {
  const r = await call('register_report', {
    workspace: ws,
    name,
    title: `문서 ${marker}`,
    blocks: body(marker, size),
    ...(tag === null ? {} : { meta: { tag } }),
  });
  assert.ok(r.id, `셋업이 조용히 실패했다: ${JSON.stringify(r)}`); // 셋업 결과를 단언한다
  return r.id as number;
}

// 발행 순서대로 id 를 기억한다(테스트는 id 를 하드코딩하지 않는다 — 실행마다 달라진다).
let idV1 = 0, idV2 = 0, idV3 = 0, idV4 = 0;

before(async () => {
  await call('register_agent', { workspace: 'rv', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'rv2', project: 'p', laptop: 'a' });

  // 라이브에서 관측된 형태 그대로: 같은 tag 로 문구만 고친 판이 섞여 있고,
  // tag 가 바뀌는 지점이 저자가 선언한 단계 전환이다.
  idV1 = await publish('rv', 'plan', 'A', 100, 'v1'); // 최초판
  idV2 = await publish('rv', 'plan', 'B', 100, 'v1'); // 문구만 — 크기 동일(deltaPct 0)
  idV3 = await publish('rv', 'plan', 'C', 300, 'v2'); // 단계 전환 + 대폭 증가
  idV4 = await publish('rv', 'plan', 'D', 150, null); // tag 제거 = 값↔null 전환도 변화 · **크기는 줄었다**

  await publish('rv', 'other', 'X', 50, 'v1'); // 다른 묶음
  await publish('rv2', 'plan', 'Z', 50, 'v1'); // **다른 워크스페이스의 같은 name**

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

// §1 · §2 는 판마다 tag · tagChanged 를 보는 계약(대시보드 판 이력 패널 = REST 기본) — 그래서 detail="full" 로 부른다.
// MCP 기본(summary)은 §3 에서 따로 본다.
const versionsOf = async (ws = 'rv', name = 'plan') => call('list_report_versions', { workspace: ws, name, detail: 'full' });

// ─────────────────────────────────────────────────────────────────────────────
describe('§1 회수 시나리오 — 목표를 재는 것 (필드 계약보다 먼저)', () => {
  test('⭐ "이 문서의 최초 판을 열어라" → 2콜 안에 끝난다', async () => {
    // 콜 1
    const res = await versionsOf();
    const oldest = res.versions[res.versions.length - 1];
    // 콜 2
    const doc = await call('get_report', { id: oldest.id });

    assert.equal(oldest.id, idV1, '최초판이 목록의 맨 끝이어야 한다');
    assert.equal(doc.title, '문서 A');
    assert.match(JSON.stringify(doc.blocks), /AAAA/, '최초판의 실제 본문이 열려야 한다');
  });

  test('⭐ "#N 이 최신이던 시절의 내용" → 그 id 가 목록에 있고 그대로 열린다', async () => {
    // 라이브에서 실제로 관측된 참조 형태(#258 → #239): 옛 id 를 문서에서 주워 와 여는 경우.
    const res = await versionsOf();
    const ids = res.versions.map((v: { id: number }) => v.id);
    assert.ok(ids.includes(idV2), `옛 판 ${idV2} 가 목록에 없다 — 도달 수단이 없다는 뜻`);

    const doc = await call('get_report', { id: idV2 });
    assert.match(JSON.stringify(doc.blocks), /BBBB/, '그 시절 내용이 나와야 한다(최신본이 아니라)');
  });

  test('⭐ "단계가 바뀐 지점만" → tagChanged 로 마일스톤이 걸러진다', async () => {
    const res = await versionsOf();
    const milestones = res.versions
      .filter((v: { tagChanged: boolean }) => v.tagChanged)
      .map((v: { id: number }) => v.id);
    // v1(최초판) · v3(v1→v2) · v4(v2→null). v2 는 문구 수정이라 빠진다.
    assert.deepEqual(milestones, [idV4, idV3, idV1]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('§2 계약', () => {
  test('정렬은 id 내림차순 — 최신이 맨 위', async () => {
    const res = await versionsOf();
    assert.deepEqual(
      res.versions.map((v: { id: number }) => v.id),
      [idV4, idV3, idV2, idV1],
    );
    assert.equal(res.latestId, idV4);
    assert.equal(res.count, 4);
  });

  test('최초판은 tagChanged=true · deltaPct=null', async () => {
    const res = await versionsOf();
    const oldest = res.versions[3];
    assert.equal(oldest.id, idV1);
    assert.equal(oldest.tagChanged, true, '최초판은 항상 마일스톤이다');
    assert.equal(oldest.deltaPct, null, '비교 대상이 없으므로 null (0 이 아니다)');
  });

  test('tagChanged — 같으면 false, null 전환도 true', async () => {
    const res = await versionsOf();
    const [v4, v3, v2] = res.versions;
    assert.equal(v2.tagChanged, false, 'tag 가 v1 로 같으므로 문구 수정이다');
    assert.equal(v3.tagChanged, true, 'v1 → v2');
    assert.equal(v4.tagChanged, true, 'v2 → null 도 변화다');
    assert.equal(v4.tag, null);
    assert.equal(v2.tag, 'v1');
  });

  test('⭐ deltaPct 에는 부호가 있다 — 줄어든 판은 음수다', async () => {
    const res = await versionsOf();
    // 절대값이면 줄어든 판을 늘어난 것으로 읽는다. MCP 로 읽는 에이전트는 방향을 복구할
    // 장치가 없으므로(FE 와 달리) 값 자체가 방향을 담아야 한다.
    const [v4, v3, v2] = res.versions;
    assert.ok(v4.deltaPct < 0, `줄어든 판은 음수여야 한다 (실제 ${String(v4.deltaPct)})`);
    assert.ok(v4.size < v3.size, '픽스처 전제: v4 가 v3 보다 작다');
    assert.ok(v3.deltaPct > 0, '대폭 증가한 판은 양수');
    assert.equal(v2.deltaPct, 0, '같은 길이의 다른 내용이면 0 — null 이나 누락이 아니다');
  });

  test('메타 필드가 채워진다 (blocks 수 · size · title)', async () => {
    const res = await versionsOf();
    for (const v of res.versions) {
      assert.equal(typeof v.title, 'string');
      assert.equal(v.blocks, 1, 'json_array_length 가 블록 수를 센다');
      assert.ok(v.size > 0);
      assert.equal(typeof v.createdAt, 'string');
    }
  });

  test('응답에 data 본문이 실리지 않는다 (폴링 사고 방지)', async () => {
    // 26판·67KB 그룹 실측에서 data 를 실으면 조회가 배로 느려진다. 필드가 조용히
    // 되살아나는 것을 여기서 막는다 — 이 API 와 MCP 는 한 프로세스를 공유한다.
    const res = await versionsOf();
    for (const v of res.versions) {
      assert.equal(v.data, undefined, 'data 를 응답에 실으면 안 된다');
    }
  });

  test('없는 name → report_not_found · 없는 워크스페이스 → workspace_not_found', async () => {
    assert.equal((await versionsOf('rv', 'nope')).error, 'report_not_found');
    assert.equal((await versionsOf('nows', 'plan')).error, 'workspace_not_found');
  });

  test('⭐ 워크스페이스 격리 — 같은 name 이 다른 앱에 있어도 안 섞인다', async () => {
    const a = await versionsOf('rv', 'plan');
    const b = await versionsOf('rv2', 'plan');
    assert.equal(a.count, 4);
    assert.equal(b.count, 1, 'rv2 의 plan 은 1판뿐이다');
    const overlap = a.versions
      .map((v: { id: number }) => v.id)
      .filter((id: number) => b.versions.some((w: { id: number }) => w.id === id));
    assert.deepEqual(overlap, [], '두 워크스페이스의 판이 겹치면 격리가 깨진 것이다');
  });

  test('종료(closed)된 문서도 버전 목록은 나온다', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: '/workspaces/rv/reports/closed',
      payload: { name: 'plan' },
    });
    assert.equal(put.statusCode, 200);
    assert.equal(put.json().closed, true);

    const res = await versionsOf();
    assert.equal(res.count, 4, '종료는 목록에서 감추는 상태지 이력과 무관하다');

    await app.inject({ method: 'DELETE', url: '/workspaces/rv/reports/closed', payload: { name: 'plan' } });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('§2b REST — GET /workspaces/:ws/reports/versions', () => {
  test('MCP 와 같은 판 목록을 준다', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions?name=plan' });
    assert.equal(res.statusCode, 200);
    const payload = res.json();
    assert.equal(payload.workspace, 'rv');
    assert.equal(payload.name, 'plan');
    assert.equal(payload.count, 4);
    assert.deepEqual(
      payload.versions.map((v: { id: number }) => v.id),
      [idV4, idV3, idV2, idV1],
    );
    assert.equal(payload.versions[3].tagChanged, true);
    assert.equal(payload.versions[3].deltaPct, null);
  });

  test('name 누락 → 400 · 없는 name → 404 · 다른 워크스페이스 name → 404', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions' })).statusCode, 400);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions?name=nope' })).statusCode,
      404,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/workspaces/rv2/reports/versions?name=other' })).statusCode,
      404,
      'other 는 rv 에만 있다 — rv2 에서 보이면 격리가 깨진 것이다',
    );
  });

  test('/reports/latest 라우트를 가리지 않는다 (형제 경로 회귀)', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/latest?name=plan' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().id, idV4);
  });
});

// ────────────────────────────────────────────────────────────────────────
// 10-28 소유자 "최신판만 보여주고 나머지 판은 서머리 + 날짜만 · 판 선택 API · 대시보드 기능(★)은 유지".
// 왜: 판마다 tag · blocks · length(data) · created_at(본문 뒤 칸)을 읽느라 판 목록이 그 name 의 본문을 전부 읽었다
// (라이브 139판 · 19MB name = 115ms — MCP 와 REST 가 함께 멈춘다). MCP 기본을 가볍게 · 대시보드(REST)는 full 그대로.
describe('§3 MCP 기본 = summary — 최신 판만 tag · blocks · 옛 판은 번호 · 날짜 · 제목 · 크기', () => {
  test('⭐ detail 을 안 주면 summary — 최신 판에만 tag · blocks · 옛 판엔 그 칸이 없다', async () => {
    const res = await call('list_report_versions', { workspace: 'rv', name: 'plan' });
    assert.equal(res.detail, 'summary');
    const [latest, ...older] = res.versions;
    assert.equal(latest.id, idV4);
    assert.ok('tag' in latest && 'blocks' in latest, '최신 판은 tag · blocks 를 싣는다');
    assert.equal(latest.tag, null, 'v4 는 tag 를 지웠다');
    assert.equal(latest.blocks, 1);
    for (const v of older) {
      assert.ok(!('tag' in v) && !('blocks' in v) && !('tagChanged' in v), `옛 판 #${v.id} 에 본문을 읽어야 하는 칸이 실렸다`);
      for (const k of ['id', 'version', 'title', 'createdAt', 'agentId', 'size', 'deltaPct']) assert.ok(k in v, `옛 판에 ${k} 가 없다`);
    }
    assert.match(res.note, /detail="full"/, '판마다 tag 가 필요할 때 가는 길을 알린다');
  });

  test('⭐ 판 번호 — 1 = 첫 판 · 최신 = 판 수 · 두 모드가 같다', async () => {
    for (const detail of ['summary', 'full']) {
      const res = await call('list_report_versions', { workspace: 'rv', name: 'plan', detail });
      assert.deepEqual(
        res.versions.map((v: { id: number; version: number }) => [v.id, v.version]),
        [[idV4, 4], [idV3, 3], [idV2, 2], [idV1, 1]],
        detail,
      );
    }
  });

  test('summary 도 deltaPct 는 앞 판 대비 · 부호 있음(full 과 같은 값)', async () => {
    const s = await call('list_report_versions', { workspace: 'rv', name: 'plan' });
    const f = await versionsOf();
    assert.deepEqual(
      s.versions.map((v: { deltaPct: number | null; size: number }) => [v.size, v.deltaPct]),
      f.versions.map((v: { deltaPct: number | null; size: number }) => [v.size, v.deltaPct]),
    );
  });

  test('이어 받기(before_id)에도 판 번호는 전체 목록 기준 그대로', async () => {
    const res = await call('list_report_versions', { workspace: 'rv', name: 'plan', before_id: idV3 });
    assert.deepEqual(
      res.versions.map((v: { id: number; version: number }) => [v.id, v.version]),
      [[idV2, 2], [idV1, 1]],
    );
  });

  test('size = 본문 바이트(UTF-8) — 한글이면 글자 수와 다르다', async () => {
    const id = await publish('rv', 'hangul', '가', 200, 'k');
    const stored = (sqlite.prepare('SELECT data FROM reports WHERE id = ?').get(id) as { data: string }).data;
    const res = await call('list_report_versions', { workspace: 'rv', name: 'hangul' });
    assert.equal(res.versions[0].size, Buffer.byteLength(stored, 'utf8'));
    assert.notEqual(res.versions[0].size, stored.length, '픽스처 전제: 한글이라 바이트 ≠ 글자');
  });

  test('⭐ summary 는 옛 판의 본문을 안 읽는다 — 목록 SQL 에 json 칸 · length(data) 가 없고 tag 는 최신 한 판만', () => {
    const seen: string[] = [];
    const spy = {
      prepare(sqlText: string) {
        seen.push(sqlText);
        return sqlite.prepare(sqlText);
      },
    };
    const out = listVersions(spy, 'rv', 'plan', 'summary');
    assert.equal(out.length, 4);
    const list = seen.find((q) => /ORDER BY id DESC/.test(q)) ?? '';
    assert.doesNotMatch(list, /json_|[^_]length\(data\)/, `목록 SQL 이 판마다 본문을 읽는다: ${list}`);
    const tagQ = seen.filter((q) => /json_extract/.test(q));
    assert.equal(tagQ.length, 1, '최신 판 tag 는 한 번만 읽는다');
    assert.match(tagQ[0], /WHERE id = \?/, 'tag 는 id 하나로만 읽는다');
    // full 도 크기는 바이트(octet_length) — 글자 세기(length) 로 본문을 한 번 더 읽지 않는다
    seen.length = 0;
    listVersions(spy, 'rv', 'plan', 'full');
    assert.doesNotMatch(seen.join('\n'), /[^_]length\(data\)/);
  });
});

describe('§4 판 선택 — get_report(workspace, name, version)', () => {
  test('⭐ version=1 = 첫 판 · version=판 수 = 최신본 · 그 판의 본문이 열린다', async () => {
    const first = await call('get_report', { workspace: 'rv', name: 'plan', version: 1 });
    assert.equal(first.id, idV1);
    assert.match(JSON.stringify(first.blocks), /AAAA/);
    const last = await call('get_report', { workspace: 'rv', name: 'plan', version: 4 });
    assert.equal(last.id, idV4);
    const third = await call('get_report', { workspace: 'rv', name: 'plan', version: 3 });
    assert.equal(third.id, idV3);
  });

  test('목록의 version 을 그대로 넣으면 그 판이 열린다(두 툴의 번호가 같다)', async () => {
    const res = await call('list_report_versions', { workspace: 'rv', name: 'plan' });
    for (const v of res.versions) {
      const doc = await call('get_report', { workspace: 'rv', name: 'plan', version: v.version });
      assert.equal(doc.id, v.id, `version ${v.version}`);
    }
  });

  test('범위 밖 → version_not_found(판 수와 함께) · 없는 name → report_not_found', async () => {
    const r = await call('get_report', { workspace: 'rv', name: 'plan', version: 5 });
    assert.equal(r.error, 'version_not_found');
    assert.equal(r.count, 4);
    assert.equal((await call('get_report', { workspace: 'rv', name: 'plan', version: 0 })).error, 'version_not_found');
    assert.equal((await call('get_report', { workspace: 'rv', name: 'nope', version: 1 })).error, 'report_not_found');
  });

  test('version 은 workspace + name 과만 — id 와 함께 · name 없이는 거절', async () => {
    assert.equal((await call('get_report', { id: idV2, version: 1 })).error, 'version_needs_name');
    assert.equal((await call('get_report', { workspace: 'rv', version: 1 })).error, 'version_needs_name');
  });

  test('version 없이는 예전 그대로 — name 이면 최신본', async () => {
    assert.equal((await call('get_report', { workspace: 'rv', name: 'plan' })).id, idV4);
  });
});

describe('§5 REST — 대시보드는 full 그대로 · ?detail · latest?version', () => {
  test('⭐ /versions 기본 = full — 판마다 tag · tagChanged(★ 마일스톤) 그대로', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions?name=plan' });
    const p = res.json();
    assert.equal(p.detail, 'full');
    for (const v of p.versions) assert.ok('tag' in v && 'tagChanged' in v && 'blocks' in v, `#${v.id}`);
    assert.deepEqual(
      p.versions.filter((v: { tagChanged: boolean }) => v.tagChanged).map((v: { id: number }) => v.id),
      [idV4, idV3, idV1],
    );
  });

  test('?detail=summary = MCP 기본과 같은 꼴 · 모르는 값 → 400', async () => {
    const s = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions?name=plan&detail=summary' });
    const p = s.json();
    assert.equal(p.detail, 'summary');
    assert.ok('tag' in p.versions[0]);
    assert.ok(!('tag' in p.versions[1]));
    const mcp = await call('list_report_versions', { workspace: 'rv', name: 'plan' });
    assert.deepEqual(p.versions, mcp.versions, 'REST 와 MCP 가 같은 함수를 부른다');
    const bad = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/versions?name=plan&detail=all' });
    assert.equal(bad.statusCode, 400);
  });

  test('/latest?version=N → 그 판 · 범위 밖 404(판 수) · 잘못된 값 400', async () => {
    const one = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/latest?name=plan&version=1' });
    assert.equal(one.statusCode, 200);
    assert.equal(one.json().id, idV1);
    const out = await app.inject({ method: 'GET', url: '/workspaces/rv/reports/latest?name=plan&version=9' });
    assert.equal(out.statusCode, 404);
    assert.equal(out.json().count, 4);
    for (const v of ['0', 'abc', '1.5', '-1']) {
      assert.equal((await app.inject({ method: 'GET', url: `/workspaces/rv/reports/latest?name=plan&version=${v}` })).statusCode, 400, v);
    }
    assert.equal((await app.inject({ method: 'GET', url: '/workspaces/rv/reports/latest?name=nope&version=1' })).statusCode, 404);
  });
});

describe('§6 색인(drizzle/0037) — 날짜는 색인에서 · 최신본은 정렬 없이', () => {
  const plan = (q: string) =>
    (sqlite.prepare(`EXPLAIN QUERY PLAN ${q}`).all('rv', 'plan') as { detail: string }[]).map((r) => r.detail).join(' / ');

  test('새 색인이 있고 옛 (workspace_id, name) 색인은 없다', () => {
    const names = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'reports'").all() as { name: string }[]).map((r) => r.name);
    assert.ok(names.includes('idx_reports_ws_name_id_created'), names.join(','));
    assert.ok(!names.includes('idx_reports_ws_name'), '옛 색인이 남으면 SQLite 가 그것을 골라 날짜를 본문에서 읽는다');
  });

  test('⭐ 판 목록은 새 색인 · 정렬 단계 없음 / 최신본(본문 포함)도 정렬 단계 없음', () => {
    const list = plan(`SELECT ${VERSION_COLS} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC`);
    assert.match(list, /idx_reports_ws_name_id_created/, list);
    assert.doesNotMatch(list, /TEMP B-TREE/, list);
    // (workspace_id, name, created_at) 만 두면 여기가 TEMP B-TREE 가 되어 그 name 의 판 본문을 전부 읽는다(사본 2.8 → 30ms)
    const latest = plan(`SELECT ${REPORT_COLS} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT 1`);
    assert.doesNotMatch(latest, /TEMP B-TREE/, latest);
  });
});
