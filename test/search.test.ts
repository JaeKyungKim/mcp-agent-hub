// search_hub — 색인 정합과 §04 계약. 기획서 #317 §05의 3·4번 기준을 여기에 박는다.
//
// 재현율(1번 기준)은 여기 없다 — 그건 **실제 코퍼스**에서만 의미가 있어서
// scripts/verify-search-recall.ts 가 라이브 사본에 대고 잰다. 두 질문은 서로를 대신하지 못한다:
// 여기서 지키는 것은 "쓰면 반영되고, 거부되면 안 건드리고, 찾은 주소로 열린다"이고,
// 거기서 재는 것은 "사람이 기억한 단서로 그 문서가 실제로 나오는가"다.
import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerDeleteContext } from '../src/tools/delete-context';
import { registerSearchHub } from '../src/tools/search-hub';
import { registerRegisterReport } from '../src/tools/report';
import { makeToolHarness } from './helpers';
import { MAX_SNIPPET_CHARS, NOT_INDEXED } from '../src/search/store';
import type { FastifyInstance } from 'fastify';
import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerPatchContext,
  registerDeleteContext,
  registerSearchHub,
  registerRegisterReport,
]);

const WS = 'sws';
const OTHER = 'sws-other';

interface Hit { kind: string; workspace: string; ref: string; item: string; doc_id: string | null; snippet: string; open: string }
interface Res { hits: Hit[]; total: number; not_indexed: string[]; searched: string[]; scope: string;
  other_workspaces?: { workspace: string; hits: number }[]; query_used?: string; error?: string; note?: string }

const find = async (query: string, extra: Record<string, unknown> = {}): Promise<Res> =>
  (await call('search_hub', { query, workspace: WS, ...extra })) as Res;

/** 색인 전체 청크 수 — "거부된 쓰기가 색인을 건드렸나"를 재는 눈금. */
const chunkCount = () => (sqlite.prepare('SELECT COUNT(*) AS c FROM search_chunks').get() as { c: number }).c;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
  await call('register_agent', { workspace: OTHER, project: 'p', laptop: 'y' });
});

describe('search_hub — 색인 정합 (쓰기와 색인이 갈라지지 않는다)', () => {
  test('set_context 로 쓴 값이 곧바로 검색된다', async () => {
    await call('set_context', { key: 'idx/a', value: '항구 도시의 조수 간만 zeppelin 기록', workspace: WS });
    const r = await find('zeppelin');
    assert.equal(r.hits.length, 1);
    assert.equal(r.hits[0].kind, 'context');
    assert.equal(r.hits[0].ref, 'idx/a');
  });

  test('덮어쓰면 옛 문구는 사라지고 새 문구가 나온다 (누적이 아니라 교체)', async () => {
    await call('set_context', { key: 'idx/b', value: '초판 문구 pterodactyl', workspace: WS });
    assert.equal((await find('pterodactyl')).total, 1);

    await call('set_context', { key: 'idx/b', value: '개정 문구 stegosaurus', workspace: WS });
    assert.equal((await find('pterodactyl')).total, 0, '옛 값이 색인에 남으면 지운 문구가 계속 검색된다');
    assert.equal((await find('stegosaurus')).total, 1);
  });

  test('patch_context 치환이 색인에 반영된다', async () => {
    await call('set_context', { key: 'idx/c', value: '상태 archaeopteryx 유지', workspace: WS });
    await call('patch_context', {
      key: 'idx/c', workspace: WS, old_text: 'archaeopteryx', new_text: 'brachiosaurus', expected_count: 1,
    });
    assert.equal((await find('archaeopteryx')).total, 0);
    assert.equal((await find('brachiosaurus')).total, 1);
  });

  test('delete_context 하면 색인에서도 빠진다', async () => {
    await call('set_context', { key: 'idx/d', value: '사라질 값 tyrannosaurus', workspace: WS });
    assert.equal((await find('tyrannosaurus')).total, 1);
    await call('delete_context', { key: 'idx/d', workspace: WS });
    assert.equal(
      (await find('tyrannosaurus')).total, 0,
      '지운 키가 검색에 남으면 "찾았는데 열면 없는" 최악의 실패가 된다',
    );
  });

  test('거부된 쓰기는 색인을 건드리지 않는다 (값 계약 위반 · 개수 불일치)', async () => {
    await call('set_context', { key: 'idx/e', value: '보존 대상 velociraptor velociraptor', workspace: WS });
    const before = chunkCount();

    const bad = await call('set_context', { key: 'idx/e', value: '{깨진 JSON', workspace: WS });
    assert.equal(bad.error, 'value_contract_violation');

    const mism = await call('patch_context', {
      key: 'idx/e', workspace: WS, old_text: 'velociraptor', new_text: 'x', expected_count: 1,
    });
    assert.equal(mism.error, 'patch_count_mismatch');

    assert.equal(chunkCount(), before, '거부된 쓰기가 청크 수를 바꿨다');
    assert.equal((await find('velociraptor')).total, 1, '거부됐는데 색인 내용이 바뀌었다');
  });

  test('register_report 는 곧바로 검색되고, 같은 name 재등록은 옛 판을 밀어낸다', async () => {
    await call('register_report', {
      workspace: WS, name: 'idx-rep', title: '초판 제목 diplodocus',
      blocks: [{ type: 'callout', kind: 'warn', text: '본문에 allosaurus 가 있다' }],
    });
    assert.equal((await find('allosaurus')).total, 1);
    assert.equal((await find('diplodocus')).hits[0].kind, 'report');

    await call('register_report', {
      workspace: WS, name: 'idx-rep', title: '2판 제목 iguanodon',
      blocks: [{ type: 'callout', kind: 'warn', text: '본문이 통째로 바뀌었다' }],
    });
    assert.equal(
      (await find('allosaurus')).total, 0,
      '옛 판이 색인에 남으면 상위 칸을 자기 복제가 차지하고, list_reports 가 감추는 위치를 검색이 가리킨다',
    );
    assert.equal((await find('iguanodon')).total, 1);
  });
});

describe('search_hub — §04 계약 (위치만 답한다 · 부재를 숨기지 않는다)', () => {
  test('찾은 주소로 실제로 열린다 — item 은 get_context(paths=) 문법이다', async () => {
    // 항목명에 점이 든 경우까지 — paths 해석이 리터럴을 우선하므로 그대로 넣으면 열려야 한다.
    await call('set_context', {
      key: 'idx/json',
      workspace: WS,
      value: JSON.stringify({ alpha: { note: 'triceratops 가 여기 있다' }, 'docs/PLAN.md': 'ankylosaurus 문서' }),
    });

    for (const [term, expectItem] of [['triceratops', 'alpha'], ['ankylosaurus', 'docs/PLAN.md']] as const) {
      const hit = (await find(term)).hits[0];
      assert.equal(hit.item, expectItem, `${term} 의 item 이 최상위 항목명이 아니다`);
      const opened = await call('get_context', { workspace: WS, key: hit.ref, paths: [hit.item] });
      assert.deepEqual(opened.unmatched ?? [], [], `검색이 준 item 을 paths 에 넣었더니 못 찾았다: ${hit.item}`);
      assert.ok(JSON.stringify(opened.matched).includes(term), '연 항목에 그 문구가 없다');
    }
  });

  test('문서를 자기 이름으로 찾을 수 있다 (컨텍스트 key · 리포트 name)', async () => {
    // 배포 후 라이브에서 드러난 구멍 — 청킹을 "본문을 어떻게 자르나"로만 설계해 주소가 색인 밖이었다.
    // 실측 당시 컨텍스트 19/155 · 리포트 1/148 만 우연히 본문에 이름이 있어 도달했다.
    await call('set_context', { key: 'addr/pachycephalosaurus-log', value: '이름과 상관없는 본문이다', workspace: WS });
    const byKey = await find('pachycephalosaurus');
    assert.equal(byKey.total, 1, '컨텍스트를 key 로 못 찾으면 가장 흔한 단서가 막힌 것이다');
    assert.equal(byKey.hits[0].ref, 'addr/pachycephalosaurus-log');
    assert.equal(byKey.hits[0].item, '', '주소 청크의 주소는 문서 전체다 — paths 로 좁힐 대상이 없다');
    assert.ok(byKey.hits[0].open.includes('paths') === false, 'open 이 전체 조회여야 한다');

    await call('register_report', {
      workspace: WS, name: 'therizinosaurus-plan', title: '이름과 겹치지 않는 제목',
      blocks: [{ type: 'callout', kind: 'warn', text: '본문도 겹치지 않는다' }],
    });
    const byName = await find('therizinosaurus');
    assert.equal(byName.total, 1, '리포트 name 은 list_reports 가 보여주는 식별자라 그대로 기억된다');
    assert.equal(byName.hits[0].ref, 'therizinosaurus-plan');

    // 구분자가 섞인 이름도 — unicode61 이 - / _ 를 경계로 보므로 조각으로 찾힌다.
    assert.equal((await find('"therizinosaurus-plan"')).total, 1, '구분자 든 이름 전체를 구절로 넣어도 찾혀야 한다');
  });

  test('not_indexed 는 0건일 때도 항상 온다', async () => {
    const none = await find('그런낱말은없다xyzzy');
    assert.equal(none.total, 0);
    assert.deepEqual(none.not_indexed, [...NOT_INDEXED], '0건일 때 "없다"와 "안 찾았다"를 구분할 수 없게 된다');
    assert.ok(none.note?.includes('안 찾은 곳'), '0건 응답이 안 찾은 범위를 말로도 밝혀야 한다');
    assert.deepEqual((await find('zeppelin')).not_indexed, [...NOT_INDEXED], '적중이 있을 때도 빠지면 안 된다');
  });

  test('스니펫은 상한을 넘지 않는다 (검색은 위치만, 값은 정본에서)', async () => {
    const longWord = 'x'.repeat(120);
    await call('set_context', {
      key: 'idx/long', workspace: WS,
      value: `${Array.from({ length: 40 }, (_, i) => `${longWord}${i}`).join(' ')} parasaurolophus ${longWord}z`,
    });
    const hit = (await find('parasaurolophus')).hits[0];
    assert.ok(
      hit.snippet.length <= MAX_SNIPPET_CHARS,
      `스니펫이 ${hit.snippet.length}자다(상한 ${MAX_SNIPPET_CHARS}) — 검색이 값을 통째로 돌려주기 시작하면 정본과 갈라진다`,
    );
  });

  test('워크스페이스 격리 — 남의 문서는 내용 없이 "수"로만 알려준다', async () => {
    await call('set_context', { key: 'idx/other', value: '남의 워크스페이스 microraptor', workspace: OTHER });

    const scoped = await find('microraptor');
    assert.equal(scoped.scope, 'workspace');
    assert.equal(scoped.hits.length, 0, '스코프를 좁혔는데 남의 워크스페이스 내용이 나왔다');
    assert.deepEqual(scoped.other_workspaces, [{ workspace: OTHER, hits: 1 }]);
    assert.ok(scoped.note?.includes('다른 워크스페이스'), '어디 있는지조차 안 알려주면 회수가 막힌다');

    const all = await find('microraptor', { scope: 'all' });
    assert.equal(all.scope, 'all');
    assert.equal(all.hits.length, 1);
    assert.equal(all.hits[0].workspace, OTHER);
  });

  test('낱말 하나는 접두까지 자동으로 넓힌다 — 한국어 조사가 붙으면 정확 검색으로는 안 보인다', async () => {
    // unicode61 은 한글도 alnum 이라 `compsognathus로` 가 통째로 한 토큰이 된다.
    await call('set_context', { key: 'idx/josa', value: '이 값은 compsognathus로 검증했다', workspace: WS });

    const auto = await find('compsognathus');
    assert.equal(auto.total, 1, '조사가 붙은 낱말을 못 찾으면 회수가 20% 넘게 새는 자리다');
    assert.ok(auto.query_used?.includes('*'), '넓혔으면 무엇을 돌렸는지 밝혀야 한다');

    // 호출자가 문법을 쓴 질의는 존중한다 — 넓히지 않는다.
    const exact = await find('"compsognathus"');
    assert.equal(exact.total, 0, '따옴표로 감싼 정확 질의까지 넓히면 호출자의 의도를 덮어쓴다');
    assert.equal(exact.query_used, undefined);
  });

  test('FTS5 문법에 안 맞는 질의는 하드 실패가 아니라 구절로 재시도하고 그 사실을 밝힌다', async () => {
    await call('set_context', { key: 'idx/path', value: '마이그레이션 drizzle/0021 를 적용했다', workspace: WS });
    const r = await find('drizzle/0021');
    assert.equal(r.total, 1);
    assert.ok(r.query_used?.startsWith('"'), '다른 질의를 돌렸으면 무엇을 돌렸는지 밝혀야 한다');
  });

  // 11-14 리포트 #2211 리포트-3 — 기호가 든 낱말은 구절로만 돌 수 있는데, 구절만이면 마지막 토큰에 붙은 조사(`0717을` · `kitten에서`)를 놓쳤다
  //   (낱말 하나짜리를 접두까지 넓히는 까닭과 같다) → 구절 OR 구절*(FTS5 는 구절 뒤 * 를 마지막 토큰의 접두로 읽는다) · 정확히 맞는 것이 앞에.
  test('⭐ 기호가 든 낱말도 구절 뒤를 접두까지 넓힌다 — 조사가 붙은 자리를 놓치지 않는다(리포트-3)', async () => {
    await call('set_context', { key: 'idx/path-josa', value: '설정 파일 kitten/0717을 고친다 · 기록은 hub.kitten에서 읽는다', workspace: WS });
    await call('set_context', { key: 'idx/path-exact', value: '그대로 쓴 kitten/0717 과 hub.kitten 이다', workspace: WS });
    const slash = await find('kitten/0717');
    assert.equal(slash.total, 2, '구절 "kitten 0717" 만이면 "0717을" 토큰을 놓친다');
    assert.equal(slash.query_used, '"kitten/0717" OR "kitten/0717"*', '무엇을 돌렸는지 밝힌다');
    assert.equal(slash.hits[0].ref, 'idx/path-exact', '정확히 맞는 것이 앞에(구절과 접두 둘 다 맞는다)');
    const dot = await find('hub.kitten');
    assert.equal(dot.total, 2);
    assert.equal(dot.query_used, '"hub.kitten" OR "hub.kitten"*');
    // 호출자가 따옴표를 쓴 구절은 그 뜻 그대로(넓히지 않는다)
    const quoted = await find('"kitten/0717"');
    assert.equal(quoted.total, 1);
    assert.equal(quoted.query_used, undefined);
  });

  test('빈 질의는 0건이 아니라 거부다', async () => {
    const r = await call('search_hub', { query: '   ', workspace: WS });
    assert.equal(r.error, 'search_query_invalid');
  });

  // 11-14 작은 고침 후속 ⑤ — 다국어 비교 실험(리포트 #2374)에서 haiku 가 두 언어 모두 workspace 없이 불러 메시지를 못 찾았다(첫 호출 절반 ·
  //   한 실행은 다섯 번 내리) — 적중이 있으면 응답에 메시지 이야기가 없었다(searched 에서 빠진 것만). 툴 설명 · 인자는 그대로(지문 무변경).
  test('⭐ workspace 없이 부르면(11-14 후속 ⑤) — not_searched: ["messages"] + 안내 글(적중이 있어도) · 0건 글은 예전 그대로 · workspace 를 주면 칸 없음(예전과 같은 꼴)', async () => {
    await call('set_context', { key: 'idx/no-ws', value: '워크스페이스 없이 찾는 dimetrodon 기록', workspace: WS });
    const HINT = '메시지는 찾지 않았습니다(workspace 없이 부름) — workspace 를 주면 그 워크스페이스 메시지(그곳이 주고받은 DM 포함)도 찾습니다.';
    const hit = (await call('search_hub', { query: 'dimetrodon' })) as Res & { not_searched?: string[] };
    assert.equal(hit.total, 1);
    assert.deepEqual(hit.searched, ['context', 'reports', 'entries']);
    assert.deepEqual(hit.not_searched, ['messages']);
    assert.equal(hit.note, HINT, '적중이 있어도 메시지를 안 찾은 것을 말로 밝힌다');
    const keys = Object.keys(hit);
    assert.equal(keys.indexOf('not_searched'), keys.indexOf('searched') + 1, 'searched 바로 뒤(같은 꼴의 이웃)');
    assert.equal(HINT, HINT.normalize('NFKC'), '응답 글도 NFKC 로 안 바뀌는 글자만');

    const none = (await call('search_hub', { query: '그런낱말은없다qwxz' })) as Res & { not_searched?: string[] };
    assert.equal(none.total, 0);
    assert.deepEqual(none.not_searched, ['messages']);
    assert.ok(none.note?.startsWith('이 색인(context + reports + entries)에는 없습니다. 안 찾은 곳: feature_guides, tech · 메시지(workspace 를 주면 그 워크스페이스 메시지도 찾습니다)'), `0건 글은 예전 그대로 — ${none.note}`);

    for (const r of [await find('dimetrodon'), await find('dimetrodon', { scope: 'all' }), await find('그런낱말은없다qwxz')]) {
      assert.ok(!('not_searched' in r), 'workspace 를 주면 칸 없음');
      assert.ok(r.searched.includes('messages'));
      assert.ok(!r.note?.includes('메시지는 찾지 않았습니다'), r.note);
    }
    const scoped = await find('dimetrodon');
    assert.deepEqual(Object.keys(scoped), ['query', 'hits', 'total', 'searched', 'not_indexed', 'scope', 'query_used', 'other_workspaces'], '예전과 같은 칸 · 차례');
  });
});

// ─── REST GET /search ──────────────────────────────────────────────────────
// 대시보드에서 문서를 본문으로 찾는 유일한 입구. 여기서 지키는 것은 **MCP 와 같은 답을
// 주는가**이고, 그것이 이 라우트의 존재 이유다 — 두 입구가 갈라지면 어느 쪽이 맞는지
// 판정할 수단이 없다(그래서 로직을 복제하지 않고 같은 서비스를 부른다).
describe('GET /search — REST 입구 (MCP 와 같은 서비스를 쓴다)', () => {
  let app: FastifyInstance;

  before(async () => {
    app = await buildApiApp();
    await call('set_context', { key: 'rest/probe', value: '대시보드 검색 확인용 quetzalcoatlus 기록', workspace: WS });
    // limit 상한(50)을 **실제로 넘어설 만큼** 심는다. 이게 없으면 적중이 2건뿐이라
    // "99999 를 줘도 50 이하"가 데이터 때문에 참이 되고, 클램프를 없애도 초록이 된다
    // (고장 주입 S5 가 그 공허함을 잡았다).
    for (let i = 0; i < 60; i++) {
      await call('set_context', { key: `rest/bulk-${i}`, value: `대량 hoatzin 표본 ${i}`, workspace: WS });
    }
  });

  const get = async (qs: string) => {
    const res = await app.inject({ method: 'GET', url: `/search${qs}` });
    return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
  };

  test('⭐ 찾는다 — 그리고 응답이 camelCase 다 (REST 관례)', async () => {
    const { status, body } = await get(`?q=quetzalcoatlus&workspace=${WS}`);
    assert.equal(status, 200);
    assert.equal(body.total, 1);
    const hits = body.hits as { kind: string; ref: string; docId: string | null; snippet: string }[];
    assert.equal(hits[0].ref, 'rest/probe');
    assert.equal(hits[0].kind, 'context');
    assert.ok('docId' in hits[0], 'doc_id 가 아니라 docId 여야 한다');
    assert.ok(Array.isArray(body.notIndexed), 'not_indexed 가 아니라 notIndexed');
  });

  test('⭐ MCP 와 같은 답을 준다 — 두 입구가 갈라지지 않는다', async () => {
    const viaRest = await get(`?q=quetzalcoatlus&workspace=${WS}`);
    const viaMcp = await find('quetzalcoatlus');
    assert.equal(viaRest.body.total, viaMcp.total);
    const rh = (viaRest.body.hits as { ref: string; item: string }[]).map((h) => `${h.ref}/${h.item}`);
    const mh = viaMcp.hits.map((h) => `${h.ref}/${h.item}`);
    assert.deepEqual(rh, mh, '같은 서비스를 부르므로 적중 주소가 정확히 같아야 한다');
  });

  test('⛔ notIndexed 는 0건일 때도 온다 — "없다"와 "안 찾았다"를 가른다', async () => {
    const { body } = await get(`?q=zzzznothinghere&workspace=${WS}`);
    assert.equal(body.total, 0);
    assert.deepEqual(body.notIndexed, [...NOT_INDEXED], '0건일수록 이게 있어야 단정을 막는다');
  });

  test('q 가 없으면 0건이 아니라 400 이다 (빈손을 결과로 위장하지 않는다)', async () => {
    for (const qs of ['', '?q=', '?q=%20%20']) {
      const { status, body } = await get(qs);
      assert.equal(status, 400, `${qs || '(없음)'} 는 거부되어야 한다`);
      assert.ok(body.error, '사유가 있어야 한다');
    }
  });

  test('⭐ 실제로 적용된 scope 를 돌려준다 — 요청을 되돌려주면 화면이 거짓을 말한다', async () => {
    const noWs = await get('?q=quetzalcoatlus');
    assert.equal(noWs.body.scope, 'all', 'workspace 를 안 주면 서비스가 all 로 넓힌다');
    const withWs = await get(`?q=quetzalcoatlus&workspace=${WS}`);
    assert.equal(withWs.body.scope, 'workspace');
  });

  test('남의 워크스페이스는 내용 없이 수로만 (격리가 REST 에서도 산다)', async () => {
    await call('set_context', { key: 'rest/other', value: '남의 것 quetzalcoatlus 사본', workspace: OTHER });
    const { body } = await get(`?q=quetzalcoatlus&workspace=${WS}`);
    const hits = body.hits as { workspace: string }[];
    assert.ok(hits.every((h) => h.workspace === WS), '남의 문서가 본문째 새면 안 된다');
    const other = body.otherWorkspaces as { workspace: string; hits: number }[];
    assert.ok(other.some((w) => w.workspace === OTHER), '수로는 알려준다');
  });

  test('⭐ limit 은 음수·과대에도 클램프된다 (LIMIT -1 = 무제한 방지)', async () => {
    // hoatzin 은 60건 심어 뒀다 — 상한을 **실제로 밟아야** 이 단언이 판별력을 갖는다.
    const all = await get(`?q=hoatzin&workspace=${WS}`);
    assert.ok(all.body.total as number >= 60, `표본이 60건 이상이어야 상한을 시험할 수 있다 (실제 ${all.body.total})`);

    const big = await get(`?q=hoatzin&workspace=${WS}&limit=99999`);
    assert.equal((big.body.hits as unknown[]).length, 50, '상한 50 으로 잘려야 한다');

    const neg = await get(`?q=hoatzin&workspace=${WS}&limit=-5`);
    assert.equal((neg.body.hits as unknown[]).length, 1, '음수는 1로 올라가야 한다 — SQLite 에서 LIMIT 음수는 무제한이다');
  });

  test('⭐ 기호가 든 질의는 하드 실패가 아니라 구절로 재시도하고 queryUsed 로 밝힌다', async () => {
    // 실측(2026-09-09): '"' → query_used='""""' · '(' → '"("' · 'drizzle/0021' → '"drizzle/0021"'
    // (11-14 리포트-3 부터 구절 + 접두 — '"' → '"""" OR """"*' · 'drizzle/0021' → '"drizzle/0021" OR "drizzle/0021"*').
    // 즉 400 이 나는 것은 **빈 질의뿐**이다(위 테스트가 덮는다). 조용히 다른 질의를 돌리면
    // 0건이 "없다"인지 "다르게 물었다"인지 구분할 수 없으므로 무엇을 돌렸는지 반드시 밝힌다.
    for (const raw of ['%22', '%28']) {
      const { status, body } = await get(`?q=${raw}&workspace=${WS}`);
      assert.equal(status, 200, `${raw} 는 하드 실패가 아니어야 한다`);
      assert.ok(body.queryUsed, '실제로 돌린 질의를 밝혀야 한다');
      assert.notEqual(body.queryUsed, body.query, '원문과 다르게 돌렸으면 달라야 보인다');
      assert.deepEqual(body.notIndexed, [...NOT_INDEXED], '0건일 때도 안 찾은 곳은 말한다');
    }
  });
});
