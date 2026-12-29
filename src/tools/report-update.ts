// update_report_blocks — 리포트의 새 판을 블록 단위로(설계 docs/DESIGN-report-block-update.md · 리포트 규칙 src/reports/CLAUDE.md).
// 왜: 판의 절반 넘게가 get_report 읽기 한도를 넘어 통째로 못 읽는다 — 조각으로 받아 다시 맞춰 통째로 보내던 일을
// "바꾼 블록만 보내고 나머지는 허브가 바탕 판에서 바이트 그대로 옮기는" 일로 바꾼다(재는 명령 scripts/report-version-diffs.ts).
//   · append-only 그대로 — 새 판 INSERT 하나 · 넣는 자리는 register.ts 의 insertReportVersionInTx — register_report 와 같은 함수
//   · 바탕 판(base_id)이 지금 최신본인지 확인과 넣기를 **한 immediate 트랜잭션**에서 — 확인 뒤 남이 넣는 틈이 없다
//   · 결과는 register_report 와 같은 검증(reportDataSchema) · 거절하면 아무것도 쓰지 않는다
import { z } from 'zod';
import { db, sqlite } from '../db';
import { touchAgent } from '../agents/liveness';
import { reportDataSchema } from '../reports/schema';
import { REPORT_COLS, REPORT_SAFE_CHARS, renderedSize, shapeReport, type StoredReportRow } from '../reports/store';
import { insertReportVersionInTx, type DeclaredStatus } from '../reports/register';
import { REGISTER_STATES, judgeStatusChange } from '../reports/status';
import { MAX_OPS, applyBlockOps, mergeMeta, toBlockOps, type Applied, type BlockOp } from '../reports/block-ops';
import { fieldShape, parsePath, type FieldShape } from '../reports/block-path';
import { lintReport, warningsField } from '../reports/lint';
import { callerRefusal } from './caller-check';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets } from '../util/secret-shapes';
import { logFieldNotFound, reportReadJson, reportScanFields } from './report';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tr } from '../i18n';

type Extra = { sessionId?: string } | undefined;

export const updateReportBlocksInputSchema = {
  workspace: z.string().describe('워크스페이스 ID'),
  name: z.string().describe('고칠 리포트 name — 새 판의 주소다(name 없는 리포트는 이 툴로 못 고친다)'),
  from_agent_id: z.string().describe('**자기** 에이전트 ID(이 워크스페이스에 등록된 것) — 새 판의 저자로 남는다'),
  base_id: z.number().describe('읽은 판의 id(get_report 의 id) — 지금 최신본이 아니면 base_conflict 로 거절'),
  ops: z
    .array(
      // 한 꼴의 느슨한 객체 — 연산별 필수 칸 · 받지 않는 칸은 핸들러가 본다(toBlockOps · 조용히 버리지 않는다)
      z.looseObject({
        op: z.enum(['replace', 'insert', 'remove', 'edit_text', 'replace_rows']),
        i: z.number().optional(),
        before: z.number().optional(),
        block: z.record(z.string(), z.any()).optional(),
        expect_type: z.string().optional(),
        field: z.string().optional(),
        offset: z.number().optional(),
        expect: z.string().optional(),
        insert: z.string().optional(),
        from: z.number().optional(),
        to: z.number().optional(),
        rows: z.array(z.any()).optional(),
      }),
    )
    .min(1)
    .max(MAX_OPS)
    .describe(
      `1~${MAX_OPS} 개 · 번호 · 위치는 모두 바탕 판 기준 — {op:"replace", i, block, expect_type?} · {op:"insert", before, block}(before = 블록 수면 맨 끝) · {op:"remove", i, expect_type?} · ` +
        '{op:"edit_text", i, field, offset, expect, insert}(글 칸의 offset 부터 expect 를 insert 로) · {op:"replace_rows", i, field, from, to, rows}(배열 칸의 [from, to) 를 rows 로)',
    ),
  title: z.string().optional().describe('주면 제목을 바꾼다(없으면 바탕 판 그대로)'),
  meta: z.record(z.string(), z.any()).optional().describe('준 키만 바꾼다 — 값 null = 그 키 지움 · 안 준 키는 바탕 판 그대로'),
  status: z.enum(REGISTER_STATES).optional().describe('이 판의 상태(선택) — register_report 와 같다: draft · awaiting_decision(decider 필수)'),
  status_reason: z.string().optional().describe('status 의 이유·결정할 내용(선택)'),
  decider: z.string().optional().describe("awaiting_decision 일 때 누가 정하나 — 'user' 또는 role·에이전트 ID"),
};

/** 칸 고치기의 field_not_found — 연산 이름과 경로의 꼴(로그만 · 응답에 싣지 않는다 · 리포트 #2211 중-9) */
type NotFound = { op: string; shape: FieldShape };

/** 실패한 연산이 칸 고치기면 그 경로의 꼴 — 바탕 판의 i 번 블록 기준(applyBlockOps 가 본 것과 같은 블록 · 같은 경로) */
function notFoundOf(base: readonly unknown[], op: BlockOp | undefined, at: unknown): NotFound | undefined {
  if (!op || (op.op !== 'edit_text' && op.op !== 'replace_rows') || typeof at !== 'string') return undefined;
  const path = parsePath(op.field);
  return path ? { op: op.op, shape: fieldShape(base[op.i], op.i, path, at) } : undefined;
}

type TxResult =
  | { ok: false; code: string; message: string; extra?: Record<string, unknown>; notFound?: NotFound }
  | {
      ok: true;
      id: number;
      ins: ReturnType<typeof insertReportVersionInTx>;
      applied: Applied;
      blocks: number;
      lint: ReturnType<typeof lintReport>;
      /** 비밀 모양을 훑을 칸 — 넣은 · 바꾼 블록 · 바꾼 제목 · 준 meta 키(트랜잭션 밖에서 훑는다 · 로그도 거기서) */
      scan: ReturnType<typeof reportScanFields>;
    };

export function registerUpdateReportBlocks(server: McpServer) {
  server.registerTool(
    'update_report_blocks',
    {
      title: 'Update Report Blocks',
      description:
        '리포트(name)의 **새 판**을 블록 단위로 만듭니다 — 바꾼 블록만 보내고 나머지는 허브가 바탕 판에서 그대로 옮깁니다(통째로 다시 보내는 register_report 대신). ' +
        '큰 리포트(get_report 가 블록 색인을 주는 것)를 고칠 때 씁니다 — base_id 와 블록 번호는 get_report(blocks_only=true) 의 id · 색인입니다. ' +
        'ops 의 번호는 모두 바탕 판 기준입니다 — 앞의 넣기·빼기로 밀리지 않습니다. replace{i, block} · insert{before, block}(before = 블록 수면 맨 끝 · 같은 자리 여럿은 준 순서) · remove{i}. ' +
        'expect_type 을 주면 그 자리 블록의 type 이 다를 때 거절합니다(번호 실수 잡기). 한 자리에 replace·remove 는 하나만 · 옮기기는 remove + insert. ' +
        '**큰 블록의 한 곳만** 고칠 때는 블록 통째 대신 칸 고치기를 쓰세요: edit_text{i, field, offset, expect, insert} = 블록 안 글 칸(field = get_report 창 읽기의 경로 · offset = 창 응답과 같은 단위)에서 offset 부터 expect 를 insert 로 바꿉니다 — ' +
        'expect 는 필수(그 자리 지금 글 · 다르면 op_target_mismatch 와 실제 글 · 넣기만 할 때도 앞이나 뒤 글 몇 자를 expect 로 잡고 insert 에 다시 넣기) · ' +
        'replace_rows{i, field, from, to, rows} = 배열 칸(표 rows · 목록 items)의 [from, to) 를 rows 로(from = to 면 넣기 · rows=[] 면 빼기). ' +
        '한 블록에 겹치지 않는 고치기 여럿 가능(위치도 바탕 판 기준이라 앞 고치기에 밀리지 않음) · 고치기와 replace·remove 는 한 블록에 섞지 못합니다(op_conflict). ' +
        '⛔ get_report 부분 응답의 {i, block} 을 그대로 넣지 말고 안쪽 block 만 넣으세요. ' +
        'base_id = 읽은 판의 id — 그 사이 다른 판이 올라왔으면 base_conflict(latest_id · latest_agent · latest_at), base_id 가 이 name 의 판이 아니면 base_not_found(latest_id)로 거절하고 아무것도 쓰지 않습니다(남의 수정을 조용히 덮지 않게). ' +
        'title 은 주면 바꾸고 meta 는 준 키만 바꿉니다(값 null = 그 키 지움). 결과는 register_report 와 같은 검증을 지나 같은 길로 새 판이 됩니다(옛 판 주소는 그대로 · 이전 판의 상태는 풀리고 status_lapsed 로 알림). ' +
        '바뀐 것이 없으면 no_change 로 판을 쌓지 않습니다. ⛔ 한글을 \\uXXXX 로 이스케이프하지 마세요 — 그대로 넣습니다. ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: updateReportBlocksInputSchema,
    },
    async ({ workspace, name: rawName, from_agent_id, base_id, ops: rawOps, title, meta, status, status_reason, decider }, extra: Extra) => {
      const name = rawName.trim(); // stored names are trimmed (register_report) — look up the same way (#3780 C1-5)
      // 상태를 밝혔으면 **넣기 전에** 판정한다(register_report 와 같은 규칙).
      let declared: DeclaredStatus | null = null;
      if (status || status_reason || decider) {
        if (!status) return err('status_required', tr`status_reason·decider 는 status 와 함께 줍니다.`);
        const j = judgeStatusChange({ state: status, reason: status_reason, decider }, 'agent', null);
        if (!j.ok) return err(j.code, j.message);
        declared = { state: status, reason: j.value.reason, decider: j.value.decider };
      }
      // 남의 문서를 고치는 길이라 저자를 비워 두지 않는다(결정 ⓐ — register_report 는 선택 칸 그대로) — 워크스페이스 · 소속 · 지움 ·
      // 세션 대조 = 파일 · 머신 툴과 같은 감싸기(src/tools/caller-check.ts)
      const bad = callerRefusal('reports', { tool: 'update_report_blocks', agentId: from_agent_id, extra, ws: workspace });
      if (bad) return bad;
      const parsedOps = toBlockOps(rawOps);
      if (!parsedOps.ok) {
        const { ok: _ok, code, message, ...rest } = parsedOps;
        return err(code, message, rest);
      }
      touchAgent(from_agent_id);

      // ⚠️ behavior: 'immediate' — 최신본 확인(읽기)으로 시작해 넣기(쓰기)로 끝난다. deferred 면 읽기→쓰기 승격 때
      // busy handler 없이 SQLITE_BUSY 이고, 무엇보다 확인과 넣기 사이에 남이 끼어들 수 있다.
      const r = db.transaction((): TxResult => {
        const fail = (code: string, message: string, extra?: Record<string, unknown>, notFound?: NotFound): TxResult => ({
          ok: false,
          code,
          message,
          extra,
          ...(notFound ? { notFound } : {}),
        });
        const latest = sqlite
          .prepare(`SELECT ${REPORT_COLS} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT 1`)
          .get(workspace, name) as StoredReportRow | undefined;
        if (!latest) return fail('report_not_found', tr`${workspace} 에 name="${name}" 인 리포트가 없습니다 — 처음 만드는 것은 register_report 로.`);
        if (latest.id !== base_id) {
          const known = sqlite.prepare(`SELECT id FROM reports WHERE id = ? AND workspace_id = ? AND name = ?`).get(base_id, workspace, name);
          if (!known) {
            return fail('base_not_found', tr`base_id=${base_id} 는 ${workspace}/${name} 의 판이 아닙니다 — get_report(workspace="${workspace}", name="${name}", blocks_only=true) 의 id 를 넣으세요.`, {
              latest_id: latest.id,
            });
          }
          return fail(
            'base_conflict',
            tr`읽은 판 #${base_id} 뒤에 새 판 #${latest.id} 가 올라왔습니다(${latest.agentId ?? tr`저자 없음`} · ${latest.createdAt}) — 그 판을 다시 읽고 번호를 맞춰 base_id=${latest.id} 로 보내세요. 아무것도 쓰지 않았습니다.`,
            { latest_id: latest.id, latest_agent: latest.agentId, latest_at: latest.createdAt },
          );
        }
        const base = shapeReport(latest);
        if (!base) return fail('report_parse_failed', tr`바탕 판 데이터 파싱에 실패했습니다.`);

        const res = applyBlockOps(base.blocks, parsedOps.ops);
        if (!res.ok) {
          const { ok: _ok, code, message, ...rest } = res;
          return fail(code, message, rest, code === 'field_not_found' ? notFoundOf(base.blocks, parsedOps.ops[res.op_index], res.at) : undefined);
        }
        const metaOut = mergeMeta(base.meta, meta);
        const parsed = reportDataSchema.safeParse({ blocks: res.blocks, meta: metaOut ?? undefined });
        if (!parsed.success) {
          // 결과 블록 번호 → 그것을 넣은 연산(바탕 판에서 옮긴 블록이면 null — 그 블록을 replace 해서 고친다)
          const issues = parsed.error.issues.slice(0, 20).map((iss) =>
            iss.path[0] === 'blocks' && typeof iss.path[1] === 'number' ? { ...iss, op_index: res.origin[iss.path[1]] } : iss,
          );
          const first = issues.find((x) => 'op_index' in x) as { op_index: number | null } | undefined;
          return fail('validation_failed', tr`결과 블록이 검증을 지나지 못했습니다 — op_index 의 연산이 넣은 블록을 list_report_templates 의 형식대로 고치세요(op_index=null 은 바탕 판에서 옮긴 블록).`, {
            op_index: first ? first.op_index : null,
            issues,
          });
        }
        // 넣은 · 바꾼 블록은 검증 결과(register_report 와 같은 꼴 — 기본값 채움)로, 옮긴 블록은 바탕 판 그대로(바이트까지).
        // 칸만 고친 블록(edit_text · replace_rows)도 다듬지 않는다 — 그 칸 말고는 바탕 그대로여야 한다(옛 블록의 스키마 밖 칸이 사라지지 않게).
        const blocks = res.blocks.map((b, k) => (res.origin[k] === null || res.edited[k] ? b : parsed.data.blocks[k]));
        const metaStored = metaOut === base.meta ? base.meta : (parsed.data.meta ?? null);
        const data = JSON.stringify({ meta: metaStored, blocks });
        const newTitle = title ?? latest.title;
        if (data === JSON.stringify({ meta: base.meta, blocks: base.blocks }) && newTitle === latest.title) {
          return fail('no_change', tr`연산 결과가 바탕 판 #${latest.id} 와 같습니다(블록·제목·meta) — 새 판을 만들지 않았습니다. 상태만 바꾸려면 set_report_status.`);
        }
        const ins = insertReportVersionInTx({ workspace, agentId: from_agent_id, template: latest.template, name, title: newTitle, data, declared });
        // 경고는 이번에 넣은 · 바꾼 블록과 바꾼 제목만(옮긴 블록의 옛 문제를 고칠 때마다 되풀이하지 않는다 · src/reports/lint.ts)
        const touched = new Set(res.origin.flatMap((o, k) => (o === null ? [] : [k])));
        // 템플릿 = 바탕 판 그대로(이 툴은 template 을 받지 않는다) · 권장 절 경고는 바탕 판에 있던 것이 이번에 빠졌을 때만(base)
        const lint = lintReport({
          title: newTitle !== latest.title ? newTitle : undefined,
          blocks,
          only: touched,
          readLimit: REPORT_SAFE_CHARS,
          template: { id: latest.template, given: false, base: base.blocks },
          theme: parsed.data.meta?.theme,
        });
        const scan = reportScanFields(newTitle !== latest.title ? newTitle : undefined, blocks, meta ?? null, touched);
        return { ok: true, id: ins.row.id, ins, applied: res.applied, blocks: blocks.length, lint, scan };
      }, { behavior: 'immediate' });

      if (!r.ok) {
        // 경로의 꼴만 로그로(트랜잭션 밖 · 응답은 그대로 — 꼴은 extra 에 없다)
        if (r.notFound) logFieldNotFound('update_report_blocks', r.notFound.shape, r.notFound.op);
        return err(r.code, r.message, r.extra);
      }
      // 키 모양 글 — 막지 않고 알린다(src/util/secret-shapes.ts) · lint 경고와 한 칸에 앞에 싣는다
      const secrets = checkSecrets('update_report_blocks', r.scan, SECRET_REMEDY.report, `report#${r.id}`, from_agent_id);
      const row = sqlite.prepare(`SELECT ${REPORT_COLS} FROM reports WHERE id = ?`).get(r.id) as StoredReportRow;
      const json = reportReadJson(row);
      const size = json ? renderedSize(json) : null;
      const readable = size !== null && size <= REPORT_SAFE_CHARS;
      const st = r.ins.st;
      return ok({
        id: r.id,
        path: `/reports/${r.id}`,
        name,
        version: r.ins.version,
        base_id,
        applied: r.applied,
        blocks: r.blocks,
        rendered_size: size,
        readable_whole: readable,
        ...(st?.status ? { status: st.status } : {}),
        ...(st?.lapsed ? { status_lapsed: st.lapsed } : {}),
        note:
          tr`판 #${r.id} 가 최신본입니다 — 다음에 고칠 때는 base_id=${r.id}. ` +
          (readable
            ? tr`get_report(workspace="${workspace}", name="${name}") 로 통째로 읽힙니다.`
            : tr`통째로는 클라이언트 한도(${REPORT_SAFE_CHARS.toLocaleString()}자)를 넘습니다 — get_report(blocks_only=true) 의 색인으로 필요한 블록만 받으세요.`),
        ...warningsField(r.lint, secrets),
      });
    },
  );
}
