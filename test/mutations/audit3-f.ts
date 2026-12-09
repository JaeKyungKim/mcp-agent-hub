// 3차 코드 점검 묶음 F "다시 재기"(리포트 #2211 중-9 · 11-12) — field_not_found 의 경로 꼴 로그를 하나씩 되돌린다.
//   F = 꼴 판정(src/reports/block-path.ts fieldShape — root · bare · block · depth · stuck · as_root) /
//   L = 로그 줄(src/util/log-events.ts — 정보 수준 · as_root 의 - · op · 툴 × 꼴마다 한 창에 스물 · 묶음 키) /
//   W = get_report 창의 배선(줄 빠짐 · 다른 블록 · 다른 번호 · 꼴이 응답에 섞임 · 경로 글이 줄에 샘) /
//   U = update_report_blocks 의 배선(줄 빠짐 · 앞 연산 · 꼴이 응답에 섞임 · replace_rows 빠짐 · 다른 바탕 블록).
//   시험 = test/report-field-not-found-log.test.ts(꼴마다 · 응답 그대로 · 칸 고치기 · 줄의 경계 · 몰릴 때).
// 돌리기 = npm run mutate -- audit3-f
import type { MutationBundle } from './types';

const BP = 'src/reports/block-path.ts';
const LE = 'src/util/log-events.ts';
const RT = 'src/tools/report.ts';
const RU = 'src/tools/report-update.ts';

const T = ['test/report-field-not-found-log.test.ts'];

const P_HIT = /뿌리 경로를 그대로/;
const P_EMPTY = /나머지가 비었다/;
const P_OTHER = /다른 블록 번호/;
const P_BARE = /칸 이름 하나/;
const P_IDX = /글에 번호/;
const P_ARR = /배열 끝 너머/;
const P_SECT = /없는 번호\(blocks 칸은 있다\)/;
const P_NOTNUM = /blocks 다음이 번호가 아니면/;
const P_RESP = /응답은 예전 그대로/;
const P_UPD_HIT = /edit_text 에 뿌리 경로/;
const P_UPD_ROWS = /replace_rows 에 없는 칸/;
const P_UPD_IDX = /실패한 연산\(op_index\)/;
const P_INFO = /정보 수준/;
const P_LEAK = /칸 이름 · 값 · 경로 글이 줄에 없다/;
const P_WIN = /같은 꼴 스물둘/;

const ROOT_LINE =
  "const root = path.length >= 2 && path[0] === 'blocks' && typeof path[1] === 'number';";

export default {
  about:
    '3차 점검 묶음 F — field_not_found 의 경로 꼴 로그(fieldShape · [Reports] field_not_found 꼴 · get_report 창 · update_report_blocks 칸 고치기)',
  tests: T,
  mutations: [
    // ── F: 꼴 판정 ──
    {
      id: 'F1',
      name: 'blocks 다음이 번호가 아니어도 뿌리 꼴 — blocks.x 를 root 로',
      edits: [
        { file: BP, from: ROOT_LINE, to: "const root = path.length >= 2 && path[0] === 'blocks';" },
      ],
      expect: [P_NOTNUM],
    },
    {
      id: 'F2',
      name: '칸 이름 + 번호면 다 뿌리 꼴 — content[2] · rows[5] 를 root 로',
      edits: [
        {
          file: BP,
          from: ROOT_LINE,
          to: "const root = path.length >= 2 && typeof path[1] === 'number';",
        },
      ],
      expect: [P_IDX, P_ARR],
    },
    {
      id: 'F3',
      name: '같은 블록 · 다른 블록 판정을 뒤집음',
      edits: [
        {
          file: BP,
          from: "asRoot = path[1] !== i ? 'other' :",
          to: "asRoot = path[1] === i ? 'other' :",
        },
      ],
      expect: [P_HIT, P_OTHER],
    },
    {
      id: 'F4',
      name: '나머지가 비어도(blocks[i] 만) hit',
      edits: [
        {
          file: BP,
          from: 'rest.length > 0 && resolvePath(block, rest).ok',
          to: 'resolvePath(block, rest).ok',
        },
      ],
      expect: [P_EMPTY],
    },
    {
      id: 'F5',
      name: 'blocks[N] 를 떼지 않고 통째 경로로 풀어 봄 — hit 이 사라진다',
      edits: [{ file: BP, from: 'resolvePath(block, rest).ok', to: 'resolvePath(block, path).ok' }],
      expect: [P_HIT],
    },
    {
      id: 'F6',
      name: '마디 둘까지 bare — content[2] 를 칸 이름 하나로',
      edits: [
        {
          file: BP,
          from: "path.length === 1 ? 'bare' : 'block'",
          to: "path.length <= 2 ? 'bare' : 'block'",
        },
      ],
      expect: [P_IDX],
    },
    {
      id: 'F7',
      name: 'depth 하나 모자람',
      edits: [{ file: BP, from: 'depth: path.length,', to: 'depth: path.length - 1,' }],
      expect: [P_HIT, P_BARE],
    },
    {
      id: 'F8',
      name: 'stuck 이 [번호] 마디를 안 셈(점으로만 나눔)',
      edits: [
        {
          file: BP,
          from: 'stuck: parsePath(at)?.length ?? 0,',
          to: "stuck: at.split('.').length,",
        },
      ],
      expect: [P_IDX, P_SECT],
    },
    {
      id: 'F9',
      name: 'stuck = depth(막힌 자리 대신 경로 길이)',
      edits: [{ file: BP, from: 'stuck: parsePath(at)?.length ?? 0,', to: 'stuck: path.length,' }],
      expect: [P_HIT],
    },
    // ── L: 로그 줄 ──
    {
      id: 'L1',
      name: '정보 → 경고(code= 가 붙고 Issues 에 겹쳐 센다)',
      edits: [
        {
          file: LE,
          from: "'reports.field_not_found',\n      'info',",
          to: "'reports.field_not_found',\n      'warn',",
        },
      ],
      expect: [P_INFO],
    },
    {
      id: 'L2',
      name: 'as_root 가 없을 때 - 대신 null',
      edits: [{ file: LE, from: "as_root=${f.asRoot ?? '-'}", to: 'as_root=${f.asRoot}' }],
      expect: [P_BARE],
    },
    {
      id: 'L3',
      name: '줄에서 op 빠짐',
      edits: [{ file: LE, from: "${f.op ? ` op=${f.op}` : ''}", to: '' }],
      expect: [P_UPD_HIT, P_UPD_ROWS],
    },
    {
      id: 'L4',
      name: '툴 × 꼴마다 한 창에 스물 → 셋',
      edits: [
        {
          file: LE,
          from: "as_root=${f.asRoot ?? '-'}`,\n      20,",
          to: "as_root=${f.asRoot ?? '-'}`,\n      3,",
        },
      ],
      expect: [P_WIN],
    },
    {
      id: 'L5',
      name: '묶음 키에서 꼴 빠짐 — 한 꼴이 몰리면 다른 꼴 줄도 막힌다',
      edits: [{ file: RT, from: '{ group: `${tool} ${shape.form}` }', to: '{ group: tool }' }],
      expect: [P_WIN],
    },
    // ── W: get_report 창 배선 ──
    {
      id: 'W1',
      name: 'get_report 창의 줄 빠짐',
      edits: [
        {
          file: RT,
          from: "    logFieldNotFound('get_report', fieldShape(all[i], i, path, got.at));\n",
          to: '',
        },
      ],
      expect: [P_HIT, P_BARE],
    },
    {
      id: 'W2',
      name: '다른 블록(0 번)으로 꼴을 잼',
      edits: [
        {
          file: RT,
          from: "logFieldNotFound('get_report', fieldShape(all[i], i, path, got.at));",
          to: "logFieldNotFound('get_report', fieldShape(all[0], i, path, got.at));",
        },
      ],
      expect: [P_HIT],
    },
    {
      id: 'W3',
      name: '요청한 블록 번호 대신 0 — 같은 블록을 다른 블록으로',
      edits: [
        {
          file: RT,
          from: "logFieldNotFound('get_report', fieldShape(all[i], i, path, got.at));",
          to: "logFieldNotFound('get_report', fieldShape(all[i], 0, path, got.at));",
        },
      ],
      expect: [P_HIT, P_EMPTY],
    },
    {
      id: 'W4',
      name: '꼴이 응답에 섞임(응답 바이트가 바뀐다)',
      edits: [
        {
          file: RT,
          from: '{ at: got.at, fields: listed() }',
          to: '{ at: got.at, fields: listed(), shape: fieldShape(all[i], i, path, got.at) }',
        },
      ],
      expect: [P_RESP],
    },
    {
      id: 'W5',
      name: '경로 글이 줄에 샘(툴 칸에 field 를 붙임)',
      edits: [
        {
          file: RT,
          from: "logFieldNotFound('get_report', fieldShape(all[i], i, path, got.at));",
          to: 'logFieldNotFound(`get_report ${field}`, fieldShape(all[i], i, path, got.at));',
        },
      ],
      expect: [P_LEAK],
    },
    // ── U: update_report_blocks 배선 ──
    {
      id: 'U1',
      name: '칸 고치기의 줄 빠짐',
      edits: [
        {
          file: RU,
          from: "        if (r.notFound) logFieldNotFound('update_report_blocks', r.notFound.shape, r.notFound.op);\n",
          to: '',
        },
      ],
      expect: [P_UPD_HIT, P_UPD_ROWS],
    },
    {
      id: 'U2',
      name: '실패한 연산 대신 첫 연산의 경로',
      edits: [{ file: RU, from: 'parsedOps.ops[res.op_index]', to: 'parsedOps.ops[0]' }],
      expect: [P_UPD_IDX],
    },
    {
      id: 'U3',
      name: '꼴이 응답(extra)에 섞임',
      edits: [
        {
          file: RU,
          from: "return fail(code, message, rest, code === 'field_not_found'",
          to: "return fail(code, message, { ...rest, notFound: notFoundOf(base.blocks, parsedOps.ops[res.op_index], res.at) }, code === 'field_not_found'",
        },
      ],
      expect: [P_UPD_HIT],
    },
    {
      id: 'U4',
      name: 'replace_rows 빠짐(edit_text 만)',
      edits: [
        {
          file: RU,
          from: "(op.op !== 'edit_text' && op.op !== 'replace_rows')",
          to: "op.op !== 'edit_text'",
        },
      ],
      expect: [P_UPD_ROWS],
    },
    {
      id: 'U5',
      name: '바탕 판의 다른 블록(0 번)으로 꼴을 잼',
      edits: [
        {
          file: RU,
          from: 'fieldShape(base[op.i], op.i, path, at)',
          to: 'fieldShape(base[0], op.i, path, at)',
        },
      ],
      expect: [P_UPD_HIT],
    },
  ],
} satisfies MutationBundle;
