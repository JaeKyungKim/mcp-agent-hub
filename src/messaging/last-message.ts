// 에이전트별 "마지막 메시지" — `GET /agents` 의 lastMessage* 칸(보낸 것·받은 것 중 id 가 가장 큰 것) (2026-10-07).
// 워크스페이스별은 아래 lastMessageAtByWorkspace(`GET /workspaces/summary` · B9 · 2026-10-21) — 같은 병 · 같은 처방.
//
// ── 왜 따로 두나 (2026-10-07 실측 · 라이브 hub.db 읽기 전용) ──────────────────────────────────
// 옛 코드는 요청마다 messages 전량과 message_targets⋈messages 전량을 JS 로 훑었다. 느린 것은 행 수 때문이
// 아니다 — `type`·`created_at` 칸이 `content` **뒤에** 저장돼 있어서(schema 의 칸 순서), 그 둘을 읽으려면
// 메시지마다 본문의 넘침 페이지를 끝까지 따라가야 한다. 5,754건 · 본문 20.5MB 에서 앞 칸(id·from_agent_id)만
// 읽는 스캔은 3.1ms, created_at 을 읽는 스캔은 36.5ms 였고, 그 스캔 두 번이 `/agents` 비용의 약 97% 였다
// (요청 하나 112~159ms). 대시보드는 쓰기마다 `/agents` 를 다시 받으므로 툴 호출이 있는 창마다 허브 이벤트
// 루프가 0.1~0.35초씩 멈췄다([Proc] 89창 중 55창 — REST 와 MCP 가 한 프로세스라 둘 다 멈춘다). 그리고 메시지가
// 쌓일수록 같이 느려졌다.
//
// ── 어떻게 ────────────────────────────────────────────────────────────────────────────────
// 응답에 실릴 에이전트마다 **색인 끝에서 MAX 만** 찾는다 — 보낸 쪽은 idx_messages_from_agent_id 만으로 끝나고
// (covering), 받은 쪽은 idx_message_targets_to_agent_message(drizzle/0043 · 그 전엔 _to_agent_status 로 그 에이전트의 행을
// 다 봤다 — 150명 사본 7.4 → 2.4ms · 같은 답) 끝 한 번. 본문 뒤 칸은 **고른 행만**
// 읽는다. 라이브 사본에서 SQL 만 119명 3.4ms(옛 방식 85ms · 119명 전원 같은 답) · 엔드포인트째(inject · 같은 사본)
// `/agents` 96.5→13.0ms · 워크스페이스별 91~94→2.8~6.4ms · 응답 본문 5종이 **바이트까지** 같았다.
// ⚠️ 칸을 식으로 감싸면(`col || ''` 등) 색인을 못 쓰는데, SQLite 는 그 MAX 를 SCAN 이 아니라 `SEARCH messages`
//    (USING 없음 — rowid 를 위에서부터 걸어 내려가는 최적화)로 찍는다. 메시지 없는 에이전트마다 표를 끝까지 훑는다.
//    test/agents-last-message.test.ts ③ 이 "모든 단계가 색인·rowid 로 찾는가" 로 지킨다(돌연변이로 확인).
//
// ── 같은 답 (옛 의미 그대로 — test/agents-last-message.test.ts 가 옛 알고리즘과 대조한다) ──────────
//  · 후보 = 보낸 메시지(out) + 받은 메시지(in — message_targets 가 **실재하는** messages 를 가리킬 때만 · inner join)
//  · created_at 이 비어 있는(NULL·'') 메시지는 후보가 아니다
//  · id 가 가장 큰 것 · 동률(자기에게 보낸 메시지)은 out — 옛 루프가 out 을 먼저 넣고 '>' 일 때만 바꿨다
//  ⚠️ MAX 는 이 조건을 모른다(created_at 은 색인에 없고, 끊긴 참조도 센다 — `created_at`·`message_id` 는 nullable).
//    그래서 **고른 행을 확인**하고, 그 행이 없거나 created_at 이 비었으면 그 에이전트만 옛 방식(그 에이전트로 좁힌
//    스캔)으로 다시 구한다. 라이브에는 그런 행이 0건이라 이 길을 안 타지만, 이 길이 없으면 그런 행이 생기는 날
//    조용히 다른 답이 나온다.
import { eq, inArray, max, sql } from 'drizzle-orm';
import { db } from '../db';
import { messages, messageTargets } from '../db/schema';

export interface LastMsg {
  id: number;
  createdAt: string;
  type: string | null;
  direction: 'in' | 'out';
}

const lastCols = { id: messages.id, createdAt: messages.createdAt, type: messages.type };

/** `agentIds` 중 마지막 메시지가 있는 에이전트만 담는다(없으면 키 자체가 없다 — 옛 Map 과 같다). */
export function lastMessageByAgent(agentIds: readonly string[]): Map<string, LastMsg> {
  const result = new Map<string, LastMsg>();
  if (agentIds.length === 0) return result;

  const maxSent = db
    .select({ id: max(messages.id) })
    .from(messages)
    .where(eq(messages.fromAgentId, sql.placeholder('agentId')))
    .prepare();
  const maxReceived = db
    .select({ id: max(messageTargets.messageId) })
    .from(messageTargets)
    .where(eq(messageTargets.toAgentId, sql.placeholder('agentId')))
    .prepare();

  const picks = new Map<string, { id: number; direction: 'in' | 'out' }>();
  for (const agentId of agentIds) {
    const sent = maxSent.get({ agentId })?.id ?? null;
    const received = maxReceived.get({ agentId })?.id ?? null;
    if (received !== null && (sent === null || received > sent)) {
      picks.set(agentId, { id: received, direction: 'in' });
    } else if (sent !== null) {
      picks.set(agentId, { id: sent, direction: 'out' });
    }
  }

  const ids = [...new Set([...picks.values()].map((p) => p.id))];
  const rows =
    ids.length > 0 ? db.select(lastCols).from(messages).where(inArray(messages.id, ids)).all() : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const [agentId, pick] of picks) {
    const row = byId.get(pick.id);
    const last = row?.createdAt
      ? { id: row.id, createdAt: row.createdAt, type: row.type, direction: pick.direction }
      : scanLastMessage(agentId);
    if (last) result.set(agentId, last);
  }
  return result;
}

// 워크스페이스별 "마지막 메시지 시각" — `GET /workspaces/summary` 의 lastMessageAt (B9 · 2026-10-21).
// 옛 질의 `MAX(created_at) GROUP BY workspace_id` 는 messages 를 전부 훑고(created_at 이 content 뒤 칸이라 넘침 페이지까지)
// 임시 B-tree 로 묶었다 — 라이브 사본 7,785건 64~69ms. 워크스페이스마다 idx_messages_workspace_id(drizzle/0034) 끝에서
// MAX(id) 만 찾고(덮는 색인) 고른 행의 created_at 만 읽는다 — 같은 사본 1.0ms · 9 워크스페이스 같은 답.
// 뜻 = **그 워크스페이스에 마지막으로 들어온 메시지(id 가 가장 큰 것)의 시각** — `/agents` 의 lastMessageAt 과 같은 결.
// 옛 MAX(created_at) 와는 created_at 이 id 순서를 거스를 때만 갈린다(라이브 0건 — 사본에서 워크스페이스 안 이웃을 다 봤다).
// 고른 행의 created_at 이 비면(NULL·'') 그 워크스페이스만 옛 방식(그 워크스페이스로 좁힌 MAX(created_at))으로 되묻는다.
// ⚠️ 색인 없이 앞 칸만 읽는 `MAX(id) GROUP BY workspace_id` 도 같은 사본 45ms 였다(본문이 큰 행은 잎 페이지 자체가 무겁다
//    — 위 "앞 칸 3.1ms"(10-07 · 5,754건)는 재현 안 됐다) → 색인이 필요하다.
/** `workspaceIds` 중 메시지가 있는 워크스페이스만 담는다(없으면 키가 없다). */
export function lastMessageAtByWorkspace(workspaceIds: readonly string[]): Map<string, string> {
  const result = new Map<string, string>();
  if (workspaceIds.length === 0) return result;
  const maxId = db
    .select({ id: max(messages.id) })
    .from(messages)
    .where(eq(messages.workspaceId, sql.placeholder('ws')))
    .prepare();
  const picks = new Map<string, number>();
  for (const ws of workspaceIds) {
    const id = maxId.get({ ws })?.id ?? null;
    if (id !== null) picks.set(ws, id);
  }
  const ids = [...picks.values()];
  const rows =
    ids.length > 0
      ? db
          .select({ id: messages.id, createdAt: messages.createdAt })
          .from(messages)
          .where(inArray(messages.id, ids))
          .all()
      : [];
  const atById = new Map(rows.map((r) => [r.id, r.createdAt]));
  for (const [ws, id] of picks) {
    const at =
      atById.get(id) ||
      db
        .select({ last: max(messages.createdAt) })
        .from(messages)
        .where(eq(messages.workspaceId, ws))
        .get()?.last;
    if (at) result.set(ws, at);
  }
  return result;
}

/** 옛 방식 그대로, 그 에이전트로만 좁혀서 — 고른 행이 후보가 아닐 때만 탄다. */
function scanLastMessage(agentId: string): LastMsg | undefined {
  let last: LastMsg | undefined;
  const sent = db.select(lastCols).from(messages).where(eq(messages.fromAgentId, agentId)).all();
  for (const m of sent) {
    if (!m.createdAt) continue;
    if (!last || m.id > last.id) {
      last = { id: m.id, createdAt: m.createdAt, type: m.type, direction: 'out' };
    }
  }
  const received = db
    .select(lastCols)
    .from(messageTargets)
    .innerJoin(messages, eq(messageTargets.messageId, messages.id))
    .where(eq(messageTargets.toAgentId, agentId))
    .all();
  for (const r of received) {
    if (!r.createdAt) continue;
    if (!last || r.id > last.id) {
      last = { id: r.id, createdAt: r.createdAt, type: r.type, direction: 'in' };
    }
  }
  return last;
}
