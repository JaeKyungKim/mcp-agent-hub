// 한 워크스페이스에 닿는 메시지의 **머리**(번호 · 보낸 쪽 · 받는 쪽 · 종류 · 답 대상 · 시각) — 본문은 읽지 않는다.
// Flow 탭의 기다림 · 줄기 · 히스토리(now.ts · threads.ts · history.ts)가 같이 쓴다(기획 #2196 §05 · src/flow/CLAUDE.md).
//
// ⛔ messages 의 content 뒤 칸(type · ref_msg_id · created_at · from_system)을 표에서 줄마다 읽지 않는다(루트 규칙 — 넘침 페이지를 끝까지
//    따라간다). 그 칸들은 덮는 색인 idx_messages_ws_meta(drizzle/0041)에서만 읽는다:
//    ① 그 워크스페이스의 메시지 = 덮는 색인의 (workspace_id = ?, id 범위)
//    ② 받는 쪽 = idx_message_targets_message_id 의 id 범위(허브 전체 — 메시지 행은 작다)
//    ③ 그 워크스페이스 **밖**인데 받는 쪽이 이 워크스페이스 에이전트인 것(다른 워크스페이스에서 온 DM · 허브 알림) = rowid 로 워크스페이스만
//       (본문 **앞** 칸이라 넘침 페이지를 안 따라간다) → 워크스페이스를 알았으니 다시 덮는 색인으로 머리.
// 기간은 시각이 아니라 **id 범위**로 받는다 — 시각 → id 는 src/messaging/session-counts.ts 의 이분 탐색(id 는 시각 순)이 정한다.
import { sqlite } from '../db';

/**
 * 쓰는 SQL — 시험이 실행 계획(덮는 색인 · 범위 탐색 · messages 를 훑지 않음)을 이 글로 본다.
 * ⚠️ 한 건도 **범위 꼴**(id >= ? AND id < ?)로 묻는다 — `id = ?` 로 물으면 SQLite 가 rowid 로 표를 열어 본문 뒤 칸을 표에서 읽는다
 *    (11-07 실행 계획). INDEXED BY 로 박지 않는다 — 색인이 없는 배포 창(새 코드 + 옛 DB)에서 질의가 실패하는 대신 느려지게.
 */
export const SCOPE_SQL = {
  wsRange:
    'SELECT id, type, ref_msg_id AS ref, created_at AS at, from_agent_id AS fromAgent, from_system AS fromSystem FROM messages WHERE workspace_id = ? AND id >= ? AND id < ? ORDER BY id',
  noWsRange:
    'SELECT id, type, ref_msg_id AS ref, created_at AS at, from_agent_id AS fromAgent, from_system AS fromSystem FROM messages WHERE workspace_id IS NULL AND id >= ? AND id < ? ORDER BY id',
  targetsRange: 'SELECT message_id AS mid, to_agent_id AS agent, status FROM message_targets WHERE message_id >= ? AND message_id < ?',
  wsOf: 'SELECT workspace_id AS ws FROM messages WHERE id = ?',
  wsAgents: 'SELECT id, status, last_seen AS lastSeen FROM agents WHERE workspace_id = ?',
  // 그날 뒤의 답(answeredFrom · 11-14 #2211 파일-4) — 답 대상이 그 번호들(JSON 배열)인 것만 · 덮는 색인 범위 안에서 거른다
  repliesFrom: 'SELECT id, ref_msg_id AS ref FROM messages WHERE workspace_id = ? AND id >= ? AND ref_msg_id IN (SELECT value FROM json_each(?))',
  noWsRepliesFrom: 'SELECT id, ref_msg_id AS ref FROM messages WHERE workspace_id IS NULL AND id >= ? AND ref_msg_id IN (SELECT value FROM json_each(?))',
  otherWorkspaces: 'SELECT id FROM workspaces WHERE id <> ?',
} as const;

export interface Target {
  agent: string;
  status: string;
}

export interface MsgHead {
  id: number;
  /** 메시지의 워크스페이스 — 허브 알림은 null */
  ws: string | null;
  /** 보낸 에이전트 · 허브 알림은 발신 ID(hub:…) */
  from: string | null;
  /** 허브 알림(hub:…)인가 */
  system: boolean;
  type: string;
  ref: number | null;
  at: string | null;
  to: Target[];
  /** 이 워크스페이스 밖의 메시지(다른 워크스페이스에서 온 DM · 허브 알림) */
  foreign: boolean;
  /** 보낸 쪽 · 받는 쪽 워크스페이스가 다르다(DM) — 허브 알림은 false */
  cross: boolean;
}

export interface WsAgent {
  status: string | null;
  lastSeen: string | null;
}

export interface Scope {
  /** id 순 */
  messages: MsgHead[];
  /** 이 워크스페이스의 에이전트(지운 것 포함 — 받는 쪽 판정용) */
  agents: Map<string, WsAgent>;
}

interface HeadRow {
  id: number;
  type: string | null;
  ref: number | null;
  at: string | null;
  fromAgent: string | null;
  fromSystem: string | null;
}

const MAX_ID = Number.MAX_SAFE_INTEGER;

export function wsAgentsOf(ws: string): Map<string, WsAgent> {
  const rows = sqlite.prepare(SCOPE_SQL.wsAgents).all(ws) as Array<{ id: string; status: string | null; lastSeen: string | null }>;
  return new Map(rows.map((r) => [r.id, { status: r.status, lastSeen: r.lastSeen }]));
}

/** 한 워크스페이스(null = 허브 알림)의 머리 — id 범위 [lo, hi) · 덮는 색인 */
function headsIn(ws: string | null, lo: number, hi: number): HeadRow[] {
  return (ws === null ? sqlite.prepare(SCOPE_SQL.noWsRange).all(lo, hi) : sqlite.prepare(SCOPE_SQL.wsRange).all(ws, lo, hi)) as HeadRow[];
}

/** 메시지 한 건의 머리(본문 안 읽음) — 없으면 undefined. 워크스페이스는 rowid 로(본문 앞 칸) · 나머지는 덮는 색인으로. */
export function messageHead(id: number): (HeadRow & { ws: string | null }) | undefined {
  const w = sqlite.prepare(SCOPE_SQL.wsOf).get(id) as { ws: string | null } | undefined;
  if (!w) return undefined;
  const h = headsIn(w.ws, id, id + 1)[0];
  return h ? { ...h, ws: w.ws } : undefined;
}

/** 받는 쪽 — 메시지 id 범위 [lo, hi) */
export function targetsIn(lo: number, hi: number | null): Map<number, Target[]> {
  const out = new Map<number, Target[]>();
  for (const t of sqlite.prepare(SCOPE_SQL.targetsRange).all(lo, hi ?? MAX_ID) as Array<{ mid: number; agent: string | null; status: string | null }>) {
    if (t.agent === null) continue;
    const arr = out.get(t.mid) ?? [];
    arr.push({ agent: t.agent, status: t.status ?? 'pending' });
    out.set(t.mid, arr);
  }
  return out;
}

/**
 * 워크스페이스 ws 에 닿는 메시지 — id 범위 [lo, hi)(hi = null 이면 끝까지).
 * 닿는다 = 그 워크스페이스의 메시지 · 또는 받는 쪽에 그 워크스페이스 에이전트가 있다(다른 워크스페이스에서 온 DM · 허브 알림).
 */
export function scopeMessages(ws: string, lo: number, hi: number | null, agents: Map<string, WsAgent> = wsAgentsOf(ws)): Scope {
  const own = sqlite.prepare(SCOPE_SQL.wsRange).all(ws, lo, hi ?? MAX_ID) as HeadRow[];
  const targets = targetsIn(lo, hi);
  const ownIds = new Set(own.map((r) => r.id));
  const out: MsgHead[] = [];
  const head = (r: HeadRow, msgWs: string | null, foreign: boolean): MsgHead => {
    const to = targets.get(r.id) ?? [];
    const system = r.fromSystem !== null && r.fromAgent === null;
    return {
      id: r.id,
      ws: msgWs,
      from: r.fromAgent ?? r.fromSystem,
      system,
      type: r.type ?? 'notify',
      ref: r.ref,
      at: r.at,
      to,
      foreign,
      cross: system ? false : foreign || to.some((t) => !agents.has(t.agent)),
    };
  };
  for (const r of own) out.push(head(r, ws, false));
  // 밖의 메시지 — 워크스페이스마다 모아 그 범위를 덮는 색인으로 한 번(그 사이 남의 메시지 머리는 색인 안에서 걸러진다)
  const foreign = new Map<string | null, number[]>();
  const wsOf = sqlite.prepare(SCOPE_SQL.wsOf);
  for (const [mid, to] of targets) {
    if (ownIds.has(mid) || !to.some((t) => agents.has(t.agent))) continue;
    const w = wsOf.get(mid) as { ws: string | null } | undefined;
    if (!w) continue;
    const ids = foreign.get(w.ws) ?? [];
    ids.push(mid);
    foreign.set(w.ws, ids);
  }
  for (const [fws, ids] of foreign) {
    const want = new Set(ids);
    const [min, max] = ids.reduce(([a, b], x) => [Math.min(a, x), Math.max(b, x)], [MAX_ID, 0]);
    for (const r of headsIn(fws, min, max + 1)) if (want.has(r.id)) out.push(head(r, fws, true));
  }
  out.sort((a, b) => a.id - b.id);
  return { messages: out, agents };
}

/**
 * 번호 qs 중 id ≥ from 인 메시지가 답 대상으로 단 것 — 워크스페이스 ws 에 **닿는** 답만(scopeMessages 와 같은 "닿는다": 그 워크스페이스
 * 메시지 · 또는 받는 쪽에 그 워크스페이스 에이전트가 있는 밖의 메시지 = 다른 워크스페이스에서 온 DM · 허브 알림).
 * 11-14 #2211 파일-4: 옛 판(threads.ts)은 이걸 알려고 그날 뒤 **전부**를 scopeMessages 로 읽었다 — 허브 전체의 받는 쪽 행 + 그 워크스페이스
 * 머리 전부를 JS 로(앞 날일수록 · 허브가 클수록 비쌌다). 이제 워크스페이스마다 덮는 색인 범위(workspace_id, id ≥ from) 안에서 ref 를 거르고
 * (JS 로 오는 것은 맞는 줄뿐 · 메시지의 workspace_id 는 workspaces 를 가리킨다 — FK) 밖의 답은 맞는 몇 줄의 받는 쪽만 본다. 답은 옛 판과 같다
 * (test/flow-day-cost.test.ts ① 이 날마다 옛 셈과 대조).
 */
export function answeredFrom(ws: string, from: number, qs: readonly number[], agents: Map<string, WsAgent>): Set<number> {
  const out = new Set<number>();
  if (qs.length === 0) return out;
  const want = JSON.stringify(qs);
  const replies = sqlite.prepare(SCOPE_SQL.repliesFrom);
  for (const r of replies.all(ws, from, want) as ReplyRow[]) out.add(r.ref);
  const foreign = sqlite.prepare(SCOPE_SQL.noWsRepliesFrom).all(from, want) as ReplyRow[];
  for (const w of sqlite.prepare(SCOPE_SQL.otherWorkspaces).all(ws) as Array<{ id: string }>) foreign.push(...(replies.all(w.id, from, want) as ReplyRow[]));
  for (const r of foreign) {
    if (out.has(r.ref)) continue;
    if ((targetsIn(r.id, r.id + 1).get(r.id) ?? []).some((t) => agents.has(t.agent))) out.add(r.ref);
  }
  return out;
}

interface ReplyRow {
  id: number;
  ref: number;
}
