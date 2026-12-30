// 리포트 이미지 — 총량 상한 · 고아 통계(2026-10-23 · src/reports/image-stats.ts · 백로그 hub-backlog #1435 §08).
//
// 고정하는 것:
//   A. 업로드 총량 상한 — 아래면 통과 · 딱 상한까지 통과 · 넘으면 507 storage_full(지금 총량 · 상한 · 이 그림 크기 · 정리 = 소유자)
//      + 아무것도 안 넣는다 · 같은 그림(같은 id) 재업로드는 상한을 넘어도 통과 · 성공 응답은 예전 그대로 · env 읽기(잘못된 값 = 기본)
//   B. 통계 — 고아 = 어느 판도 ref 로 안 가리킴 · 옛 판만 가리키면 고아 아님 · 섹션 안 ref 도 센다 · 글에만 적힌 id 는 따로 ·
//      없는 그림을 가리키는 ref · 이름 없는 리포트는 그 판이 최신본 · 읽기만 한다(readonly 핸들로도 돈다)
import './setup-testdb';

import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import {
  imageRefs,
  imageStats,
  reportImagesConfig,
  REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES,
} from '../src/reports/image-stats';

let app: FastifyInstance;
const ENV = 'REPORT_IMAGES_MAX_TOTAL_BYTES';
const savedEnv = process.env[ENV];

before(async () => {
  sqlite.prepare(`INSERT INTO workspaces (id, name) VALUES ('imgws', 'imgws')`).run();
  app = await buildApiApp();
  await app.ready();
});
after(async () => {
  await app?.close();
});
afterEach(() => {
  if (savedEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = savedEnv;
});

/** 실제 래스터(sharp) — 색이 다르면 바이트가 달라 id 가 다르다 */
let shade = 0;
async function png(w = 16, h = 12): Promise<Buffer> {
  shade++;
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: shade % 256, g: (shade * 7) % 256, b: 40 } } })
    .png()
    .toBuffer();
}
const upload = (payload: Buffer) =>
  app.inject({ method: 'POST', url: '/images?ws=imgws', headers: { 'content-type': 'image/png' }, payload });
const used = () => (sqlite.prepare('SELECT COALESCE(SUM(byte_size), 0) AS s FROM report_images').get() as { s: number }).s;
const count = () => (sqlite.prepare('SELECT COUNT(*) AS n FROM report_images').get() as { n: number }).n;

describe('A. 업로드 총량 상한', () => {
  test('env — 기본 256MB · 잘못된 값(0 · 음수 · 글자)은 기본 · 양수는 그대로', () => {
    assert.equal(REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES, 256 * 1024 * 1024);
    assert.equal(reportImagesConfig({}).maxTotalBytes, REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES);
    for (const bad of ['0', '-5', 'abc', '']) {
      assert.equal(reportImagesConfig({ [ENV]: bad }).maxTotalBytes, REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES, bad);
    }
    assert.equal(reportImagesConfig({ [ENV]: '12345' }).maxTotalBytes, 12345);
  });

  test('상한 아래면 통과 — 성공 응답은 예전과 같은 칸(새 칸 없음)', async () => {
    delete process.env[ENV];
    const res = await upload(await png());
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(Object.keys(res.json()), ['image_id', 'sha256', 'mime', 'width', 'height', 'byte_size', 'deduped']);
    assert.equal(res.json().deduped, false);
  });

  test('새 그림이 상한을 넘기면 507 storage_full — 지금 총량 · 이 그림 · 상한 · 정리 = 소유자 · 아무것도 안 넣는다', async () => {
    const before = used();
    const n = count();
    process.env[ENV] = String(before + 1); // 남은 자리 1B — 어떤 새 그림도 넘긴다
    const res = await upload(await png(20, 20));
    const body = res.json();
    assert.equal(res.statusCode, 507, res.body);
    assert.equal(body.code, 'storage_full');
    assert.equal(body.used_bytes, before);
    assert.equal(body.limit_bytes, before + 1);
    assert.ok(body.used_bytes + body.image_bytes > body.limit_bytes);
    assert.match(body.error, /총량 상한/);
    assert.match(body.error, /소유자/);
    assert.match(body.error, new RegExp(String(before)));
    assert.equal(count(), n, '넣지 않았다');
    assert.equal(used(), before);
  });

  test('딱 상한까지는 통과(넘을 때만 거절) · 한 바이트 모자라면 거절', async () => {
    const img = await png(24, 24);
    delete process.env[ENV];
    // 크기를 재려고 같은 바이트를 처리하는 다른 길이 없으니, 먼저 거절되는 상한으로 크기를 받아 온다
    process.env[ENV] = String(used() + 1);
    const probe = (await upload(img)).json();
    assert.equal(probe.code, 'storage_full');
    process.env[ENV] = String(probe.used_bytes + probe.image_bytes - 1);
    assert.equal((await upload(img)).statusCode, 507, '한 바이트 모자라다');
    process.env[ENV] = String(probe.used_bytes + probe.image_bytes);
    const ok = await upload(img);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(used(), probe.used_bytes + probe.image_bytes);
  });

  test('같은 그림(같은 id) 재업로드는 상한을 넘어도 통과 — 자리를 새로 차지하지 않는다', async () => {
    delete process.env[ENV];
    const img = await png(30, 10);
    const first = await upload(img);
    assert.equal(first.statusCode, 200);
    const n = count();
    process.env[ENV] = '1'; // 이미 넘쳤다
    const again = await upload(img);
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().image_id, first.json().image_id);
    assert.equal(again.json().deduped, true);
    assert.equal(count(), n);
    const fresh = await upload(await png(30, 10));
    assert.equal(fresh.statusCode, 507, '새 그림은 거절');
  });
});

describe('B. 통계 — 고아 · 옛 판만 · 깨진 ref', () => {
  const ids: Record<string, string> = {};
  let rep = 0;
  const report = (name: string | null, blocks: unknown[]) =>
    Number(
      sqlite
        .prepare(`INSERT INTO reports (workspace_id, template, name, title, data) VALUES ('imgws', 't', ?, ?, ?)`)
        .run(name, `r${++rep}`, JSON.stringify({ blocks })).lastInsertRowid,
    );
  const image = (ref: string) => ({ type: 'image', ref, alt: 'a' });

  before(async () => {
    delete process.env[ENV];
    for (const k of ['old', 'latest', 'nested', 'mention', 'orphan', 'unnamed']) {
      ids[k] = (await upload(await png(8, 8))).json().image_id;
    }
  });

  test('imageRefs — 섹션 안 · 어디에 묻혀 있든 image 블록의 ref', () => {
    const refs = imageRefs({ blocks: [{ type: 'section', title: 's', blocks: [{ type: 'section', title: 't', blocks: [image('img_a')] }] }, image('img_b'), { type: 'callout', text: 'img_c' }] });
    assert.deepEqual([...refs].sort(), ['img_a', 'img_b']);
  });

  test('옛 판만 가리키는 그림은 고아가 아니다 · 아무 판도 안 가리키면 고아 · 글에만 적힌 id 는 고아이되 따로 보인다', () => {
    const v1 = report('doc', [image(ids.old), image(ids.latest)]);
    const v2 = report('doc', [image(ids.latest), { type: 'section', title: 's', blocks: [image(ids.nested)] }]);
    const t = report(null, [image(ids.unnamed), { type: 'callout', text: `지난 그림은 /images/${ids.mention} 에` }, image('img_000000000000000000000000')]);

    const s = imageStats(sqlite);
    const row = (k: string) => s.rows.find((r) => r.id === ids[k])!;
    assert.deepEqual(row('old').refVersions, [v1]);
    assert.deepEqual(row('old').latestRefVersions, []);
    assert.deepEqual(row('latest').refVersions, [v1, v2]);
    assert.deepEqual(row('latest').latestRefVersions, [v2]);
    assert.deepEqual(row('nested').latestRefVersions, [v2], '섹션 안 ref 도 센다');
    assert.deepEqual(row('unnamed').latestRefVersions, [t], '이름 없는 리포트는 그 판이 최신본');
    assert.deepEqual(row('mention').mentionedIn, [t]);

    assert.ok(!s.orphans.includes(ids.old), '옛 판만 가리켜도 고아가 아니다');
    assert.ok(s.onlyOldVersions.includes(ids.old));
    assert.ok(!s.onlyOldVersions.includes(ids.latest));
    assert.ok(s.orphans.includes(ids.orphan));
    assert.ok(s.orphans.includes(ids.mention), '글에만 적힌 것은 ref 가 아니다(고아 · mentionedIn 으로 따로)');
    for (const k of ['latest', 'nested', 'unnamed']) assert.ok(!s.orphans.includes(ids[k]), k);
    // 칸반 카드에 붙은 그림은 어느 판도 안 가리켜도 고아가 아니다(0053)
    sqlite.prepare("INSERT INTO workspaces (id, name) VALUES ('img-kb', 'img-kb') ON CONFLICT DO NOTHING").run();
    const at = '2026-12-25T00:00:00.000Z';
    const card = Number(
      sqlite
        .prepare("INSERT INTO kanban_cards (workspace_id, title, why, lane, origin, created_by, created_at, updated_at, lane_at, touched_at, images) VALUES ('img-kb', 't', 'w', 'todo', 'user', 'user', ?, ?, ?, ?, ?)")
        .run(at, at, at, at, JSON.stringify([{ id: ids.orphan }])).lastInsertRowid,
    );
    const withCard = imageStats(sqlite);
    assert.deepEqual(withCard.rows.find((r) => r.id === ids.orphan)?.cards, [card]);
    assert.ok(!withCard.orphans.includes(ids.orphan), '카드에 붙은 그림');
    // 시나리오 오브젝트의 그림도(0055) — 옛 판만 가리켜도(시나리오의 옛 판이 그 그림으로 실행된다)
    const object = sqlite.prepare("INSERT INTO scenario_objects (workspace_id, name, version, agent_id, created_at, data) VALUES ('img-kb', 'grass', ?, 'a', ?, ?)");
    object.run(1, at, JSON.stringify({ name: 'grass', how: 'sheet', image: ids.mention, cell: [16, 16], poses: { idle: [[0, 0]] } }));
    object.run(2, at, JSON.stringify({ name: 'grass', how: 'pixels', palette: { a: '#102030' }, poses: { idle: [['a']] } }));
    const withObject = imageStats(sqlite);
    assert.deepEqual(withObject.rows.find((r) => r.id === ids.mention)?.objects, ['img-kb/grass']);
    assert.ok(!withObject.orphans.includes(ids.mention), '시나리오 오브젝트의 그림');
    // 웹앱 시나리오가 보이는 그림도 — 부품에 적은 번호든 값에 담긴 번호든, 어느 판이든
    assert.ok(withObject.onlyOldVersions.includes(ids.old));
    const app = sqlite.prepare("INSERT INTO scenarios (workspace_id, name, kind, version, created_at, updated_at) VALUES ('img-kb', 'map', 'app', 2, ?, ?)").run(at, at).lastInsertRowid;
    const version = sqlite.prepare("INSERT INTO scenario_versions (scenario_id, number, agent_id, created_at, title, places, objects, doc) VALUES (?, ?, 'a', ?, 't', 1, '{}', ?)");
    version.run(app, 1, at, JSON.stringify({ kind: 'app', data: { pic: ids.old }, screens: [] }));
    version.run(app, 2, at, JSON.stringify({ kind: 'app', data: {}, screens: [] }));
    const withApp = imageStats(sqlite);
    assert.deepEqual(withApp.rows.filter((r) => r.apps.length).map((r) => [r.id, r.apps]), [[ids.old, ['img-kb/map']]]);
    assert.ok(!withApp.onlyOldVersions.includes(ids.old) && !withApp.orphans.includes(ids.old), '웹앱 시나리오의 그림');
    assert.deepEqual(s.brokenRefs.find((b) => b.ref === 'img_000000000000000000000000')?.versions, [t]);

    assert.equal(s.images, count());
    assert.equal(s.totalBytes, used());
    assert.equal(s.storedBytes, s.totalBytes);
    assert.ok(s.reportsScanned >= 3);
    assert.equal(s.limitBytes, REPORT_IMAGES_DEFAULT_MAX_TOTAL_BYTES);
  });

  test('JSON 이 아닌 data 의 판은 따로 센다(조용히 0 ref 로 치지 않는다)', () => {
    const bad = Number(
      sqlite.prepare(`INSERT INTO reports (workspace_id, template, name, title, data) VALUES ('imgws', 't', NULL, 'bad', '{not json')`).run()
        .lastInsertRowid,
    );
    assert.ok(imageStats(sqlite).unparsedReports.includes(bad));
  });

  test('읽기만 한다 — readonly 핸들로 같은 결과', () => {
    const ro = new Database(sqlite.name, { readonly: true, fileMustExist: true });
    try {
      assert.deepEqual(imageStats(ro), imageStats(sqlite));
    } finally {
      ro.close();
    }
  });
});
