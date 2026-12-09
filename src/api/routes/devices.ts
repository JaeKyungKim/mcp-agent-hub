// 접속 기기 — REST (11-03 · 설계 docs/DESIGN-devices-page.md). 대시보드 "접속 기기" 탭이 탭이 열려 있을 때만 15초마다 읽는다.
// 출처는 허브 메모리(src/mcp/live-devices.ts) — DB 밖이라 변경 토큰을 걸지 않는다(src/api/CLAUDE.md) · 본문 해시 ETag 는 공통 훅이 단다.
// 보기 전용 — 끊기 · 회수는 2a-1(로그인 가족 회수)에서.
import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import { inArray } from 'drizzle-orm';
import { db } from '../../db';
import { agents } from '../../db/schema';
import { buildDevices, liveSessions } from '../../mcp/live-devices';

/** 허브 PC 자기 주소들 — 그 주소에서 온 접속은 허브 PC(같은 PC 의 Claude 가 LAN 주소로 붙는다 · 11-03 로그 .210) */
function hubAddresses(): Set<string> {
  const out = new Set<string>();
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) out.add(a.address);
  return out;
}

export function registerDeviceRoutes(app: FastifyInstance) {
  // ─── GET /devices ───────────────────────────────────────
  app.get('/devices', async () => {
    const live = liveSessions();
    const ids = [...new Set(live.map((s) => s.agentId).filter((a): a is string => !!a))];
    const laptopOf = new Map(
      ids.length ? db.select({ id: agents.id, laptop: agents.laptop }).from(agents).where(inArray(agents.id, ids)).all().map((r) => [r.id, r.laptop] as const) : [],
    );
    return buildDevices(live, undefined, hubAddresses(), laptopOf);
  });
}
