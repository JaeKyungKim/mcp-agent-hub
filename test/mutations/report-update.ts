// update_report_blocks 툴(바탕 판 확인 · immediate · 신원 · 검증 · 상태)
// 옮김: 세션 임시 폴더의 mutate-report-update.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- report-update
import type { MutationBundle } from './types';

export default {
  about: 'update_report_blocks 툴(바탕 판 확인 · immediate · 신원 · 검증 · 상태)',
  tests: ['test/report-update.test.ts', 'test/report-block-ops.test.ts'],
  mutations: [
    {
      id: 'T1',
      name: '바탕 판 확인 빼기',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'if (latest.id !== base_id) {',
          to: 'if (false) {',
        },
      ],
    },
    {
      id: 'T2',
      name: '트랜잭션을 deferred 로',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: "}, { behavior: 'immediate' });",
          to: "}, { behavior: 'deferred' });",
        },
      ],
    },
    {
      id: 'T3',
      name: 'base_not_found 가림(늘 conflict)',
      edits: [{ file: 'src/tools/report-update.ts', from: 'if (!known) {', to: 'if (false) {' }],
    },
    {
      id: 'T4',
      name: 'meta 덮어쓰기',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'const metaOut = mergeMeta(base.meta, meta);',
          to: 'const metaOut = (meta ?? base.meta) as typeof base.meta;',
        },
      ],
    },
    {
      id: 'T5',
      name: 'no_change 빼기',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: '&& newTitle === latest.title) {',
          to: '&& newTitle === latest.title && false) {',
        },
      ],
    },
    {
      id: 'T6',
      name: '세션 신원 확인 빼기',
      edits: [
        {
          // 세션 대조는 파일 · 머신 · 리포트 툴이 같이 쓰는 감싸기 하나(caller-check.ts · 묶음 G3)
          file: 'src/tools/caller-check.ts',
          from: "  if (who.kind !== 'mismatch') return null;\n  const field",
          to: "  if (who.kind !== 'mismatch' || who.session) return null;\n  const field",
        },
      ],
    },
    {
      id: 'T7',
      name: '워크스페이스 구성원 확인 빼기',
      edits: [
        // 소속 확인을 실재 확인으로(다른 워크스페이스 에이전트 허용 · 지움은 그대로 거절) — 감싸기 하나(caller-check.ts · 묶음 G3)
        {
          file: 'src/tools/caller-check.ts',
          from: '    if (!agentId || !memberOf(ws, agentId)) {',
          to: '    if (!agentId || !agentExists(agentId)) {',
        },
      ],
    },
    {
      id: 'T8',
      name: '옮긴 블록도 검증 결과로(다시 다듬음)',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: '(res.origin[k] === null || res.edited[k] ? b : parsed.data.blocks[k])',
          to: 'parsed.data.blocks[k]',
        },
      ],
    },
    {
      id: 'T9',
      name: '넣은 블록을 다듬지 않음(검증 결과 버림)',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: '(res.origin[k] === null || res.edited[k] ? b : parsed.data.blocks[k])',
          to: 'b',
        },
      ],
    },
    {
      id: 'T10',
      name: 'op_index 를 결과 번호로',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'op_index: res.origin[iss.path[1]]',
          to: 'op_index: iss.path[1]',
        },
      ],
    },
    {
      id: 'T11',
      name: '밝힌 상태 버림',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'title: newTitle, data, declared });',
          to: 'title: newTitle, data, declared: null });',
        },
      ],
    },
    {
      id: 'T12',
      name: '템플릿을 기본값으로',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'template: latest.template,',
          to: "template: 'design-report',",
        },
      ],
    },
    {
      id: 'T13',
      name: '저자를 바탕 판 저자로',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'agentId: from_agent_id, template',
          to: 'agentId: latest.agentId, template',
        },
      ],
    },
    {
      id: 'T14',
      name: 'readable_whole 늘 true',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'const readable = size !== null && size <= REPORT_SAFE_CHARS;',
          to: 'const readable = true;',
        },
      ],
    },
    {
      id: 'T15',
      name: 'title 무시',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'const newTitle = title ?? latest.title;',
          to: 'const newTitle = latest.title;',
        },
      ],
    },
    {
      id: 'T16',
      name: 'op 꼴 검사 빼기',
      edits: [
        { file: 'src/tools/report-update.ts', from: 'if (!parsedOps.ok) {', to: 'if (false) {' },
      ],
    },
    {
      id: 'T17',
      name: 'meta 검증 실패도 지나감(바탕 meta 저장)',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'meta: metaOut ?? undefined });',
          to: 'meta: base.meta ?? undefined });',
        },
      ],
    },
    {
      id: 'T18',
      name: '최신본 대신 가장 오래된 판',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'ORDER BY id DESC LIMIT 1',
          to: 'ORDER BY id ASC LIMIT 1',
        },
      ],
    },
    {
      id: 'T19',
      name: '상태 판정 빼기',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'if (!j.ok) return err(j.code, j.message);',
          to: '',
        },
      ],
    },
    {
      id: 'O1',
      name: '받지 않는 칸 허용',
      edits: [
        { file: 'src/reports/block-ops.ts', from: 'if (extra.length) {', to: 'if (false) {' },
      ],
    },
    {
      id: 'O2',
      name: '빠진 칸 허용',
      edits: [
        { file: 'src/reports/block-ops.ts', from: 'if (missing.length) {', to: 'if (false) {' },
      ],
    },
    {
      id: 'O3',
      name: 'undefined 칸도 준 것으로',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'const given = Object.keys(r).filter((f) => r[f] !== undefined);',
          to: 'const given = Object.keys(r);',
        },
      ],
    },
    {
      id: 'O4',
      name: '모르는 op 를 프로토타입으로 통과',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: "typeof r.op === 'string' && Object.prototype.hasOwnProperty.call(OP_FIELDS, r.op) ? ",
          to: "typeof r.op === 'string' && r.op in OP_FIELDS ? ",
        },
      ],
    },
    {
      id: 'R1',
      name: 'InTx 가드 빼기',
      edits: [
        {
          file: 'src/reports/register.ts',
          from: 'if (!sqlite.inTransaction) throw',
          to: 'if (false) throw',
        },
      ],
    },
  ],
} satisfies MutationBundle;
