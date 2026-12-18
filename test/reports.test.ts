// Report data layer (P1, plan 나): register_report / list_report_templates MCP
// tools + REST list/data endpoints (OPEN). Rendering moved to the hub-ui client
// (React native render of the block JSON) — there is no server-side HTML render
// to test here. The XSS guarantee is now a UI concern (JSX auto-escaping +
// react-markdown without raw HTML), so the backend only stores/returns data.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import sharp from 'sharp';
import type { FastifyInstance } from 'fastify';

import { REPORT_CATALOG } from '../src/reports/catalog';
import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  registerRegisterReport,
  registerListReportTemplates,
  registerListReports,
  registerGetReport,
} from '../src/tools/report';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerListReportTemplates,
  registerListReports,
  registerGetReport,
]);

let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: 'rep', project: 'p', laptop: 'a' });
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

// Every block type in one fixture (exercises the recursive zod schema).
const FULL = {
  title: 'All Blocks',
  meta: { tag: 'demo', date: '2026-06-20' },
  blocks: [
    { type: 'hero', title: 'H', stats: [{ value: '1', label: 'a', tone: 'teal' }] },
    {
      type: 'section',
      num: '01',
      title: 'Sec',
      desc: 'd',
      blocks: [
        { type: 'pillars', items: [{ icon: '📡', name: 'P', sub: 's' }] },
        { type: 'cards', items: [{ title: 'C', desc: 'x', badge: { text: 'ok', kind: 'done' } }] },
        { type: 'bullets', items: [{ text: 'b', subItems: ['si'] }] },
        { type: 'table', columns: ['A'], rows: [[{ text: 't', code: 'co' }], { cells: ['tinted'], tone: 'danger' }] },
        { type: 'callout', kind: 'warn', text: 'w' },
        { type: 'pipeline', steps: [{ label: 'L', name: 'N', desc: 'D' }] },
        { type: 'conclusion', title: 'End', body: ['p1', 'p2'] },
        { type: 'code', lang: 'bash', content: 'echo hi\nnpm run check' },
        { type: 'mermaid', content: 'graph TD; A-->B' },
        { type: 'progress', items: [{ label: 'P', sub: 's', value: 70, tone: 'teal' }, { label: 'Q', value: 5, tone: 'muted' }] },
        { type: 'disclosure', items: [{ summary: 'S', detail: ['d1', 'd2'], open: true }, { summary: 'S2', detail: 'd' }] },
        {
          type: 'chart',
          kind: 'bar',
          subTitle: 'bar',
          series: [
            { name: 's1', data: [1, 2, 3] },
            { name: 's2', data: [3, 2, 1], tone: 'red' },
          ],
          xLabels: ['a', 'b', 'c'],
          yAxis: { label: 'count', min: 0 },
          xAxisLabel: 'cat',
          legend: true,
          refLines: [{ axis: 'x', value: 1, label: 'mark' }],
        },
        { type: 'image', ref: 'img_fixture', alt: '스크린샷', caption: '**그림** 캡션', maxWidth: 600, align: 'center' },
        { type: 'railPipeline', subTitle: 'flow', steps: [{ name: 'NN', desc: 'd', tone: 'neutral' }, { name: 'MCTS', tone: 'good', badge: { text: 'core', tone: 'accent' } }] },
        { type: 'branchCompare', columns: [{ header: 'A', tone: 'accent', tag: 'fn()', body: 'x' }, { header: 'B', tone: 'good', body: ['p1', 'p2'] }] },
        { type: 'defGrid', items: [{ term: 'T', value: 'V', sub: 's' }] },
        { type: 'spotlight', title: 'Trap', tone: 'danger', body: ['lead'], path: ['a', 'b'] },
      ],
    },
  ],
};

describe('register_report + list_report_templates (MCP)', () => {
  test('list_report_templates returns catalog with blocks + enums', async () => {
    const cat = await call('list_report_templates', {});
    assert.ok(Array.isArray(cat.blocks) && cat.blocks.length >= 9);
    assert.ok(cat.enums && Array.isArray(cat.enums.badgeKind));
  });

  test('register_report stores valid data and returns a path', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'My Report',
      from_agent_id: 'rep-p-a',
      blocks: FULL.blocks,
      meta: FULL.meta,
    });
    assert.ok(Number.isInteger(r.id));
    assert.equal(r.path, `/reports/${r.id}`);
  });

  test('every catalog sample is a valid payload (one per block, no dup)', async () => {
    const types: string[] = REPORT_CATALOG.samples.map((s) => s.type);
    // samples model each block's shape exactly once — no monolithic example, no dup
    assert.equal(new Set(types).size, types.length, 'samples must not duplicate a block type');
    for (const b of REPORT_CATALOG.blocks) {
      assert.ok(types.includes(b.type), `missing sample for block "${b.type}"`);
    }
    // each sample validates + stores on its own
    for (const sample of REPORT_CATALOG.samples) {
      const r = await call('register_report', {
        workspace: 'rep',
        title: `sample:${sample.type}`,
        blocks: [sample],
      });
      assert.ok(Number.isInteger(r.id), `sample "${sample.type}" should validate`);
    }
  });

  test('rejects invalid block data', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'Bad',
      blocks: [{ type: 'nope', foo: 1 }],
    });
    assert.ok(r.error, 'expected validation error');
  });

  test('rejects an invalid meta.layout (enum)', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'Bad Layout',
      blocks: [{ type: 'callout', kind: 'info', text: 'hi' }],
      meta: { layout: 'sidebar' }, // only 'full' | 'plain' allowed
    });
    assert.ok(r.error, 'invalid meta.layout must be rejected');
  });

  test('rejects unknown workspace', async () => {
    const r = await call('register_report', {
      workspace: 'ghost',
      title: 'X',
      blocks: [{ type: 'callout', kind: 'info', text: 'hi' }],
    });
    assert.ok(r.error);
  });

  test('list_reports + get_report find and read a registered report', async () => {
    const reg = await call('register_report', {
      workspace: 'rep',
      name: 'updatable',
      from_agent_id: 'rep-p-a',
      title: 'Updatable v1',
      blocks: [{ type: 'callout', kind: 'info', text: 'v1' }],
    });
    // list_reports surfaces it, project derived from the agent, filterable by agent
    const list = await call('list_reports', { workspace: 'rep', from_agent_id: 'rep-p-a' });
    const found = list.reports.find((r: { name: string | null }) => r.name === 'updatable');
    assert.ok(found, 'list_reports should surface the registered report');
    assert.equal(found.project, 'p', 'project derived from the registering agent');
    assert.equal(found.agentId, 'rep-p-a');
    // get_report by (workspace, name) returns the block content
    const byName = await call('get_report', { workspace: 'rep', name: 'updatable' });
    assert.equal(byName.title, 'Updatable v1');
    assert.equal(byName.blocks[0].text, 'v1');
    // get_report by id
    const byId = await call('get_report', { id: reg.id });
    assert.equal(byId.id, reg.id);
    // update = re-register same name; get_report returns the new latest
    await call('register_report', {
      workspace: 'rep',
      name: 'updatable',
      from_agent_id: 'rep-p-a',
      title: 'Updatable v2',
      blocks: [{ type: 'callout', kind: 'info', text: 'v2' }],
    });
    const latest = await call('get_report', { workspace: 'rep', name: 'updatable' });
    assert.equal(latest.title, 'Updatable v2');
    assert.equal(latest.blocks[0].text, 'v2');
    // missing → error
    assert.ok((await call('get_report', { id: 999999 })).error);
  });
});

describe('editorial theme + structural blocks (paper-era)', () => {
  test('accepts meta.theme "paper" and round-trips it (MCP + REST)', async () => {
    const reg = await call('register_report', {
      workspace: 'rep',
      title: 'Paper Report',
      blocks: [{ type: 'hero', title: 'H' }],
      meta: { theme: 'paper', layout: 'plain' },
    });
    assert.ok(Number.isInteger(reg.id));
    const got = await call('get_report', { id: reg.id });
    assert.equal(got.meta.theme, 'paper');
    assert.equal(got.meta.layout, 'plain');
    const res = await app.inject({ method: 'GET', url: `/reports/${reg.id}` });
    assert.equal(res.json().meta.theme, 'paper');
  });

  test('rejects an invalid meta.theme (enum)', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'Bad Theme',
      blocks: [{ type: 'callout', kind: 'info', text: 'x' }],
      meta: { theme: 'light' }, // only 'dark' | 'paper'
    });
    assert.ok(r.error, 'invalid meta.theme must be rejected');
  });

  test('callout accepts new good / acc kinds; rejects unknown kind', async () => {
    const ok = await call('register_report', {
      workspace: 'rep',
      title: 'Callouts',
      blocks: [
        { type: 'callout', kind: 'good', text: 'g' },
        { type: 'callout', kind: 'acc', text: 'a' },
      ],
    });
    assert.ok(Number.isInteger(ok.id));
    const bad = await call('register_report', {
      workspace: 'rep',
      title: 'Bad Callout',
      blocks: [{ type: 'callout', kind: 'nope', text: 'x' }],
    });
    assert.ok(bad.error, 'unknown callout kind must be rejected');
  });

  test('table row accepts both bare-array and {cells,tone} shapes', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'Toned Table',
      blocks: [
        {
          type: 'table',
          columns: ['A', 'B'],
          rows: [
            ['plain', 'row'], // back-compat bare cell array
            { cells: ['tinted', { text: 'x' }], tone: 'danger' }, // toned object row
          ],
        },
      ],
    });
    assert.ok(Number.isInteger(r.id), 'mixed row shapes should validate + store');
  });

  test('the 4 structural blocks validate with tones + round-trip via GET', async () => {
    const blocks = [
      { type: 'railPipeline', steps: [{ name: 'NN', tone: 'neutral' }, { name: 'MCTS', tone: 'good', badge: { text: 'core', tone: 'accent' } }] },
      { type: 'branchCompare', columns: [{ header: 'A', tone: 'accent', tag: 'fn()', body: 'x' }, { header: 'B', tone: 'good', body: ['p1', 'p2'] }] },
      { type: 'defGrid', items: [{ term: 'T', value: 'V', sub: 's' }] },
      { type: 'spotlight', title: 'Trap', tone: 'danger', body: ['lead'], path: ['step a', 'step b'] },
    ];
    const reg = await call('register_report', { workspace: 'rep', title: 'Structural', blocks });
    assert.ok(Number.isInteger(reg.id));
    const res = await app.inject({ method: 'GET', url: `/reports/${reg.id}` });
    assert.equal(res.statusCode, 200);
    const got = res.json().blocks;
    assert.equal(got.length, 4);
    assert.equal(got[0].type, 'railPipeline');
    assert.equal(got[3].type, 'spotlight');
    assert.equal(got[3].path.length, 2);
  });

  test('rejects an invalid semantic tone on a structural block', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'Bad Tone',
      blocks: [{ type: 'spotlight', body: 'x', tone: 'rainbow' }],
    });
    assert.ok(r.error, 'unknown semantic tone must be rejected');
  });
});

describe('report REST data routes (open, JSON)', () => {
  test('GET /reports/:id returns the block JSON (no token)', async () => {
    const reg = await call('register_report', {
      workspace: 'rep',
      title: 'Served Report',
      blocks: [{ type: 'callout', kind: 'info', text: 'hello' }],
      meta: { tag: 'demo', date: '2026-06-20' },
    });

    const res = await app.inject({ method: 'GET', url: `/reports/${reg.id}` });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /application\/json/);
    const body = res.json();
    assert.equal(body.id, reg.id);
    assert.equal(body.title, 'Served Report');
    assert.equal(body.workspaceId, 'rep');
    assert.equal(body.meta.tag, 'demo');
    assert.ok(Array.isArray(body.blocks) && body.blocks.length === 1);
    assert.equal(body.blocks[0].type, 'callout');
    assert.equal(body.blocks[0].text, 'hello');
  });

  test('GET /reports/:id → 404 for missing', async () => {
    const res = await app.inject({ method: 'GET', url: '/reports/999999' });
    assert.equal(res.statusCode, 404);
  });

  test('GET /reports/:id → 400 for non-numeric id', async () => {
    const res = await app.inject({ method: 'GET', url: '/reports/abc' });
    assert.equal(res.statusCode, 400);
  });

  test('GET /workspaces/:ws/reports lists reports (no token)', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(res.statusCode, 200);
    const list = res.json().data;
    assert.ok(Array.isArray(list));
    assert.ok(list.length >= 1);
    // list is metadata only — no block payload
    assert.ok(!('blocks' in list[0]));
    assert.ok('title' in list[0] && 'createdAt' in list[0]);
  });

  test('GET /workspaces/:ws/reports derives project from the registering agent', async () => {
    // agent 'rep-p-a' (registered in before()) has project_id 'p'
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      title: 'Agent-linked report',
      blocks: [{ type: 'callout', kind: 'info', text: 'x' }],
    });
    const list = (await app.inject({ method: 'GET', url: '/workspaces/rep/reports' })).json().data;
    const linked = list.find((x: { agentId: string | null }) => x.agentId === 'rep-p-a');
    assert.ok(linked, 'a report registered by rep-p-a should be listed');
    assert.equal(linked.project, 'p', 'project derived from agents.project_id');
    // an agent-less report is still listed (LEFT JOIN), with project = null
    const anon = list.find((x: { agentId: string | null }) => x.agentId === null);
    assert.ok(anon, 'an agent-less report should still appear');
    assert.equal(anon.project, null, 'agent-less report has null project');
  });

  test('same-name reports collapse to latest; /latest returns the newest', async () => {
    await call('register_report', {
      workspace: 'rep',
      name: 'rolling',
      title: 'Rolling v1',
      blocks: [{ type: 'callout', kind: 'info', text: 'v1' }],
    });
    const r2 = await call('register_report', {
      workspace: 'rep',
      name: 'rolling',
      title: 'Rolling v2',
      blocks: [{ type: 'callout', kind: 'info', text: 'v2' }],
    });
    assert.equal(r2.version, 2, 'register response reports the version count');

    // list collapses same-name reports to the latest only
    const list = (await app.inject({ method: 'GET', url: '/workspaces/rep/reports' })).json().data;
    const rolling = list.filter((x: { name: string | null }) => x.name === 'rolling');
    assert.equal(rolling.length, 1, 'only the latest rolling appears');
    assert.equal(rolling[0].id, r2.id);
    assert.equal(rolling[0].versions, 2);

    // /latest returns the newest version's full data
    const latest = await app.inject({ method: 'GET', url: '/workspaces/rep/reports/latest?name=rolling' });
    assert.equal(latest.statusCode, 200);
    assert.equal(latest.json().title, 'Rolling v2');
    assert.equal(latest.json().blocks[0].text, 'v2');

    // unknown name → 404, missing name → 400
    assert.equal(
      (await app.inject({ method: 'GET', url: '/workspaces/rep/reports/latest?name=ghost' })).statusCode,
      404,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/workspaces/rep/reports/latest' })).statusCode,
      400,
    );
  });
});

// Build a real raster image (sharp), shared across the upload tests.
async function makePng(w = 8, h = 6): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 12, g: 200, b: 224, alpha: 1 } } })
    .png()
    .toBuffer();
}

describe('report image upload + serving (POST/GET /images)', () => {
  test('uploads a valid PNG → image_id + dims; serves with nosniff + image mime', async () => {
    const png = await makePng();
    const up = await app.inject({
      method: 'POST',
      url: '/images',
      headers: { 'content-type': 'image/png' },
      payload: png,
    });
    assert.equal(up.statusCode, 200, up.body);
    const body = up.json();
    assert.match(body.image_id, /^img_[0-9a-f]{24}$/);
    assert.equal(body.mime, 'image/png');
    assert.equal(body.width, 8);
    assert.equal(body.height, 6);

    const get = await app.inject({ method: 'GET', url: `/images/${body.image_id}` });
    assert.equal(get.statusCode, 200);
    assert.equal(get.headers['content-type'], 'image/png');
    assert.equal(get.headers['x-content-type-options'], 'nosniff');
    assert.match(String(get.headers['cache-control']), /immutable/);
    // served bytes are a valid PNG (re-encoded)
    assert.equal(get.rawPayload[0], 0x89);
    assert.equal(get.rawPayload[1], 0x50);
  });

  test('rejects SVG bytes even with an image/png Content-Type (magic-byte gate)', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>x()</script></svg>');
    const res = await app.inject({
      method: 'POST',
      url: '/images',
      headers: { 'content-type': 'image/png' }, // lying Content-Type — must not matter
      payload: svg,
    });
    assert.equal(res.statusCode, 415, res.body);
    assert.match(res.json().error, /PNG\/JPEG\/WebP/);
  });

  test('rejects arbitrary non-image bytes', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/images',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from('not an image at all, just text'),
    });
    assert.equal(res.statusCode, 415);
  });

  test('empty body → 400 (distinct from 415 non-image)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/images',
      headers: { 'content-type': 'image/png' },
      payload: Buffer.alloc(0),
    });
    assert.equal(res.statusCode, 400, res.body);
  });

  test('re-encode neutralizes an appended polyglot payload', async () => {
    const MARK = 'POLYGLOT_<script>alert(1)</script>_MARKER';
    const polyglot = Buffer.concat([await makePng(), Buffer.from(MARK)]);
    const up = await app.inject({
      method: 'POST',
      url: '/images',
      headers: { 'content-type': 'image/png' },
      payload: polyglot,
    });
    assert.equal(up.statusCode, 200, up.body);
    const get = await app.inject({ method: 'GET', url: `/images/${up.json().image_id}` });
    // the stored/served bytes must NOT contain the appended marker
    assert.ok(!Buffer.from(get.rawPayload).includes(Buffer.from(MARK)), 'polyglot marker must be stripped');
  });

  test('identical bytes dedupe to the same id (idempotent)', async () => {
    const png = await makePng(10, 10);
    const a = await app.inject({ method: 'POST', url: '/images', headers: { 'content-type': 'image/png' }, payload: png });
    const b = await app.inject({ method: 'POST', url: '/images', headers: { 'content-type': 'image/png' }, payload: png });
    assert.equal(a.json().image_id, b.json().image_id);
    assert.equal(b.json().deduped, true);
  });

  test('GET /images/:id → 404 for missing', async () => {
    const res = await app.inject({ method: 'GET', url: '/images/img_doesnotexist000000000000' });
    assert.equal(res.statusCode, 404);
  });

  test('register_report accepts an image block (ref only, soft — no upload required)', async () => {
    const r = await call('register_report', {
      workspace: 'rep',
      title: 'With image',
      blocks: [{ type: 'image', ref: 'img_anything', alt: 'a', caption: 'c' }],
    });
    assert.ok(Number.isInteger(r.id), 'image block (ref-only) should validate + store');
  });
});

// ─── 즐겨찾기(★) — 리포트가 수십 장 쌓여 자주 보는 것을 매번 스크롤로 찾던 문제 ──
describe('reports — favorites (★, name 기준)', () => {
  const FAV = 'fav-target';
  // 목록 라우트가 주는 행의 실제 모양에 맞춘다(src/api/routes/reports.ts 의 SELECT + REPORT_MARK_COLS):
  // id·name 은 항상 오고, favorite/closed 는 SQLite 가 0|1 로 준다. 좁게 적어두면 아래에서
  // row.id·row.closed 를 읽을 때 타입이 막는다 — 실제로 그랬고, test/ 가 타입체크 밖이라 안 보였다.
  const findByName = (
    list: { id: number; name: string | null; favorite?: number | boolean; closed?: number | boolean }[],
    name: string,
  ) => list.find((r) => r.name === name);

  before(async () => {
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: FAV,
      title: '즐겨찾기 대상 v1',
      blocks: [{ type: 'hero', title: 'v1' }],
    });
  });

  test('기본은 favorite=0, PUT하면 1로 반영된다', async () => {
    const before0 = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(!!findByName(before0.json().data, FAV)?.favorite, false);

    const put = await app.inject({
      method: 'PUT',
      url: '/workspaces/rep/reports/favorites',
      payload: { name: FAV },
    });
    assert.equal(put.statusCode, 200);
    assert.equal(put.json().favorite, true);

    const after0 = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(!!findByName(after0.json().data, FAV)?.favorite, true);
  });

  test('★은 name에 걸려 새 버전(재등록)에도 살아남는다', async () => {
    // 같은 name으로 재등록 = 새 행(새 id). id에 걸었다면 여기서 별이 풀렸을 것.
    const v2 = await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: FAV,
      title: '즐겨찾기 대상 v2',
      blocks: [{ type: 'hero', title: 'v2' }],
    });
    const res = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    const row = findByName(res.json().data, FAV);
    assert.equal(row?.id, v2.id, '목록은 최신 버전을 보여준다');
    assert.equal(!!row?.favorite, true, '새 버전에도 ★ 유지');
  });

  test('PUT은 멱등 — 두 번 눌러도 성공', async () => {
    const again = await app.inject({
      method: 'PUT',
      url: '/workspaces/rep/reports/favorites',
      payload: { name: FAV },
    });
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().favorite, true);
  });

  test('DELETE로 해제되고, 없는 별을 지워도 성공(멱등)', async () => {
    const del = await app.inject({
      method: 'DELETE',
      url: '/workspaces/rep/reports/favorites',
      payload: { name: FAV },
    });
    assert.equal(del.statusCode, 200);
    assert.equal(del.json().favorite, false);
    assert.equal(del.json().removed, 1);

    const res = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(!!findByName(res.json().data, FAV)?.favorite, false);

    const twice = await app.inject({
      method: 'DELETE',
      url: '/workspaces/rep/reports/favorites',
      payload: { name: FAV },
    });
    assert.equal(twice.statusCode, 200);
    assert.equal(twice.json().removed, 0, '없는 별 삭제는 0건이지만 성공');
  });

  test('name 누락 400 · 없는 워크스페이스 404', async () => {
    const noName = await app.inject({
      method: 'PUT',
      url: '/workspaces/rep/reports/favorites',
      payload: {},
    });
    assert.equal(noName.statusCode, 400);

    const noWs = await app.inject({
      method: 'PUT',
      url: '/workspaces/no-such-ws/reports/favorites',
      payload: { name: FAV },
    });
    assert.equal(noWs.statusCode, 404);
  });

  test('종료(closed) — 목록에서 빠지고, closed=only/include로 열람된다', async () => {
    const NAME = 'close-target';
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: NAME,
      title: '종료 대상 v1',
      blocks: [{ type: 'hero', title: 'v1' }],
    });

    const put = await app.inject({
      method: 'PUT',
      url: '/workspaces/rep/reports/closed',
      payload: { name: NAME },
    });
    assert.equal(put.statusCode, 200);
    assert.equal(put.json().closed, true);

    // 기본 목록에서 사라짐
    const def = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(findByName(def.json().data, NAME), undefined, '기본 목록에서 제외');

    // only / include 로는 보임 + closed 플래그
    const only = await app.inject({ method: 'GET', url: '/workspaces/rep/reports?closed=only' });
    assert.equal(!!findByName(only.json().data, NAME)?.closed, true);
    const inc = await app.inject({ method: 'GET', url: '/workspaces/rep/reports?closed=include' });
    assert.ok(findByName(inc.json().data, NAME), 'include면 함께 나옴');
  });

  test('종료한 name에 새 버전이 등록되면 자동 복귀한다 (무음 실패 방지)', async () => {
    const NAME = 'reopen-on-new-version';
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: NAME,
      title: '복귀 대상 v1',
      blocks: [{ type: 'hero', title: 'v1' }],
    });
    await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/closed', payload: { name: NAME } });
    const hidden = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(findByName(hidden.json().data, NAME), undefined, '종료 직후엔 숨김');

    // 같은 name으로 새 버전 등록 → closed_report_id보다 새 id가 커져 조건이 깨진다
    const v2 = await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: NAME,
      title: '복귀 대상 v2',
      blocks: [{ type: 'hero', title: 'v2' }],
    });
    const back = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    const row = findByName(back.json().data, NAME);
    assert.ok(row, '새 버전이 오면 다시 목록에 나타난다');
    assert.equal(row?.id, v2.id);
    assert.equal(!!row?.closed, false, 'closed 플래그도 풀린다');

    // 다시 종료하면 최신 id로 갱신되어 또 숨는다(재종료 가능)
    await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/closed', payload: { name: NAME } });
    const again = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(findByName(again.json().data, NAME), undefined, '재종료 후 다시 숨김');
  });

  test('종료 해제(DELETE)로 복원되고, 없는 종료를 지워도 성공(멱등)', async () => {
    const NAME = 'reopen-manual';
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: NAME,
      title: '수동 복원 대상',
      blocks: [{ type: 'hero', title: 'v1' }],
    });
    await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/closed', payload: { name: NAME } });

    const del = await app.inject({
      method: 'DELETE',
      url: '/workspaces/rep/reports/closed',
      payload: { name: NAME },
    });
    assert.equal(del.statusCode, 200);
    assert.equal(del.json().closed, false);
    assert.equal(del.json().removed, 1);

    const back = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.ok(findByName(back.json().data, NAME), '복원 후 기본 목록에 다시 나옴');

    const twice = await app.inject({
      method: 'DELETE',
      url: '/workspaces/rep/reports/closed',
      payload: { name: NAME },
    });
    assert.equal(twice.json().removed, 0, '없는 종료 해제는 0건이지만 성공');
  });

  test('종료: name 누락 400 · 없는 워크스페이스 404 · 없는 리포트 404', async () => {
    const noName = await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/closed', payload: {} });
    assert.equal(noName.statusCode, 400);
    const noWs = await app.inject({
      method: 'PUT',
      url: '/workspaces/nope-ws/reports/closed',
      payload: { name: 'x' },
    });
    assert.equal(noWs.statusCode, 404);
    const noRep = await app.inject({
      method: 'PUT',
      url: '/workspaces/rep/reports/closed',
      payload: { name: 'no-such-report-name' },
    });
    assert.equal(noRep.statusCode, 404, '닫을 리포트가 없으면 404');
  });

  test('MCP list_reports도 종료본을 기본 제외 · include_hidden으로 포함', async () => {
    const NAME = 'mcp-closed-visibility';
    await call('register_report', {
      workspace: 'rep',
      from_agent_id: 'rep-p-a',
      name: NAME,
      title: 'MCP 가시성 대상',
      blocks: [{ type: 'hero', title: 'v1' }],
    });
    await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/closed', payload: { name: NAME } });

    const def = await call('list_reports', { workspace: 'rep' });
    assert.ok(
      !def.reports.some((r: { name: string | null }) => r.name === NAME),
      'MCP 기본 목록에서도 제외',
    );
    const inc = await call('list_reports', { workspace: 'rep', include_hidden: true });
    const row = inc.reports.find((r: { name: string | null }) => r.name === NAME);
    assert.ok(row, 'include_hidden이면 포함');
    assert.equal(!!row.closed, true, 'closed 플래그 노출');
  });

  test('워크스페이스 격리 — 같은 name이라도 다른 워크스페이스는 안 켜진다', async () => {
    await call('register_agent', { workspace: 'rep2', project: 'p', laptop: 'a' });
    await call('register_report', {
      workspace: 'rep2',
      from_agent_id: 'rep2-p-a',
      name: FAV,
      title: '다른 워크스페이스 동명 리포트',
      blocks: [{ type: 'hero', title: 'other' }],
    });
    await app.inject({ method: 'PUT', url: '/workspaces/rep/reports/favorites', payload: { name: FAV } });

    const other = await app.inject({ method: 'GET', url: '/workspaces/rep2/reports' });
    assert.equal(!!findByName(other.json().data, FAV)?.favorite, false, 'rep2는 영향 없음');
    const mine = await app.inject({ method: 'GET', url: '/workspaces/rep/reports' });
    assert.equal(!!findByName(mine.json().data, FAV)?.favorite, true);
  });
});

describe('append-only — DB 트리거가 경로와 무관하게 강제한다 (drizzle/0023)', () => {
  // 정적 게이트(test/reports-append-only-gate.test.ts)는 **앱 코드**만 본다.
  // 여기는 sqlite3 셸·백필 스크립트처럼 앱을 우회하는 경로까지 막히는지를 본다.
  // 지키려는 것: `/reports/:id` 가 영구 고정 주소라는 계약 — 라이브 문서 101개가 이 주소를 참조한다.
  test('⭐ UPDATE 는 어떤 컬럼이든 거부된다', async () => {
    const r = await call('register_report', { workspace: 'rep', title: '불변', blocks: [{ type: 'callout', kind: 'info', text: 'x' }] });
    assert.ok(r.id, `셋업 실패: ${JSON.stringify(r)}`);
    for (const col of ['title', 'data', 'template', 'name']) {
      assert.throws(
        () => sqlite.prepare(`UPDATE reports SET ${col} = ? WHERE id = ?`).run('바뀜', r.id),
        /report_immutable/,
        `${col} 컬럼 UPDATE 가 통과했다 — 주소가 가변이 된다`,
      );
    }
    const after = sqlite.prepare('SELECT title FROM reports WHERE id = ?').get(r.id) as { title: string };
    assert.equal(after.title, '불변');
  });

  test('⭐ DELETE 도 거부된다 (목록에서 감추는 것은 종료로)', async () => {
    const r = await call('register_report', { workspace: 'rep', title: '삭제금지', blocks: [{ type: 'callout', kind: 'info', text: 'x' }] });
    assert.throws(() => sqlite.prepare('DELETE FROM reports WHERE id = ?').run(r.id), /report_delete_forbidden/);
    assert.ok(sqlite.prepare('SELECT id FROM reports WHERE id = ?').get(r.id), '삭제 금지인데 행이 사라졌다');
  });

  test('내용을 바꾸는 유일한 방법은 새 판 발행 — 옛 id 는 그대로 남는다', async () => {
    const v1 = await call('register_report', { workspace: 'rep', name: 'immutable-addr', title: 'v1', blocks: [{ type: 'callout', kind: 'info', text: 'first' }] });
    const v2 = await call('register_report', { workspace: 'rep', name: 'immutable-addr', title: 'v2', blocks: [{ type: 'callout', kind: 'info', text: 'second' }] });
    assert.notEqual(v1.id, v2.id, '새 판이 같은 행을 덮었다');
    const old = sqlite.prepare('SELECT title, data FROM reports WHERE id = ?').get(v1.id) as { title: string; data: string };
    assert.equal(old.title, 'v1');
    assert.ok(old.data.includes('first'), '옛 판의 본문이 바뀌었다');
  });
});

// ─── get_report 읽기 창 ─────────────────────────────────────────────────────
// **쓰기 한도와 읽기 한도가 다르다.** register_report 는 16MB 까지 받는데(길이 검사 없음),
// get_report 는 ok() 가 pretty-print 한 결과를 MCP 클라이언트가 **토큰 한도**로 통째로 거부했다(그때 판 — 지금 판은 5만 자를 넘으면 파일로).
// 라이브 실측(2026-09-10): 49,728자 성공 · 60,695자 거부 · 88,491자 거부 → 경계는 그 사이.
// 그래서 임계(REPORT_SAFE_CHARS, 기본 40,000)를 넘으면 **0건이 아니라 색인**을 준다.
describe('get_report — 읽기 창 (등록은 됐는데 못 읽는 상태를 없앤다)', () => {
  const WS = 'rw';
  const small = (n: number) => ({ type: 'section', num: String(n), title: `섹션 ${n}`, blocks: [] });
  /** 임계를 확실히 넘기는 블록 — pretty-print 기준이라 넉넉히 만든다. */
  const fat = (n: number) => ({ type: 'section', num: String(n), title: `무거운 ${n}`, blocks: [
    { type: 'callout', kind: 'info', text: '가'.repeat(9000) },
  ] });

  before(async () => {
    await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
    await call('register_report', { workspace: WS, title: '작은 것', name: 'rw-small', blocks: [small(1), small(2), small(3)] });
    await call('register_report', {
      workspace: WS, title: '큰 것', name: 'rw-big',
      blocks: [small(0), fat(1), fat(2), fat(3), fat(4), fat(5)],
    });
  });

  const get = (args: Record<string, unknown>) => call('get_report', args) as Promise<Record<string, unknown>>;
  const idOf = async (name: string) =>
    ((await call('get_report', { workspace: WS, name, blocks_only: true })) as { id: number }).id;

  test('기본 동작은 그대로다 — 작은 리포트는 통째로 (회귀 방지)', async () => {
    const r = await get({ workspace: WS, name: 'rw-small' });
    assert.equal((r.blocks as unknown[]).length, 3, '블록이 그대로 와야 한다');
    assert.equal(r.partial, undefined, '작은 것에 partial 을 달면 안 된다');
    assert.equal(r.too_large, undefined);
    assert.equal((r.blocks as { type: string }[])[0].type, 'section', '블록이 감싸이지 않은 원형이어야 한다');
  });

  test('⭐ 임계를 넘으면 0건이 아니라 **색인**이 온다 (거부당할 응답을 보내지 않는다)', async () => {
    const r = await get({ workspace: WS, name: 'rw-big' });
    assert.equal(r.too_large, true, '임계 초과를 사실대로 말해야 한다');
    assert.equal(r.partial, true);
    assert.equal(r.mode, 'index');
    assert.equal(r.blocks, undefined, '⛔ 부분인데 blocks 키를 주면 통째로 받은 줄 안다');
    const idx = r.block_index as { i: number; type: string; size: number }[];
    assert.equal(idx.length, 6, '총 블록 수만큼 색인이 와야 한다');
    assert.equal(r.total_blocks, 6);
    assert.ok((r.rendered_size as number) > (r.limit as number), '왜 걸렸는지 수로 보여야 한다');
    assert.match(String(r.note), /blocks=\[/, '다음에 무엇을 부를지 알려야 한다');
  });

  test('⭐ 색인은 본문보다 훨씬 작다 — 그게 색인의 존재 이유다', async () => {
    const idxRes = await get({ workspace: WS, name: 'rw-big', blocks_only: true });
    const full = JSON.stringify(await get({ workspace: WS, name: 'rw-big', blocks: [0, 1, 2, 3, 4, 5] }), null, 2).length;
    const idx = JSON.stringify(idxRes, null, 2).length;
    assert.ok(idx * 5 < full, `색인 ${idx} 이 본문 ${full} 의 1/5 미만이어야 한다`);
  });

  test('blocks_only 는 색인만 준다 (임계와 무관하게)', async () => {
    const r = await get({ workspace: WS, name: 'rw-small', blocks_only: true });
    assert.equal(r.mode, 'index');
    assert.equal(r.blocks, undefined);
    assert.equal((r.block_index as unknown[]).length, 3);
    assert.equal(r.too_large, undefined, '작은 것을 too_large 로 표시하면 거짓이다');
  });

  test('blocks=[...] 는 고른 것만 준다', async () => {
    const r = await get({ workspace: WS, name: 'rw-small', blocks: [2, 0] });
    const picked = r.blocks as { i: number; block: { num: string } }[];
    assert.deepEqual(picked.map((b) => b.i), [2, 0], '요청한 순서를 지킨다');
    assert.equal(picked[0].block.num, '3');
    assert.equal(r.total_blocks, 3, '전체가 몇 개인지 함께 말해야 부분임을 안다');
  });

  test('⛔ 범위 밖 인덱스를 조용히 버리지 않는다 — unmatched 는 빈 배열이라도 항상 온다', async () => {
    const bad = await get({ workspace: WS, name: 'rw-small', blocks: [0, 99, -1] });
    assert.deepEqual(bad.unmatched, [99, -1]);
    assert.equal((bad.blocks as unknown[]).length, 1);
    const good = await get({ workspace: WS, name: 'rw-small', blocks: [0] });
    assert.deepEqual(good.unmatched, [], '빈 배열도 실어야 호출자가 확인을 건너뛰지 않는다');
  });

  test('⭐⭐ 부분 응답을 그대로 재등록하면 **거부된다** (절반짜리 판이 조용히 발행되지 않는다)', async () => {
    const part = await get({ workspace: WS, name: 'rw-small', blocks: [0] });
    const back = await call('register_report', {
      workspace: WS, title: '되먹임', name: 'rw-small', blocks: part.blocks as unknown[],
    });
    assert.equal((back as { error?: string }).error, 'validation_failed',
      '{i, block} 래핑이 시끄럽게 실패시켜야 한다 — 조용히 통과하면 나머지 블록이 사라진다');
    const still = await get({ workspace: WS, name: 'rw-small' });
    assert.equal((still.blocks as unknown[]).length, 3, '원본은 그대로여야 한다');
  });

  test('id 로도 name 으로도 같은 창이 걸린다', async () => {
    const byId = await get({ id: await idOf('rw-big') });
    assert.equal(byId.too_large, true);
  });
});

// M6(리포트 #2211 "3차 코드 점검" 01 절 · 11-12) — 목록이 상한(clampLimit · 최대 500)에서 **조용히** 잘렸다: `{data}` 만 줘서
// 대시보드(limit=500)는 오래된 줄(★ 포함)이 빠진 것도, 칩 수가 잘린 목록의 수라는 것도 몰랐다(가장 큰 워크스페이스 401 줄 · 2 ~ 3주).
// `/agents/:id/conversations` 의 규칙 그대로 — 잘리면 잘렸다고 말한다: total(같은 거르개 · 자르기 전) · limit(적용된 값) ·
// truncated 를 **늘** 싣는다(false 여도) · data 칸은 그대로.
describe('M6 — 리포트 목록이 잘리면 잘렸다고 말한다', () => {
  const WS6 = 'rep6';
  const list = async (q = '') => {
    const r = await app.inject({ method: 'GET', url: `/workspaces/${WS6}/reports${q}` });
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as { data: Record<string, unknown>[]; total: number; limit: number; truncated: boolean };
  };

  before(async () => {
    await call('register_agent', { workspace: WS6, project: 'p', laptop: 'a' });
    for (const n of [1, 2, 3, 4, 5]) {
      const r = await call('register_report', {
        workspace: WS6,
        from_agent_id: 'rep6-p-a',
        name: `m6-${n}`,
        title: `M6 ${n}`,
        blocks: [{ type: 'hero', title: `v${n}` }],
      });
      assert.ok(r.id, JSON.stringify(r));
    }
    // 같은 name 의 둘째 판은 한 줄(이름마다 최신 판) — total 도 한 번만 센다
    await call('register_report', { workspace: WS6, from_agent_id: 'rep6-p-a', name: 'm6-1', title: 'M6 1 v2', blocks: [{ type: 'hero', title: 'v2' }] });
    // 숨김 상태 하나 — 기본 목록(hide)에서 빠지고 total 에서도 빠진다
    const put = await app.inject({ method: 'PUT', url: `/workspaces/${WS6}/reports/closed`, payload: { name: 'm6-5' } });
    assert.equal(put.statusCode, 200, put.body);
  });

  test('⭐ 잘리면 total · limit · truncated=true — data 는 가장 새 limit 줄', async () => {
    const r = await list('?limit=2');
    assert.equal(r.data.length, 2);
    assert.equal(r.total, 4, '같은 거르개(기본 = 숨김 빼고) · 이름마다 한 줄로 센 전체');
    assert.equal(r.limit, 2);
    assert.equal(r.truncated, true);
    assert.deepEqual(r.data.map((d) => d.name), ['m6-1', 'm6-4'], '최신 id 부터(예전 순서)');
  });

  test('⭐ 안 잘리면 truncated=false 도 늘 싣는다 · 상한과 꼭 같은 수(limit = total)도 안 잘림', async () => {
    const all = await list();
    assert.equal(all.data.length, 4);
    assert.deepEqual([all.total, all.limit, all.truncated], [4, 100, false]);
    const exact = await list('?limit=4');
    assert.deepEqual([exact.data.length, exact.total, exact.truncated], [4, 4, false]);
  });

  test('total 은 그 요청의 거르개로 센다 — hidden=include · status=', async () => {
    const inc = await list('?hidden=include&limit=3');
    assert.deepEqual([inc.data.length, inc.total, inc.truncated], [3, 5, true]);
    const only = await list('?hidden=only');
    assert.deepEqual([only.data.length, only.total, only.truncated], [1, 1, false]);
    const active = await list('?status=active&limit=1');
    assert.deepEqual([active.data.length, active.total, active.truncated], [1, 4, true]);
  });

  test('data 칸은 그대로 — 머리에 새 칸 셋만 · 줄 모양은 예전과 같다', async () => {
    const r = await list('?limit=1');
    assert.deepEqual(Object.keys(r).sort(), ['data', 'limit', 'total', 'truncated']);
    const row = r.data[0];
    for (const k of ['id', 'workspaceId', 'name', 'title', 'template', 'createdAt', 'versions', 'favorite', 'status', 'hidden', 'stalled'])
      assert.ok(k in row, `줄 칸 ${k} 가 빠졌다`);
    for (const k of ['total', 'limit', 'truncated']) assert.equal(k in row, false, `줄에 ${k} 가 섞였다`);
    assert.equal(row.versions, 2, '판 수(이름마다)');
  });

  test('모르는 status 는 예전처럼 400(새 칸 없음)', async () => {
    const r = await app.inject({ method: 'GET', url: `/workspaces/${WS6}/reports?status=nope` });
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().total, undefined);
  });
});
