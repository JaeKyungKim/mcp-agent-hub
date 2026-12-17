import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { agents, messages, messageTargets, entries } from '../../db/schema';
import { eq, and, desc, inArray, ne, count } from 'drizzle-orm';
import { agentOr404, requireWorkspace } from '../helpers';
import { notModified } from '../change-token';
import { readInbox } from '../../messaging/inbox';
import { gateRead } from '../../auth/read-auth';
import type { LoginMode } from '../../auth/mode';
import { lastMessageByAgent } from '../../messaging/last-message';
import {
  ENTRY_MAX_DAYS,
  ENTRY_MIN_RECENT,
  ENTRY_OPEN_DAYS,
  entryTime,
  foldEntries,
  isMonthKey,
  monthKey,
} from '../../entries/fold';
import { localDate } from '../../util/local-time';
import { noteSignal } from '../../machines/signals';
import { restEntryRow } from '../../entries/list';
import { itemStore, readEntry } from '../../entries/read';
import { itemChanges, usesNumbers, viewItems } from '../../entries/items';
import { unreceivedRoles } from '../../entries/unreceived';
import { tr } from '../../i18n';

/** mode = 사람 로그인 모드(inbox 읽기 문 — src/auth/read-auth.ts gateRead · 3단계 ②) */
export function registerAgentRoutes(app: FastifyInstance, mode: LoginMode) {
  // ─── GET /agents/:id/inbox ──────────────────────────────
  // 메시지 **확인용** — 안 읽은 개수와 가장 최근 메시지 id 만. 쓰기·락·touchAgent 없음(계약·근거는
  // src/messaging/inbox.ts 머리). 기다리는 루프가 이걸 보고 pending 이 1 이상일 때만 read_messages 를 부른다.
  // ⛔ 싼 변경 토큰(notModified)을 걸지 않는다 — 부르는 쪽이 스크립트라 If-None-Match 를 안 보내고,
  // 응답 자체가 색인 한 번이라 아낄 것이 없다.
  app.get<{ Params: { id: string } }>('/agents/:id/inbox', async (req, reply) => {
    const refused = gateRead(req, reply, 'inbox', mode); // 3단계 ② 읽기 문 — 세기 + 로그인 모드 허브는 토큰 필수(src/auth/read-auth.ts · 접근 표 today read_token)
    if (refused) return refused;
    const inbox = readInbox(req.params.id);
    if (!inbox) {
      reply.status(404);
      return { error: `Agent ${req.params.id} not found` };
    }
    // 머신 잠금의 생존 신호 — **메모리만**(DB 쓰기 0 · 이 주소의 무쓰기 계약 그대로 · src/machines/signals.ts).
    // 있는 에이전트일 때만 적는다(404 인 ID 는 안 적는다).
    noteSignal(req.params.id);
    return inbox;
  });

  // ─── GET /agents/:id/conversations ──────────────────────
  // All messages this agent sent or received, with target info, chronological.
  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/agents/:id/conversations',
    async (req, reply) => {
      const agent = agentOr404(req.params.id, reply);
      if (!agent) return { error: `Agent ${req.params.id} not found` };
      const n = Math.min(Number(req.query.limit) || 200, 500);

      // ⭐ 싼 변경 토큰 — 안 바뀌었으면 **여기서 끝난다**. 아래 조회·병합·직렬화(실측 763,986B ·
      // 304 에도 72ms)를 한 줄도 하지 않는다. 404 판정 뒤·조회 앞이 유일하게 맞는 자리다.
      // `n` 을 identity 에 넣는 이유: limit 이 응답을 가른다(빼면 ?limit=5 가 200건짜리 태그로 304).
      // ⛔ 표에 agents 를 넣지 않는다(11-14 리포트 #2211 뼈대-3 ⓑ) — touchAgent 가 MCP 호출마다 agents 를 써서 304 가 늘 깨졌다. 응답이 agents 에서
      //    읽는 것은 이 에이전트의 워크스페이스뿐(바뀌지 않는 칸 — register_agent 가 다른 워크스페이스를 거절한다) → identity 에(직접 고친 DB 에도 거짓 304 없게).
      if (notModified(req, reply, `conversations:${req.params.id}:${agent.workspaceId}:${n}`, ['messages', 'message_targets'])) {
        return '';
      }

      // ⭐ 번호만 모아 세고(total) **실을 번호(최신 n)의 본문만** 읽는다(11-14 리포트 #2211 메시지-6) — 옛 판은 보낸 것 · 받은 것
      //    **전부**를 본문째 읽어 합친 뒤 잘랐다(1,500건 에이전트 = 수 MB 를 읽고 200 건만 실었다). 번호 = 덮는 색인(보낸 것 =
      //    idx_messages_from_agent_id · 받은 것 = idx_message_targets_to_agent_message + messages rowid — 있는 메시지만 · message_id 없는
      //    받는 쪽 줄은 빠진다 = 옛 nonNull). 차례 · 자르기(slice(-n) — limit 해석 그대로) · 응답은 바이트까지 같다(test/conversations-latest.test.ts).
      const sentIds = db.select({ id: messages.id }).from(messages).where(eq(messages.fromAgentId, req.params.id)).all();
      const recvIds = db
        .select({ id: messages.id })
        .from(messageTargets)
        .innerJoin(messages, eq(messages.id, messageTargets.messageId))
        .where(eq(messageTargets.toAgentId, req.params.id))
        .all();
      const ids = [...new Set([...sentIds, ...recvIds].map((r) => r.id))].sort((a, b) => a - b);
      // ⚠️ **자르기 전에 전체를 센다.** 옛 코드는 자른 뒤의 수만 `count` 로 돌려줘서,
      // 화면이 "200 messages" 라고 **총계처럼** 표시했다 — 실제 1,489건인 에이전트에서도.
      // 이 저장소는 같은 병을 다른 곳에서 전부 고쳤다(get_context 의 too_large/unmatched,
      // get_report 의 블록 색인, search_hub 의 not_indexed). 원칙은 하나다:
      // **부재나 절단을 조용히 결과로 바꾸지 않는다.** 여기만 안 고쳐져 있었다.
      const total = ids.length;
      const keep = ids.slice(-n);
      const merged =
        keep.length > 0
          ? db.select().from(messages).where(inArray(messages.id, keep)).all().sort((a, b) => a.id - b.id)
          : [];

      // Attach targets per message
      const allMsgIds = merged.map((m) => m.id);
      const allTargets =
        allMsgIds.length > 0
          ? db.select().from(messageTargets).where(inArray(messageTargets.messageId, allMsgIds)).all()
          : [];
      const targetsByMsg = new Map<number, typeof allTargets>();
      for (const t of allTargets) {
        if (t.messageId === null) continue;
        const arr = targetsByMsg.get(t.messageId) ?? [];
        arr.push(t);
        targetsByMsg.set(t.messageId, arr);
      }

      return {
        agentId: agent.id,
        workspaceId: agent.workspaceId,
        /** 실제로 돌려준 수(기존 의미 그대로). */
        count: merged.length,
        /** 자르기 전 전체 수. */
        total,
        /** 적용된 상한(요청값 또는 기본 200, 하드 상한 500). */
        limit: n,
        /**
         * 잘렸는가. ⛔ **항상 싣는다** — false 여도. 옵션 부재와 "안 잘림"을 호출자가
         * 구분할 수 있어야 한다(read_messages 의 `marked_read` 와 같은 규약).
         */
        truncated: total > merged.length,
        messages: merged.map((m) => ({
          id: m.id,
          // 허브 알림(hub:…)은 에이전트가 아니지만 화면이 '보낸 쪽'을 이 칸으로 그린다 — 발신 ID 를 그대로 싣는다.
          fromAgentId: m.fromAgentId ?? m.fromSystem,
          fromSystem: m.fromSystem,
          workspaceId: m.workspaceId,
          content: m.content,
          type: m.type,
          refMsgId: m.refMsgId,
          isDirect: m.isDirect,
          createdAt: m.createdAt,
          targets: (targetsByMsg.get(m.id) ?? []).map((t) => ({
            toAgentId: t.toAgentId,
            status: t.status,
            readAt: t.readAt,
          })),
          direction: m.fromAgentId === req.params.id ? 'out' : 'in',
        })),
      };
    },
  );

  // ─── GET /agents?workspace= ─────────────────────────────
  // Augments DB rows with last-message summary + badge counts (handoff/unread).
  app.get<{ Querystring: { workspace?: string; project?: string } }>('/agents', async (req, reply) => {
    const { workspace, project } = req.query;

    // ⭐ 싼 변경 토큰 — 이 응답은 네 표의 합성이고(에이전트 행 + 마지막 메시지 + 인계 배지 +
    // 미읽 수) 실측 304 가 92ms 였다. 아래 전량 스캔·집계를 안 바뀌었으면 건너뛴다.
    // ⚠️ `agents.last_seen` 은 MCP 호출마다 바뀌는데 그 값이 응답에 실린다 — 그래서 여기서
    // 304 가 자주 안 나오는 것이 **정상**이다(내용이 실제로 바뀐 것이다).
    if (notModified(req, reply, `agents:${workspace ?? ''}:${project ?? ''}`, [
      'agents',
      'messages',
      'message_targets',
      'entries',
    ])) {
      return '';
    }

    // Soft-deleted agents are hidden from Explorer/Flow
    let query = db.select().from(agents).$dynamic();
    const whereCond = workspace
      ? and(ne(agents.status, 'deleted'), eq(agents.workspaceId, workspace))
      : ne(agents.status, 'deleted');
    query = query.where(whereCond);
    const rows = query.all();
    const filtered = project ? rows.filter((a) => a.projectId === project) : rows;

    // Per-agent last message summary (sender + receiver merged, latest wins) — 응답에 실릴 에이전트만.
    // ⛔ messages 를 전량 훑지 마라 — type·created_at 이 본문 뒤에 있어 본문 전체(라이브 20.5MB)를 읽게 된다.
    // 이 자리가 요청 하나 112~159ms 로 허브 루프를 멈추던 곳이다(근거·동치 규칙은 src/messaging/last-message.ts 머리).
    const lastByAgent = lastMessageByAgent(filtered.map((a) => a.id));

    // For outgoing messages, derive aggregate status from message_targets:
    //   any pending → 'pending', else all replied → 'replied', else 'read'.
    const outMsgIds = Array.from(lastByAgent.values())
      .filter((m) => m.direction === 'out')
      .map((m) => m.id);
    const statusByMsg = new Map<number, string>();
    if (outMsgIds.length > 0) {
      const tRows = db
        .select({ messageId: messageTargets.messageId, status: messageTargets.status })
        .from(messageTargets)
        .where(inArray(messageTargets.messageId, outMsgIds))
        .all();
      const grouped = new Map<number, string[]>();
      for (const t of tRows) {
        if (t.messageId === null) continue;
        const arr = grouped.get(t.messageId) ?? [];
        arr.push(t.status ?? 'pending');
        grouped.set(t.messageId, arr);
      }
      for (const [mid, statuses] of grouped) {
        if (statuses.some((s) => s === 'pending')) statusByMsg.set(mid, 'pending');
        else if (statuses.every((s) => s === 'replied')) statusByMsg.set(mid, 'replied');
        else statusByMsg.set(mid, 'read');
      }
    }

    // 인계 배지 — 미확인(handoffActive) = "안 받은 인계" 판정 하나(src/entries/unreceived.ts · Flow 지금 기다리는 것과 같다 · 리포트 #2211
    // 파일-3 · 11-16): 그 역할의 **가장 새 handoff** 가 active 면 1 · 아니면 0(옛 판 = 그 역할 앞 active 전부의 수 — 새 인계가 받혀도
    // 옛 active 가 배지를 남겼다). 확인(handoffAcked) = 그 역할 앞 acked 수 그대로((workspace, to_role, status) SQL 집계).
    const ackedRows = db
      .select({
        workspaceId: entries.workspaceId,
        toRole: entries.toRole,
        c: count(),
      })
      .from(entries)
      .where(and(eq(entries.kind, 'handoff'), eq(entries.status, 'acked')))
      .groupBy(entries.workspaceId, entries.toRole)
      .all();
    const ackedByWsRole = new Map<string, number>();
    for (const e of ackedRows) {
      if (!e.workspaceId || !e.toRole) continue;
      ackedByWsRole.set(`${e.workspaceId}${e.toRole}`, e.c);
    }
    const unreceivedByWs = new Map<string, Set<string>>();
    for (const ws of new Set(filtered.filter((a) => a.role).map((a) => a.workspaceId))) unreceivedByWs.set(ws, unreceivedRoles(ws));

    // 수신했지만 안 읽은(pending) 메시지 건수 — message_targets(to_agent_id) SQL 집계.
    const unreadRows = db
      .select({ toAgentId: messageTargets.toAgentId, c: count() })
      .from(messageTargets)
      .where(eq(messageTargets.status, 'pending'))
      .groupBy(messageTargets.toAgentId)
      .all();
    const unreadByAgent = new Map<string, number>();
    for (const r of unreadRows) {
      if (r.toAgentId) unreadByAgent.set(r.toAgentId, r.c);
    }

    return filtered.map((a) => {
      const last = lastByAgent.get(a.id);
      const handoffKey = a.role ? `${a.workspaceId}${a.role}` : '';
      return {
        ...a,
        lastMessageAt: last?.createdAt ?? null,
        lastMessageDirection: last?.direction ?? null,
        lastMessageType: last?.type ?? null,
        lastMessageStatus:
          last && last.direction === 'out' ? (statusByMsg.get(last.id) ?? 'pending') : null,
        handoffActive: a.role && unreceivedByWs.get(a.workspaceId)?.has(a.role) ? 1 : 0, // 미확인 — 가장 새 인계가 active(0 · 1)
        handoffAcked: ackedByWsRole.get(handoffKey) ?? 0, // 확인완료
        unreadCount: unreadByAgent.get(a.id) ?? 0, // 수신 후 안 읽은 메시지
      };
    });
  });

  // 옛 GET /agents/:id/sessions · DELETE /agents/:id/sessions/:sid(에이전트 /sse 연결 표 · 끊기 — 늘 빈 목록 · 하는 일 없음)는 걷었다
  // (리포트 #2211 ⑨ · 11-16 묶음 L · 대시보드는 안 불렀다 · 표 · 칸은 L2 drizzle). 접속 기기는 GET /devices · 로그인 세션은 /auth/sessions.

  // ─── GET /agents/:id/entries ────────────────────────────
  // 해당 에이전트의 role 앞으로 온 인계/보고 엔트리 (인수자 관점).
  // ⭐ 기본은 **접어서** 준다(src/entries/fold.ts — 소유자 결정 2026-10-10): 진행 중 + 최근 14일 + 최근 5건만 본문, 나머지는
  //    달별 서랍 색인(`folded.months`). 원본은 그대로다 — 서랍은 `?month=YYYY-MM` 로 열고, `?all=1` 은 예전처럼 전부.
  //    `?days=N`(0~365)으로 펼치는 기간을 바꾼다. status·kind 필터는 접기 **전에** 건다.
  //    응답 계약: `count` = 돌려준 수 · `total` = 필터에 맞는 전체 수(항상 싣는다 — conversations 와 같은 결: 잘렸으면 잘렸다고 말한다).
  app.get<{
    Params: { id: string };
    Querystring: { status?: string; kind?: string; month?: string; days?: string; all?: string };
  }>('/agents/:id/entries', async (req, reply) => {
    const agent = agentOr404(req.params.id, reply);
    if (!agent) return { error: `Agent ${req.params.id} not found` };
    const role = agent.role;
    if (!role) {
      return { agentId: agent.id, role: null, count: 0, total: 0, entries: [] };
    }

    const all = req.query.all === '1' || req.query.all === 'true';
    const month = req.query.month;
    if (month !== undefined && !isMonthKey(month)) {
      reply.status(400);
      return { error: tr`month 는 YYYY-MM 이어야 합니다(예: 2026-09).` };
    }
    let days = ENTRY_OPEN_DAYS;
    if (req.query.days !== undefined) {
      days = Number(req.query.days);
      if (!Number.isInteger(days) || days < 0 || days > ENTRY_MAX_DAYS) {
        reply.status(400);
        return { error: tr`days 는 0~${ENTRY_MAX_DAYS} 의 정수여야 합니다.` };
      }
    }
    const now = Date.now();

    // ⭐ 싼 변경 토큰 — 접기 전 실측 898,527B(상한이 없었다). 안 바뀌면 안 만든다. 쿼리가 응답을 가르므로 identity 에 싣고,
    // ⚠️ 기본(접기) 보기는 **오늘 날짜**에도 달린다(14일 창이 날마다 움직인다) — 날짜를 안 넣으면 DB 가 가만히 있는 동안
    //    날이 바뀌어도 어제의 접기를 304 로 계속 준다. 창을 일 단위로 자르는 이유가 이것이다(fold.ts 머리).
    const view = all ? 'all' : month ? `m${month}` : `d${days}@${localDate(now)}`;
    // ⛔ 표에 agents 를 넣지 않는다(11-14 리포트 #2211 뼈대-3 ⓑ — touchAgent 가 MCP 호출마다 agents 를 쓴다) · 응답이 agents 에서 읽는 것 =
    //    워크스페이스 · 역할(조회 조건 · 둘 다 바뀌지 않는 칸 — update_agent 는 role 을 안 바꾼다) → identity 에.
    if (notModified(req, reply, `entries:${req.params.id}:${agent.workspaceId}:${role}:${req.query.status ?? ''}:${req.query.kind ?? ''}:${view}`, ['entries'])) {
      return '';
    }

    const conds = [eq(entries.workspaceId, agent.workspaceId), eq(entries.toRole, role)];
    if (req.query.status) conds.push(eq(entries.status, req.query.status));
    if (req.query.kind) conds.push(eq(entries.kind, req.query.kind));

    // 가벼운 칸만 먼저 — 무엇을 펼칠지 정하는 데 본문은 필요 없다.
    const light = db
      .select({ id: entries.id, status: entries.status, createdAt: entries.createdAt })
      .from(entries)
      .where(and(...conds))
      .all();
    const total = light.length;
    const fullRows = (ids: number[]) =>
      ids.length === 0
        ? []
        : db
            .select()
            .from(entries)
            .where(and(...conds, inArray(entries.id, ids)))
            .orderBy(desc(entries.id))
            .all()
            .map(entryDto);
    // 기본 · 달 서랍 = 목록 줄(본문 칸 없음 · 요약 앞 160자 — 10-28 소유자 "목록은 요약만, 본문은 펼칠 때") ·
    // 본문은 팝업이 열릴 때 GET /entries/:id. 본문 칸은 고르지도 않는다(JSON 이 아니라 DB 에서부터 안 읽는다).
    const listRows = (ids: number[]) =>
      ids.length === 0
        ? []
        : db
            .select({
              id: entries.id,
              workspaceId: entries.workspaceId,
              kind: entries.kind,
              fromAgentId: entries.fromAgentId,
              toRole: entries.toRole,
              summary: entries.summary,
              status: entries.status,
              supersedesId: entries.supersedesId,
              createdAt: entries.createdAt,
              ackedAt: entries.ackedAt,
              ackedBy: entries.ackedBy,
            })
            .from(entries)
            .where(and(...conds, inArray(entries.id, ids)))
            .orderBy(desc(entries.id))
            .all()
            .map(restEntryRow);
    const bodyVia = `/entries/{id}?workspace=${agent.workspaceId}`;

    if (all) {
      // ?all=1 = 예전처럼 전부 본문째(화면은 안 쓴다 · 내보내기 · 점검용 — 10-28 소유자 "그대로")
      const rows = fullRows(light.map((r) => r.id));
      return { agentId: agent.id, role, view: 'all', count: rows.length, total, entries: rows };
    }
    if (month) {
      const ids = light.filter((r) => {
        const t = entryTime(r.createdAt);
        return t !== null && monthKey(t) === month;
      }).map((r) => r.id);
      const rows = listRows(ids);
      return { agentId: agent.id, role, view: 'month', month, count: rows.length, total, bodyVia, entries: rows };
    }
    const f = foldEntries(light, { now, days, minRecent: ENTRY_MIN_RECENT });
    const rows = listRows(f.openIds);
    return {
      agentId: agent.id,
      role,
      view: 'folded',
      count: rows.length,
      total,
      bodyVia,
      folded: { days, minRecent: ENTRY_MIN_RECENT, since: f.since, count: total - rows.length, months: f.months },
      entries: rows,
    };
  });

  // ─── GET /entries/:id?workspace= ─────────────────────────
  // 엔트리 한 건 본문(10-28 · 위 목록이 목록 줄만 싣는 짝) — 대시보드 인계 팝업이 열릴 때 부른다.
  // 조회 · 격리 판정 = MCP get_entry 와 같은 함수(src/entries/read.ts) · 응답 = 예전 목록이 싣던 엔트리 모양 그대로(entryDto).
  // 변경 토큰은 걸지 않는다 — 팝업을 열 때 한 번(폴링 아님) · 걸면 화면 LIVE_DEPS 에 짝이 필요하다(hub-ui live-policy 시험).
  app.get<{ Params: { id: string }; Querystring: { workspace?: string } }>('/entries/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      reply.status(400);
      return { error: tr`id 는 양의 정수여야 합니다.` };
    }
    const workspace = requireWorkspace(req.query.workspace, reply);
    if (!workspace) return { error: 'workspace query parameter is required' };
    const r = readEntry(id, workspace);
    if (!r.ok) {
      reply.status(404);
      return { error: r.code, message: r.message };
    }
    return { ...entryDto(r.row), ...numberedDto(r.row) };
  });
}

/** What an entry that uses item numbers adds (src/entries/items.ts — the texts in full: the dashboard has no response limit) */
function numberedDto(e: typeof entries.$inferSelect) {
  if (!usesNumbers(e)) return {};
  const store = itemStore();
  return {
    items: {
      decided: viewItems(e, 'decided', store, true),
      pending: viewItems(e, 'pending', store, true),
      nextActions: viewItems(e, 'next_actions', store, true),
    },
    changes: itemChanges(e, store),
  };
}

/** 엔트리 행 → REST 응답 모양(camelCase · 본문 칸은 저장된 문자열 그대로). */
function entryDto(e: typeof entries.$inferSelect) {
  return {
    id: e.id,
    workspaceId: e.workspaceId,
    kind: e.kind,
    fromAgentId: e.fromAgentId,
    toRole: e.toRole,
    summary: e.summary,
    decided: e.decided,
    pending: e.pending,
    nextActions: e.nextActions,
    pointers: e.pointers,
    status: e.status,
    supersedesId: e.supersedesId,
    createdAt: e.createdAt,
    ackedAt: e.ackedAt,
    ackedBy: e.ackedBy,
  };
}
