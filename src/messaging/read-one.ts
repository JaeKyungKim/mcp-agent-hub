// 메시지 한 건(번호로) — MCP `get_message` 와 REST `GET /messages/:id` · `GET /threads/:id` 가 **같은 함수**를 부른다
// (루트 규칙 "같은 일을 하는 MCP 툴과 같은 서비스 함수" · 기획 #2196 §03 · 2026-11-07 get_message 에서 뺐다).
//
// 계약: **읽기 전용** — 읽음 처리도 touchAgent 도 하지 않는다(상태를 바꾸는 받기는 read_messages 몫).
// 격리: 그 워크스페이스의 메시지이거나 그 워크스페이스 에이전트가 받은 DM · 허브 알림이면 연다(get_entry 와 같은 결).
//       ⚠️ MCP 쪽 신원은 자기신고라 이 격리는 실수 방지다 · REST 쪽은 대시보드 로그인(세션)이 문이다(src/auth/access.ts · 열람 기록).
// 받는 쪽은 message_targets(message_id) 색인으로 찾는다(drizzle/0041 — 그 전엔 message_targets 를 다 훑었다).
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { agents, entries, messages, messageTargets, reports } from '../db/schema';
import { tr } from '../i18n';

export type MessageRow = typeof messages.$inferSelect;
export interface MessageTargetView {
  agentId: string | null;
  status: string | null;
  workspace: string | null;
}
export type MessageLookup =
  | { ok: true; msg: MessageRow; targets: MessageTargetView[] }
  | { ok: false; code: 'message_not_found' | 'message_workspace_mismatch'; message: string };

/** REST 응답 꼴(camelCase · 본문 전체) — GET /messages/:id · GET /threads/:id 가 같이 쓴다. 허브 알림은 발신 ID 를 from 에. */
export function messageView(msg: MessageRow, targets: readonly MessageTargetView[]) {
  return {
    id: msg.id,
    from: msg.fromAgentId ?? msg.fromSystem,
    fromWorkspace: msg.workspaceId,
    isDirect: msg.isDirect === 1,
    system: msg.fromAgentId === null && msg.fromSystem !== null,
    type: msg.type ?? 'notify',
    refMsgId: msg.refMsgId,
    createdAt: msg.createdAt,
    targets: targets.map((t) => ({ agentId: t.agentId, workspace: t.workspace, status: t.status })),
    content: msg.content,
    contentSize: msg.content.length,
  };
}

export function readMessage(msgId: number, workspace: string): MessageLookup {
  const msg = db.select().from(messages).where(eq(messages.id, msgId)).get();
  if (!msg) return { ok: false, code: 'message_not_found', message: tr`메시지 #${msgId} 가 없습니다.` };

  const targets = db
    .select({
      agentId: messageTargets.toAgentId,
      status: messageTargets.status,
      workspace: agents.workspaceId,
    })
    .from(messageTargets)
    .leftJoin(agents, eq(agents.id, messageTargets.toAgentId))
    .where(eq(messageTargets.messageId, msgId))
    .all();

  const visible = msg.workspaceId === workspace || (msg.isDirect === 1 && targets.some((t) => t.workspace === workspace));
  if (!visible) {
    return {
      ok: false,
      code: 'message_workspace_mismatch',
      message:
        msg.workspaceId === null
          ? tr`메시지 #${msgId} 는 허브 알림이고 워크스페이스 ${workspace} 의 에이전트가 받은 것이 아닙니다.`
          : // Does not name the owner workspace (read-one.ts alsoNumbered: "있는지조차 흘리지 않는다" · audit #3780 C1-6)
            tr`메시지 #${msgId} 는 워크스페이스 ${workspace} 의 것이 아닙니다(다른 워크스페이스의 메시지는 열 수 없습니다).`,
    };
  }
  return { ok: true, msg, targets };
}

/**
 * 그 번호가 **이 워크스페이스**의 리포트 · 엔트리이기도 한가(11-13 리포트 #2211 중-10) — 번호는 메시지 · 리포트 · 엔트리가 따로 매겨
 * "#2211" 이 셋 다일 수 있다(11-07 실측: 리포트 27% · 엔트리 26% 가 같은 워크스페이스에 같은 번호의 메시지 · 7일 get_message mismatch 27).
 * get_message 가 엉뚱한 옛 메시지를 **조용히** 주지 않게 힌트로만 쓴다. ⛔ 다른 워크스페이스 것은 보지 않는다(있는지조차 흘리지 않는다).
 * 기본 키 조회 둘 — 본문 칸(data · summary)은 읽지 않는다.
 */
export function alsoNumbered(id: number, workspace: string): Array<'report' | 'entry'> {
  const out: Array<'report' | 'entry'> = [];
  const report = db
    .select({ id: reports.id })
    .from(reports)
    .where(and(eq(reports.id, id), eq(reports.workspaceId, workspace)))
    .get();
  if (report) out.push('report');
  const entry = db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, id), eq(entries.workspaceId, workspace)))
    .get();
  if (entry) out.push('entry');
  return out;
}
