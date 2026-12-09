// 한 건짜리 읽기 툴의 응답 예산(2026-10-23 · 백로그 #1431 §01 ① · src/tools/response-budget.ts fitRecord · fitWindow ·
// src/context/read-budget.ts) — 긴 글 칸이나 글 창(max_chars 상한 100,000 > 응답 한도) 하나로 한도를 넘으면 클라이언트가
// 결과를 통째로 거부했다(호출자는 아무것도 못 받는다).
//   A. get_feature_guide · get_tech — 한도 안이면 예전 그대로(바이트) · 넘으면 긴 글 칸만 앞부분 + too_large · field_sizes
//   B. get_context(기본 창 · paths · keys_only · summary) · get_context_snapshot · get_message — 넘으면 실을 수 있는 만큼 + 이어 받기
//   C. 라이브 길(registerAllTools)에서도 response_too_large 가 아니다
// 큰 레코드는 실제로 만든다 — 한도는 운영과 같은 값(REPORT_SAFE_CHARS 기본 40,000).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { eq } from 'drizzle-orm';
import { db, sqlite } from '../src/db';
import { techNodes } from '../src/db/schema';
import { TOOL_REGISTRARS, registerAllTools } from '../src/tools/registry';
import { RESPONSE_SAFE_CHARS, FIT_TEXT_HEAD, windowAt } from '../src/tools/response-budget';
import { guideDetail } from '../src/tools/feature-guide/read';
import { getWorkspaceNodes, resolvePathToNode } from '../src/feature-guides/nodes';
import { assembleTechDetail } from '../src/tech/nodes';
import { techDetailWire } from '../src/tools/tech/_shared';
import { buildIndex, pickPaths } from '../src/context/json-view';
import { getSnapshot } from '../src/context/snapshots';
import { normalizeTs, localIso } from '../src/util/local-time';

type Handler = (...a: unknown[]) => Promise<{ content: { type: string; text: string }[] }>;
const LIMIT = RESPONSE_SAFE_CHARS;

/** raw = 가드 없이(툴 자체의 모양) · live = registerAllTools(라이브와 같은 길) */
function harness(guarded: boolean) {
  const hs: Record<string, Handler> = {};
  const server = { registerTool: (n: string, _c: unknown, h: Handler) => void (hs[n] = h) } as unknown as McpServer;
  if (guarded) registerAllTools(server);
  else for (const r of TOOL_REGISTRARS) r(server);
  const text = async (name: string, args: Record<string, unknown>) => (await hs[name](args, {})).content[0].text;
  return { text, call: async (name: string, args: Record<string, unknown>) => JSON.parse(await text(name, args)) };
}
const raw = harness(false);
const live = harness(true);
const { call, text } = raw;

const WS = 'rr';
const A = 'rr-p-a';
const B = 'rr-q-b';
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const cp = (s: string) => [...s].length;
const head = (s: string, n: number) => [...s].slice(0, n).join('') + '…';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'q', laptop: 'b' });
});

// ── A ────────────────────────────────────────────────────────────────────────────────────────────
/** 기능 가이드 행 — 툴(set_feature_guide)은 저장소 · 앵커를 요구해서 행을 바로 넣는다(앵커가 없으면 git 을 안 부른다) */
function insertGuide(id: string, slug: string, f: { parent?: string; summary?: string; extend?: string; gotchas?: string[]; gates?: string; keyFiles?: { path: string; role?: string }[] }) {
  sqlite
    .prepare(
      `INSERT INTO feature_guides (id, workspace_id, parent_id, slug, title, kind, summary, entry_points, key_files, extend_here, gotchas, gates)
       VALUES (?, ?, ?, ?, ?, 'guide', ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, WS, f.parent ?? null, slug, `제목 ${slug}`, f.summary ?? '요약', JSON.stringify(['src/a.ts:main']), JSON.stringify(f.keyFiles ?? [{ path: 'src/a.ts', role: '입구' }]), f.extend ?? '여기를 고친다', JSON.stringify(f.gotchas ?? ['함정']), f.gates ?? 'npm test');
}

describe('A. get_feature_guide · get_tech — 긴 글 칸만 앞부분', () => {
  before(() => {
    insertGuide('fg_small', 'small', {});
    insertGuide('fg_big', 'big', {
      extend: '가'.repeat(30_000),
      gotchas: Array.from({ length: 20 }, (_, i) => `함정 ${i} ` + '나'.repeat(1500)),
      keyFiles: Array.from({ length: 5 }, (_, i) => ({ path: `src/f${i}.ts`, role: '역할 ' + '라'.repeat(500) })),
    });
    for (let i = 0; i < 10; i++) insertGuide(`fg_child${i}`, `c${i}`, { parent: 'fg_big', summary: `자식 ${i} ` + '다'.repeat(2000) });
    insertGuide('fg_many', 'many', {
      gotchas: Array.from({ length: 3000 }, (_, i) => `함정 ${i} ` + '바'.repeat(60)),
      keyFiles: [{ path: 'src/m1.ts', role: '입구' }, { path: 'src/m2.ts' }],
    });
    insertGuide('fg_many_c1', 'mc1', { parent: 'fg_many', summary: '자식 하나' });
    insertGuide('fg_many_c2', 'mc2', { parent: 'fg_many', summary: '자식 둘' });
    insertGuide('fg_emoji', 'emoji', { extend: '😀'.repeat(30_000) });
    const tech = sqlite.prepare(`INSERT INTO tech_nodes (id, tech_key, title, summary, rationale, tradeoffs, refs, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'Adopt')`);
    tech.run('tn_small', 'small-tech', 'Small', '한 줄', '왜', '대안', JSON.stringify(['https://example.com']));
    tech.run('tn_big', 'big-tech', 'Big', '한 줄', '왜 ' + '사'.repeat(30_000), '대안 ' + '아'.repeat(20_000), JSON.stringify(['https://example.com/a']));
    sqlite.prepare(`INSERT INTO tech_usage (tech_id, workspace_id, project, note) VALUES ('tn_big', ?, 'p', ?)`).run(WS, '쓰는 곳 ' + '자'.repeat(5000));
  });

  test('get_feature_guide — 한도 안이면 예전 응답 그대로(바이트)', async () => {
    const t = await text('get_feature_guide', { workspace: WS, feature_key: 'small' });
    assert.equal(t, JSON.stringify(await guideDetail(WS, resolvePathToNode(WS, 'small')!, getWorkspaceNodes(WS)), null, 2));
  });

  test('get_feature_guide — 넘으면 긴 글 칸만 앞부분 + too_large · rendered_size · limit · field_sizes · note(전문 = 대시보드 · REST)', async () => {
    const legacy = (await guideDetail(WS, resolvePathToNode(WS, 'big')!, getWorkspaceNodes(WS))) as Record<string, unknown>;
    const t = await text('get_feature_guide', { workspace: WS, feature_key: 'big' });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const g = JSON.parse(t);
    assert.equal(g.too_large, true);
    assert.equal(g.rendered_size, JSON.stringify(legacy, null, 2).length);
    assert.ok(g.rendered_size > LIMIT);
    assert.equal(g.limit, LIMIT);
    assert.equal(g.extend_here, head(legacy.extend_here as string, FIT_TEXT_HEAD));
    assert.equal(g.field_sizes.extend_here, JSON.stringify(legacy.extend_here).length);
    assert.equal(g.field_sizes.gotchas, JSON.stringify(legacy.gotchas).length);
    assert.equal(g.gotchas.length, 20);
    for (const x of g.gotchas) assert.ok(cp(x) <= 161, `${cp(x)}`);
    assert.deepEqual(g.key_files.map((k: { path: string }) => k.path), (legacy.key_files as { path: string }[]).map((k) => k.path), '경로는 그대로');
    for (const k of g.key_files) assert.ok(cp(k.role) <= 161);
    assert.equal(g.children.length, 10);
    assert.deepEqual(g.children.map((c: { feature_key: string }) => c.feature_key), (legacy.children as { feature_key: string }[]).map((c) => c.feature_key), '자식 경로는 그대로');
    for (const c of g.children) assert.ok(cp(c.summary) <= 161);
    // 줄이지 않는 칸은 그대로
    for (const k of ['workspace', 'feature_key', 'id', 'kind', 'slug', 'title', 'summary', 'freshness', 'verified', 'anchor_commit']) assert.deepEqual(g[k], legacy[k], k);
    assert.match(g.note, /REST GET \/workspaces\/rr\/feature-guides\/big/);
    assert.match(g.note, /Guides 탭/);
  });

  test('get_feature_guide — 항목이 수천 개라 앞부분으로도 넘으면 목록 칸은 비우고 크기만', async () => {
    const t = await text('get_feature_guide', { workspace: WS, feature_key: 'many' });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const g = JSON.parse(t);
    assert.equal(g.too_large, true);
    assert.equal(g.gotchas, null);
    assert.ok(g.field_sizes.gotchas > 190_000);
    assert.equal(g.extend_here, '여기를 고친다', '짧은 글 칸은 그대로');
    assert.match(g.note, /크기만/);
    assert.match(g.note, /목록 칸 gotchas 은 비우고/);
    // 원인인 칸만 빈다 — 경로 · 자식 feature_key · 진입점은 남는다
    assert.deepEqual(g.key_files, [{ path: 'src/m1.ts', role: '입구' }, { path: 'src/m2.ts' }]);
    assert.deepEqual(g.children.map((c: { feature_key: string }) => c.feature_key), ['many/mc1', 'many/mc2']);
    assert.deepEqual(g.entry_points, ['src/a.ts:main']);
    assert.deepEqual(g.related, []);
  });

  test('get_feature_guide — 서로게이트 쌍(이모지)을 반으로 자르지 않는다', async () => {
    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'emoji' });
    assert.equal(g.too_large, true);
    assert.equal(g.extend_here, '😀'.repeat(FIT_TEXT_HEAD) + '…');
    assert.doesNotMatch(JSON.stringify(g), loneSurrogate);
  });

  test('get_tech — 한도 안이면 예전 응답 그대로(바이트)', async () => {
    const t = await text('get_tech', { tech_key: 'small-tech' });
    const row = db.select().from(techNodes).where(eq(techNodes.id, 'tn_small')).get()!; // 툴과 같은 조립 함수로
    assert.equal(t, JSON.stringify(techDetailWire(assembleTechDetail(row)), null, 2));
  });

  test('get_tech — 넘으면 rationale · tradeoffs · 사용 메모만 앞부분 + too_large · field_sizes(전문 = 대시보드 Tech · REST)', async () => {
    const t = await text('get_tech', { tech_key: 'big-tech' });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const g = JSON.parse(t);
    assert.equal(g.too_large, true);
    assert.ok(g.rendered_size > LIMIT);
    assert.equal(cp(g.rationale), FIT_TEXT_HEAD + 1);
    assert.equal(cp(g.tradeoffs), FIT_TEXT_HEAD + 1);
    assert.equal(g.field_sizes.rationale, JSON.stringify('왜 ' + '사'.repeat(30_000)).length);
    assert.equal(g.usage.length, 1);
    assert.equal(g.usage[0].workspace, WS);
    assert.ok(cp(g.usage[0].note) <= 161);
    assert.equal(g.tech_key, 'big-tech');
    assert.equal(g.status, 'Adopt');
    assert.match(g.note, /REST GET \/tech\/big-tech/);
  });
});

// ── B ────────────────────────────────────────────────────────────────────────────────────────────
/** 옛 구현(2026-10-23 전)의 get_context 기본 응답 — 바꾸지 말 것 */
function legacyContextWindow(key: string, offset = 0, max = 20_000) {
  const row = sqlite.prepare('SELECT * FROM shared_context WHERE key = ? AND workspace_id = ?').get(key, WS) as Record<string, string | null>;
  const v = row.value ?? '';
  const textOut = v.slice(offset, offset + max);
  const end = offset + textOut.length;
  const truncated = end < v.length;
  const looksJson = v.trimStart().startsWith('{') || v.trimStart().startsWith('[');
  return {
    key: row.key, workspace: row.workspace_id, owner_id: row.owner_id, summary: row.summary, summary_updated_at: row.summary_updated_at,
    updated_at: row.updated_at, found: true, total_size: v.length,
    value: textOut, offset, returned: textOut.length, truncated,
    ...(truncated
      ? {
          next_offset: end,
          note:
            `값이 ${v.length.toLocaleString()}자로 커서 ${textOut.length.toLocaleString()}자만 반환했습니다. offset=${end}로 이어 읽으세요. ` +
            (looksJson
              ? '⚠️ JSON 값이라 이 조각만으로는 파싱되지 않습니다 — keys_only=true로 항목을 보고 paths로 골라 받는 편이 낫습니다.'
              : '일부만 고치더라도 set_context는 전체 대체이니, 이어 읽어 전체를 확보한 뒤 쓰세요.'),
        }
      : {}),
  };
}
const metaOf = (key: string) => {
  const { value: _v, offset: _o, returned: _r, truncated: _t, next_offset: _n, note: _no, ...meta } = legacyContextWindow(key) as Record<string, unknown>;
  return meta;
};

/** 창 읽기를 next_offset 으로 끝까지 — 쪽마다 한도 안인지 보고 이어 붙인 것을 돌려준다 */
async function readAll(tool: string, args: Record<string, unknown>, field: 'value' | 'content', viaLive = false) {
  let acc = '';
  let offset: number | null = 0;
  let pages = 0;
  let shaped = 0;
  while (offset !== null && pages++ < 50) {
    const t = await (viaLive ? live.text : text)(tool, { ...args, offset });
    assert.ok(t.length <= LIMIT, `쪽 ${pages}: ${t.length}`);
    const p = JSON.parse(t);
    assert.equal(p.error, undefined, t.slice(0, 300));
    assert.doesNotMatch(p[field], loneSurrogate, `쪽 ${pages} 에 외톨이 서로게이트`);
    if (p.too_large) shaped++;
    acc += p[field];
    offset = p.next_offset ?? null;
    if (field === 'value' && !p.truncated) offset = null;
  }
  return { acc, pages, shaped };
}

let snapId = 0; // C 가 라이브 길로 다시 읽는다
let msgId = 0;
describe('B. get_context · get_context_snapshot · get_message — 실을 수 있는 만큼 + 이어 받기', () => {
  const BIG = '값'.repeat(90_000);
  const ESC = '"\n'.repeat(15_000); // 이스케이프로 두 배 — 기본 창 20,000자가 40,000자 넘게 실린다
  const EMOJI = '😀'.repeat(30_000);
  before(async () => {
    await call('set_context', { key: 'big', value: BIG, workspace: WS, owner_id: A });
    await call('set_context', { key: 'esc', value: ESC, workspace: WS });
    await call('set_context', { key: 'emoji', value: EMOJI, workspace: WS });
    await call('set_context', { key: 'small', value: '작은 값', workspace: WS, summary: '짧은 요약' });
    await call('set_context', { key: 'long-sum', value: '값', workspace: WS, summary: '요약 ' + '요'.repeat(50_000) });
  });

  test('기본 창 — 한도 안이면 예전 응답 그대로(바이트) · 잘린 창 · 짧은 값 · max_chars 키운 창', async () => {
    assert.equal(await text('get_context', { key: 'small', workspace: WS }), JSON.stringify(legacyContextWindow('small'), null, 2));
    assert.equal(await text('get_context', { key: 'big', workspace: WS }), JSON.stringify(legacyContextWindow('big'), null, 2));
    assert.equal(await text('get_context', { key: 'big', workspace: WS, offset: 5, max_chars: 35_000 }), JSON.stringify(legacyContextWindow('big', 5, 35_000), null, 2));
  });

  test('max_chars=100000(상한)이 한도를 넘으면 같은 offset 에서 실을 수 있는 만큼 + next_offset · 끝까지 이으면 원본과 같다', async () => {
    const t = await text('get_context', { key: 'big', workspace: WS, max_chars: 100_000 });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const p = JSON.parse(t);
    assert.equal(p.too_large, true);
    assert.equal(p.limit, LIMIT);
    assert.ok(p.rendered_size > LIMIT);
    assert.equal(p.field_sizes.value, JSON.stringify(BIG).length);
    assert.ok(p.returned > 30_000 && p.returned < 40_000, `${p.returned}`);
    assert.equal(p.value, BIG.slice(0, p.returned));
    assert.equal(p.truncated, true);
    assert.equal(p.next_offset, p.returned);
    assert.ok(t.length > LIMIT - 200, `한도 가까이 채운다(${t.length})`);
    assert.match(p.note, new RegExp(`offset=${p.next_offset}로 이어`));
    const r = await readAll('get_context', { key: 'big', workspace: WS, max_chars: 100_000 }, 'value');
    assert.equal(r.acc, BIG);
    assert.ok(r.shaped >= 2);
  });

  test('이스케이프로 불어난 기본 창(max_chars 없이)도 한도 안으로 · 이어 붙이면 원본', async () => {
    const p = await call('get_context', { key: 'esc', workspace: WS });
    assert.equal(p.too_large, true);
    assert.ok(p.returned < 20_000);
    const r = await readAll('get_context', { key: 'esc', workspace: WS }, 'value');
    assert.equal(r.acc, ESC);
  });

  // 줄일 때의 이분 탐색은 외톨이 서로게이트가 JSON 에서 6자(\ud83d)로 실려 스스로 피하는 편이라, 끝을 당기는 보호는 순수 함수로 직접 본다
  test('windowAt — 끝이 쌍을 가르면 한 칸 당기고, 그래서 비면 쌍을 통째로', () => {
    assert.deepEqual(windowAt('a😀b', 0, 2), { text: 'a', totalSize: 4, offset: 0, returned: 1, truncated: true, nextOffset: 1 });
    assert.equal(windowAt('😀😀', 0, 1).text, '😀');
    assert.equal(windowAt('😀😀', 2, 1).text, '😀');
    assert.deepEqual(windowAt('ab', 0, 5), { text: 'ab', totalSize: 2, offset: 0, returned: 2, truncated: false, nextOffset: null });
    assert.equal(windowAt('ab', 2, 1).text, '', '끝에서는 빈 창');
  });

  test('서로게이트 쌍(이모지)을 창 끝에서 가르지 않는다 · 이어 붙이면 원본', async () => {
    const r = await readAll('get_context', { key: 'emoji', workspace: WS, max_chars: 100_000 }, 'value');
    assert.equal(r.acc, EMOJI);
    assert.ok(r.shaped >= 1);
  });

  test('summary 가 아주 길면 앞 1,000자만(세 모드 모두 · JSON 이 아닌 값의 keys_only · paths 도) — 값은 그대로', async () => {
    const p = await call('get_context', { key: 'long-sum', workspace: WS });
    assert.equal(p.too_large, true);
    assert.equal(p.value, '값');
    assert.equal(p.truncated, false);
    assert.equal(cp(p.summary), FIT_TEXT_HEAD + 1);
    assert.equal(p.field_sizes.summary, JSON.stringify('요약 ' + '요'.repeat(50_000)).length);
    assert.match(p.note, /Explorer/);
    const k = await call('get_context', { key: 'long-sum', workspace: WS, keys_only: true });
    assert.equal(k.too_large, true);
    assert.equal(cp(k.summary), FIT_TEXT_HEAD + 1);
    assert.match(k.note, /^JSON 값이 아니라/, '예전 안내는 앞에 그대로');
    const q = await call('get_context', { key: 'long-sum', workspace: WS, paths: ['a'] });
    assert.deepEqual(q.too_large, [], 'paths 의 too_large 는 경로 목록 그대로');
    assert.deepEqual(q.unmatched, ['a']);
    assert.equal(cp(q.summary), FIT_TEXT_HEAD + 1);
    assert.equal(q.limit, LIMIT);
  });

  describe('paths · keys_only', () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ a: i, b: 'x' }));
    const DOC: Record<string, unknown> = {};
    for (let i = 0; i < 12; i++) DOC[`k${i}`] = items(200);
    DOC.huge = items(1400);
    const MANY: Record<string, unknown> = {};
    for (let i = 0; i < 600; i++) MANY[`item_${i}`] = { status: '상태 ' + 's'.repeat(300), n: i };
    const SMALL: Record<string, unknown> = { big1: items(700) };
    for (let i = 0; i < 900; i++) SMALL[`s${i}`] = 1;
    SMALL.big2 = items(300); // 작은 것들이 too_large 에서 빠지며 비운 자리에만 들어간다
    SMALL.big3 = items(700); // 그 자리를 두 번 세면 들어가 버린다 — 한도를 넘는다
    const FINE: Record<string, unknown> = {};
    for (let i = 0; i < 120; i++) FINE[`p${i}`] = items(20);
    before(async () => {
      await call('set_context', { key: 'fine', value: JSON.stringify(FINE), workspace: WS });
      await call('set_context', { key: 'small-many', value: JSON.stringify(SMALL), workspace: WS });
      await call('set_context', { key: 'doc', value: JSON.stringify(DOC), workspace: WS });
      await call('set_context', { key: 'many', value: JSON.stringify(MANY), workspace: WS });
      await call('set_context', { key: 'tiny-json', value: JSON.stringify({ a: { b: 1 }, c: [1, 2] }), workspace: WS });
    });

    test('paths — 한도 안이면 예전 응답 그대로(바이트)', async () => {
      const paths = ['a.b', 'nope', 'c'];
      const pick = pickPaths({ a: { b: 1 }, c: [1, 2] }, paths, 20_000);
      const legacy = {
        ...metaOf('tiny-json'), is_json: true, matched: pick.matched, unmatched: pick.unmatched, too_large: pick.tooLarge, returned_size: pick.returnedSize,
        note: '찾지 못한 경로 1개: nope — keys_only로 실제 항목명을 확인하세요.',
      };
      assert.equal(await text('get_context', { key: 'tiny-json', workspace: WS, paths }), JSON.stringify(legacy, null, 2));
    });

    test('paths — 예산(압축)은 지나도 들여쓰기로 넘으면 순서대로 들어가는 것만 matched · 나머지는 too_large(경로 + 크기)', async () => {
      const paths = Array.from({ length: 10 }, (_, i) => `k${i}`);
      const t = await text('get_context', { key: 'doc', workspace: WS, paths, max_chars: 100_000 });
      assert.ok(t.length <= LIMIT, `${t.length}`);
      const p = JSON.parse(t);
      const kept = Object.keys(p.matched);
      assert.ok(kept.length >= 2 && kept.length < 10, `${kept.length}`);
      assert.deepEqual(kept, paths.slice(0, kept.length), '순서대로');
      assert.deepEqual(p.too_large.map((x: { path: string }) => x.path), paths.slice(kept.length));
      for (const x of p.too_large) assert.equal(x.size, JSON.stringify(DOC[x.path]).length);
      for (const k of kept) assert.deepEqual(p.matched[k], DOC[k], '실은 항목은 통째로');
      assert.equal(p.returned_size, kept.reduce((n, k) => n + JSON.stringify(DOC[k]).length, 0));
      assert.ok(p.rendered_size > LIMIT);
      assert.equal(p.limit, LIMIT);
      assert.ok(!('too_large' in p && p.too_large === true));
      assert.deepEqual(p.unmatched, []);
      assert.match(p.note, /too_large/);
    });

    test('paths — 작은 항목이 많으면 한도 가까이까지 채우되 넘지 않는다(바탕 = 안내 · too_large 목록까지 빼고 잰다)', async () => {
      const paths = Object.keys(FINE);
      const t = await text('get_context', { key: 'fine', workspace: WS, paths, max_chars: 100_000 });
      assert.ok(t.length <= LIMIT, `${t.length}`);
      assert.ok(t.length > LIMIT - 2_000, `한도 가까이(${t.length})`);
      const p = JSON.parse(t);
      const kept = Object.keys(p.matched);
      assert.deepEqual([...kept, ...p.too_large.map((x: { path: string }) => x.path)], paths, '빠짐 · 겹침 없음 · 순서대로');
    });

    test('paths — 작은 경로가 수백 개라 too_large 목록만으로 바탕이 한도를 넘어도 작은 것은 싣는다(싣는 편이 작아지는 칸)', async () => {
      const paths = Object.keys(SMALL);
      const t = await text('get_context', { key: 'small-many', workspace: WS, paths, max_chars: 100_000 });
      assert.ok(t.length <= LIMIT, `${t.length}`);
      const p = JSON.parse(t);
      assert.deepEqual(Object.keys(p.matched), paths.filter((k) => k !== 'big1' && k !== 'big3'));
      assert.deepEqual(p.too_large.map((x: { path: string }) => x.path), ['big1', 'big3']);
      assert.ok(p.rendered_size > LIMIT);
    });

    test('paths — 큰 것 하나가 뒤의 작은 것을 막지 않는다(욕심쟁이) · 찾지 못한 경로 안내는 남는다', async () => {
      const p = await call('get_context', { key: 'doc', workspace: WS, paths: ['huge', 'k0', 'nope'], max_chars: 100_000 });
      assert.deepEqual(Object.keys(p.matched), ['k0']);
      assert.deepEqual(p.too_large.map((x: { path: string }) => x.path), ['huge']);
      assert.deepEqual(p.unmatched, ['nope']);
      assert.match(p.note, /찾지 못한 경로 1개: nope/);
    });

    test('keys_only — 한도 안이면 예전 응답 그대로(바이트)', async () => {
      const idx = buildIndex({ a: { b: 1 }, c: [1, 2] }, ['b']);
      const legacy = {
        ...metaOf('tiny-json'), is_json: true, item_count: idx.totalItems, returned_items: idx.items.length, items: idx.items,
        fields_unmatched: idx.fieldsUnmatched,
        note: `항목 2개의 색인입니다(값 전체는 ${JSON.stringify({ a: { b: 1 }, c: [1, 2] }).length.toLocaleString()}자). 필요한 것만 paths로 받으세요.`,
      };
      assert.equal(await text('get_context', { key: 'tiny-json', workspace: WS, keys_only: true, fields: ['b'] }), JSON.stringify(legacy, null, 2));
    });

    test('keys_only — 요약만 줄여 항목을 다 실으면 items_truncated 없음 · returned_items = 실은 수 · 빈 객체 · JSON 이 아닌 값', async () => {
      const longSum = '요약 ' + '요'.repeat(50_000);
      await call('set_context', { key: 'three', value: JSON.stringify({ a: 1, b: [2], c: { d: 3 } }), workspace: WS, summary: longSum });
      await call('set_context', { key: 'empty-obj', value: '{}', workspace: WS, summary: longSum });
      await call('set_context', { key: 'scalar', value: '"문자열 하나"', workspace: WS, summary: longSum });
      const t = await call('get_context', { key: 'three', workspace: WS, keys_only: true });
      assert.equal(t.too_large, true);
      assert.equal(cp(t.summary), FIT_TEXT_HEAD + 1);
      assert.equal(t.returned_items, 3);
      assert.equal(t.items.length, 3);
      assert.equal('items_truncated' in t, false, '다 실었으면 잘림 표시 없음');
      assert.match(t.note, /항목은 다 실었습니다/);
      assert.doesNotMatch(t.note, /앞 \d+개만/);
      const e = await call('get_context', { key: 'empty-obj', workspace: WS, keys_only: true });
      assert.equal(e.too_large, true);
      assert.equal(e.returned_items, 0);
      assert.deepEqual(e.items, []);
      assert.equal('items_truncated' in e, false);
      const sc = await call('get_context', { key: 'scalar', workspace: WS, keys_only: true });
      assert.equal(sc.is_json, false);
      assert.deepEqual(sc.items, []);
      assert.equal('returned_items' in sc, false);
      assert.equal(cp(sc.summary), FIT_TEXT_HEAD + 1);
    });

    test('keys_only — 항목이 많아 색인이 넘으면 앞 k 개 + items_truncated · too_large', async () => {
      const t = await text('get_context', { key: 'many', workspace: WS, keys_only: true, fields: ['status'] });
      assert.ok(t.length <= LIMIT, `${t.length}`);
      const p = JSON.parse(t);
      assert.equal(p.too_large, true);
      assert.equal(p.items_truncated, true);
      assert.equal(p.item_count, 600);
      assert.equal(p.returned_items, p.items.length);
      assert.ok(p.items.length > 10 && p.items.length < 500, `${p.items.length}`);
      assert.deepEqual(p.items.map((x: { name: string }) => x.name), Object.keys(MANY).slice(0, p.items.length));
      assert.deepEqual(p.fields_unmatched, []);
      assert.match(p.note, /앞 [\d,]+개만/);
    });
  });

  test('get_context_snapshot — 한도 안이면 예전 그대로(바이트) · 넘으면 실을 수 있는 만큼 + 이어 받기', async () => {
    await call('set_context', { key: 'snap', value: BIG, workspace: WS });
    await call('set_context', { key: 'snap', value: '새 값', workspace: WS });
    const list = await call('list_context_snapshots', { key: 'snap', workspace: WS });
    const id = list.snapshots[0].id as number;
    snapId = id;
    const s = getSnapshot(WS, 'snap', id)!;
    // 옛 구현의 응답 — 바꾸지 말 것
    const legacy = {
      workspace: WS, key: 'snap', id: s.id, value: BIG.slice(0, 20_000), summary: s.summary, owner_id: s.ownerId, updated_at: s.updatedAt,
      snapshot_at: s.snapshotAt, reason: s.reason, total_size: BIG.length, offset: 0, returned: 20_000, truncated: true,
      next_offset: 20_000, note: `${BIG.length.toLocaleString()}자 중 20,000자만 반환했습니다. offset=20000로 이어 읽으세요.`,
    };
    assert.equal(await text('get_context_snapshot', { key: 'snap', workspace: WS, id }), JSON.stringify(legacy, null, 2));
    const p = await call('get_context_snapshot', { key: 'snap', workspace: WS, id, max_chars: 100_000 });
    assert.equal(p.too_large, true);
    assert.equal(p.reason, s.reason);
    const r = await readAll('get_context_snapshot', { key: 'snap', workspace: WS, id, max_chars: 100_000 }, 'value');
    assert.equal(r.acc, BIG);
  });

  test('get_message — 한도 안이면 예전 그대로(바이트) · 넘으면 실을 수 있는 만큼 + next_offset · 끝까지 이으면 원본', async () => {
    const CONTENT = '메'.repeat(60_000) + '😀'.repeat(10_000);
    const m = await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: CONTENT });
    const id = m.msg_id as number;
    msgId = id;
    const row = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown>;
    // 옛 구현의 응답 — 바꾸지 말 것
    const legacy = {
      msg_id: id, from: A, from_workspace: WS, is_direct: false, type: row.type, ref_msg_id: null,
      created_at: normalizeTs(row.created_at as string), created_at_local: localIso(row.created_at as string),
      targets: [{ agent_id: B, workspace: WS, status: 'pending' }],
      content: CONTENT.slice(0, 20_000), content_size: CONTENT.length, offset: 0, next_offset: 20_000,
    };
    assert.equal(await text('get_message', { msg_id: id, workspace: WS }), JSON.stringify(legacy, null, 2));
    const p = await call('get_message', { msg_id: id, workspace: WS, max_chars: 100_000 });
    assert.equal(p.too_large, true);
    assert.equal(p.content_size, CONTENT.length);
    assert.equal(p.next_offset, p.content.length);
    assert.equal(p.field_sizes.content, JSON.stringify(CONTENT.slice(0, 100_000)).length);
    const r = await readAll('get_message', { msg_id: id, workspace: WS, max_chars: 100_000 }, 'content');
    assert.equal(r.acc, CONTENT);
    assert.equal(
      (sqlite.prepare("SELECT status FROM message_targets WHERE message_id = ?").get(id) as { status: string }).status,
      'pending',
      '여전히 읽음 처리 없음',
    );
  });
});

// ── C ────────────────────────────────────────────────────────────────────────────────────────────
describe('C. 라이브 길(registerAllTools) — response_too_large 가 아니다', () => {
  test('get_feature_guide · get_tech · get_context(max_chars 상한) · get_context_snapshot · get_message', async () => {
    for (const [tool, args] of [
      ['get_feature_guide', { workspace: WS, feature_key: 'big' }],
      ['get_tech', { tech_key: 'big-tech' }],
      ['get_context', { key: 'big', workspace: WS, max_chars: 100_000 }],
      ['get_context', { key: 'doc', workspace: WS, paths: ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'], max_chars: 100_000 }],
      ['get_context', { key: 'many', workspace: WS, keys_only: true, fields: ['status'] }],
      ['get_context', { key: 'long-sum', workspace: WS }],
    ] as const) {
      const t = await live.text(tool, args);
      const p = JSON.parse(t);
      assert.equal(p.error, undefined, `${tool}: ${t.slice(0, 200)}`);
      assert.ok(t.length <= LIMIT, `${tool} ${t.length}`);
    }
    const r = await readAll('get_context', { key: 'big', workspace: WS, max_chars: 100_000 }, 'value', true);
    assert.equal(r.acc, '값'.repeat(90_000));
    assert.ok(snapId > 0 && msgId > 0, 'B 가 먼저 돌았다');
    const sr = await readAll('get_context_snapshot', { key: 'snap', workspace: WS, id: snapId, max_chars: 100_000 }, 'value', true);
    assert.equal(sr.acc, '값'.repeat(90_000));
    assert.ok(sr.shaped >= 1);
    const mr = await readAll('get_message', { msg_id: msgId, workspace: WS, max_chars: 100_000 }, 'content', true);
    assert.equal(mr.acc, '메'.repeat(60_000) + '😀'.repeat(10_000));
    assert.ok(mr.shaped >= 1);
  });
});
