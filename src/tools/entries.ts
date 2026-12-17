import { z } from 'zod';
import { refuseCaller } from './caller-check';
import { db } from '../db';
import { agents, entries, workspaces } from '../db/schema';
import { eq, and, desc, lt } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { clampLimit } from '../util/limit';
import { shapeEntryList, LIST_SAFE_CHARS, ENTRY_SUMMARY_HEAD } from '../entries/list';
import { ENTRY_SAFE_CHARS, bodyFieldSizes, worstCaseEntry, entryTooLargeMessage, fitEntry } from '../entries/fit';
import { itemStore, readEntry } from '../entries/read';
import {
  ITEM_FIELDS,
  ITEM_HEAD,
  ITEM_LINE_MAX,
  itemChanges,
  itemTexts,
  pickItems,
  resolveItems,
  usesNumbers,
  viewItems,
  type ItemEntry,
  type ItemField,
  type ItemStore,
  type StoredItem,
} from '../entries/items';
import {
  entryWarnings,
  fitWarnings,
  repeatStats,
  NEAR_LIMIT_RATIO,
  REPEAT_WARN_MIN_CHARS,
  REPEAT_WARN_RATIO,
  type EntryWarning,
  type RepeatStats,
} from '../entries/repeat';
import { renderedSize } from '../reports/store';
import { safe as logSafe } from '../mcp/call-peek';
import { ok, err } from './_response';
import { indexEntry } from '../search/store';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

/**
 * 구조화 인계/보고 (entries) — FEAT.
 *
 * handoff/report를 1급 엔트리로 관리. role 기반 주소(to_role)이므로
 * 인수자가 신규 id로 등록해도 동일 role이면 get_latest(workspace, role)로 수령.
 *
 * 상태: active → acked | superseded
 *  - supersedes 지정 시 대상 entry를 superseded로 전이 (정정 체인, 본문 불변)
 *  - ack_entry로 acked 전이 (인수 확인)
 *
 * 도구: create_entry / get_latest / get_entry / list_entries / ack_entry
 */

function jsonArr(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  return JSON.stringify(v);
}

function parseJson(v: string | null): unknown {
  if (!v) return null;
  try { return JSON.parse(v); } catch { return v; }
}

/**
 * An entry as the tools return it. One that uses item numbers (src/entries/items.ts) comes with them and with `changes`; one written as
 * plain text comes byte for byte as before — unless the caller asks for the numbers (`numbered`).
 */
function serializeEntry(e: typeof entries.$inferSelect, opt: { numbered?: boolean; store?: ItemStore } = {}) {
  const uses = usesNumbers(e);
  const store = opt.store ?? itemStore();
  const list = (f: ItemField, raw: string | null) => (uses || opt.numbered ? (viewItems(e, f, store) ?? parseJson(raw)) : parseJson(raw));
  return {
    entry_id: e.id,
    workspace: e.workspaceId,
    kind: e.kind,
    from_agent_id: e.fromAgentId,
    to_role: e.toRole,
    summary: e.summary,
    ...(uses ? { changes: itemChanges(e, store) } : {}),
    decided: list('decided', e.decided),
    pending: list('pending', e.pending),
    next_actions: list('next_actions', e.nextActions),
    pointers: parseJson(e.pointers),
    status: e.status,
    supersedes_id: e.supersedesId,
    created_at: e.createdAt,
    acked_at: e.ackedAt,
    acked_by: e.ackedBy,
  };
}

// 응답 모양 — 저장 전 크기 검사(src/entries/fit.ts)가 실제 응답과 같은 함수로 잰다.
const createNote = (): string => tr`to_role 기반. 인수자는 get_latest(workspace, role, kind)로 수령.`;

function supersedeNoteOf(id: number | null, targetStatus: string | null): string | null {
  // active가 아닌 대상은 상태 전이 없이 계보(supersedes)만 기록됨 — 호출자에게 신호.
  return targetStatus && targetStatus !== 'active'
    ? tr`정정 대상 #${id}는 이미 ${targetStatus} 상태였습니다 — 상태 전이 없이 계보만 기록했습니다.`
    : null;
}

// warnings = 응답 경고(src/entries/repeat.ts) — 없으면 칸도 없다(예전 응답 바이트 그대로) · 크기 거절 판정은 경고 없는 꼴로 잰다.
function createdPayload(entry: object, supersedeNote: string | null, warnings: EntryWarning[] = []) {
  return {
    ...entry,
    ...(supersedeNote ? { supersede_note: supersedeNote } : {}),
    note: createNote(),
    ...(warnings.length ? { warnings } : {}),
  };
}

/** 같은 워크스페이스 · kind · to_role 의 바로 앞 엔트리와 견준 되풀이 + 크기 경고 — 던지지 않는다(실패 = error 로그 + 경고 없음). */
function warningsFor(
  w: { workspace: string; kind: 'handoff' | 'report'; to_role: string },
  cur: Partial<Record<ItemField, StoredItem[]>>,
  ceiling: number,
  store: ItemStore,
): EntryWarning[] {
  try {
    const prev = store.previousOf({ id: Number.MAX_SAFE_INTEGER, workspaceId: w.workspace, kind: w.kind, toRole: w.to_role });
    const texts = (e: ItemEntry) => Object.fromEntries(ITEM_FIELDS.map((f) => [f, itemTexts(e, f, store)]));
    const stats: RepeatStats | null = prev ? repeatStats(cur, texts(prev)) : null;
    return entryWarnings({ previousId: prev?.id ?? null, stats, ceiling, limit: ENTRY_SAFE_CHARS });
  } catch (e) {
    log(EV.entries.warnFailed, { id: null, error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

function latestPayload(workspace: string, role: string, kind: string | undefined, entry: object) {
  return { workspace, role, kind: kind ?? null, found: true, entry };
}

/** get_entry(items) — the chosen items in full, as many as fit the response limit (in the order asked; the rest are named in `omitted`) */
function pickedPayload(row: typeof entries.$inferSelect, wanted: string[]) {
  const { items, unmatched } = pickItems(row, wanted, itemStore());
  const build = (k: number) => ({
    entry_id: row.id,
    workspace: row.workspaceId,
    items: items.slice(0, k),
    unmatched,
    ...(k < items.length ? { omitted: items.slice(k).map((x) => x.id), limit: ENTRY_SAFE_CHARS } : {}),
  });
  let k = items.length;
  while (k > 0 && renderedSize(build(k)) > ENTRY_SAFE_CHARS) k--;
  return build(k);
}

/** 엔트리 한 건을 돌려주는 툴 — 한도 안이면 예전 그대로, 넘으면 줄여 싣는다(src/entries/fit.ts ③) · 줄였으면 한 줄. */
function okFitted(tool: string, entry: Record<string, unknown>, wrap: (e: Record<string, unknown>) => unknown = (e) => e) {
  const fitted = fitEntry(entry, wrap);
  if (fitted.mode !== 'full') {
    log(EV.entries.tooLarge, { tool, id: entry.entry_id, mode: fitted.mode, full: fitted.fullSize, sent: renderedSize(fitted.payload) });
  }
  return ok(fitted.payload);
}

// One item as an agent writes it — what the fields mean is in src/entries/items.ts (the checks that need the database are there too)
const ITEM_SHAPE = { text: z.string().optional(), same: z.string().optional(), id: z.string().optional(), now: z.string().optional() };
const openItem = z.union([z.string(), z.strictObject({ ...ITEM_SHAPE, turn: z.string().optional(), ask: z.string().optional() })]);
const decidedItem = z.union([z.string(), z.strictObject({ ...ITEM_SHAPE, closes: z.array(z.string()).optional() })]);

// ─── create_entry ──────────────────────────────────────────
export function registerCreateEntry(server: McpServer) {
  server.registerTool(
    'create_entry',
    {
      title: 'Create Entry (handoff/report)',
      description:
        '구조화 인계(handoff) 또는 보고(report) 엔트리를 생성합니다 — 시점이 있는 "사건"(상태·계보·수령확인). ' +
        '주소는 to_role(역할) 기반 — 인수자가 신규 id로 등록해도 동일 role이면 get_latest로 수령합니다. ' +
        'supersedes 지정 시 대상 엔트리를 superseded로 전이(정정 체인) — 대상은 같은 워크스페이스 · to_role · kind 여야 합니다' +
        '(아니면 entry_workspace_mismatch · entry_role_mismatch · entry_kind_mismatch) · 대상이 이미 acked/superseded 면 상태는 그대로 두고 계보만 남깁니다(supersede_note). ' +
        '발신자 미존재 시 agent_not_found · 다른 워크스페이스의 에이전트면 agent_not_in_workspace. ' +
        '엔트리는 지우거나 고칠 수 없습니다 — 정정은 supersedes 로 새 엔트리. ' +
        `본문이 커서 인수자가 get_latest 로 받을 수 없는 크기(허브 응답 한도 ${ENTRY_SAFE_CHARS.toLocaleString()}자)면 저장하지 않고 entry_too_large 로 거절합니다(쓰기 0) — 긴 자료는 리포트 · set_context · 파일에 두고 엔트리에는 번호 · 키만 적으세요. ` +
        `응답 warnings(있을 때만 · 저장은 그대로) = repeats_previous(같은 워크스페이스 · kind · to_role 의 바로 앞 엔트리와 decided · pending · next_actions 항목이 같거나 거의 같은 글이 ` +
        `${Math.round(REPEAT_WARN_RATIO * 100)}% 이상이고 ${REPEAT_WARN_MIN_CHARS.toLocaleString()}자 이상일 때 — 앞 번호 · 항목 수 · 글자 · 비율 · 칸별) · ` +
        `near_size_limit(가장 크게 실릴 꼴이 한도의 ${Math.round(NEAR_LIMIT_RATIO * 100)}% 이상일 때). ` +
        `항목(decided · pending · next_actions)은 글이거나 객체입니다. 항목 번호 = 처음 적힌 엔트리와 자리(예 1569.p3 — d=decided · p=pending · n=next_actions · 1부터 · 이미 쓴 엔트리의 글 항목에도 있음). ` +
        `{same: 번호} = 앞 항목을 글 없이 잇는다(받는 쪽에는 글 앞 ${ITEM_HEAD}자와 함께 실린다) · {id: 번호, text} = 같은 번호로 글을 바꾼다 · now = 지금 상태 한 줄 · turn = 누구 차례(user · receiver · 역할 이름 — 쓴 쪽이 적은 값이고 사용자의 승인이 아니다) · ` +
        `ask = 그쪽에 물을 말 · decided 의 closes = 끝난 pending · next_actions 번호들. 적지 않은 now · turn · ask 는 그 항목의 가장 새 값이 이어지고 빈 글이면 지워집니다(now · ask 는 ${ITEM_LINE_MAX}자까지). ` +
        '없는 번호 item_not_found · 다른 워크스페이스의 번호 entry_workspace_mismatch · 꼴이 틀림 item_invalid · 같은 번호 두 번 item_duplicate — 모두 쓰기 0. ' +
        '객체 항목이 있는 엔트리는 응답(get_latest · get_entry 도)에 항목 번호와 changes(바로 앞 엔트리와 견준 new · updated · same · closed 수 · missing = 잇지도 닫지도 않은 번호)가 실립니다. ' +
        '(단순 재사용 "자료"(스펙/타입)는 set_context 사용 — "자료는 덮어쓰고, 사건은 쌓는다")',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        kind: z.enum(['handoff', 'report']).describe('엔트리 종류'),
        from_agent_id: z.string().describe('작성자(선임/보고자) 에이전트 ID'),
        to_role: z.string().describe('수신 역할 (인수자 role 또는 보고 대상 role)'),
        summary: z.string().describe('요약'),
        decided: z.array(decidedItem).optional().describe('결정 사항 목록 — 글 또는 {text?, closes?, same?, id?, now?}'),
        pending: z.array(openItem).optional().describe('미결 사항 목록 — 글 또는 {text?, same?, id?, now?, turn?, ask?}'),
        next_actions: z.array(openItem).optional().describe('다음 액션 목록 — 글 또는 pending 과 같은 객체'),
        pointers: z.record(z.string(), z.unknown()).optional().describe('포인터 {commit, branch, docs[], context_keys[]}'),
        supersedes: z.number().optional().describe('정정 대상 entry_id (해당 엔트리를 superseded 처리)'),
      },
    },
    async ({ workspace, kind, from_agent_id, to_role, summary, decided, pending, next_actions, pointers, supersedes }, extra: { sessionId?: string } | undefined) => {
      const sender = db.select().from(agents).where(eq(agents.id, from_agent_id)).get();
      if (!sender) return err('agent_not_found', tr`작성자 ${from_agent_id}가 존재하지 않습니다.`);
      if (sender.status === 'deleted') return err('agent_deleted', tr`작성자 ${from_agent_id}는 삭제됨.`);
      // 워크스페이스 격리(M2 · 리포트 #2211 · 11-12) — 작성자는 자기 워크스페이스에만 쓴다(send_message 의 sender_not_found ·
      // 파일 보관소의 agent_not_in_workspace 와 같은 규칙). 없는 워크스페이스는 FK 원문 예외 대신 workspace_not_found — 이 순서라야
      // 없는 이름이 "다른 워크스페이스"로 읽히지 않는다. 둘 다 쓰기 0.
      if (!db.select().from(workspaces).where(eq(workspaces.id, workspace)).get())
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      if (sender.workspaceId !== workspace) {
        return err(
          'agent_not_in_workspace',
          tr`작성자 ${from_agent_id}는 워크스페이스 ${workspace}의 에이전트가 아닙니다(소속 ${sender.workspaceId}) — 인계 · 보고는 자기 워크스페이스에만 씁니다. 다른 워크스페이스에 알릴 것은 send_direct_message 로.`,
        );
      }

      // supersedes 검증
      let supersedesId: number | null = null;
      let supersedeTargetStatus: string | null = null;
      if (supersedes !== undefined) {
        const target = db.select().from(entries).where(eq(entries.id, supersedes)).get();
        if (!target) return err('entry_not_found', tr`정정 대상 entry ${supersedes}가 존재하지 않습니다.`);
        if (target.workspaceId !== workspace) return err('entry_workspace_mismatch', tr`정정 대상 entry ${supersedes}는 다른 워크스페이스(${target.workspaceId}).`);
        // 같은 role·kind 체인만 supersede 가능 — 아니면 다른 role/종류의 최신본(get_latest)을 고아화한다.
        if (target.toRole !== to_role) return err('entry_role_mismatch', tr`정정 대상 entry ${supersedes}의 to_role(${target.toRole})이 이 엔트리(${to_role})와 달라 supersede 불가 (다른 role의 최신본 고아화 방지).`);
        if (target.kind !== kind) return err('entry_kind_mismatch', tr`정정 대상 entry ${supersedes}의 kind(${target.kind})가 이 엔트리(${kind})와 달라 supersede 불가.`);
        supersedesId = supersedes;
        supersedeTargetStatus = target.status; // active만 실제 전이. acked/superseded는 계보만 기록(핸드오프 체인 정상 동작).
      }

      // 항목 번호 풀기(src/entries/items.ts) — 틀린 번호는 여기서 거절(쓰기 0) · 글로만 쓴 항목은 준 그대로
      const store = itemStore();
      const resolved = resolveItems({ decided, pending, next_actions }, workspace, store);
      if (!resolved.ok) return err(resolved.error.code, resolved.error.message, { where: resolved.error.where, written: false });
      const items = resolved.items;

      const now = new Date().toISOString();
      const body = {
        decided: jsonArr(items.decided),
        pending: jsonArr(items.pending),
        nextActions: jsonArr(items.next_actions),
        pointers: pointers ? JSON.stringify(pointers) : null,
      };
      const supersedeNote = supersedeNoteOf(supersedesId, supersedeTargetStatus);

      // 저장 전에 크기(src/entries/fit.ts) — 인수자가 get_latest 로 받을 수 없는 엔트리는 만들지 않는다(쓰기 0).
      // 저장될 행 그대로 직렬화해, 앞으로 가장 크게 실릴 꼴(번호 · 인수 확인 칸)로 잰다.
      // 항목 번호를 쓴 엔트리는 이어 온 글 앞부분 · changes 까지 붙은 꼴로(가리키는 글은 바뀌지 않아 한 번 재면 늘 맞다).
      const worst = worstCaseEntry(serializeEntry({
        id: Number.MAX_SAFE_INTEGER, workspaceId: workspace, kind, fromAgentId: from_agent_id, toRole: to_role, summary, ...body,
        status: 'active', supersedesId, createdAt: now, ackedAt: null, ackedBy: null,
      }, { store }));
      const ceiling = Math.max(
        renderedSize(latestPayload(workspace, to_role, kind, worst)),
        renderedSize(createdPayload(worst, supersedeNote)),
      );
      if (ceiling > ENTRY_SAFE_CHARS) {
        const sizes = bodyFieldSizes(worst);
        log(EV.entries.createRefused, { from: from_agent_id, role: to_role, ceiling, limit: ENTRY_SAFE_CHARS });
        return err('entry_too_large', entryTooLargeMessage(ceiling, ENTRY_SAFE_CHARS, sizes), {
          rendered_size: ceiling,
          limit: ENTRY_SAFE_CHARS,
          field_sizes: sizes,
          written: false,
        });
      }

      // 세션 신원 대조 — 거절(리포트 #2211 리포트-6 · 11-16 기록만 → 11-21 거절 · src/tools/caller-check.ts refuseCaller)
      const refused = refuseCaller({ tool: 'create_entry', agentId: from_agent_id, extra, ws: workspace });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      touchAgent(from_agent_id);

      // 응답 경고(막지 않음 · src/entries/repeat.ts) — 바로 앞 엔트리는 이 쓰기 전에 읽는다.
      const warnings = warningsFor({ workspace, kind, to_role }, items, ceiling, store);

      const newId = db.transaction((tx) => {
        const res = tx.insert(entries).values({
          workspaceId: workspace,
          kind,
          fromAgentId: from_agent_id,
          toRole: to_role,
          summary,
          ...body,
          status: 'active',
          supersedesId,
          createdAt: now,
        }).returning({ id: entries.id }).get();
        // 검색 색인(④) — 같은 트랜잭션 · 본문은 DB 트리거로 안 바뀌어 만들 때 한 번(src/search/store.ts)
        indexEntry({ id: res.id, workspace, summary, decided: body.decided, pending: body.pending, next_actions: body.nextActions, pointers: body.pointers });

        // 정정 대상 active → superseded 전이
        if (supersedesId !== null) {
          tx.update(entries).set({ status: 'superseded' })
            .where(and(eq(entries.id, supersedesId), eq(entries.status, 'active')))
            .run();
        }
        return res.id;
      }, { behavior: 'immediate' });

      log(EV.entries.created, {
        id: newId,
        kind,
        from: from_agent_id,
        role: to_role,
        supersedes: supersedesId,
      });

      const created = db.select().from(entries).where(eq(entries.id, newId)).get()!;
      if (warnings.length) {
        const rep = warnings.find((x) => x.code === 'repeats_previous');
        const near = warnings.find((x) => x.code === 'near_size_limit');
        log(EV.entries.warned, {
          id: newId,
          repeat: rep && rep.code === 'repeats_previous' ? `${Math.round(rep.ratio * 100)}% (#${rep.previous_entry_id} · ${rep.repeated_chars}자)` : null,
          near: near ? `${Math.round(near.ratio * 100)}%` : null,
        });
      }
      const view = serializeEntry(created, { store });
      return ok(fitWarnings(warnings, (w) => createdPayload(view, supersedeNote, w), ENTRY_SAFE_CHARS));
    },
  );
}

// ─── get_latest ────────────────────────────────────────────
export function registerGetLatest(server: McpServer) {
  server.registerTool(
    'get_latest',
    {
      title: 'Get Latest Entry',
      description:
        '특정 워크스페이스/역할의 최신 active 엔트리 1건을 반환합니다 (인수자 핵심 도구). ' +
        'kind 생략 시 handoff/report 통합 최신. 인수자가 자기 role로 호출해 인계를 즉시 수령. ' +
        'acked · superseded 는 빠집니다 · 없으면 오류가 아니라 found:false. ' +
        `항목 번호로 이어 온 항목(create_entry 의 same)은 글 앞 ${ITEM_HEAD}자와 원래 길이(chars)로 실립니다 — 전문은 get_entry(items).`,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        role: z.string().describe('수신 역할 (보통 인수자 자신의 role)'),
        kind: z.enum(['handoff', 'report']).optional().describe('종류 필터 (생략 시 통합)'),
        numbered: z.boolean().optional().describe('true 면 글로만 쓴 엔트리의 항목도 {id, text} 로 번호를 붙여 준다 (기본 false)'),
      },
    },
    async ({ workspace, role, kind, numbered }) => {
      const conds = [
        eq(entries.workspaceId, workspace),
        eq(entries.toRole, role),
        eq(entries.status, 'active'),
      ];
      if (kind) conds.push(eq(entries.kind, kind));

      const latest = db.select().from(entries)
        .where(and(...conds))
        .orderBy(desc(entries.id))
        .limit(1)
        .get();

      if (!latest) {
        return ok({ workspace, role, kind: kind ?? null, found: false, entry: null });
      }
      return okFitted('get_latest', serializeEntry(latest, { numbered }), (e) => latestPayload(workspace, role, kind, e));
    },
  );
}

// ─── get_entry ─────────────────────────────────────────────
//
// 왜 단건 리더가 따로 필요한가: 정정 계보(`supersedes_id`)를 거슬러 오르려 해도 **조상을 열
// 수단이 없었다.** `list_entries`는 id 필터도 offset도 없어 항상 최신 N건만 주고(라이브 한
// 스트림은 기본 limit 50에서도 툴-결과 한도를 넘긴다 — 2026-10-10 부터는 넘으면 목록 줄로 갈아타고
// `before_id` 로 이어 받지만, 그 목록 줄이 본문 대신 가리키는 곳이 바로 이 툴이다), `ack_entry`는 쓰기인 데다 조상은
// active가 아니라 본문 대신 `{already:true}`만 돌려준다. 열 수 없으면 작성자는 계속 자립형으로
// 쓰게 되고(라이브 실측: 계보가 있는 인계의 본문이 2.4~3.4배), 그 비용이 이 툴이 없애려는 것이다.
//
// ⚠️ **설명이 없는 기능을 지시하지 않는다.** 원본(c9da7ae)은 `get_latest`의 `chain`(계보 색인)을
//    가리켰는데 이 저장소에는 그 색인이 없다 — 그걸 그대로 두면 호출자가 존재하지 않는 필드를
//    찾게 된다(이 저장소가 이미 값을 치른 실패 형태다). 실재하는 경로인 `supersedes_id`로 안내한다.
export function registerGetEntry(server: McpServer) {
  server.registerTool(
    'get_entry',
    {
      title: 'Get Entry (단건 조회)',
      description:
        'entry_id로 엔트리 1건의 본문을 조회합니다 — 정정 계보의 **조상을 열어볼 때** 씁니다. ' +
        'get_latest/list_entries가 준 엔트리의 supersedes_id를 넣으면 그 앞 세대가 나오고, ' +
        '거기서 다시 supersedes_id를 따라가면 한 세대씩 거슬러 오를 수 있습니다. ' +
        '읽기 전용이라 상태를 바꾸지 않습니다(수령 확인은 ack_entry). ' +
        '본문이 허브 응답 한도를 넘는 옛 엔트리는 칸마다 앞부분만 실립니다(too_large · field_sizes = 원래 크기 · 전문은 대시보드). ' +
        'items 를 주면 본문 대신 그 항목들만 글 전체로 줍니다 — 이어 온 항목도 그 글 전체로(응답 {items, unmatched} · 한도를 넘어 못 실은 번호는 omitted). ' +
        '워크스페이스 격리: 다른 워크스페이스의 엔트리는 entry_workspace_mismatch로 거부됩니다.',
      inputSchema: {
        entry_id: z.number().describe('조회할 entry_id (앞 세대를 보려면 그 엔트리의 supersedes_id)'),
        workspace: z.string().describe('워크스페이스 ID (격리 검증용)'),
        numbered: z.boolean().optional().describe('true 면 글로만 쓴 엔트리의 항목도 {id, text} 로 번호를 붙여 준다 (기본 false)'),
        items: z.array(z.string()).optional().describe('글 전체를 볼 항목 번호들 — 그 엔트리에 실린 것(예 1569.p3) 또는 자리(p3)'),
      },
    },
    async ({ entry_id, workspace, numbered, items }) => {
      // 조회 · 격리 판정 = REST GET /entries/:id 와 같은 함수(src/entries/read.ts)
      const r = readEntry(entry_id, workspace);
      if (!r.ok) return err(r.code, r.message);
      if (items?.length) return ok(pickedPayload(r.row, items));
      return okFitted('get_entry', serializeEntry(r.row, { numbered }));
    },
  );
}

// ─── list_entries ──────────────────────────────────────────
//
// 본문째 실으면 받을 수 없는 크기일 때 **목록 줄로 갈아탄다**(src/entries/list.ts — 근거·규칙은 그 파일 머리).
// 한도 안이면 예전과 바이트까지 같은 응답이다.
export function registerListEntries(server: McpServer) {
  server.registerTool(
    'list_entries',
    {
      title: 'List Entries',
      description:
        '워크스페이스의 엔트리 목록을 최신순으로 조회합니다. kind/role/status 필터, limit 지원. ' +
        `본문째 실어도 허브 응답 한도(${LIST_SAFE_CHARS.toLocaleString()}자) 안이면 본문째 주고, ` +
        `넘으면 본문 대신 **목록 줄**(번호·종류·상태·role·작성자·시각·계보·요약 앞 ${ENTRY_SUMMARY_HEAD}자)을 줍니다(mode="rows", too_large=true). ` +
        '본문은 get_entry(entry_id, workspace)로 한 건씩 여세요. 본문 한 건이 보통 수천 자라 본문째로는 몇 건밖에 안 들어갑니다. ' +
        '더 오래된 것은 before_id 로 이어 받습니다(응답의 next_before_id, 없으면 받은 것 중 가장 작은 entry_id). ' +
        '진행 중인 인계 하나만 필요하면 get_latest 가 더 쌉니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        kind: z.enum(['handoff', 'report']).optional().describe('종류 필터'),
        role: z.string().optional().describe('to_role 필터'),
        status: z.enum(['active', 'acked', 'superseded']).optional().describe('상태 필터'),
        limit: z.number().optional().describe('최대 건수 (기본 50, 최대 200)'),
        before_id: z.number().optional().describe('이 entry_id 보다 작은(= 더 오래된) 것만 — 이어 받기용'),
      },
    },
    async ({ workspace, kind, role, status, limit, before_id }, extra) => {
      const conds = [eq(entries.workspaceId, workspace)];
      if (kind) conds.push(eq(entries.kind, kind));
      if (role) conds.push(eq(entries.toRole, role));
      if (status) conds.push(eq(entries.status, status));
      if (before_id !== undefined) conds.push(lt(entries.id, before_id));

      const n = clampLimit(limit, 50, 200);
      // n+1 로 조회 — 한 건 더 있으면 "이어 받을 것이 있다"(next_before_id)를 거짓 없이 말할 수 있다.
      const got = db.select().from(entries)
        .where(and(...conds))
        .orderBy(desc(entries.id))
        .limit(n + 1)
        .all();
      const rows = got.slice(0, n);
      const store = itemStore();
      const shaped = shapeEntryList({ workspace, full: rows.map((e) => serializeEntry(e, { store })), hasMore: got.length > n });

      // 호출 한 줄 — 그동안 이 툴은 `Calls(5m)` 의 개수만 남아 **누가 어떤 인자로** 불렀는지 몰랐다(3주 26회 · 2026-10-10).
      // sid 는 `Session bound` 줄과 맞춰 호출자를 찾는 열쇠다(신원 판단이 아니라 라벨 — 판단은 src/auth/principal.ts).
      const arg = (v: unknown) => (v === undefined ? '-' : (logSafe(String(v)) ?? '-'));
      log(EV.entries.listed, {
        ws: arg(workspace),
        role: arg(role),
        kind: arg(kind),
        status: arg(status),
        limit: n,
        before: arg(before_id),
        mode: shaped.mode,
        count: shaped.payload.count,
        body: shaped.mode === 'rows' ? `본문 ${shaped.fullSize.toLocaleString()}자 → ` : '',
        size: shaped.size.toLocaleString(),
        sid: extra?.sessionId?.slice(0, 8),
      });
      return ok(shaped.payload);
    },
  );
}

// ─── ack_entry ─────────────────────────────────────────────
export function registerAckEntry(server: McpServer) {
  server.registerTool(
    'ack_entry',
    {
      title: 'Ack Entry',
      description:
        '엔트리를 인수 확인(acked) 처리합니다 — 인수자가 인계를 읽고 착수 전에 남기는 기록. ' +
        'active 만 acked 로 바뀝니다(이미 acked/superseded 면 멱등 안내). ack 한 엔트리는 active 가 아니어서 get_latest 에 다시 나오지 않습니다 ' +
        '(그 role 에 더 옛 active 가 있으면 그것이 나옵니다). 인수자 자기 워크스페이스의 엔트리만 됩니다(entry_workspace_mismatch). ' +
        'entry/agent 미존재 시 각각 entry_not_found/agent_not_found. 응답 = 갱신된 엔트리 전체.',
      inputSchema: {
        entry_id: z.number().describe('확인할 entry_id'),
        by_agent_id: z.string().describe('확인하는 인수자 에이전트 ID'),
      },
    },
    async ({ entry_id, by_agent_id }, extra: { sessionId?: string } | undefined) => {
      // 조회 · 격리 판정 = get_entry · REST GET /entries/:id 와 같은 함수(src/entries/read.ts) — **인수자의 워크스페이스**로 연다.
      // 그동안 번호로만 찾아 남의 워크스페이스 인계를 소비(acked · 그 인수자의 get_latest 에서 사라짐)하고 본문까지 줬다(M2 · 리포트 #2211).
      const agent = db.select().from(agents).where(eq(agents.id, by_agent_id)).get();
      const found = readEntry(entry_id, agent?.workspaceId ?? '');
      if (!found.ok && found.code === 'entry_not_found') return err(found.code, found.message); // 예전 순서 — 없는 번호가 먼저
      if (!agent) return err('agent_not_found', tr`에이전트 ${by_agent_id}가 존재하지 않습니다.`);
      if (agent.status === 'deleted') return err('agent_deleted', tr`에이전트 ${by_agent_id}는 삭제됨.`); // create_entry 와 같은 말
      if (!found.ok) {
        return err(found.code, tr`${found.message} 인수 확인(ack)은 인수자(${by_agent_id})의 워크스페이스 엔트리만 됩니다.`);
      }
      const entry = found.row;
      // 세션 신원 대조 — 거절(리포트 #2211 리포트-6 · 11-16 기록만 → 11-21 거절 · src/tools/caller-check.ts refuseCaller)
      const refused = refuseCaller({ tool: 'ack_entry', agentId: by_agent_id, extra, field: 'by_agent_id' });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      touchAgent(by_agent_id);

      if (entry.status !== 'active') {
        return ok({
          entry_id,
          status: entry.status,
          already: true,
          note: tr`이미 ${entry.status} 상태입니다 (active만 ack 가능).`,
        });
      }

      const now = new Date().toISOString();
      db.update(entries).set({
        status: 'acked',
        ackedAt: now,
        ackedBy: by_agent_id,
      }).where(and(eq(entries.id, entry_id), eq(entries.status, 'active'))).run();

      log(EV.entries.acked, { id: entry_id, by: by_agent_id });

      // 인수 확인은 이미 기록됐다 — 큰 엔트리라도 오류로 보이지 않게 줄여 싣는다(status · acked_at 이 그 증거)
      const updated = db.select().from(entries).where(eq(entries.id, entry_id)).get()!;
      return okFitted('ack_entry', serializeEntry(updated));
    },
  );
}
