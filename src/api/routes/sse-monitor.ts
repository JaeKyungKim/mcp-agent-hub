import type { FastifyInstance } from 'fastify';
import { monitorConnect, monitorDisconnect, monitorCount } from '../../sse/monitor';
import { startChangeWatch, stopChangeWatch, changeWatchActive } from '../../sse/change-watch';
import { sessionOf } from '../../auth/mode';
import { sessionStillLive } from '../../auth/web-session';

// GET /sse/monitor[?workspace=<id>] — 대시보드용 이벤트 스트림.
//
// ── 왜 REST(4001) 쪽에 두나 ───────────────────────────────────────────────
// 대시보드는 `/api` 로만 말한다(`hub-ui` 의 `API = '/api'` → vite 프록시 → 4001, preview 도
// `server.proxy` 를 쓴다 — 실측 확인). 4000 의 `/sse` 에 두면 프록시 경로를 하나 더 만들고
// CORS 표면도 는다. 같은 프로세스라 이벤트는 어차피 메모리로 닿는다.
//
// ── 왜 `/sse` 를 안 쓰나 ──────────────────────────────────────────────────
// 그쪽은 `agent_id`+`session_id` 를 **필수로** 요구하고 `agents.sse_connected` DB 행을
// 건드린다. 대시보드는 에이전트가 아니라 줄 값이 없고, 있는 척 만들면 유령 행이 생긴다.
//
// ── `workspace` 는 이제 선택이다 (2026-09-18 2순위) ───────────────────────
// 4단계에선 필수였다 — "워크스페이스 없이 열면 무엇을 구독하는지 모르는 연결"이었으니까.
// 지금은 이벤트가 `changed { tables }` 하나이고 **워크스페이스로 걸러지지 않는다**(monitor.ts
// 주석). 그래서 워크스페이스 없는 연결도 잘 정의된다 = "모든 표 변경" — Explorer 의
// 워크스페이스 목록 화면이 정확히 그것을 본다. 값은 **진단 라벨**로만 쓴다.
export function registerSseMonitorRoutes(app: FastifyInstance): void {
  app.get<{ Querystring: { workspace?: string } }>('/sse/monitor', (req, reply) => {
    const workspace = req.query.workspace || null;

    // ⚠️ hijack 을 **먼저** 부른다 — 그래야 Fastify 가 이 응답의 나머지 생애주기(직렬화·
    // ETag onSend·타임스탬프 정규화)를 건드리지 않는다. 그 훅들은 JSON 을 전제하는데
    // 이건 끝나지 않는 스트림이다.
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // 프록시가 버퍼링하면 이벤트가 몰아서 온다 — nginx 계열에 주는 신호.
      'X-Accel-Buffering': 'no',
    });
    // 첫 프레임을 즉시 보내 연결을 확정한다(프록시·브라우저가 헤더만으로는 안 여는 경우가 있다).
    reply.raw.write(': connected\n\n');

    // 사람 로그인 세션으로 열었으면 그 세션이 끝날 때 닫히게(30초 핑 · src/sse/monitor.ts) — 관문은 연결할 때만 본다
    const live = sessionOf(req);
    const id = monitorConnect(
      workspace,
      reply.raw,
      live ? { alive: () => sessionStillLive(live.session.id), close: () => reply.raw.end() } : undefined,
    );
    // 첫 구독자가 붙을 때만 감시를 세운다 — 아무도 안 보는데 도는 것이 폴링의 병이었다.
    startChangeWatch();
    req.raw.on('close', () => {
      monitorDisconnect(id, 'client_close');
      if (monitorCount() === 0) stopChangeWatch();
    });
    return reply;
  });

  // 진단용 — 지금 몇 개가 듣고 있나 + 감시가 도는가. `/sse` 가 수신자 0인 채 몇 달을 돈
  // 전례가 있어 **세는 자리를 처음부터** 둔다(그때는 그걸 알 수단이 없었다).
  // `monitors > 0` 인데 `watching: false` 면 고장이다(구독자는 있는데 아무도 깨우지 않는다).
  app.get('/sse/monitor/status', async () => ({ monitors: monitorCount(), watching: changeWatchActive() }));
}
