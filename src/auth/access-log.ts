// 사람 열람 기록(G5 의 사람 몫 · 1급 필수 · docs/DESIGN-rest-lock.md 1 절 · 사람 로그인 1단계 ⑩)
//
// 무엇 = 접근 표(src/auth/access.ts)에서 `read: true` 인 REST 줄(본문을 읽는 것 — 리포트 · 컨텍스트 값 · 메시지 · 엔트리 · 검색 · 가이드)을
// **로그인 세션으로** 읽어 200 이 나간 것 → auth_events 에 `read` 한 줄(누가 = 사람 · 세션 앞 12자 · 주소 / 무엇 = 경로 + 대상 / 언제).
// 목록 · 상태 폴링은 표에서 빼 두었다 · 같은 세션의 같은 대상은 10분에 한 번만(대시보드가 바뀔 때마다 다시 읽는다 — 그때마다 적으면 기록이
// 폴링 로그가 된다). 에이전트(MCP 읽기 툴 · 1회용 받기) 열람 기록 = src/auth/agent-reads.ts(3단계 ② D · 따로 표 agent_reads · 30일 정리).
// 응답이 끝난 뒤 적는다(onResponse) — 기록 실패는 응답을 바꾸지 않는다(로그 한 줄).
// ⛔ 본문 · 비밀은 싣지 않는다 — 대상(번호 · 키 · 검색어 앞 60자)만.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { accessOf } from './gate';
import { sessionOf, reqIp, reqUa, type LoginMode } from './mode';
import { recordAuthEvent } from './users';
import { sessionRef } from './web-session';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

const DEDUPE_MS = 10 * 60 * 1000;
const MAX_KEYS = 5_000;
const seen = new Map<string, number>();

/** 대상 — 경로 칸(params) + 고르는 물음 칸(workspace · key · q 앞 60자 · agent_id) */
export function readTarget(req: FastifyRequest): string {
  const parts: string[] = [];
  const params = (req.params ?? {}) as Record<string, string>;
  for (const [k, v] of Object.entries(params)) parts.push(`${k === '*' ? 'path' : k}=${String(v).slice(0, 120)}`);
  const q = (req.query ?? {}) as Record<string, unknown>;
  for (const k of ['workspace', 'agent_id', 'q']) {
    const v = q[k];
    if (typeof v === 'string' && v) parts.push(`${k}=${k === 'q' ? v.slice(0, 60) : v.slice(0, 120)}`);
  }
  return parts.join(' ');
}

/** 이 응답을 적어야 하나(시험 · 훅이 같이 쓴다) — 적을 줄의 detail · 아니면 null */
export function readLogDetail(req: FastifyRequest, status: number): string | null {
  if (req.method !== 'GET' || (status !== 200 && status !== 304)) return null;
  const a = accessOf(req);
  if (!a || a === 'unrouted' || !a.read) return null;
  return `GET ${req.routeOptions.url} ${readTarget(req)}`.trim();
}

export function installAccessLog(app: FastifyInstance, mode: LoginMode): void {
  if (mode !== 'session') return;
  app.addHook('onResponse', async (req, reply) => {
    try {
      const detail = readLogDetail(req, reply.statusCode);
      if (!detail) return;
      const live = sessionOf(req);
      if (!live) return; // 관문이 꺼진 동안(계정 0개) · 운영 토큰 — 사람 세션이 아니다
      const ref = sessionRef(live.session.id);
      const key = `${ref}|${detail}`;
      const now = Date.now();
      const last = seen.get(key);
      if (last !== undefined && now - last < DEDUPE_MS) return;
      seen.delete(key);
      seen.set(key, now);
      while (seen.size > MAX_KEYS) {
        const oldest = seen.keys().next().value;
        if (oldest === undefined) break;
        seen.delete(oldest);
      }
      recordAuthEvent({ kind: 'read', userId: live.user.id, sessionRef: ref, ip: reqIp(req), ua: reqUa(req), detail });
    } catch (e) {
      log(EV.auth.readLogFailed, { message: errorMessage(e) }, { err: e });
    }
  });
}
