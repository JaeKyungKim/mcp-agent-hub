// 4000(MCP) GET /health 의 몸(src/index.ts 가 그대로 보낸다) — 4001(REST)과 같은 축소(리포트 #2211 인증-1 · 11-14 소유자 결정 "줄이기").
// 판정 = src/auth/health-view.ts 의 fullHealth(4001 과 같은 함수): 관문이 켜진 허브에서 LAN 은 {status, tls} 만 · 허브 PC 직접 · 로그인 세션이면 전부.
// 4000 은 DB 를 읽는다(에이전트 수 — 4001 은 안 읽는다 · docs/REST.md) — 읽기 실패면 503 degraded(줄인 쪽도 · 모니터가 DB 고장을 본다).
// 원문 오류는 응답에 싣지 않고 로그(mcp.health_degraded)에만 — 그 전엔 503 몸의 error 칸에 SQLite 글이 그대로 나갔다.
// 전부 보일 때의 칸 · 순서는 예전과 같다(status · version · commit · dirty · started_at · boot · uptime · tools · toolCount · tls · agentCount).
import { count } from 'drizzle-orm';
import { db } from '../db';
import { agents } from '../db/schema';
import { fullHealth } from '../auth/health-view';
import type { LoginMode } from '../auth/mode';
import { BUILD } from '../util/build-info';
import { hubScheme } from '../util/hub-tls';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

export interface HealthReply {
  status: number;
  body: Record<string, unknown>;
}

const countAgents = (): number => db.select({ value: count() }).from(agents).all()[0].value;

export function mcpHealth(
  req: Parameters<typeof fullHealth>[0],
  mode: LoginMode,
  o: { tools: readonly string[]; startedAtMs: number; agentCount?: () => number },
): HealthReply {
  const full = fullHealth(req, mode);
  const tls = hubScheme() === 'https';
  let agentCount: number;
  try {
    agentCount = (o.agentCount ?? countAgents)();
  } catch (e) {
    log(EV.mcp.healthDegraded, { message: errorMessage(e) }, { err: e });
    return { status: 503, body: full ? { status: 'degraded', version: BUILD.version } : { status: 'degraded', tls } };
  }
  if (!full) return { status: 200, body: { status: 'ok', tls } };
  return {
    status: 200,
    body: {
      status: 'ok',
      version: BUILD.version, // package.json(모르면 null) — 판을 가르는 것은 commit
      // 실행 중인 프로세스가 어느 코드인가 — 기동 시 1회 계산(src/util/build-info.ts).
      commit: BUILD.commit,
      dirty: BUILD.dirty,
      started_at: BUILD.startedAt,
      boot: BUILD.boot,
      uptime: Math.floor((Date.now() - o.startedAtMs) / 1000),
      tools: [...o.tools],
      toolCount: o.tools.length,
      // 이 포트가 HTTPS 로 떴나(src/util/hub-tls.ts) — 배포 · 클라이언트 점검이 본다
      tls,
      agentCount,
    },
  };
}
