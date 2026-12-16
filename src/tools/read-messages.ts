import { z } from 'zod';
import { db } from '../db';
import { agents, messages, messageTargets, flowEdges } from '../db/schema';
import { eq, and, desc, asc, lt } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { filesConfig, restBase } from '../files/store';
import { waitHowto, inboxUrl } from '../messaging/inbox';
import { WAIT_INBOX_SCRIPT, agentScriptUrl } from '../agent-scripts/catalog';
import { normalizeTs, localIso } from '../util/local-time';
import { fitMessages, cutOf, type CutFields, type WireMessage } from '../messaging/read-budget';
import { RESPONSE_SAFE_CHARS } from './response-budget';
import { ok, err } from './_response';
import { refuseOtherAgent } from './caller-check';
import { tr } from '../i18n';

/** SDK 가 싣는 HTTP 요청 정보(테스트 하네스는 안 줄 수 있다) — 0건 응답의 주소를 그 호스트로 만든다. */
type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;

// 시각: created_at = UTC(ISO+Z · 정본) · created_at_local = 허브 현지 시각(오프셋 포함 · 읽는 사람용) — src/util/local-time.ts

type Listed = readonly (WireMessage | (WireMessage & CutFields))[];

/** 본문을 자른 메시지가 있으면 이어 읽는 법 한 문장(없으면 빈 문자열) — 응답 크기를 잴 때도 같은 문장이 들어간다. */
function cutNote(list: Listed, selfWs: string): string {
  const c = cutOf(list);
  return c
    ? tr` msg_id ${c.msg_id} 는 본문(${c.content_size.toLocaleString()}자)이 길어 앞 ${c.next_offset.toLocaleString()}자만 실었습니다 — ` +
        tr`나머지는 get_message(msg_id=${c.msg_id}, workspace="${selfWs}", offset=${c.next_offset}).`
    : '';
}

/** 조회(last_n) 응답이 한도를 넘을 때의 모양 — 최신부터 실은 만큼 + 이어 받는 법(src/messaging/read-budget.ts). */
function shapedHistory(a: {
  list: Listed;
  marked: number;
  total: number;
  fullSize: number;
  lastN: number;
  agentId: string;
  markRead: boolean;
  selfWs: string;
}) {
  const k = a.list.length;
  const truncated = k < a.total;
  const next = truncated ? a.list[k - 1].msg_id : null;
  return {
    mode: 'history',
    count: k,
    marked_read: a.marked,
    too_large: true,
    rendered_size: a.fullSize,
    limit: RESPONSE_SAFE_CHARS,
    truncated,
    total: a.total,
    next_before_id: next,
    note:
      tr`통째로 보내면 ${a.fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
      tr`최신 ${k}건만 실었습니다(조회 ${a.total}건).` +
      (truncated
        ? tr` 더 오래된 것 이어 받기: read_messages(agent_id="${a.agentId}", last_n=${a.lastN === 0 ? 0 : a.total - k}, before_id=${next}` +
          `${a.markRead ? ', mark_read=true' : ''}).`
        : '') +
      (a.markRead ? tr` mark_read 는 실린 것만 읽음 처리했습니다.` : '') +
      cutNote(a.list, a.selfWs),
    messages: a.list,
  };
}

/** 미읽 응답이 한도를 넘을 때의 모양 — 오래된 것부터 실은 만큼(그것만 읽음 처리) + 남은 수. */
function shapedPending(a: { list: Listed; total: number; fullSize: number; agentId: string; selfWs: string }) {
  const k = a.list.length;
  return {
    mode: 'pending',
    count: k,
    too_large: true,
    rendered_size: a.fullSize,
    limit: RESPONSE_SAFE_CHARS,
    truncated: k < a.total,
    remaining: a.total - k,
    note:
      tr`미읽 ${a.total}건을 통째로 보내면 ${a.fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${RESPONSE_SAFE_CHARS.toLocaleString()}자) — ` +
      tr`오래된 ${k}건만 싣고 그것만 읽음 처리했습니다.` +
      (k < a.total
        ? tr` 남은 ${a.total - k}건은 미읽 그대로입니다 — read_messages(agent_id="${a.agentId}") 를 다시 부르면 이어서 받습니다.`
        : '') +
      cutNote(a.list, a.selfWs),
    messages: a.list,
  };
}

export function registerReadMessages(server: McpServer) {
  server.registerTool(
    'read_messages',
    {
      title: 'Read Messages',
      description: [
        '메시지를 수신합니다.',
        '• last_n 생략 → 미읽(pending) 메시지만 수신 + read 전이 (기본 동작)',
        '• last_n=5 → 최근 5건 조회 (읽은 메시지 포함, 상태 변경 없음)',
        '• last_n=0 → 전체 메시지 조회',
        '• last_n 과 함께 mark_read=true → 조회한 것 중 **미읽인 것을 읽음 처리**합니다.',
        '  교차 확인(미읽이 0건인데 정말 없는지 last_n 으로 대조)을 할 때 이것을 켜지 않으면,',
        '  읽고 답까지 해도 그 메시지는 **다음 미읽 호출 때까지** pending 으로 남고,',
        '  그 창 동안 보낸 쪽·그래프·UI 는 미전달로 봅니다.',
        '• 이 툴은 부를 때마다 허브에 쓰고(활동 시각), 기본 호출(last_n 없이)은 받은 것을 읽음 처리합니다. 개수만 보는 길은 REST `GET /agents/<agent_id>/inbox`(MCP 에 붙은 호스트의 REST 포트 · 기본 4001) — pending · latestMsgId 만 답하고 쓰기 · 읽음 처리가 없습니다. 0건 응답에는 next_check(그 완성 주소 · 기다리는 법 · 대기 스크립트(script) 주소)가 붙습니다.',
        '각 메시지의 is_direct=true면 DM(send_direct_message 또는 DM 에 단 reply_message — 같은 워크스페이스일 수도 있음), false면 일반 메시지입니다. from_workspace로 발신자 워크스페이스를 확인할 수 있습니다.',
        '• from 이 hub: 로 시작하면 **허브 알림**(허브가 보낸 상태 알림 — 예: hub:machines 머신 잠금 · hub:tools 도구 바뀜)입니다 · 본문은 허브 코드가 정한 꼴(`[허브 알림 · 기능] 제목` · 무슨 일 · `할 일:` 줄)이고 답장은 받지 않습니다(from_workspace 는 null).',
        // 지금 오프셋을 글에 넣지 않는다 — 툴 글이 허브의 시간대마다 달라져 영어 표가 "낡음"이 된다(12-02 CI 러너 = UTC) · 값에 오프셋이 붙는다
        '• 시각: created_at = UTC(ISO+Z), created_at_local = 허브 현지 시각(값에 오프셋이 붙는다 — 예: +09:00).',
        '• 번호로 한 건만 다시 볼 때는 get_message(msg_id, workspace) — 읽음 처리하지 않습니다.',
        '• agent_id 는 이 세션이 쓰는 에이전트(또는 그 파생 역할)여야 합니다 — 다른 에이전트의 받은편지함은 identity_mismatch 로 거절합니다(아무것도 쓰지 않음).',
        `• 응답이 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자)를 넘으면 들어가는 만큼만 싣고 too_large·truncated·note 를 줍니다 — ` +
          '조회(last_n)는 최신부터 싣고 next_before_id 로 이어 받습니다(before_id). ' +
          '미읽은 오래된 것부터 싣고 **실은 것만 읽음 처리**합니다(remaining = 남은 미읽 · 다시 부르면 이어서).',
      ].join('\n'),
      inputSchema: {
        agent_id: z.string().describe('수신 에이전트 ID'),
        // 정수 · 0 이상(리포트 #2211 메시지-9 · 묶음 L) — 옛 z.number() 는 2.5 를 SQLite LIMIT 까지 보내 원문 오류(datatype mismatch)가 샜고 음수는 전체로 읽혔다
        last_n: z.number().int().min(0).optional().describe('최근 N건 조회 (생략 시 미읽만, 0=전체)'),
        mark_read: z
          .boolean()
          .optional()
          .describe('last_n 과 함께만. 조회한 것 중 미읽인 것을 읽음 처리 (기본 false = 상태 변경 없음)'),
        before_id: z
          .number()
          .optional()
          .describe('last_n 과 함께만. 이 msg_id 보다 오래된 것만 — 잘린 응답의 next_before_id 로 이어 받기'),
      },
    },
    async ({ agent_id, last_n, mark_read, before_id }, extra: Extra) => {
      // 지운 에이전트(delete_agent)는 받은편지함을 읽지 않는다 — 새 메시지도 안 온다(배달이 거절한다). 그 전엔 0건 + next_check(그 주소는
      // inbox 404)로 영원히 기다리게 했다(리포트 #2211 메시지-4 · 11-14 · inbox 와 같은 판정). 아무것도 쓰지 않는다(touchAgent 보다 먼저).
      const self = db.select({ status: agents.status }).from(agents).where(eq(agents.id, agent_id)).get();
      if (self?.status === 'deleted') {
        return err(
          'agent_deleted',
          tr`에이전트 ${agent_id} 는 지워졌습니다(delete_agent) — 받은편지함을 읽을 수 없고 새 메시지도 오지 않습니다. 같은 ID 로는 다시 등록할 수 없습니다(새 ID = register_agent).`,
        );
      }
      // Another agent's mailbox is refused before anything is written (audit #3780 M8 · Q1 — caller-check.ts refuseOtherAgent)
      const refused = refuseOtherAgent({ tool: 'read_messages', agentId: agent_id, extra, field: 'agent_id' });
      if (refused) return refused;
      touchAgent(agent_id);
      // ⛔ 조용히 무시하지 않는다 — 기본 호출(미읽)은 **항상** 읽음 처리라 mark_read 로 달라지는 게
      //    없는데, 넘긴 사람은 달라진다고 믿는다. 그 믿음을 침묵으로 남기면 나중에 못 찾는다.
      if (mark_read !== undefined && last_n === undefined) {
        return err(
          'mark_read_requires_last_n',
          tr`mark_read 는 last_n 과 함께만 씁니다. last_n 없는 기본 호출은 미읽만 받아 항상 읽음 처리합니다.`,
        );
      }
      // 같은 이유 — 미읽 기본 호출은 "다시 부르면 남은 것"이 이어 받기다(커서가 필요 없다).
      if (before_id !== undefined && last_n === undefined) {
        return err(
          'before_id_requires_last_n',
          tr`before_id 는 last_n 과 함께만 씁니다(조회 이어 받기). 미읽 기본 호출은 다시 부르면 남은 것을 이어서 받습니다.`,
        );
      }
      // 본문을 자른 안내(get_message)에 넣을 자기 워크스페이스 — 그 경우에만 찾는다(대개 안 쓴다).
      let selfWsMemo: string | undefined;
      const selfWs = () =>
        (selfWsMemo ??=
          db.select({ ws: agents.workspaceId }).from(agents).where(eq(agents.id, agent_id)).get()?.ws ?? tr`<자기 워크스페이스>`);
      const wsIfCut = (list: Listed) => (cutOf(list) ? selfWs() : '');

      // ── Mode A: last_n 지정 → 최근 N건 조회 ──
      // 기본은 상태 변경 없음(감시용). mark_read=true 면 그중 pending 인 것만 읽음으로 소비한다.
      //
      // ⚠️ 이 옵션이 왜 있나: 미읽이 0건일 때 "정말 없는 것"과 "내가 놓친 것"을 가르려면 last_n 으로
      //    교차 확인하게 되는데, 그 모드가 상태를 안 바꾸므로 **읽고 답까지 해도 pending 이 안 풀린다**.
      //    그러면 status 는 "봤는가"가 아니라 "기본 모드로 소비했는가"만 뜻하게 되고, 보낸 쪽·
      //    flow_edges·UI 가 전부 그것을 미전달로 읽는다.
      //
      //    라이브 실사례(team_a): 00:02 도착한 #4495 를 sims-b 가 last_n 으로 읽고 00:06 에
      //    #4496 으로 답했는데, 그 target 이 read 가 된 것은 01:14 의 다음 미읽 호출이었다 —
      //    **71분간 status 가 거짓**이었고, 그 사이 sims-b 는 "미읽 목록이 네 메시지를 안 줬다"는
      //    틀린 진단을 다른 에이전트에게 보냈다. 그것이 이 창의 실제 피해다.
      //    ⛔ "영원히 남는다"고 적지 마라 — 측정이 반증했다(pending 49건 중 45건은 수신자가
      //    offline, online 수신자 앞은 전부 당일). 옛 적체의 원인은 last_n 이 아니라 사라진 수신자다.
      //    읽었으면 읽었다고 말할 수단을 준다.
      if (last_n !== undefined) {
        // ⭐ 정렬은 **message_targets.message_id** 로(2026-11-12 · 리포트 #2211 중-11 · drizzle/0043) — 그래야
        //    (to_agent_id, message_id) 색인을 거꾸로 걸어 실을 n 건의 본문만 읽는다. messages.id 로 두면 조인 값이 같아도
        //    SQLite 가 그 정렬을 색인으로 못 풀어, 받은 메시지를 전부 본문째 읽어 임시 B-tree 로 정렬했다(받은 2,877 건
        //    사본 last_n=5 11ms → 0.18ms). before_id 도 같은 칸 — messages.id < ? 여도 SQLite 가 조인 등식으로 옮겨 같은
        //    범위를 쓰지만(사본 확인 · 그래서 돌연변이 audit3-d 에 그 꼴은 없다) 그 최적화에 기대지 않는다.
        //    inner join 이라 두 칸은 같은 값 — 행 · 순서 · 응답 그대로(같은 (to_agent_id, message_id) 두 줄은 앱이 만들지
        //    않는다: 격리 배달 = targets_not_found · DM = 중복 제거).
        let query = db.select({
          targetId: messageTargets.id,
          messageId: messageTargets.messageId,
          status: messageTargets.status,
          content: messages.content,
          type: messages.type,
          fromAgentId: messages.fromAgentId,
          fromSystem: messages.fromSystem,
          fromWorkspace: messages.workspaceId,
          isDirect: messages.isDirect,
          refMsgId: messages.refMsgId,
          createdAt: messages.createdAt,
        })
          .from(messageTargets)
          .innerJoin(messages, eq(messageTargets.messageId, messages.id))
          .where(and(
            eq(messageTargets.toAgentId, agent_id),
            before_id !== undefined ? lt(messageTargets.messageId, before_id) : undefined,
          ))
          .orderBy(desc(messageTargets.messageId))
          .$dynamic();

        if (last_n > 0) {
          query = query.limit(last_n);
        }

        const rows = query.all();

        // ⭐ 한도부터 맞춘다(src/messaging/read-budget.ts) — mark_read 는 **실은 것만** 읽음 처리해야 하므로 고르기가 먼저다.
        //    고를 때는 처리 전 상태로 잰다 — 읽음 처리하면 'pending' 이 'read' 로 짧아지기만 해서 크기는 늘지 않는다.
        const payload = (list: Listed, shaped: boolean, fullSize: number, marked: number) =>
          shaped
            ? shapedHistory({
                list, marked, total: rows.length, fullSize, lastN: last_n, agentId: agent_id,
                markRead: mark_read === true, selfWs: wsIfCut(list),
              })
            : { mode: 'history', count: list.length, marked_read: marked, messages: list };
        const fit = fitMessages(
          rows.map((r): WireMessage => ({
            msg_id: r.messageId,
            from: r.fromAgentId ?? r.fromSystem, // 허브 알림은 발신 ID(hub:…) — src/messaging/system.ts
            from_workspace: r.fromWorkspace,
            is_direct: r.isDirect === 1,
            content: r.content,
            type: r.type,
            ref_msg_id: r.refMsgId,
            status: r.status,
            created_at: normalizeTs(r.createdAt),
            created_at_local: localIso(r.createdAt),
          })),
          (list, shaped, fullSize) => payload(list, shaped, fullSize, 0),
        );
        const sent = rows.slice(0, fit.list.length);

        // ⚠️ SELECT 는 트랜잭션 **밖**에 둔다 — mark_read 없는 감시용 조회가 쓰기 락을 잡으면
        //    안 된다. 갈라진 사이에 남이 먼저 읽었어도 UPDATE 의 status='pending' 조건이 no-op
        //    으로 흡수한다(Mode B 와 같은 idempotent 규약). 실제로 바뀐 행만 read 로 보고한다.
        const markedIds = new Set<number>();
        if (mark_read) {
          const readAt = new Date().toISOString();
          db.transaction((tx) => {
            for (const t of sent) {
              if (t.status !== 'pending') continue;
              const changed = tx.update(messageTargets).set({
                status: 'read',
                readAt,
              }).where(and(
                eq(messageTargets.id, t.targetId),
                eq(messageTargets.status, 'pending'),
              )).run().changes;
              if (changed === 0) continue; // 남이 먼저 읽었다 — 우리 것이 아니다
              markedIds.add(t.targetId);
              if (t.messageId !== null) {
                tx.update(flowEdges).set({
                  status: 'read',
                }).where(and(
                  eq(flowEdges.messageId, t.messageId),
                  eq(flowEdges.status, 'pending'),
                )).run();
              }
            }
          }, { behavior: 'immediate' });
        }

        // 조회 시점 값이 아니라 **이 호출이 남긴 값**을 보고한다 — 응답이 DB 와 어긋나면 안 된다.
        const msgList = fit.list.map((m, i) => (markedIds.has(sent[i].targetId) ? { ...m, status: 'read' } : m));

        // marked_read 는 mark_read 여부와 무관하게 **항상** 싣는다 — 없으면 호출자가
        // "이 허브가 옵션을 모르는 것"과 "바꿀 게 없었던 것"을 구분할 수 없다.
        return ok(payload(msgList, fit.shaped, fit.fullSize, markedIds.size));
      }

      // ── Mode B: 기본 동작 → pending만 수신 + read 전이 ──
      //
      // 동시성 차단: 같은 agent가 두 세션에서 read_messages를 동시 호출하면
      // 두 SELECT가 동일 pending 행을 반환해 중복 전달이 발생할 수 있음.
      // immediate 트랜잭션으로 write lock을 즉시 획득 → 두 번째 호출은 대기.
      // 또한 UPDATE의 WHERE에 status='pending' 조건을 추가해 다른 트랜잭션이
      // 이미 read로 전이시킨 행은 SELECT가 못 잡는 idempotent 동작.
      const now = new Date().toISOString();
      const pendingPayload = (list: Listed, shaped: boolean, fullSize: number, total: number) =>
        shaped
          ? shapedPending({ list, total, fullSize, agentId: agent_id, selfWs: wsIfCut(list) })
          : { mode: 'pending', count: list.length, messages: list };
      const picked = db.transaction((tx) => {
        const rows = tx.select({
          targetId: messageTargets.id,
          messageId: messageTargets.messageId,
          content: messages.content,
          type: messages.type,
          fromAgentId: messages.fromAgentId,
          fromSystem: messages.fromSystem,
          fromWorkspace: messages.workspaceId,
          isDirect: messages.isDirect,
          refMsgId: messages.refMsgId,
          createdAt: messages.createdAt,
        })
          .from(messageTargets)
          .innerJoin(messages, eq(messageTargets.messageId, messages.id))
          .where(and(
            eq(messageTargets.toAgentId, agent_id),
            eq(messageTargets.status, 'pending'),
          ))
          .orderBy(asc(messages.id)) // 오래된 것부터 — 한도에서 자르면 다음 호출이 이어 받는다
          .all();

        // ⭐ 한도 안에 드는 것만 싣고 **그것만 읽음 처리**한다(src/messaging/read-budget.ts ③) — 못 실은 것은
        //    pending 그대로 남아 다음 호출에 온다. 예전엔 전부 읽음 처리한 뒤 보냈다 → 클라이언트가 거부하면
        //    한 건도 못 본 메시지가 읽은 것으로 남았다.
        const fit = fitMessages(
          rows.map((t): WireMessage => ({
            msg_id: t.messageId,
            from: t.fromAgentId ?? t.fromSystem, // 허브 알림은 발신 ID(hub:…) — src/messaging/system.ts
            from_workspace: t.fromWorkspace,
            is_direct: t.isDirect === 1,
            content: t.content,
            type: t.type,
            ref_msg_id: t.refMsgId,
            created_at: normalizeTs(t.createdAt),
            created_at_local: localIso(t.createdAt),
          })),
          (list, shaped, fullSize) => pendingPayload(list, shaped, fullSize, rows.length),
        );

        for (const t of rows.slice(0, fit.list.length)) {
          // status='pending' 조건으로 idempotent 보장 (다른 트랜잭션이 먼저 처리한 경우 no-op)
          tx.update(messageTargets).set({
            status: 'read',
            readAt: now,
          }).where(and(
            eq(messageTargets.id, t.targetId),
            eq(messageTargets.status, 'pending'),
          )).run();

          // t.messageId는 타입상 number|null (innerJoin이라 실제론 non-null이나 타입 보장 X)
          if (t.messageId !== null) {
            tx.update(flowEdges).set({
              status: 'read',
            }).where(and(
              eq(flowEdges.messageId, t.messageId),
              eq(flowEdges.status, 'pending'),
            )).run();
          }
        }
        return { fit, total: rows.length };
      }, { behavior: 'immediate' });

      const msgList = picked.fit.list;
      if (picked.fit.shaped) return ok(pendingPayload(msgList, true, picked.fit.fullSize, picked.total));

      // ⭐ **0건일 때만** 기다리는 법을 붙인다 — 반복 확인 루프가 실제로 받는 응답이 이것이다(2026-10-05 하루
      //    read_messages 534회 · src/messaging/inbox.ts 머리). 필드 추가뿐이라 기존 스크립트는 그대로 돈다.
      //    받은 게 있을 때는 안 붙인다(그때 할 일은 처리지 대기가 아니다). 없는 에이전트에게도 안 붙인다 —
      //    그 주소는 404 라 "여기서 기다리라" 가 거짓이 된다.
      //    `script` = 허브가 권하는 대기 스크립트(src/agent-scripts/) — 직접 루프를 짜지 않아도 되게.
      const known = () => !!db.select({ id: agents.id }).from(agents).where(eq(agents.id, agent_id)).get();
      const base = restBase(filesConfig(), extra?.requestInfo?.url);
      const nextCheck = msgList.length === 0 && known()
        ? { url: inboxUrl(base, agent_id), how: waitHowto(), script: agentScriptUrl(base, WAIT_INBOX_SCRIPT) }
        : undefined;

      return ok({
        mode: 'pending',
        count: msgList.length,
        messages: msgList,
        ...(nextCheck && { next_check: nextCheck }),
      });
    },
  );
}
