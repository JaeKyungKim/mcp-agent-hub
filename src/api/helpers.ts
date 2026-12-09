import type { FastifyReply } from 'fastify';
import { db } from '../db';
import { agents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { normalizeTs } from '../util/local-time';

// ─── Timestamp normalization ──────────────────────────────
// SQLite CURRENT_TIMESTAMP format ("YYYY-MM-DD HH:MM:SS[.fff]", UTC, no Z) →
// ISO 8601 + Z. DB rows are left untouched; conversion happens at serialization.
// 글 하나를 바꾸는 규칙(정규식)은 src/util/local-time.ts normalizeTs 하나 — MCP 메시지 시각 · 엔트리 시각과 같은 판정.

export function normalizeTimestamps(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return normalizeTs(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = normalizeTimestamps(value[i]);
    return value;
  }
  if (typeof value === 'object') {
    for (const k of Object.keys(value as Record<string, unknown>)) {
      (value as Record<string, unknown>)[k] = normalizeTimestamps((value as Record<string, unknown>)[k]);
    }
    return value;
  }
  return value;
}

// ─── Shared route guards ──────────────────────────────────
// Look up an agent by id. If absent, set 404 on the reply and return undefined
// (the caller returns the error body, preserving its exact message).
export function agentOr404(id: string, reply: FastifyReply) {
  const agent = db.select().from(agents).where(eq(agents.id, id)).get();
  if (!agent) reply.status(404);
  return agent;
}

// Require a `workspace` query param. If absent, set 400 and return undefined.
export function requireWorkspace(ws: string | undefined, reply: FastifyReply): string | undefined {
  if (!ws) reply.status(400);
  return ws || undefined;
}

// (옛 hubTokenOk — HUB_TOKEN 큐레이터 키 문은 사람 로그인 3단계 ② B(11-23 · 계획 리포트 #2584 Q2 · Q3)에서 걷었다:
//  큐레이터 REST = 대시보드 세션(관문 src/auth/gate.ts) · 이미지 올리기 = 셸 쓰기 문 · 쇼케이스 = 공개 읽기.)
