// 머신 잠금 — REST (2026-10-11 · 설계 docs/DESIGN-machine-lock.md §9.2). 로직은 전부 src/machines/store.ts — MCP 툴과
// **같은 서비스**를 부른다(두 입구가 다른 답을 내면 어느 쪽이 맞는지 판정할 수단이 없다 · src/search/store.ts 선례).
// 다른 것은 둘뿐: 응답이 camelCase 이고 실패가 HTTP 상태다.
//
// 쓰는 쪽:
//  • 감싸기 스크립트(run-on-machine.sh) — 잡기·연장·풀기·대기. MCP 없이 셸이 curl 로 부른다. 본문의 agentId = 자기신고
//    (MCP from_agent_id 와 같은 신뢰 수준). 사설망 소켓만.
//  • 대시보드(사용자) — 목록·상세(읽기) · **강제 해제**(사설망 + 사람 세션 · ip·ua 기록 · src/auth/access.ts).
//
// ⭐ 대기 주소(긴 폴링 · 설계 §7) — 그 잠금의 상태나 줄 순번이 `known`·`position` 과 달라지면 **바로**, 아니면 timeout(기본
//    60 · 최대 300초) 뒤 지금 상태로 답한다. 줄에 선 잠금은 이 호출이 **생존 신호**다(10분 넘게 안 부르면 자동 양보).
//    깨움은 서비스의 프로세스 안 신호다 — 허브가 재기동하면 걸린 대기는 끊기고(클라이언트는 다시 부른다) 잠금은 DB 에 남는다.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { clientIpOf } from '../../util/client-ip';
import { safe } from '../../mcp/call-peek';
import { filesConfig, isPrivateAddress, restBase } from '../../files/store';
import { gateShellWrite } from '../../auth/shell-auth';
import { gateRead } from '../../auth/read-auth';
import type { LoginMode } from '../../auth/mode';
import {
  claimMachine,
  extendClaim,
  forceRelease,
  listMachines,
  machineByName,
  machineDetail,
  machineHistory,
  onMachineChange,
  releaseClaim,
  waitKey,
  waitSnapshot,
  waitUrlOf,
  type ClaimView,
  type Refusal,
  type Who,
} from '../../machines/store';
import { noteSignal } from '../../machines/signals';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { tr } from '../../i18n';

const LAN_ONLY = {
  error: 'lan_only',
  message:
    '머신 잠금의 잡기·연장·풀기·대기·강제 해제는 사설망(LAN) 주소에서만 받습니다(인증 도입 전).',
};

/** 대기 주소의 기본·최대 시간(초). */
export const WAIT_DEFAULT_S = 60;
export const WAIT_MAX_S = 300;

const whoOf = (req: FastifyRequest): Who => ({
  ip: clientIpOf(req),
  ua: safe(req.headers['user-agent']),
});
const baseOf = (req: FastifyRequest) =>
  restBase(filesConfig(), `http://${req.headers.host ?? '127.0.0.1'}${req.url}`);
const withUrl = (req: FastifyRequest, v: ClaimView & { ok: true }) => {
  const url = waitUrlOf(baseOf(req), v);
  return url ? { ...v, waitUrl: url } : v;
};
const refusalBody = (r: Refusal) => ({ error: r.error, message: r.message, ...r.extra });

type Body = {
  agentId?: unknown;
  mode?: unknown;
  minutes?: unknown;
  expectedMinutes?: unknown;
  note?: unknown;
  reason?: unknown;
};
const agentOf = (
  req: FastifyRequest<{ Body?: Body; Querystring?: { agentId?: string } }>,
): string => {
  const b = req.body?.agentId;
  if (typeof b === 'string' && b.trim()) return b.trim();
  const q = (req.query as { agentId?: string } | undefined)?.agentId;
  return typeof q === 'string' ? q.trim() : '';
};

/** mode = 사람 로그인 모드(셸 쓰기 넷의 문 — src/auth/shell-auth.ts gateShellWrite · 2a-3 · 읽기 둘의 문 — src/auth/read-auth.ts gateRead · 3단계 ②) */
export function registerMachineRoutes(app: FastifyInstance, mode: LoginMode) {
  // ─── GET /machines — 목록(이름 · 지문 앞 12자 · 등록 수 · 쥔 쪽 · 줄 길이) ───
  //     3단계 ② — 두 읽기는 세고 로그인 모드 허브는 토큰 필수(허브 PC 직접은 운영 예외 · src/auth/read-auth.ts · 접근 표 today read_token)
  app.get('/machines', async (req, reply) => {
    const refused = gateRead(req, reply, 'machines', mode);
    if (refused) return refused;
    return { machines: listMachines() };
  });

  // ─── GET /machines/:name — 상세(등록 에이전트 · 규칙표 · 쥔 쪽 · 줄 · 최근 끝난 잠금 · 규칙 변경 기록 · 사용 기록) ───
  app.get<{ Params: { name: string } }>('/machines/:name', async (req, reply) => {
    const refused = gateRead(req, reply, 'machine', mode);
    if (refused) return refused;
    const d = machineDetail(req.params.name);
    if (!d) {
      reply.status(404);
      return { error: 'machine_not_found', message: tr`머신 ${req.params.name} 이 없습니다.` };
    }
    return d;
  });

  // ─── GET /machines/:name/history?since=&until=&events=1 — 기간 이력(그 기간에 요청된 잠금 전부 · 옛것부터) ───
  // 상세는 끝난 잠금 20 · 사건 50 뿐이라 하루 치 대조가 안 됐다(anchor #7199 관찰 1) · MCP get_machines(since) 와 같은 서비스.
  // 상한(잠금 2000 · 사건 5000)을 넘으면 truncated + nextSince — 조용히 자르지 않는다.
  app.get<{
    Params: { name: string };
    Querystring: { since?: string; until?: string; events?: string };
  }>('/machines/:name/history', async (req, reply) => {
    const r = machineHistory(req.params.name, {
      since: req.query.since,
      until: req.query.until,
      includeEvents: req.query.events === '1' || req.query.events === 'true',
    });
    if (!r.ok) {
      reply.status(r.status);
      return refusalBody(r);
    }
    return r;
  });

  // ─── GET /machines/:name/wait?claim=&known=&position=&timeout= — 긴 폴링 ───
  app.get<{
    Params: { name: string };
    Querystring: { claim?: string; known?: string; position?: string; timeout?: string };
  }>('/machines/:name/wait', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const refused = gateShellWrite(req, reply, 'wait', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수(src/auth/shell-auth.ts)
    if (refused) return refused;
    const claimId = req.query.claim ?? '';
    if (!claimId) {
      reply.status(400);
      return {
        error: 'claim_required',
        message: tr`claim(claim_machine 이 준 claim_id)이 필요합니다.`,
      };
    }
    const first = waitSnapshot(req.params.name, claimId, true);
    if (!first.ok) {
      reply.status(first.status);
      return refusalBody(first);
    }
    noteSignal(first.agentId); // 대기 주소 호출도 그 잠금 주인의 생존 신호(메모리 · 2단계 §1)
    const known = req.query.known;
    const knownPos = req.query.position === undefined ? undefined : Number(req.query.position);
    const same = (v: ClaimView) =>
      known !== undefined &&
      waitKey(v) === waitKey({ status: known, position: knownPos ?? v.position });
    if (!same(first)) return { changed: true, ...withUrl(req, first) };

    const t = Number(req.query.timeout);
    const timeoutS =
      Number.isFinite(t) && t > 0 ? Math.min(WAIT_MAX_S, Math.floor(t)) : WAIT_DEFAULT_S;
    const machine = machineByName(req.params.name)!;
    return await new Promise((resolve) => {
      let done = false;
      const finish = (v: ClaimView & { ok: true }, changed: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
        reply.raw.off('close', onClose);
        resolve({ changed, ...withUrl(req, v) });
      };
      const recheck = () => {
        const v = waitSnapshot(req.params.name, claimId, true);
        if (!v.ok) {
          // 기다리는 사이 사라질 일은 없다(행을 지우지 않는다) — 그래도 생기면 숨기지 않고 지금 답한다.
          if (done) return;
          done = true;
          clearTimeout(timer);
          off();
          reply.raw.off('close', onClose);
          reply.status(v.status);
          resolve(refusalBody(v));
          return;
        }
        if (!same(v)) finish(v, true);
      };
      const off = onMachineChange(machine.id, recheck);
      const timer = setTimeout(() => {
        const v = waitSnapshot(req.params.name, claimId, true);
        if (v.ok) finish(v, false);
        else recheck();
      }, timeoutS * 1000);
      // 클라이언트가 먼저 끊으면 듣기를 거둔다(남은 리스너가 쌓이지 않게). 응답(ServerResponse)의 close 를 듣는다 — 보내기를 마쳤을 때와
      // 상대가 먼저 끊었을 때 둘 다 울리고, done 이 앞의 경우를 거른다(test/machines-rest.test.ts 가 끊긴 대기의 리스너 0 을 본다).
      const onClose = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
      };
      reply.raw.on('close', onClose);
    });
  });

  // ─── POST /machines/:name/claims { agentId, mode, minutes?, expectedMinutes?, note? } — 잡기 ───
  app.post<{ Params: { name: string }; Body: Body }>(
    '/machines/:name/claims',
    async (req, reply) => {
      if (!isPrivateAddress(clientIpOf(req))) {
        reply.status(403);
        return LAN_ONLY;
      }
      const refused = gateShellWrite(req, reply, 'claims', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수
      if (refused) return refused;
      const b = req.body ?? {};
      const r = claimMachine(
        {
          agentId: agentOf(req),
          machines: [req.params.name],
          mode: b.mode,
          minutes: b.minutes,
          expectedMinutes: b.expectedMinutes,
          note: b.note,
        },
        whoOf(req),
      );
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      noteSignal(r.agentId);
      log(EV.machines.claimRest, {
        machine: r.machine,
        mode: r.mode,
        status: r.status,
        position: r.position,
        already: r.already,
        claimId: r.claimId,
        agent: r.agentId,
      });
      return withUrl(req, r);
    },
  );

  // ─── POST /machines/:name/claims/:id/extend { agentId, minutes? } — 연장 ───
  app.post<{ Params: { name: string; id: string }; Body: Body }>(
    '/machines/:name/claims/:id/extend',
    async (req, reply) => {
      if (!isPrivateAddress(clientIpOf(req))) {
        reply.status(403);
        return LAN_ONLY;
      }
      const refused = gateShellWrite(req, reply, 'extend', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수(늘이기 4xx 면 감싸기가 명령을 죽인다 — 판정 실패는 503)
      if (refused) return refused;
      const on = waitSnapshot(req.params.name, req.params.id, false);
      if (!on.ok) {
        reply.status(on.status);
        return refusalBody(on);
      }
      const r = extendClaim(
        { agentId: agentOf(req), claimId: req.params.id, minutes: req.body?.minutes },
        whoOf(req),
      );
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      noteSignal(r.agentId);
      return withUrl(req, r);
    },
  );

  // ─── DELETE /machines/:name/claims/:id?agentId= — 풀기·양보 ───
  app.delete<{
    Params: { name: string; id: string };
    Body: Body;
    Querystring: { agentId?: string };
  }>('/machines/:name/claims/:id', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return LAN_ONLY;
    }
    const refused = gateShellWrite(req, reply, 'release', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수
    if (refused) return refused;
    const on = waitSnapshot(req.params.name, req.params.id, false);
    if (!on.ok) {
      reply.status(on.status);
      return refusalBody(on);
    }
    const r = releaseClaim({ agentId: agentOf(req), claimId: req.params.id }, whoOf(req));
    if (!r.ok) {
      reply.status(r.status);
      return refusalBody(r);
    }
    noteSignal(r.agentId);
    if (!r.already)
      log(EV.machines.releaseRest, {
        machine: r.machine,
        claimId: r.claimId,
        status: r.status,
        agent: r.agentId,
      });
    return withUrl(req, r);
  });

  // ─── POST /machines/:name/claims/:id/force-release { reason? } — 강제 해제(사용자 · 대시보드) ───
  app.post<{ Params: { name: string; id: string }; Body: Body }>(
    '/machines/:name/claims/:id/force-release',
    async (req, reply) => {
      if (!isPrivateAddress(clientIpOf(req))) {
        reply.status(403);
        return LAN_ONLY;
      }
      const who = whoOf(req);
      const r = forceRelease(
        { machine: req.params.name, claimId: req.params.id, reason: req.body?.reason },
        who,
      );
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      log(EV.machines.adminForceRelease, {
        machine: r.machine,
        claimId: r.claimId,
        agent: r.agentId,
        mode: r.mode,
        ip: who.ip,
        ua: who.ua,
      });
      return r;
    },
  );
}
