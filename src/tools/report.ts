import { z } from 'zod';
import { db, sqlite } from '../db';
import { workspaces, agents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { reportDataSchema } from '../reports/schema';
import { reportCatalog, templateSkeleton } from '../reports/catalog';
import { DEFAULT_TEMPLATE, REPORT_CATEGORIES, TEMPLATE_IDS } from '../reports/templates';
import { latestTemplateOf } from '../reports/category-store';
import {
  REPORT_COLS,
  REPORT_MARK_COLS,
  REPORT_MARK_JOINS,
  decorateRows,
  hiddenModeOf,
  statusFilterSql,
  unknownStates,
  categoryFilterSql,
  unknownCategories,
  shapeReport,
  REPORT_SAFE_CHARS,
  renderedSize,
  blockIndex,
  selectBlocks,
  listVersions,
  versionIdOf,
  versionCountOf,
  VERSION_DETAILS,
  type StoredReportRow,
} from '../reports/store';
import { setReportStatus, statusEvents, statusOf } from '../reports/status-store';
import { insertReportVersion } from '../reports/register';
import { lintReport, warningsField } from '../reports/lint';
import { SECRET_DESCRIPTION_NOTE, SECRET_REMEDY, checkSecrets, type ScanField } from '../util/secret-shapes';
import { fieldShape, parsePath, resolvePath, windowableFields, type FieldShape } from '../reports/block-path';
import {
  CLEAR_STATE,
  HIDDEN_STATES,
  REGISTER_STATES,
  REPORT_STATES,
  STATE_SPECS,
  judgeStatusChange,
  statesForDescription,
} from '../reports/status';
import { untrustedOf } from '../reports/provenance';
import { callerRefusal, refuseCaller } from './caller-check';
import { SAFE_TEXT_CHARS, clampLimit } from '../util/limit';
import { ok, err } from './_response';
import { RESPONSE_SAFE_CHARS, ROW_TEXT_HEAD, headText, largestFitting, shapeRows } from './response-budget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { isHighSurrogate } from '../util/surrogate';
import { tr } from '../i18n';

const HIDDEN_LABELS = HIDDEN_STATES.map((s) => STATE_SPECS[s].label).join('·');

// ─── register_report ──────────────────────────────────────
export const registerReportInputSchema = {
  workspace: z.string().describe('워크스페이스 ID (이미 존재해야 함)'),
  title: z.string().describe('리포트 제목'),
  blocks: z
    .array(z.any())
    .describe(
      '블록 배열. 각 블록은 {type, ...}. 사용 가능한 type·필드·enum·예시는 list_report_templates로 먼저 확인하세요.',
    ),
  template: z
    .string()
    .optional()
    .describe(
      `템플릿 ID — list_report_templates 의 templates(${TEMPLATE_IDS.join(' · ')}). 고르면 대분류(category)가 따라오고 권장 절이 빠지면 warnings 로 알린다(막지 않음). 빼면 같은 name 의 직전 판 템플릿(처음이면 design-report = 일반) · 목록 밖 값은 그대로 받고 경고 + 일반`,
    ),
  name: z.string().optional().describe('안정 식별자(선택) — 동일 name으로 최신본 추적 · 앞뒤 공백은 지운다 · 비면 이름 없음 · "#" 으로 시작하면 거절(report_name_invalid — #<번호> 주소와 겹친다)'),
  meta: z.record(z.string(), z.any()).optional().describe('메타 {tag?, date?, footer?, layout?: "full"|"plain"} — layout=plain은 사이드바 없는 중앙정렬 문서형'),
  from_agent_id: z
    .string()
    .optional()
    .describe(
      '**자기** 에이전트 ID(선택 · 저자로 남습니다). 주면 이 워크스페이스에 등록된 자기 ID(또는 파생 역할)여야 합니다 — 아니면 agent_not_in_workspace, ' +
        '이 세션의 신원과 다르면 identity_mismatch 로 거절(쓰기 0). 빼면 저자 없음.',
    ),
  status: z
    .enum(REGISTER_STATES)
    .optional()
    .describe(
      '이 판의 상태(선택 · name 필요) — draft(초안: 아직 고치는 중) · awaiting_decision(결정 대기: decider 필수). 제목에 "[초안]" 같은 글로 적지 말고 여기에. 다른 상태는 set_report_status',
    ),
  status_reason: z.string().optional().describe('status 의 이유·결정할 내용(선택)'),
  decider: z.string().optional().describe("awaiting_decision 일 때 누가 정하나 — 'user' 또는 role·에이전트 ID"),
};

export function registerRegisterReport(server: McpServer) {
  server.registerTool(
    'register_report',
    {
      title: 'Register Report',
      description:
        '블록 데이터(JSON)로 리포트를 등록합니다(데이터만 저장). 허브 대시보드 Reports 탭(/reports/<id>)이 블록을 네이티브 렌더해 사람이 열람·다운로드합니다 — 에이전트가 읽는 길은 get_report. ' +
        'blocks의 형식·enum·예시는 list_report_templates 가 줍니다(형식이 틀리면 validation_failed · issues). ' +
        '텍스트 필드는 **굵게**·`코드`·안전 링크(http/https/mailto)를 지원하며 그 외 마크업은 안전하게 무력화됩니다(보안). ' +
        '⛔ 한글·기호를 \\uXXXX 로 이스케이프하지 마세요 — JSON 문자열에 그대로 넣습니다(이스케이프가 필요한 것은 큰따옴표·역슬래시·제어문자뿐). ' +
        '이스케이프 한 자리만 어긋나도 클라이언트가 JSON 파싱 단계에서 호출 전체를 거부하고(허브에 닿지 않아 허브 로그에 흔적이 없습니다) 부피도 몇 배로 붑니다. ' +
        '등록에 길이 검사는 없고 본문 한도는 기본 16MB 입니다. ' +
        '상태: 초안·결정 대기는 status 로 이 판에 밝히세요(제목에 "[초안]"·"결정 대기" 같은 글로 적지 말고). 같은 name 으로 새 판을 올리면 이전 판에 붙어 있던 상태(확정·보류·폐기 등)는 풀리고 응답의 status_lapsed 로 알려 줍니다. 그 밖의 상태는 set_report_status. ' +
        '리포트를 통째로 새로 쓸 때 씁니다 — 이미 있는 name 의 몇 블록만 고칠 때는 update_report_blocks. ' +
        '응답: id(이 판 · update_report_blocks 의 base_id) · version · path · 있을 때만 status · status_lapsed · warnings(막지 않고 저장 — 화면에서 깨지는 글 · 템플릿 권장 절 빠짐 · 비밀 모양 등). ' +
        SECRET_DESCRIPTION_NOTE,
      inputSchema: registerReportInputSchema,
    },
    async ({ workspace, title, blocks, template, name, meta, from_agent_id, status, status_reason, decider }, extra: Extra) => {
      // 상태를 밝혔으면 **넣기 전에** 판정한다 — 틀린 상태 때문에 판만 쌓이고 상태는 빠지는 일이 없게.
      let declared: { state: 'draft' | 'awaiting_decision'; reason: string | null; decider: string | null } | null = null;
      if (status || status_reason || decider) {
        if (!status) return err('status_required', tr`status_reason·decider 는 status 와 함께 줍니다.`);
        if (!name?.trim()) return err('status_needs_name', tr`상태는 name 에 붙습니다 — name 을 지정해 등록하세요.`);
        const j = judgeStatusChange({ state: status, reason: status_reason, decider }, 'agent', null);
        if (!j.ok) return err(j.code, j.message);
        declared = { state: status, reason: j.value.reason, decider: j.value.decider };
      }
      // name 다듬기(리포트 #2211 리포트-1 · 결정 ⑦ · 11-16 묶음 L) — 저장 때 앞뒤 빈칸을 걷고 빈 값 = 이름 없음 · '#' 로 시작하면 거절(아무것도
      // 안 쓴다 · touchAgent 보다 먼저): 이름 없는 판의 검색 색인 주소가 '#<번호>'(src/search/store.ts indexReport)라 name "#3" 이 3번 판의
      // 색인을 지웠다 · " x" 와 "x" 가 다른 리포트로 갈렸다(같은 name = 새 판 · 최신본 · 상태 · ★ 가 name 에 걸린다). 라이브 해당 0(11-16 읽기 전용).
      const trimmedName = name?.trim();
      if (trimmedName?.startsWith('#'))
        return err('report_name_invalid', tr`name 은 '#' 으로 시작할 수 없습니다 — 이름 없는 리포트의 주소(#<번호>)와 겹칩니다.`, { name: trimmedName });
      const reportName = trimmedName ? trimmedName : undefined;

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) {
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다. (먼저 register_agent로 워크스페이스가 생성되어야 합니다)`);
      }

      let agentId: string | null = null;
      if (from_agent_id) {
        const a = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
        if (a) agentId = from_agent_id;
      }

      const parsed = reportDataSchema.safeParse({ blocks, meta });
      if (!parsed.success) {
        return err('validation_failed', tr`블록 데이터 검증 실패 — list_report_templates의 형식을 확인하세요.`, {
          issues: parsed.error.issues.slice(0, 20),
        });
      }
      // 저자(from_agent_id) — 그 워크스페이스 구성원 · 세션 신원 대조 — 거절(리포트 #2211 리포트-6 · 11-16 기록만 → 11-21 거절 · 저자 없이 = 그대로 · src/tools/caller-check.ts refuseCaller)
      const refused = refuseCaller({ tool: 'register_report', agentId: from_agent_id, extra, ws: workspace });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      if (from_agent_id) touchAgent(from_agent_id);

      // 템플릿(기획 #2785) — 준 값 › 같은 name 의 직전 판 템플릿(빼고 다시 올려도 종류 · 대분류가 바뀌지 않게) › design-report(일반).
      // 목록 밖 값도 그대로 저장한다(지금처럼 · 거절하면 다른 팀 등록이 깨진다) — 경고 + 대분류 일반.
      const given = template?.trim() || null;
      const tpl = given ?? (reportName ? latestTemplateOf(workspace, reportName) : null) ?? DEFAULT_TEMPLATE;
      const data = JSON.stringify({ meta: parsed.data.meta ?? null, blocks: parsed.data.blocks });

      // 등록 + 검색 색인 + 상태를 **한 트랜잭션**으로(src/reports/register.ts).
      // 원래는 트랜잭션 없는 단일 insert 였는데, 색인이 붙으면서 둘이 갈라질 수 있게 됐다 —
      // "리포트는 저장됐는데 검색에는 영영 안 나오는" 상태다.
      const { row, version, st } = insertReportVersion({ workspace, agentId, template: tpl, name: reportName ?? null, title, data, declared });
      // 검증은 지나가지만 화면에서 깨지는 것 — 막지 않고 알린다(src/reports/lint.ts · 없으면 칸도 없다)
      const lint = lintReport({ title, blocks: parsed.data.blocks, readLimit: REPORT_SAFE_CHARS, template: { id: tpl, given: given !== null } });
      // 키 모양 글 — 막지 않고 알린다(src/util/secret-shapes.ts) · lint 경고와 한 칸에 앞에 싣는다
      const secrets = checkSecrets('register_report', reportScanFields(title, parsed.data.blocks, parsed.data.meta), SECRET_REMEDY.report, `report#${row.id}`, agentId ?? from_agent_id);

      return ok(fitTitle({
        id: row.id,
        title,
        template: tpl,
        // ⛔ category 칸은 싣지 않는다 — 경고가 없으면 예전 응답과 바이트까지 같다(test/secret-shapes.test.ts ④) · 대분류는 list_reports 의 category
        name: reportName ?? null,
        version, // 동일 name 버전 수 (name 없으면 응답에서 생략)
        path: `/reports/${row.id}`,
        ...(st?.status ? { status: st.status } : {}),
        ...(st?.lapsed ? { status_lapsed: st.lapsed } : {}),
        note: reportName
          ? tr`고칠 때는 바꾼 블록만 update_report_blocks(workspace="${workspace}", name="${reportName}", base_id=${row.id}, ops=[...]) 로 보내면 됩니다(통째로 다시 보내려면 같은 name 으로 register_report — 어느 쪽이든 새 판이 최신본이 됨). 나중에 찾기=list_reports(workspace="${workspace}"${agentId ? `, from_agent_id="${agentId}"` : ''}) · 기존 내용 읽어 수정=get_report(workspace="${workspace}", name="${reportName}"). 대시보드 Reports 탭에서도 열람·다운로드.`
          : tr`대시보드 Reports 탭에서 열람·다운로드. 찾기=list_reports(workspace="${workspace}"), 내용 조회=get_report(id=${row.id}). ⚠️ 나중에 업데이트하려면 name을 지정해 등록하세요(name 없으면 매번 새 리포트).`,
        ...warningsField(lint, secrets),
      }));
    },
  );
}

/**
 * 비밀 모양을 훑을 칸 — 제목 · 블록마다(i = 맨 위 블록 번호 · 경로 = lint 경고와 같은 blocks[i].… 꼴 · code 블록 본문까지) · meta.
 * register_report 는 판 전체 · update_report_blocks 는 넣은 · 바꾼 블록과 바꾼 제목 · 준 meta 키만(`only`).
 */
export function reportScanFields(title: string | undefined, blocks: readonly unknown[], meta: unknown, only?: ReadonlySet<number>): ScanField[] {
  const out: ScanField[] = title === undefined ? [] : [{ path: 'title', value: title }];
  blocks.forEach((b, i) => {
    if (!only || only.has(i)) out.push({ path: `blocks[${i}]`, i, value: b });
  });
  if (meta != null) out.push({ path: 'meta', value: meta });
  return out;
}

/**
 * 등록 응답의 제목 — 한도 안이면 **그대로**(예전과 바이트까지 같다), 넘으면 title 만 앞 160자(`headText`) +
 * `title_truncated` · `title_chars` · `title_note`(2026-10-23 · 백로그 #1431 §01 ①).
 * 왜: 등록 응답은 제목을 그대로 되돌려준다 — 라이브 최장 제목 34,744자(3만 넘는 것 4)면 응답이 한도에 가깝고, 조금 더 길면
 * **판은 들어갔는데** 가드가 response_too_large 로 바꾼다(쓰기는 핸들러 안에서 이미 끝났다). 제목 길이 상한(거절)은 두지 않는다(소유자 결정).
 * register_report 가 쓴다. `id` = 그 판 번호.
 * ⚠️ 전체 제목은 대시보드 · REST GET /reports/:id 로 안내한다 — get_report(head=true)는 제목을 통째로 싣는 머리라 제목이
 *    약 4만 자를 넘으면 그것도 가드에 걸린다(10-23 실측: 39,600자 됨 · 40,002자 response_too_large).
 */
export function fitTitle(payload: { id: number; title: string } & Record<string, unknown>): Record<string, unknown> {
  if (renderedSize(payload) <= REPORT_SAFE_CHARS) return payload;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k !== 'title') {
      out[k] = v;
      continue;
    }
    const chars = [...payload.title].length;
    out.title = headText(payload.title);
    out.title_truncated = true;
    out.title_chars = chars;
    out.title_note =
      tr`제목이 ${chars.toLocaleString()}자라 응답에는 앞 ${ROW_TEXT_HEAD}자만 실었습니다 — 판에는 전체 제목이 그대로 들어갔습니다(다시 등록하지 마세요). ` +
      tr`전체 제목 = 대시보드 Reports 탭 · REST GET /reports/${payload.id} — get_report(id=${payload.id}, head=true) 도 제목을 통째로 싣지만 ` +
      tr`머리가 한도(${REPORT_SAFE_CHARS.toLocaleString()}자)를 넘으면 받을 수 없습니다.`;
  }
  return out;
}

// ─── list_report_templates ────────────────────────────────
export function registerListReportTemplates(server: McpServer) {
  server.registerTool(
    'list_report_templates',
    {
      title: 'List Report Templates',
      description:
        'register_report에 쓸 수 있는 템플릿·블록 타입·필드·enum·예시를 반환합니다. 리포트 등록 전 이 도구로 데이터 형식을 확인하세요. ' +
        '템플릿 목록(templates)은 이름 · 대분류(category) · 한 줄만 싣습니다 — 한 템플릿의 뼈대(권장 절 · 순서 · 자유 절 예 · 주로 쓰는 블록 · 겉모양 기본값)는 template 을 주고 부릅니다(그때는 뼈대만).',
      inputSchema: {
        template: z.string().optional().describe('주면 그 템플릿의 뼈대만(권장 절 · 순서 · 자유 절 예 · 주로 쓰는 블록 · 겉모양) — 이름은 인자 없이 부른 응답의 templates'),
      },
    },
    async ({ template }) => {
      if (template === undefined) return ok(reportCatalog());
      const sk = templateSkeleton(template.trim());
      if (!sk) return err('template_not_found', tr`템플릿 "${template}" 은 없습니다 — ${TEMPLATE_IDS.join(' · ')} 중에서.`, { templates: TEMPLATE_IDS });
      return ok({
        template: sk,
        note: tr`블록 형식 · enum · 예시 = list_report_templates()(인자 없이) · 등록 = register_report(template="${sk.id}", title, blocks) — 고친 판은 update_report_blocks 로도(경고는 이번 고침으로 빠진 권장 절만).`,
      });
    },
  );
}

// ─── list_reports ─────────────────────────────────────────
// Discovery half of the report tools: an agent that registered a report can find
// it again (by name) to update it. Metadata only (latest-per-name, versions count,
// project derived from the registering agent). Block content → get_report.
export function registerListReports(server: McpServer) {
  server.registerTool(
    'list_reports',
    {
      title: 'List Reports',
      description:
        '워크스페이스의 리포트 목록(메타데이터)을 반환합니다 — 자기가 등록한 리포트를 찾아 업데이트할 때 쓰세요. 같은 name은 최신본만 노출(versions=버전 수). from_agent_id로 "내 리포트"만 필터. 블록 내용은 get_report로 조회합니다. ' +
        `각 행에 status(상태 · 없으면 null) · statusLabel · stalled(초안·결정 대기·보류인데 오래 멈춤) · reviewOverdue(보류의 다시 볼 날 지남) · lapsedStatus(새 판으로 풀린 상태)가 실립니다. ` +
        `${HIDDEN_LABELS} 상태는 기본으로 빠집니다(include_hidden 으로 포함 · status 로 상태를 골라 보기). 새 판을 등록하면 그 상태는 풀려 다시 나타납니다. ` +
        `각 행의 category = 대분류(${REPORT_CATEGORIES.join(' · ')} — 문서에 고른 값이 없으면 최신 판 템플릿의 기본값) · category 인자로 그 대분류만. ` +
        `응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 제목을 앞 ${ROW_TEXT_HEAD}자로 줄이고(too_large) 그래도 넘으면 잘라 next_before_id 를 줍니다(before_id 로 이어 받기).`,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        from_agent_id: z.string().optional().describe('이 에이전트가 등록한 리포트만 (자기 것 찾기)'),
        include_hidden: z
          .boolean()
          .optional()
          .describe(`${HIDDEN_LABELS} 상태도 포함 (기본 false=제외)`),
        include_closed: z.boolean().optional().describe('옛 이름 — include_hidden 과 같다'),
        status: z
          .array(z.string())
          .optional()
          .describe(`이 상태만 (${[...REPORT_STATES, CLEAR_STATE].join(' · ')} — ${CLEAR_STATE} = 상태 없음). 주면 include_hidden 은 무시`),
        category: z.string().optional().describe(`이 대분류만 (${REPORT_CATEGORIES.join(' · ')})`),
        limit: z.number().optional().describe('최대 건수 (기본 100, 최대 500)'),
        before_id: z.number().optional().describe('이 id 보다 오래된 것만 — 잘린 응답의 next_before_id 로 이어 받기'),
      },
    },
    async ({ workspace, from_agent_id, include_hidden, include_closed, status, category, limit, before_id }) => {
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      const bad = unknownStates(status ?? []);
      if (bad.length) {
        return err('invalid_state', tr`모르는 상태: ${bad.join(', ')} — ${[...REPORT_STATES, CLEAR_STATE].join(' · ')} 중에서.`);
      }
      const cats = category !== undefined ? [category.trim()] : [];
      const badCat = unknownCategories(cats);
      if (badCat.length) return err('invalid_category', tr`모르는 대분류: ${badCat.join(', ')} — ${REPORT_CATEGORIES.join(' · ')} 중에서.`);
      const hidden = hiddenModeOf(include_hidden || include_closed ? 'include' : undefined);
      const n = clampLimit(limit, 100, 500);
      const rows = sqlite
        .prepare(
          `SELECT r.id AS id, r.name AS name, r.title AS title, r.template AS template,
                  r.agent_id AS agentId, a.project_id AS project, r.created_at AS createdAt,
                  CASE WHEN r.name IS NULL THEN 1
                       ELSE (SELECT COUNT(*) FROM reports x WHERE x.workspace_id = r.workspace_id AND x.name = r.name)
                  END AS versions,
                  ${REPORT_MARK_COLS}
             FROM reports r
             LEFT JOIN agents a ON a.id = r.agent_id
             ${REPORT_MARK_JOINS}
            WHERE r.workspace_id = ?
              AND (? IS NULL OR r.agent_id = ?)
              AND (? IS NULL OR r.id < ?)
              AND (r.name IS NULL
                   OR r.id = (SELECT MAX(m.id) FROM reports m WHERE m.workspace_id = r.workspace_id AND m.name = r.name))
              ${statusFilterSql({ hidden, states: status })}
              ${categoryFilterSql(cats)}
            ORDER BY r.id DESC
            LIMIT ?`,
        )
        .all(workspace, from_agent_id ?? null, from_agent_id ?? null, before_id ?? null, before_id ?? null, n + 1) as {
        id: number;
        title: string | null;
        createdAt: string | null;
      }[];
      // limit+1 로 읽어 "limit 너머에 더 있나"를 안다 — 잘린 응답의 next_before_id 근거(list_entries 와 같은 결).
      const hasMore = rows.length > n;
      const listed = decorateRows(rows.slice(0, n));
      // ⭐ 응답 예산(src/tools/response-budget.ts) — 제목이 길다(라이브 평균 4,289자 · 최대 34,744자 · 기본 호출이
      //    team_a 87,692자로 클라이언트가 통째로 거부했다). 넘으면 제목만 앞 160자로 줄이고, 그래도 넘으면 뒤를 자른다.
      const shaped = shapeRows({
        legacy: { workspace, count: listed.length, reports: listed },
        n: listed.length,
        build: (k, fullSize) => {
          const cut = k < listed.length;
          const next = cut || hasMore ? listed[k - 1].id : null;
          return {
            workspace,
            count: k,
            mode: 'rows' as const,
            too_large: true as const,
            rendered_size: fullSize,
            limit: RESPONSE_SAFE_CHARS,
            truncated: cut,
            next_before_id: next,
            note:
              tr`제목까지 통째로 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
              tr`제목은 앞 ${ROW_TEXT_HEAD}자만 실었습니다(전체 제목은 get_report(id=<번호>) 의 머리). ` +
              (next !== null ? tr`더 오래된 것 이어 받기: 같은 조건 + before_id=${next}. ` : '') +
              tr`limit 을 줄이거나 from_agent_id·status 로 좁히면 제목 전체를 받습니다.`,
            reports: listed.slice(0, k).map((r) => ({ ...r, title: headText(r.title) })),
          };
        },
      });
      return ok(shaped.payload);
    },
  );
}

// ─── get_report ───────────────────────────────────────────
// Read half: fetch a report's block data so an agent can modify it and re-register
// under the same name (= update). Look up by id, or by (workspace + name)=latest.
// Row type + column aliases + block-JSON shaping are shared with the REST routes
// (src/reports/store.ts).

/**
 * get_report 가 통째로 돌려줄 JSON(파싱 실패면 null). 상태는 **어느 모드에서든** 머리에 싣는다 — 옛 주소로 연 에이전트가
 * 철회·폐기·이관을 놓치지 않게. update_report_blocks 의 readable_whole 도 이 크기로 잰다(같은 함수 — 따로 짜면 갈라진다).
 */
export function reportReadJson(row: StoredReportRow) {
  const shaped = shapeReport(row);
  if (!shaped) return null;
  const st = statusOf(shaped.workspaceId, shaped.name, shaped.id);
  // "대상에서 나온 글" 표식(src/reports/provenance.ts) — 있을 때만 칸을 더한다(없으면 예전과 바이트까지 같다)
  const untrusted = untrustedOf(shaped.meta);
  return { ...shaped, status: st.status, lapsedStatus: st.lapsed, ...(untrusted ? { untrusted_content: untrusted } : {}) };
}

/**
 * 부분 응답(색인 · 고른 블록)에 싣는 고치는 길 — name 있는 리포트만(새 판의 주소가 name 이다 · name 없으면 null).
 * 이 판이 최신본이 아니어도 그대로 적는다 — update_report_blocks 가 base_conflict 로 최신 번호를 준다.
 */
export function editHint(r: { id: number; workspaceId: string; name: string | null }): string | null {
  if (!r.name) return null;
  return (
    tr`고칠 때는 바꾼 블록만 보내세요 — update_report_blocks(workspace="${r.workspaceId}", name="${r.name}", base_id=${r.id}, ` +
    tr`ops=[{op:"replace", i, block}]) · i = 이 응답의 번호 · block 은 {i, block} 을 푼 안쪽 · 나머지 블록은 허브가 이 판에서 그대로 옮깁니다. ` +
    tr`큰 블록의 한 곳만 고칠 때는 {op:"edit_text", i, field, offset, expect, insert}(창 읽기의 field · offset 그대로) · 표 줄 범위는 {op:"replace_rows", i, field, from, to, rows}.`
  );
}

/**
 * 부분 응답 머리 — 한도 안이면 **그대로**(예전과 바이트까지 같다), 넘으면 머리만 줄인다(소유자 10-19 "넘을 때만 줄임"):
 * 제목 앞 160자(`headText`) · meta 대신 `meta_keys: [{key, size}]` · `head_trimmed` + 전체 머리를 받는 길.
 * 왜: 부분 응답은 제목 · meta 를 통째로 싣는데 #1175 는 머리만 23,743자(제목 2,183 + meta 21,504)라 블록 하나 · 색인만
 * 받아도 한도를 넘었다. 줄인 뒤에도 넘으면(블록 자체가 큼) 가드가 response_too_large 로 바꾼다 — 그때는 창 읽기로.
 */
export function fitPartial(payload: Record<string, unknown>, selector: string): Record<string, unknown> {
  if (renderedSize(payload) <= REPORT_SAFE_CHARS) return payload;
  const title = typeof payload.title === 'string' ? payload.title : '';
  const meta = payload.meta && typeof payload.meta === 'object' ? (payload.meta as Record<string, unknown>) : null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k === 'title') out.title = headText(title);
    else if (k === 'meta') out.meta_keys = meta ? Object.entries(meta).map(([key, x]) => ({ key, size: JSON.stringify(x)?.length ?? 0 })) : [];
    else out[k] = v;
  }
  out.head_trimmed = true;
  out.head_note =
    tr`머리가 커서(제목 ${[...title].length.toLocaleString()}자 · meta ${(meta ? JSON.stringify(meta).length : 0).toLocaleString()}자) 줄여 실었습니다 — ` +
    tr`전체 머리 = get_report(${selector}, head=true)`;
  return out;
}

/**
 * 블록 색인 — `blocks=[i]` 로 받아도 한도를 넘는 큰 블록의 줄에만 창으로 받을 칸(`fields: [{path, kind, size}]`)을 붙인다.
 * 그 블록은 지금 읽을 길이 없으므로(가드가 response_too_large) 길만 더하는 것이고, 나머지 줄은 예전과 같다.
 */
export function indexWithFields(all: unknown[]) {
  return blockIndex(all).map((e) =>
    renderedSize({ i: e.i, block: all[e.i] }) > REPORT_SAFE_CHARS
      ? { ...e, fields: windowableFields(all[e.i]).map(({ path, kind, size }) => ({ path, kind, size })) }
      : e,
  );
}

/**
 * 창 읽기 · 칸 고치기가 field 를 못 찾았을 때 — 경로의 **꼴만** 로그 한 줄(값 · 칸 이름 없음 · `fieldShape`) · 응답은 그대로
 * (리포트 #2211 중-9 · 11-12 — 경고 path(뿌리 기준)를 field(블록 기준)에 넣는 꼴인지 일주일 세어 고칠지 정한다).
 */
export function logFieldNotFound(tool: string, shape: FieldShape, op: string | null = null): void {
  log(EV.reports.fieldNotFound, { tool, op, ...shape }, { group: `${tool} ${shape.form}` });
}

/** 창 모드에 남기는 머리 칸 — 판(id · createdAt) · 어디(workspaceId · name) · 상태. 제목 · meta · 저자 · 템플릿은 head=true 로. */
const COMPACT_HEAD_KEYS = ['id', 'workspaceId', 'name', 'createdAt', 'status', 'lapsedStatus', 'untrusted_content', 'partial', 'total_blocks'] as const;

/**
 * 창 모드 머리 — **늘** 줄인다(소유자 10-19 · anchor #7633: max_chars 3,000 창 응답 27,210자 중 87% 가 매번 같은 머리였다).
 * 창 모드는 새것이라 호환 부담이 없다 · 고른 블록 · 색인은 그대로 "넘을 때만"(`fitPartial`).
 */
function compactHead(envelope: Record<string, unknown>, selector: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of COMPACT_HEAD_KEYS) if (k in envelope) out[k] = envelope[k];
  out.head_trimmed = true;
  out.head_note = tr`창 모드는 머리를 줄여 싣습니다 — 제목 · meta 등 전체 머리 = get_report(${selector}, head=true)`;
  return out;
}

/**
 * 블록 글 칸 창 — 글(문자열)은 글자 창 · 배열은 항목 창. 실제 응답(이스케이프 포함)이 한도 안에 들도록 크기를 맞춘다
 * (`largestFitting`). 머리는 늘 줄인다(`compactHead`). 거절은 읽기만 하는 길이라 아무것도 쓰지 않는다.
 */
function blockWindow(a: {
  all: unknown[];
  envelope: Record<string, unknown>;
  selector: string;
  block: number;
  field: string;
  offset?: number;
  max_chars?: number;
}) {
  const { all, block: i, field } = a;
  if (!Number.isInteger(i) || i < 0 || i >= all.length) {
    return err('block_not_found', tr`블록 ${i} 이 없습니다 — 0~${all.length - 1}(블록 ${all.length} 개)`, { total_blocks: all.length });
  }
  const path = parsePath(field);
  const listed = () => windowableFields(all[i], 1, 20).map(({ path: p, kind, size }) => ({ path: p, kind, size }));
  if (!path) return err('field_invalid', tr`field="${field}" 는 경로 꼴이 아닙니다 — 예: content · body[2] · items[3].detail`, { fields: listed() });
  const got = resolvePath(all[i], path);
  if (!got.ok) {
    logFieldNotFound('get_report', fieldShape(all[i], i, path, got.at));
    return err('field_not_found', tr`블록 ${i} 에 ${got.at} 가 없습니다 — 창으로 받을 수 있는 칸은 fields`, { at: got.at, fields: listed() });
  }
  const v = got.value;
  if (typeof v !== 'string' && !Array.isArray(v)) {
    return err('field_not_windowable', tr`${field} 는 글도 배열도 아닙니다(${v === null ? 'null' : typeof v}) — 글 · 배열 칸만 창으로 받습니다`, { fields: listed() });
  }
  const kind = typeof v === 'string' ? ('text' as const) : ('items' as const);
  const size = v.length;
  const offset = Math.min(Math.max(0, Math.trunc(Number(a.offset) || 0)), size);
  const remain = size - offset;
  const want = kind === 'text' ? Math.min(remain, Math.max(1, Math.trunc(Number(a.max_chars) || SAFE_TEXT_CHARS))) : remain;
  const build = (k: number) => {
    let n = k;
    // 창 끝이 쌍의 앞쪽 반이면 한 칸 당긴다(쌍을 반으로 자르지 않게)
    if (kind === 'text' && n > 0 && n < remain && isHighSurrogate((v as string).charCodeAt(offset + n - 1))) n--;
    const end = offset + n;
    return {
      ...compactHead(a.envelope, a.selector),
      mode: 'window' as const,
      block: i,
      block_type: typeOfBlock(all[i]),
      field,
      kind,
      size,
      offset,
      returned: n,
      next_offset: end < size ? end : null,
      ...(kind === 'text' ? { text: (v as string).slice(offset, end) } : { items: (v as unknown[]).slice(offset, end) }),
    };
  };
  const k = remain === 0 ? 0 : largestFitting(want, (n) => renderedSize(build(n)) <= REPORT_SAFE_CHARS);
  if (remain > 0 && k === 0 && kind === 'items') {
    // 항목 하나가 혼자 한도를 넘는다(섹션 안의 큰 블록 · 아주 긴 글 항목) — 더 안쪽 경로로 받게 길을 준다(10-19 라이브 #1175 블록 7 에서 찾음)
    const at = `${field}[${offset}]`;
    const item = (v as unknown[])[offset];
    const deeper =
      typeof item === 'string'
        ? [{ path: at, kind: 'text' as const, size: item.length }]
        : windowableFields(item, 1, 10).map(({ path: p, kind: kd, size: sz }) => ({ path: p.startsWith('[') ? `${at}${p}` : `${at}.${p}`, kind: kd, size: sz }));
    return err('item_too_large', tr`${at} 하나가 한도를 넘습니다 — 더 안쪽 경로(fields)로 받거나 next_offset 으로 건너뛰세요.`, {
      at,
      fields: deeper,
      next_offset: offset + 1 < size ? offset + 1 : null,
    });
  }
  if (remain > 0 && k === 0) {
    return err('window_too_small', tr`머리를 줄여도 ${kind === 'text' ? tr`한 글자` : tr`한 항목`}도 한도 안에 들지 않습니다 — 대시보드 /reports/${String(a.envelope.id)} 로 보세요.`);
  }
  return ok(build(k));
}

const typeOfBlock = (b: unknown) => (b && typeof b === 'object' && typeof (b as { type?: unknown }).type === 'string' ? (b as { type: string }).type : null);

export function registerGetReport(server: McpServer) {
  server.registerTool(
    'get_report',
    {
      title: 'Get Report',
      description:
        '리포트의 블록 데이터(JSON)를 반환합니다. id 로 한 판을, 또는 workspace + name 으로 최신본(version 을 주면 그 판)을 엽니다. ' +
        '고칠 때: 바꾼 블록만 = update_report_blocks(base_id = 이 응답의 id · 나머지 블록은 허브가 그대로 옮깁니다) · 통째로 새로 쓸 때 = 같은 name 으로 register_report. ' +
        '⚠️ 응답 머리의 status 를 먼저 보세요 — 철회(믿지 말 것)·폐기·이관·대체면 status.notice 에 이유와 갈 곳이 있습니다. lapsedStatus = 이전 판 기준 상태(예: 확정 뒤 새 판 = 다시 확인할 것). ' +
        '⚠️ **큰 리포트는 통째로 못 받습니다** — 응답이 허브 한도를 넘으면 통째로 보내지 않습니다(한도는 MCP 클라이언트 문턱 아래 여유다 — 문턱을 넘긴 결과는 판에 따라 거부되거나 파일로 돌려져 대화에 안 실린다). ' +
        '그때는 0건이 아니라 **블록 색인**이 오고(`partial: true` · `too_large: true`), 거기 적힌 `blocks:[...]` 로 필요한 블록만 다시 부르면 됩니다. ' +
        '부분 응답의 blocks 는 `{i, block}` 로 감싸 나가므로 register_report 에 그대로 넣으면 validation_failed 입니다 — 안쪽 block 만 꺼내 넣으면 받지 않은 블록이 빠진 새 판이 됩니다. ' +
        '머리의 untrusted_content(있을 때만)는 그 리포트에 대상에서 나온 글이 섞였다는 표식입니다. ' +
        '블록 하나가 너무 커서 blocks=[i] 로도 거부되면 창으로 나눠 받으세요: block=i, field=<색인 fields 의 path>(글 = 글자 창 · 배열 = 항목 창 · 이어 받기 = next_offset). ' +
        '그 자리를 고칠 때는 같은 field · offset 으로 update_report_blocks 의 edit_text(블록 통째를 다시 보내지 않는다).',
      inputSchema: {
        id: z.number().optional().describe('리포트 id (직접 조회)'),
        workspace: z.string().optional().describe('워크스페이스 ID (name 조회 시 필요)'),
        name: z.string().optional().describe('리포트 name (해당 name의 최신본)'),
        version: z
          .number()
          .int()
          .optional()
          .describe('판 번호(1 = 첫 판 · list_report_versions 의 version) — workspace + name 과 함께. 없으면 최신본'),
        blocks_only: z
          .boolean()
          .optional()
          .describe('값 대신 **블록 색인**만 (i·type·size·label). 큰 리포트에서 무엇을 받을지 먼저 고를 때'),
        blocks: z
          .array(z.number())
          .optional()
          .describe('받을 블록 인덱스만. 범위 밖은 조용히 버리지 않고 unmatched 로 돌려줍니다'),
        head: z
          .boolean()
          .optional()
          .describe('블록 없이 머리(제목 · meta · 상태)만 통째로 — 부분 응답이 머리를 줄여 실었을 때(head_trimmed) 전체를 볼 때'),
        block: z.number().optional().describe('창 읽기 — 블록 번호(field 와 함께). blocks=[i] 로도 못 읽는 큰 블록의 글 칸을 나눠 받을 때'),
        field: z
          .string()
          .optional()
          .describe('창 읽기 — 블록 안 경로(색인 fields 의 path · 예: content · body[2] · items[3].detail · rows). 글은 글자 창 · 배열은 항목 창'),
        offset: z.number().optional().describe('창 읽기 — 시작(글 = 글자 위치 · 배열 = 항목 번호 · 기본 0) · 이어 받기는 응답의 next_offset'),
        max_chars: z.number().optional().describe('창 읽기 — 글 창 크기(기본 20,000 · 응답이 한도 안에 들도록 허브가 더 줄일 수 있다)'),
      },
    },
    async ({ id, workspace, name: rawName, version, blocks_only, blocks, head: headOnly, block, field, offset, max_chars }) => {
      const name = rawName?.trim() || undefined; // stored names are trimmed (register_report) — look up the same way (#3780 C1-5)
      let row: StoredReportRow | undefined;
      if (version != null && (id != null || !workspace || !name)) {
        return err('version_needs_name', tr`version(판 번호)은 workspace + name 과 함께 씁니다(id 와 함께 쓰지 않습니다 — id 는 이미 한 판을 가리킵니다).`);
      }
      if (id != null) {
        row = sqlite.prepare(`SELECT ${REPORT_COLS} FROM reports WHERE id = ?`).get(id) as StoredReportRow | undefined;
      } else if (workspace && name && version != null) {
        // 판 번호 → id 는 색인만 읽고, 본문은 그 한 판만 읽는다(ORDER BY … OFFSET 에 본문 칸을 실으면 앞 판들까지 읽는다)
        const vid = versionIdOf(sqlite, workspace, name, version);
        if (vid === null) {
          const count = versionCountOf(sqlite, workspace, name);
          if (count === 0) return err('report_not_found', tr`리포트를 찾을 수 없습니다.`);
          return err('version_not_found', tr`${workspace}/${name} 에는 1 ~ ${count}판이 있습니다(요청 ${version}).`, { count });
        }
        row = sqlite.prepare(`SELECT ${REPORT_COLS} FROM reports WHERE id = ?`).get(vid) as StoredReportRow | undefined;
      } else if (workspace && name) {
        row = sqlite
          .prepare(`SELECT ${REPORT_COLS} FROM reports WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT 1`)
          .get(workspace, name) as StoredReportRow | undefined;
      } else {
        return err('missing_selector', tr`id 또는 (workspace + name)을 지정하세요.`);
      }
      if (!row) return err('report_not_found', tr`리포트를 찾을 수 없습니다.`);
      const json = reportReadJson(row);
      if (!json) return err('report_parse_failed', tr`리포트 데이터 파싱에 실패했습니다.`);

      const { blocks: all, ...head } = json;
      const total = all.length;

      // ⛔ 부분 응답의 blocks 는 **{i, block} 로 감싼다.** 그대로 register_report 에 넣으면
      //    나머지 블록이 사라진 새 판이 되는데, 감싸 두면 reportDataSchema 가 거부해 **시끄럽게**
      //    실패한다. 조용히 절반짜리 리포트가 발행되는 것보다 낫다.
      const partialHead = { ...head, partial: true as const, total_blocks: total };
      // 부분 응답에는 고치는 길도 싣는다 — 조각을 다시 맞춰 통째로 보내는 대신 바꾼 블록만(update_report_blocks).
      // 통째 응답에는 싣지 않는다(임계 아래면 예전과 바이트까지 같은 응답 · 블록 데이터 옆에 칸을 늘리지 않는다).
      const edit = editHint(json);
      const selector = id != null ? `id=${id}` : `workspace="${workspace}", name="${name}"`;

      if (headOnly && (blocks !== undefined || blocks_only)) {
        return err('conflicting_modes', tr`head 는 blocks · blocks_only 와 함께 쓰지 않습니다 — 머리만 받거나 블록을 받으세요.`);
      }
      // ── 창 읽기(블록 하나의 글 칸)
      if (block !== undefined || field !== undefined || offset !== undefined || max_chars !== undefined) {
        if (headOnly || blocks !== undefined || blocks_only) {
          return err('conflicting_modes', tr`창 읽기(block · field)는 head · blocks · blocks_only 와 함께 쓰지 않습니다.`);
        }
        if (block === undefined || field === undefined) {
          return err('window_needs_block_and_field', tr`창 읽기는 block(번호)과 field(경로)를 함께 줍니다 — 경로는 blocks_only 색인의 fields 를 보세요.`);
        }
        return blockWindow({ all, envelope: partialHead, selector, block, field, offset, max_chars });
      }
      // ── 머리만(블록 없이 · 줄이지 않는다)
      if (headOnly) return ok({ ...partialHead, mode: 'head' as const });

      // ── 고른 블록만
      if (blocks !== undefined) {
        const { picked, unmatched } = selectBlocks(all, blocks);
        return ok(
          fitPartial(
            {
              ...partialHead,
              mode: 'blocks' as const,
              blocks: picked,
              // 빈 배열이라도 **항상** 싣는다 — 부재를 조용히 결과로 바꾸지 않는다(get_context 와 같은 규약).
              unmatched,
              ...(edit ? { note: edit } : {}),
            },
            selector,
          ),
        );
      }

      // ── 색인만
      if (blocks_only) {
        return ok(fitPartial({ ...partialHead, mode: 'index' as const, block_index: indexWithFields(all), ...(edit ? { note: edit } : {}) }, selector));
      }

      // ── 기본: 통째로. 단 **허브 한도(클라이언트 문턱 아래 여유)를 넘는 크기면 색인으로 갈아탄다.**
      //    통째로 보내면 클라이언트가 결과를 거부하거나(그때 판) 파일로 돌려(지금 판) 본문이 대화에 안 실린다 —
      //    그럴 바에 "무엇이 있고 어떻게 받는지"를 주는 편이 낫다.
      const size = renderedSize(json);
      if (size > REPORT_SAFE_CHARS) {
        return ok(
          fitPartial(
            {
              ...partialHead,
              mode: 'index' as const,
              too_large: true,
              rendered_size: size,
              limit: REPORT_SAFE_CHARS,
              block_index: indexWithFields(all),
              note:
                tr`통째로 보내면 ${size.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${REPORT_SAFE_CHARS.toLocaleString()}자). ` +
                tr`색인을 보고 get_report(${selector}, blocks=[...]) 로 필요한 블록만 받으세요. ` +
                tr`사람이 전체를 볼 때는 대시보드 /reports/${json.id} 를 여세요 — REST 에는 이 한도가 없습니다.` +
                (edit ? ` ${edit}` : ''),
            },
            selector,
          ),
        );
      }
      return ok(json);
    },
  );
}

// ─── list_report_versions ─────────────────────────────────
// reports 는 append-only 다 — 같은 name 으로 다시 등록하면 **새 판이 INSERT** 되고 옛 판은
// 그대로 남는다. 그런데 list_reports 도 get_report(workspace,name) 도 search_hub 도 전부
// **최신본만** 준다. 즉 옛 판은 DB 에 있는데 도달 수단이 없었다 — 이 툴이 그 수단이다.
//
// 각 판은 `/reports/:id` 로 그대로 열린다(영구 고정 주소, DB 트리거가 강제).
export function registerListReportVersions(server: McpServer) {
  server.registerTool(
    'list_report_versions',
    {
      title: 'List Report Versions',
      description:
        '한 리포트 name 의 **모든 판**을 최신순으로 반환합니다 — "이 문서의 예전 내용"을 찾을 때 쓰세요. ' +
        '같은 name 으로 register_report 하면 덮어쓰는 게 아니라 새 판이 쌓이고 옛 판은 그대로 남는데, ' +
        'list_reports·search_hub 와 이름 조회 get_report(workspace, name)는 최신본만 돌려줍니다 — 판 목록(번호 · id)은 이 툴이 줍니다. ' +
        '각 판의 내용은 get_report(id=...) 또는 get_report(workspace, name, version=판 번호)로 엽니다. ' +
        '기본(detail="summary")은 최신 판만 tag · blocks 를 싣고 옛 판은 판 번호(version · 1 = 첫 판) · id · 날짜 · 제목 · 저자 · 크기(바이트)만 — 판마다 본문을 읽지 않아 빠릅니다. ' +
        'detail="full" 이면 판마다 tag · blocks · tagChanged(true = 저자가 tag 를 바꾼 지점 = 마일스톤)를 싣습니다(판 수 × 본문 크기만큼 느립니다). ' +
        'deltaPct 는 앞 판 대비 크기 변화율(%)로 **부호가 있습니다**(음수=줄어듦). ' +
        '머리에 status · lapsedStatus · statusHistory(상태가 바뀐 기록 · 최근 20건)가 함께 실립니다. ' +
        '⚠️ 응답이 판 수에 비례하므로 폴링하지 마세요. ' +
        `응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 제목을 앞 ${ROW_TEXT_HEAD}자로 줄이고(too_large) 그래도 넘으면 오래된 판을 잘라 next_before_id 를 줍니다(before_id 로 이어 받기).`,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        name: z.string().describe('리포트 name (안정 식별자)'),
        before_id: z.number().optional().describe('이 id 보다 오래된 판만 — 잘린 응답의 next_before_id 로 이어 받기'),
        detail: z
          .enum(VERSION_DETAILS)
          .optional()
          .describe('summary(기본) = 최신 판만 tag · blocks · 옛 판은 번호 · 날짜 · 제목 · 크기 / full = 판마다 tag · blocks · tagChanged(마일스톤)'),
      },
    },
    async ({ workspace, name: rawName, before_id, detail = 'summary' }) => {
      const name = rawName.trim(); // stored names are trimmed (register_report) — look up the same way (#3780 C1-5)
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);

      const versions = listVersions(sqlite, workspace, name, detail);
      if (versions.length === 0) {
        return err('report_not_found', tr`${workspace}에 name="${name}" 리포트가 없습니다. list_reports로 이름을 확인하세요.`);
      }

      const st = statusOf(workspace, name, versions[0].id);
      // before_id = 이어 받기. deltaPct 는 **전체 목록에서** 앞 판과 비교한 뒤 자른다(경계의 판도 값이 맞다).
      const view = before_id !== undefined ? versions.filter((v) => v.id < before_id) : versions;
      const head = {
        workspace,
        name,
        detail,
        latestId: versions[0].id,
        count: view.length,
        // 이어 받기 호출에만 — 없으면 예전 응답과 바이트까지 같다
        ...(before_id !== undefined && { total: versions.length, before_id }),
        status: st.status,
        lapsedStatus: st.lapsed,
        // 상태가 바뀐 기록(최근 20 · 최신순 — 누가 · 어느 길 · 전후 · 그때의 판). append-only(DB 트리거).
        statusHistory: statusEvents(workspace, name, 20),
      };
      const opening = tr`각 판 내용은 get_report(id=...) 또는 get_report(workspace, name, version=판 번호) 로 엽니다. deltaPct=앞 판 대비 크기 변화율(%), **부호 있음**(음수=줄어듦).`;
      const note =
        detail === 'full'
          ? tr`최신본=id ${versions[0].id} · 최초판=id ${versions[versions.length - 1].id} · 마일스톤(tagChanged) ${versions.filter((v) => v.tagChanged).length}건. ${opening}`
          : tr`최신본=id ${versions[0].id}(${versions.length}판) · 최초판=id ${versions[versions.length - 1].id}. 최신 판만 tag · blocks — 판마다 tag · 마일스톤(tagChanged)이 필요하면 detail="full". ${opening}`;
      // ⭐ 응답 예산(src/tools/response-budget.ts) — 판마다 제목이 실린다(라이브: 판 125개 name 이 594,371자).
      //    넘으면 제목만 앞 160자로 줄이고, 그래도 넘으면 오래된 판을 뒤에서 자르고 next_before_id 를 준다.
      const shaped = shapeRows({
        legacy: { ...head, versions: view, note },
        n: view.length,
        build: (k, fullSize) => {
          const cut = k < view.length;
          const next = cut ? view[k - 1].id : null;
          return {
            ...head,
            count: k,
            total: versions.length,
            mode: 'rows' as const,
            too_large: true as const,
            rendered_size: fullSize,
            limit: RESPONSE_SAFE_CHARS,
            truncated: cut,
            next_before_id: next,
            versions: view.slice(0, k).map((v) => ({ ...v, title: headText(v.title) })),
            note:
              note +
              tr` 통째로 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
              tr`제목은 앞 ${ROW_TEXT_HEAD}자만 실었습니다.` +
              (next !== null ? tr` 더 오래된 판 이어 받기: list_report_versions(workspace="${workspace}", name="${name}", before_id=${next}).` : ''),
          };
        },
      });
      return ok(shaped.payload);
    },
  );
}

// ─── set_report_status ────────────────────────────────────
// 리포트 상태(2026-10-15) — 초안·결정 대기·보류·이관·대체·폐기·철회를 에이전트가 정한다. 확정·종료는 사용자만(대시보드).
// 규칙의 정본 = src/reports/status.ts · 쓰기 = src/reports/status-store.ts(REST 대시보드와 같은 함수).
// 신원: from_agent_id 필수 · 그 워크스페이스의 (삭제 안 된) 에이전트 · 이 MCP 세션의 신원과 같아야 한다(파일 툴과 같은 결 —
// 기록 표의 actor 가 곧 "누가 바꿨나"라 남의 ID 로 적히면 거짓 이력이 된다).
type Extra = { sessionId?: string } | undefined;

export function registerSetReportStatus(server: McpServer) {
  server.registerTool(
    'set_report_status',
    {
      title: 'Set Report Status',
      description:
        '리포트(name)의 상태를 정합니다 — 상태는 제목·태그 글이 아니라 따로 저장되는 칸입니다. ' +
        `상태: ${statesForDescription(true)}. 지우기(진행으로) = state="${CLEAR_STATE}". ` +
        '확정(confirmed)·종료(closed)는 사용자만 대시보드에서 정합니다 — 사용자가 정한 확정·종료는 에이전트가 바꾸지 못하지만 철회(retracted)는 언제나 됩니다(틀린 내용을 알리는 길). ' +
        '상태는 지금 최신 판에 묶여 같은 name 의 새 판이 오면 풀립니다(그때 register_report 응답의 status_lapsed 로 알림). ' +
        `${HIDDEN_LABELS} 상태는 기본 목록에서 빠지지만 주소(/reports/:id · get_report)는 늘 열리고, 열면 머리에 status.notice(이유·갈 곳)가 실립니다. ` +
        '바뀐 기록은 지울 수 없게 남습니다(list_report_versions 의 statusHistory — 최근 20건).',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        name: z.string().describe('리포트 name (안정 식별자 — name 없는 리포트는 상태를 가질 수 없다)'),
        state: z.string().describe(`${REPORT_STATES.filter((s) => STATE_SPECS[s].agent).join(' · ')} · ${CLEAR_STATE}(상태 지우기)`),
        reason: z.string().optional().describe('이유 — 보류·폐기·철회는 필수'),
        target: z
          .string()
          .optional()
          .describe('갈 곳 — 이관(transferred) 필수: 어디든(엔트리 #·컨텍스트 키·문서 경로·다른 워크스페이스) · 대체(superseded) 필수: 같은 워크스페이스의 리포트 name · 폐기·철회는 선택(대신 볼 곳)'),
        decider: z.string().optional().describe("결정 대기(awaiting_decision) 필수 — 누가 정하나: 'user' 또는 role·에이전트 ID"),
        review_at: z.string().optional().describe('보류(on_hold) 선택 — 다시 볼 날 YYYY-MM-DD(지나면 목록에 reviewOverdue)'),
        from_agent_id: z.string().describe('**자기** 에이전트 ID(이 워크스페이스에 등록된 것) — 기록에 바꾼 쪽으로 남는다'),
      },
    },
    async ({ workspace, name: rawName, state, reason, target, decider, review_at, from_agent_id }, extra: Extra) => {
      const name = rawName.trim(); // stored names are trimmed (register_report) — look up the same way (#3780 C1-5)
      // 워크스페이스 · 소속 · 지움 · 세션 대조 = 파일 · 머신 툴과 같은 감싸기(src/tools/caller-check.ts)
      const bad = callerRefusal('reports', { tool: 'set_report_status', agentId: from_agent_id, extra, ws: workspace });
      if (bad) return bad;
      touchAgent(from_agent_id);
      const r = setReportStatus(
        workspace,
        name,
        { state, reason, target, decider, review_at },
        { kind: 'agent', id: from_agent_id, via: 'mcp' },
      );
      if (!r.ok) return err(r.code, r.message);
      if (r.changed) {
        log(EV.reports.status, {
          ws: workspace,
          name,
          before: r.before,
          after: r.status?.state,
          latestId: r.latestId,
          via: `mcp, ${from_agent_id}`,
        });
      }
      return ok({
        ...r,
        note: r.changed
          ? tr`판 #${r.latestId} 에 묶였습니다 — 같은 name 으로 새 판을 올리면 풀립니다. 기록 = list_report_versions(workspace="${workspace}", name="${name}") 의 statusHistory.`
          : tr`이미 그 상태입니다 — 아무것도 바꾸지 않았습니다.`,
      });
    },
  );
}
