// field_not_found 의 경로 꼴 로그(리포트 #2211 중-9 · 11-12) — 창 읽기(get_report block · field)와 칸 고치기(update_report_blocks
// edit_text · replace_rows)가 field 를 못 찾으면 `[Reports] field_not_found 꼴: …` 한 줄(정보 · out). 그 전엔 가드의
// `Tool error: tool=get_report, error=field_not_found` 뿐이라(툴 × 코드마다 5분에 세 줄) 원인을 못 가렸다 — 의심 = 리포트 경고의
// path(뿌리 기준 `blocks[i].…`)를 블록 기준 field 에 그대로 넣는다. 그래서 경로의 **꼴만** 싣는다(값 · 칸 이름 없음):
//   form = root(`blocks[N]…`) · bare(칸 이름 하나) · block(그 밖) · depth = 마디 수 · stuck = 막힌 마디(1 = 첫 칸부터)
//   as_root = root 꼴일 때만 — 앞의 blocks[N] 를 떼면 그 블록에서 풀리나(hit · miss — N = 요청한 블록) · other(N ≠ 요청한 블록) · 아니면 -
//   ① get_report 창 — 꼴마다 · 섹션 안 경로 · 응답은 예전 그대로(칸 · 문구)
//   ② update_report_blocks — edit_text · replace_rows · 실패한 연산(op_index)의 경로 · 응답 그대로 · 판 안 생김
//   ③ 줄에 칸 이름 · 값이 없다 · 다른 거절 · 성공엔 줄이 없다 · 정보 수준(code= 없음 · out) ④ 툴 × 꼴마다 한 창에 스물까지
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerGetReport } from '../src/tools/report';
import { registerUpdateReportBlocks } from '../src/tools/report-update';
import { setLogSinksForTest, resetLogWindowForTest } from '../src/util/log';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerGetReport,
  registerUpdateReportBlocks,
]);
const WS = 'fnf';
const A = 'fnf-p-a';
const NAME = 'shape';
/** 로그에 나오면 안 되는 칸 이름(값 · 이름이 새는지 본다) */
const ODD = 'zq_odd_name';

const BLOCKS = [
  { type: 'hero', title: '머리' },
  { type: 'code', lang: 'txt', content: '본문 글' },
  {
    type: 'section',
    num: '01',
    title: '절',
    blocks: [
      { type: 'callout', kind: 'info', text: '안' },
      { type: 'code', content: '둘' },
    ],
  },
  {
    type: 'table',
    columns: ['a', 'b'],
    rows: [
      ['1', '2'],
      ['3', '4'],
    ],
  },
];

let baseId = 0;
const out: string[] = [];
const errs: string[] = [];
let restore: (() => void) | null = null;

const get = (block: number, field: string) =>
  call('get_report', { workspace: WS, name: NAME, block, field });
const upd = (ops: unknown[]) =>
  call('update_report_blocks', {
    workspace: WS,
    name: NAME,
    from_agent_id: A,
    base_id: baseId,
    ops,
  });
/** 이번 시험에서 찍힌 꼴 줄 */
const shapeLines = () => out.filter((l) => l.includes('field_not_found 꼴'));
const versions = () =>
  (
    sqlite
      .prepare('SELECT COUNT(*) AS n FROM reports WHERE workspace_id = ? AND name = ?')
      .get(WS, NAME) as { n: number }
  ).n;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  const r = await call('register_report', {
    workspace: WS,
    from_agent_id: A,
    name: NAME,
    title: '꼴',
    blocks: BLOCKS,
  });
  assert.ok(r.id, JSON.stringify(r));
  baseId = r.id;
});
beforeEach(() => {
  out.length = 0;
  errs.length = 0;
  resetLogWindowForTest();
  restore = setLogSinksForTest({ out: (l) => void out.push(l), err: (l) => void errs.push(l) });
});
afterEach(() => {
  restore?.();
  restore = null;
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① get_report 창 — 꼴마다 한 줄 · 응답 그대로', () => {
  const cases: [string, number, string, string][] = [
    [
      '뿌리 경로를 그대로(경고 path) — 떼면 풀린다',
      1,
      'blocks[1].content',
      'form=root depth=3 stuck=1 as_root=hit',
    ],
    [
      '뿌리 꼴 · 같은 블록 · 나머지도 없다',
      1,
      `blocks[1].${ODD}`,
      'form=root depth=3 stuck=1 as_root=miss',
    ],
    [
      '뿌리 꼴 · 나머지가 비었다(blocks[i] 만)',
      1,
      'blocks[1]',
      'form=root depth=2 stuck=1 as_root=miss',
    ],
    ['뿌리 꼴 · 다른 블록 번호', 1, 'blocks[3].rows', 'form=root depth=3 stuck=1 as_root=other'],
    ['칸 이름 하나', 1, ODD, 'form=bare depth=1 stuck=1 as_root=-'],
    ['블록 기준 · 글에 번호', 1, 'content[2]', 'form=block depth=2 stuck=2 as_root=-'],
    ['블록 기준 · 첫 칸부터 없음', 0, `items[3].${ODD}`, 'form=block depth=3 stuck=1 as_root=-'],
    ['블록 기준 · 배열 끝 너머', 3, 'rows[5]', 'form=block depth=2 stuck=2 as_root=-'],
    [
      '섹션 안 · 없는 번호(blocks 칸은 있다)',
      2,
      'blocks[5].text',
      'form=root depth=3 stuck=2 as_root=other',
    ],
    [
      '섹션 안 · 셋째 마디에서 막힘',
      2,
      `blocks[0].${ODD}`,
      'form=root depth=3 stuck=3 as_root=other',
    ],
    [
      '섹션 · 같은 번호 · 나머지는 섹션 자신에 있다',
      2,
      'blocks[2].title',
      'form=root depth=3 stuck=2 as_root=hit',
    ],
    [
      'blocks 다음이 번호가 아니면 뿌리 꼴이 아니다',
      1,
      'blocks.x',
      'form=block depth=2 stuck=1 as_root=-',
    ],
  ];
  for (const [what, block, field, shape] of cases) {
    test(`${what} — ${shape}`, async () => {
      const r = await get(block, field);
      assert.equal(r.error, 'field_not_found', JSON.stringify(r).slice(0, 300));
      assert.deepEqual(shapeLines(), [`[Reports] field_not_found 꼴: tool=get_report ${shape}`]);
    });
  }

  test('응답은 예전 그대로 — 칸 넷(error · message · at · fields) · 문구 · 줄은 응답에 안 섞인다', async () => {
    const r = await get(1, 'blocks[1].content');
    assert.deepEqual(Object.keys(r), ['error', 'message', 'at', 'fields']);
    assert.equal(r.message, '블록 1 에 blocks 가 없습니다 — 창으로 받을 수 있는 칸은 fields');
    assert.equal(r.at, 'blocks');
    assert.deepEqual(r.fields, [
      { path: 'type', kind: 'text', size: 4 },
      { path: 'content', kind: 'text', size: 4 },
      { path: 'lang', kind: 'text', size: 3 },
    ]);
    const nested = await get(2, 'blocks[5].text');
    assert.deepEqual(Object.keys(nested), ['error', 'message', 'at', 'fields']);
    assert.equal(nested.at, 'blocks[5]');
  });
});

describe('② update_report_blocks — 칸 고치기도 같은 줄 · 응답 그대로 · 판 안 생김', () => {
  test('edit_text 에 뿌리 경로 — op=edit_text · hit', async () => {
    const before = versions();
    const r = await upd([
      { op: 'edit_text', i: 1, field: 'blocks[1].content', offset: 0, expect: '본', insert: '본' },
    ]);
    assert.equal(r.error, 'field_not_found', JSON.stringify(r));
    assert.deepEqual(Object.keys(r), ['error', 'message', 'op_index', 'index', 'field', 'at']);
    assert.equal(
      r.message,
      '연산 0(edit_text): 1 번 블록의 blocks[1].content 가 없습니다(blocks 에서 막힘) — get_report 색인의 fields 나 그 블록을 읽어 경로를 확인하세요',
    );
    assert.deepEqual([r.op_index, r.index, r.field, r.at], [0, 1, 'blocks[1].content', 'blocks']);
    assert.equal(versions(), before, '거절은 아무것도 쓰지 않는다');
    assert.deepEqual(shapeLines(), [
      '[Reports] field_not_found 꼴: tool=update_report_blocks op=edit_text form=root depth=3 stuck=1 as_root=hit',
    ]);
  });

  test('replace_rows 에 없는 칸 — op=replace_rows · bare', async () => {
    const r = await upd([{ op: 'replace_rows', i: 3, field: ODD, from: 0, to: 0, rows: [] }]);
    assert.equal(r.error, 'field_not_found', JSON.stringify(r));
    assert.deepEqual(Object.keys(r), ['error', 'message', 'op_index', 'index', 'field', 'at']);
    assert.deepEqual(shapeLines(), [
      '[Reports] field_not_found 꼴: tool=update_report_blocks op=replace_rows form=bare depth=1 stuck=1 as_root=-',
    ]);
  });

  test('실패한 연산(op_index)의 경로를 본다 — 앞 연산 · 다른 블록이 아니라', async () => {
    const r = await upd([
      { op: 'edit_text', i: 1, field: 'content', offset: 0, expect: '본', insert: '본' },
      { op: 'edit_text', i: 2, field: 'blocks[2].title', offset: 0, expect: '절', insert: '절' },
    ]);
    assert.equal(r.error, 'field_not_found', JSON.stringify(r));
    assert.equal(r.op_index, 1);
    assert.deepEqual(shapeLines(), [
      '[Reports] field_not_found 꼴: tool=update_report_blocks op=edit_text form=root depth=3 stuck=2 as_root=hit',
    ]);
  });
});

describe('③ 줄의 경계', () => {
  test('칸 이름 · 값 · 경로 글이 줄에 없다 — 꼴과 수만', async () => {
    await get(1, `blocks[1].${ODD}`);
    await get(0, `items[3].${ODD}`);
    await upd([{ op: 'replace_rows', i: 3, field: `${ODD}[2]`, from: 0, to: 0, rows: [] }]);
    const lines = shapeLines();
    assert.equal(lines.length, 3);
    for (const l of lines) {
      assert.ok(!l.includes(ODD), l);
      assert.ok(!/blocks\[|items|content|\[\d/.test(l), l);
      assert.match(
        l,
        /^\[Reports\] field_not_found 꼴: tool=[a-z_]+( op=[a-z_]+)? form=(root|bare|block) depth=\d+ stuck=\d+ as_root=(hit|miss|other|-)$/,
      );
    }
  });

  test('정보 수준 — out 으로 · code= 없음 · error 쪽엔 아무것도', async () => {
    await get(1, 'blocks[1].content');
    assert.equal(shapeLines().length, 1);
    assert.ok(!shapeLines()[0].includes('code='), shapeLines()[0]);
    assert.deepEqual(errs, []);
  });

  test('다른 거절 · 성공엔 줄이 없다 — field_invalid · field_not_windowable · block_not_found · 창 · 칸 고치기 성공', async () => {
    assert.equal((await get(1, 'a..b')).error, 'field_invalid');
    assert.equal((await get(2, 'blocks[0]')).error, 'field_not_windowable');
    assert.equal((await get(2, 'num')).kind, 'text');
    assert.equal((await get(9, 'content')).error, 'block_not_found');
    assert.equal(
      (await call('get_report', { workspace: WS, name: NAME, block: 3, field: 'columns' })).kind,
      'items',
    );
    assert.equal(
      (
        await upd([
          { op: 'edit_text', i: 1, field: 'lang', offset: 0, expect: 'txt', insert: 'txt' },
        ])
      ).error,
      'no_change',
    );
    assert.equal(
      (await upd([{ op: 'edit_text', i: 1, field: 'a..b', offset: 0, expect: 'x', insert: 'y' }]))
        .error,
      'field_invalid',
    );
    assert.equal(
      (await upd([{ op: 'edit_text', i: 3, field: 'rows', offset: 0, expect: 'x', insert: 'y' }]))
        .error,
      'field_not_text',
    );
    assert.deepEqual(shapeLines(), []);
  });
});

describe('④ 몰릴 때 — 툴 × 꼴마다 한 창(5분)에 스물까지 · 나머지는 센다', () => {
  test('같은 꼴 스물둘 = 스무 줄 · 다른 꼴은 따로 센다 · 다음 창엔 다시 찍는다', async () => {
    for (let k = 0; k < 22; k++) await get(1, 'blocks[1].content');
    await get(1, ODD);
    await upd([{ op: 'replace_rows', i: 3, field: 'blocks[3].rows', from: 0, to: 0, rows: [] }]);
    const lines = shapeLines();
    assert.equal(lines.filter((l) => l.includes('tool=get_report form=root')).length, 20);
    assert.equal(lines.filter((l) => l.includes('tool=get_report form=bare')).length, 1);
    assert.equal(
      lines.filter((l) => l.includes('tool=update_report_blocks op=replace_rows form=root')).length,
      1,
    );
    resetLogWindowForTest();
    await get(1, 'blocks[1].content');
    assert.equal(shapeLines().length, 23);
  });
});
