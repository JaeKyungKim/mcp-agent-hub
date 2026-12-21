import type { FastifyInstance, FastifyReply } from 'fastify';
import { sqlite } from '../../db';
import { flowEdgesOf, flowNodesOf, latestPerPair } from '../../flow/graph';
import { requireWorkspace } from '../helpers';
import { notModified } from '../change-token';
import { dayRange, weekSince } from '../../flow/day';
import { localDate } from '../../util/local-time';
import { nowView } from '../../flow/now';
import { userWaiting } from '../../flow/waiting';
import { dayThreads, threadOf } from '../../flow/threads';
import { historyView } from '../../flow/history';
import { messageView, readMessage } from '../../messaging/read-one';
import { tr } from '../../i18n';

/** 줄기 한 건에 싣는 메시지 상한(새것부터) · 앞 날로 거슬러 올라가는 답 대상 상한 */
export const THREAD_MAX_MESSAGES = 200;
export const THREAD_BEFORE_MAX = 10;

function workspaceOr404(ws: string, reply: FastifyReply): boolean {
  const row = sqlite.prepare('SELECT 1 AS ok FROM workspaces WHERE id = ?').get(ws);
  if (!row) reply.status(404);
  return !!row;
}

/** 워크스페이스 구성원(지운 에이전트 포함 — 줄기의 받는 쪽 판정과 같은 범위 · src/flow/scope.ts wsAgentsOf) — threads 변경 토큰의 identity(id 만 · 차례 고정) */
function membersOf(ws: string): string {
  return (sqlite.prepare('SELECT id FROM agents WHERE workspace_id = ? ORDER BY id').all(ws) as Array<{ id: string }>).map((r) => r.id).join(',');
}

export function registerFlowRoutes(app: FastifyInstance) {
  // ─── GET /flow-graph?workspace= ─────────────────────────
  app.get<{ Querystring: { workspace: string } }>('/flow-graph', async (req, reply) => {
    const workspace = requireWorkspace(req.query.workspace, reply);
    if (!workspace) return { error: 'workspace query parameter is required' };

    // 싼 변경 토큰. 1단계(탭 게이팅)+4단계(SSE)로 호출 자체가 줄었지만, **초기 로드와 재연결**
    // 때는 여전히 온다 — 엔드포인트 쪽에 두면 어느 화면이 부르든 듣는다.
    if (notModified(req, reply, `flow-graph:${workspace}`, ['flow_nodes', 'flow_edges'])) return '';

    // 쿼리는 MCP get_flow_graph 와 같은 서비스(src/flow/graph.ts) · 응답 꼴(camelCase · 칸 순서)은 옛 그대로
    const nodes = flowNodesOf(workspace).map((n) => ({ id: n.id, agentId: n.agentId, label: n.label, posX: n.posX, posY: n.posY, color: n.color }));
    // 짝(fromNodeId→toNodeId)마다 최신 엣지 하나
    const edges = latestPerPair(flowEdgesOf(workspace)).map((e) => ({ id: e.id, fromNodeId: e.fromNodeId, toNodeId: e.toNodeId, messageId: e.messageId, label: e.label, status: e.status }));

    return { workspace, nodes, edges };
  });

  // ─── 메인 화면(Flow 탭) — 지금 기다리는 것 · 대화 줄기 · 실행 히스토리(2026-11-07 · 기획 #2196 · src/flow/CLAUDE.md) ──
  // 셋 다 **본문 없음**(서비스가 content 칸을 읽지 않는다 — 시험이 응답 바이트를 본다) · 본문은 누른 한 건만(GET /messages/:id · GET /threads/:id).

  // GET /workspaces/:ws/now — 답 없는 질문 · 안 받은 인계 · 꺼진 에이전트에 쌓인 메시지 · 결정 대기 리포트(머신 잠금은 화면이 GET /machines)
  // 응답은 DB 와 7일 경계(시 단위로 내린 지금 − 7일)만 읽는다 — "N분째" · 30분 거르기는 화면 → 경계를 identity 에 싣고 변경 토큰을 건다.
  app.get<{ Params: { ws: string } }>('/workspaces/:ws/now', async (req, reply) => {
    const ws = req.params.ws;
    if (!workspaceOr404(ws, reply)) return { error: 'workspace_not_found', message: tr`워크스페이스 ${ws} 가 없습니다.` };
    const since = weekSince();
    if (notModified(req, reply, `now:${ws}:${since}`, ['messages', 'message_targets', 'agents', 'entries', 'reports', 'report_status'])) return '';
    return nowView(ws, since);
  });

  // GET /waiting — what waits for the user in every workspace (src/flow/waiting.ts) · reads the database only, so it has a change token
  // (reports awaiting the user's decision · kanban cards in review)
  app.get('/waiting', async (req, reply) => {
    if (notModified(req, reply, 'waiting', ['reports', 'report_status', 'kanban_cards'])) return '';
    return userWaiting();
  });

  // GET /workspaces/:ws/threads?date=YYYY-MM-DD(허브 현지 · 기본 오늘) — 대화 줄기(D4)
  // identity = 날짜 + 오늘(다음 날 단추 · today 가 오늘 날짜에 기댄다) + 구성원 — 응답의 나머지는 DB 만 읽는다.
  // ⛔ 표에 agents 를 넣지 않는다(11-14 리포트 #2211 뼈대-3 ⓑ · 파일-4 "토큰은 구성원만") — touchAgent 가 MCP 호출마다 agents 를 써서 어느 워크스페이스의
  //    호출이든 304 가 깨졌다. 줄기가 agents 에서 읽는 것은 이 워크스페이스 **구성원**(받는 쪽 판정 · cross — status · last_seen 은 안 읽는다)뿐 → identity 에.
  app.get<{ Params: { ws: string }; Querystring: { date?: string } }>('/workspaces/:ws/threads', async (req, reply) => {
    const ws = req.params.ws;
    const day = dayRange(req.query.date);
    if (!day) {
      reply.status(400);
      return { error: 'invalid_date', message: tr`date 는 YYYY-MM-DD(허브 현지 날짜)입니다 — 안 주면 오늘.` };
    }
    if (!workspaceOr404(ws, reply)) return { error: 'workspace_not_found', message: tr`워크스페이스 ${ws} 가 없습니다.` };
    if (notModified(req, reply, `threads:${ws}:${day.date}:${localDate(Date.now())}:${membersOf(ws)}`, ['messages', 'message_targets'])) return '';
    const dt = dayThreads(ws, day);
    return {
      workspace: ws,
      date: day.date,
      prevDate: day.prevDate,
      nextDate: day.nextDate,
      today: day.today,
      messages: dt.messages.filter((m) => !m.system).length,
      threads: dt.threads,
    };
  });

  // GET /workspaces/:ws/history?date=YYYY-MM-DD — 실행 히스토리(그날 · 새것부터). 감시 표 밖(machine_* · report_status_events ·
  // context_snapshots · hub_boots · _migrations)을 읽어 변경 토큰을 안 건다 — 본문 해시 ETag + 화면의 changed 이벤트 + 60초 안전망.
  app.get<{ Params: { ws: string }; Querystring: { date?: string } }>('/workspaces/:ws/history', async (req, reply) => {
    const ws = req.params.ws;
    const day = dayRange(req.query.date);
    if (!day) {
      reply.status(400);
      return { error: 'invalid_date', message: tr`date 는 YYYY-MM-DD(허브 현지 날짜)입니다 — 안 주면 오늘.` };
    }
    if (!workspaceOr404(ws, reply)) return { error: 'workspace_not_found', message: tr`워크스페이스 ${ws} 가 없습니다.` };
    return historyView(ws, day);
  });

  // ─── GET /threads/:id?workspace= — 줄기 하나의 **본문**(대시보드 로그인 · 열람 기록 — access.ts read) ──
  // :id = 줄기 안의 아무 메시지 번호(목록의 id = 그날 첫 메시지). 묶기는 목록과 같은 서비스(threads.ts) · 앞 날 답 대상은 몇 단계만 거슬러.
  // 읽음 처리 없음(MCP get_message 와 같은 조회 — src/messaging/read-one.ts).
  app.get<{ Params: { id: string }; Querystring: { workspace?: string } }>('/threads/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      reply.status(400);
      return { error: 'invalid_id', message: tr`메시지 번호(양의 정수)를 주세요.` };
    }
    const ws = requireWorkspace(req.query.workspace, reply);
    if (!ws) return { error: 'workspace query parameter is required' };
    const first = readMessage(id, ws);
    if (!first.ok) {
      reply.status(first.code === 'message_not_found' ? 404 : 403);
      return { error: first.code, message: first.message };
    }
    const found = threadOf(ws, id);
    if (!found) {
      reply.status(404);
      return { error: 'thread_not_found', message: tr`메시지 #${id} 는 대화 줄기에 들지 않습니다(허브 알림 · 시각 없음).` };
    }
    const ids = found.thread.messageIds;
    const kept = ids.length > THREAD_MAX_MESSAGES ? ids.slice(ids.length - THREAD_MAX_MESSAGES) : ids;
    const messages = [];
    for (const mid of kept) {
      const r = readMessage(mid, ws);
      if (r.ok) messages.push(messageView(r.msg, r.targets));
    }
    const before = [];
    for (let ref = found.thread.before, k = 0; ref !== null && k < THREAD_BEFORE_MAX; k++) {
      const r = readMessage(ref, ws);
      if (!r.ok) break;
      before.unshift(messageView(r.msg, r.targets));
      ref = r.msg.refMsgId;
    }
    return { workspace: ws, date: found.date, thread: found.thread, truncated: kept.length < ids.length, before, messages };
  });
}
