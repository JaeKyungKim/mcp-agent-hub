import { randomUUID } from 'node:crypto';
import { writeEvent, type SseSink } from './frame';
import { log } from '../util/log';
import { EV } from '../util/log-events';

// 대시보드 모니터 SSE — **에이전트가 아닌 구독자**.
//
// ── 왜 별도 레지스트리인가 ────────────────────────────────────────────────
// 기존 `/sse` 는 `agent_id`+`session_id` 를 **필수로** 요구하고(`src/index.ts`), 연결 맵도
// `agent_id:session_id` 로 키를 잡으며 `agents.sse_connected` DB 행까지 건드린다.
// 대시보드는 에이전트가 아니라 줄 값이 없고, 있는 척 만들면 **유령 에이전트 행**이 생긴다
// (이 저장소가 entries 설계에서 이미 금지한 것: "임시 agent_id 생성 금지 — 유령 행 방지").
// 그래서 구독자를 따로 담는다. DB 는 건드리지 않는다 — 모니터는 순수 런타임 상태다.
//
// ── 무엇을 보내나: 위치만, 값은 정본에서 ──────────────────────────────────
// ⛔ 이벤트에 **본문을 싣지 않는다.** 대시보드가 기존 REST 로 다시 가져간다. 이유 둘:
//   ① 같은 데이터를 두 모양(SSE 페이로드 / REST 응답)으로 만들면 둘이 갈라진다
//      (`search_hub` 의 "위치만 답하고 값은 정본에서"와 같은 결).
//   ② 조건부 GET 이 붙어 있어, 재조회가 안 바뀐 부분은 **304 · 0바이트 · 약 2ms**(5단계 —
//      본문을 만들지 않는다). 이 둘이 합쳐지면 "바뀔 때만 · 바뀐 것만" 이 된다.
//
// ── 프로토콜 = `changed` 하나 (2026-09-18 2순위에서 바꿈) ───────────────────
// 처음(4단계)엔 `new_message`·`context_updated`·`agent_online/offline` 을 **호출부에서** 쏘고
// 워크스페이스로 걸렀다. 그 방식의 구멍: **쓰기 경로마다 훅을 손으로 달아야 한다.** 실제로
// `read_messages` 의 pending→read 전이와 entries(create/ack) 에는 훅이 없어서 화면이 60초
// 백스톱 전엔 안 바뀌었다 — 이 저장소가 `search_fts` 에서 이미 겪고 트리거로 옮긴 병이다.
// 지금은 `change-watch.ts` 가 **`write_gen`(트리거가 세는 표별 세대)** 을 보고 `changed`
// `{ tables: [...] }` 하나만 보낸다. 어떤 경로로 쓰든(앱·sqlite3 셸·백필) 트리거가 세므로
// 빠뜨릴 훅이 없다.
// ⚠️ 그래서 이벤트는 **워크스페이스로 걸러지지 않는다** — `write_gen` 이 표 단위라 어느
// 워크스페이스의 행인지 모른다. 남의 워크스페이스 쓰기에도 깨어나지만, 그 재조회는 5단계
// 덕에 **304·약 2ms** 로 끝난다(라이브 실측 시간당 약 10건 → 시간당 0.1초 미만). 새는 것은
// "허브 어딘가에 쓰기가 있었다"는 사실뿐이고 대시보드는 인증 경계가 아니다(모든 워크스페이스가
// Explorer 에 보인다). `workspaceId` 는 이제 **진단 라벨**이다(누가 무엇을 보고 있나).

interface MonitorConn {
  /** 진단용 라벨. 없으면 `*`(전체를 보는 화면 — Explorer 워크스페이스 목록). */
  workspaceId: string;
  sink: SseSink;
  startedAt: number;
  /** 사람 로그인 세션으로 연 스트림 — 그 세션이 아직 살아 있나(30초 핑마다 본다 · 아니면 닫는다) */
  alive?: () => boolean;
  /** 스트림을 닫는다(응답 끝) */
  close?: () => void;
}

const monitors = new Map<string, MonitorConn>();

/** 지금 붙어 있는 모니터 수(진단용). */
export function monitorCount(): number {
  return monitors.size;
}

/** 구독 시작. 돌려받은 id 로 끊는다. `workspaceId` 는 라벨이다 — 필터가 아니다. */
export function monitorConnect(
  workspaceId: string | null,
  sink: SseSink,
  session?: { alive: () => boolean; close: () => void },
): string {
  const id = randomUUID();
  const label = workspaceId ?? '*';
  monitors.set(id, { workspaceId: label, sink, startedAt: Date.now(), ...(session ? { alive: session.alive, close: session.close } : {}) });
  log(EV.sse.monitorConnected, { id: id.slice(0, 8), workspace: label, total: monitors.size });
  return id;
}

export function monitorDisconnect(id: string, reason: string): void {
  const m = monitors.get(id);
  if (!m) return;
  monitors.delete(id);
  const secs = Math.round((Date.now() - m.startedAt) / 1000);
  log(EV.sse.monitorDisconnected, { id: id.slice(0, 8), reason, workspace: m.workspaceId, secs, total: monitors.size });
}

/**
 * **모든** 모니터에게 알린다. 실제로 보낸 수를 돌려준다.
 *
 * 쓰기에 실패한 구독자는 즉시 정리한다 — 죽은 소켓을 남기면 `/sse` 가 겪은 좀비와 같은
 * 문제가 여기서 되풀이된다.
 */
export function monitorBroadcast(eventName: string, payload: object): number {
  let sent = 0;
  const dead: string[] = [];
  for (const [id, m] of monitors.entries()) {
    if (writeEvent(m.sink, eventName, payload)) sent++;
    else dead.push(id);
  }
  for (const id of dead) monitorDisconnect(id, 'write_failed');
  return sent;
}

/** keepalive. 프록시·방화벽이 조용한 연결을 끊는 것을 막는다. 정리한 수를 돌려준다. */
export function monitorPingAll(): number {
  const dead: string[] = [];
  const ended: string[] = [];
  for (const [id, m] of monitors.entries()) {
    // 사람 로그인(1단계) — 연 세션이 끝났으면(로그아웃 · 회수 · 다시 정하기 · 만료) 스트림을 닫는다: 관문은 연결할 때만 보므로 열린 스트림은
    // 그대로 남는다 → 닫으면 대시보드 EventSource 가 다시 붙다가 401 → 로그인 화면(hub-ui src/live/changes.ts)
    let ok: boolean;
    try {
      ok = m.alive ? m.alive() : true;
    } catch {
      ok = true; // 확인 실패(DB 잠깐 바쁨 등)로 끊지 않는다 — 다음 핑에 다시
    }
    if (!ok) ended.push(id);
    else if (!writeEvent(m.sink, 'ping', {})) dead.push(id);
  }
  for (const id of ended) {
    const m = monitors.get(id);
    monitorDisconnect(id, 'session_ended');
    try {
      m?.close?.();
    } catch {
      // 이미 닫힌 소켓
    }
  }
  for (const id of dead) monitorDisconnect(id, 'ping_failed');
  return dead.length + ended.length;
}

/** 재기동 시 in-memory 맵 초기화(연결은 프로세스와 함께 사라진다). */
export function monitorResetAll(): void {
  monitors.clear();
}
