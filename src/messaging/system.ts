// 허브가 보내는 알림 — **에이전트가 아닌 발신자**(2026-10-13 · docs/DESIGN-machine-lock-2.md §4 · 소유자 결정 E1·E2).
//
// 왜 따로: 머신 잠금이 "넘겨줌·만료·강제 해제·잠금 잃음"을 쥔 쪽·다음 차례에게 알려야 하는데, 보낸 사람이 없다.
// 에이전트 행을 만들면 목록·온라인·Flow·대시보드 에이전트 수에 유령이 생긴다(entries 설계가 금지한 것) → 발신자는
// **서버 스케줄러 발신 ID**(`hub:<기능>`)이고 에이전트 표에 행이 없다(E1).
//
// 저장(drizzle/0029): messages.from_system = 발신 ID · from_agent_id = NULL(FK 유지) · workspace_id = NULL(보낸 워크스페이스가
// 없다 — 받는 쪽으로 채우면 read_messages 의 from_workspace 가 "그 워크스페이스 누가 보냈다"로 읽히고 /workspaces/summary 의
// "마지막 활동"이 허브 알림으로 움직인다) · is_direct = 1(그래프 비표시) · type = notify · message_targets pending.
// → 받는 쪽 inbox 개수에 그대로 잡힌다 — 이미 도는 확인 루프·wait-inbox.sh 가 고칠 것 없이 깨어난다.
//
// ⛔ 계약:
//  • `todo`(할 일)는 **필수** — 비면 던진다. 답장을 받지 않는 창구라(E2) 받은 쪽이 할 일을 알 곳은 본문의 "할 일" 줄뿐이다.
//  • 상태 전이와 **같은 트랜잭션**에서 쓴다(부르는 쪽이 tx 를 넘긴다) — "잡혔는데 알림 없음"·"알림은 왔는데 롤백"이 없다.
//  • 받는 쪽이 없거나 지워졌으면 보내지 않는다(null) — 지워진 에이전트 앞에 영원히 pending 이 쌓이지 않게.
//  • 답장 거절 문구에 툴 목록을 싣지 않는다(E2 ③안) — 기능이 늘어도 고칠 곳이 없다.
import { and, eq, ne } from 'drizzle-orm';
import { db } from '../db';
import { agents, messages, messageTargets } from '../db/schema';
import { inHubLang, tr } from '../i18n';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 허브 발신 ID 의 접두 — 하이픈이 없어 에이전트 ID(`워크스페이스-프로젝트-노트북`)와 겹칠 수 없다. */
export const SYSTEM_PREFIX = 'hub:';
export const MACHINES_SENDER = 'hub:machines';

/** 배포 때 새 · 바뀐 도구 알림(src/tools/tool-changes.ts · 2026-10-19) */
export const TOOLS_SENDER = 'hub:tools';
/** Kanban: a person rejected a card — sent to the agent holding it (src/kanban/store.ts) */
export const KANBAN_SENDER = 'hub:kanban';
/** 발신 ID → 본문 머리의 이름. 새 기능은 여기 한 줄(그리고 `hub:<기능>` 로 보낸다). */
// 이름은 부를 때마다(글의 언어 = tr · src/i18n) — 표에 없는 발신은 deliverSystem 이 던진다.
const SENDER_LABEL: Readonly<Record<string, () => string>> = {
  [MACHINES_SENDER]: () => tr`머신 잠금`,
  [TOOLS_SENDER]: () => tr`도구 바뀜`,
  [KANBAN_SENDER]: () => tr`칸반`,
};

export const isSystemId = (id: string | null | undefined): id is string =>
  typeof id === 'string' && id.startsWith(SYSTEM_PREFIX);

export interface SystemNotice {
  sender: string;
  to: string;
  title: string;
  body: string;
  /** 할 일 — 필수(비면 던진다). */
  todo: string;
}

/** 본문 꼴 — `[허브 알림 · 머신 잠금] 제목 \n 본문 \n 할 일: …`. */
export function systemContent(n: Omit<SystemNotice, 'to'>): string {
  // 틀은 허브 언어로 — 에이전트에게 저장되는 글이라 이 알림을 REST 요청 안에서 만들어도 그 사람의 언어가 아니다
  return inHubLang(() => {
    const label = Object.hasOwn(SENDER_LABEL, n.sender) ? SENDER_LABEL[n.sender]() : n.sender.slice(SYSTEM_PREFIX.length);
    return tr`[허브 알림 · ${label}] ${n.title}\n${n.body}\n할 일: ${n.todo}`;
  });
}

/**
 * 허브 알림 한 건을 **이 트랜잭션 안에** 쓴다. 보낸 메시지 번호를 돌려준다 — 받는 쪽이 없거나 지워졌으면 null.
 * ⛔ todo 가 비거나 발신 ID 가 `hub:` 가 아니면 던진다(조용히 못 보낸 채 넘어가지 않게 — 시험이 고정).
 */
export function deliverSystem(tx: Tx, n: SystemNotice, at: string): number | null {
  if (!isSystemId(n.sender) || !SENDER_LABEL[n.sender])
    throw new Error(`deliverSystem: 모르는 허브 발신 ID ${JSON.stringify(n.sender)}`);
  if (typeof n.todo !== 'string' || !n.todo.trim())
    throw new Error(
      'deliverSystem: 할 일(todo)이 비었습니다 — 허브 알림은 답장을 받지 않아 할 일 줄이 필수입니다',
    );
  const to = tx
    .select({ id: agents.id })
    .from(agents)
    .where(and(eq(agents.id, n.to), ne(agents.status, 'deleted')))
    .get();
  if (!to) return null;
  const msg = tx
    .insert(messages)
    .values({
      fromAgentId: null,
      fromSystem: n.sender,
      workspaceId: null,
      content: systemContent(n),
      type: 'notify',
      isDirect: 1,
      createdAt: at,
    })
    .returning({ id: messages.id })
    .get();
  tx.insert(messageTargets).values({ messageId: msg.id, toAgentId: n.to, status: 'pending' }).run();
  return msg.id;
}

/**
 * 허브 알림에 답하려 하거나(`ref_msg_id` 가 허브 알림) 허브 발신 ID 로 보내려 할 때의 거절(E2 ③안).
 * 할 일은 알림 본문의 "할 일" 줄에 있다고만 가리킨다 — 툴 목록은 싣지 않는다.
 * `workspace` = 받은 에이전트의 워크스페이스 — 허브 알림은 workspace_id 가 없어 받는 쪽 자기 워크스페이스로 연다(get_message 는 workspace 가
 * 필수라 옛 안내 `get_message(msg_id=N)` 는 그대로 부르면 거절됐다 · 11-13 리포트 #2211 중-10). 모르면 자리표.
 */
export function systemNoReply(
  sender: string,
  msgId?: number,
  workspace?: string,
): { code: 'system_message_no_reply'; message: string } {
  const ws = workspace !== undefined ? JSON.stringify(workspace) : tr`"<내 워크스페이스>"`;
  return {
    code: 'system_message_no_reply',
    message:
      tr`${sender} 는 허브가 보내는 수신 전용 창구라 답장을 받지 않습니다. ` +
      (msgId !== undefined
        ? tr`이 알림에 따른 할 일은 알림 본문의 '할 일' 줄에 있습니다: get_message(msg_id=${msgId}, workspace=${ws}).`
        : tr`받은 알림에 따른 할 일은 그 알림 본문의 '할 일' 줄에 있습니다.`),
  };
}

/** 받는 쪽 목록에 허브 발신 ID 가 있으면 그 거절 — 없으면 null. */
export function systemTargetRefusal(
  targets: readonly string[],
): { code: 'system_message_no_reply'; message: string } | null {
  const sys = targets.find((t) => isSystemId(t));
  return sys ? systemNoReply(sys) : null;
}
