// Kanban REST — the dashboard's side of the board (dev plan hub-kanban-plan v3, step 1).
// Same service as the MCP tools (src/kanban/store.ts). The session gate and CSRF come from src/auth/gate.ts (access rows);
// handlers only parse, call the service and set the status.
//
// ⛔ The board carries no change token: stall marks read the clock (AGENTS.md — responses that read outside the DB get none).
//    The dashboard re-reads on the `kanban_cards` change event instead.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { boardOf, cardDetail, createCard, decideCard, kanbanReport, moveCard, type Refusal } from '../../kanban/store';
import { clientIpOf } from '../../util/client-ip';

const uaOf = (req: FastifyRequest) => {
  const ua = req.headers['user-agent'];
  return (Array.isArray(ua) ? ua[0] : (ua ?? '')).slice(0, 120);
};
const whoOf = (req: FastifyRequest) => `ip=${clientIpOf(req)}, ua=${uaOf(req)}`;
const PERSON = { kind: 'user', id: 'user' } as const;

const refusalBody = (r: Refusal) => ({ error: r.error, message: r.message, ...r.extra });

/** Card ids are positive integers; anything else is a 404 like an unknown card (no parse detail leaks). */
const cardIdOf = (s: string): number | null => (/^[1-9]\d{0,15}$/.test(s) ? Number(s) : null);
const badId = (ws: string, s: string) => ({
  error: 'card_not_found',
  message: `workspace ${ws} has no card ${JSON.stringify(s)}`,
});

const VERDICTS = ['approve', 'reject', 'drop'] as const;
type Verdict = (typeof VERDICTS)[number];

export function registerKanbanRoutes(app: FastifyInstance) {
  // The board: counts, progress, WIP, stall marks and cards (lane order · oldest first in each lane)
  app.get<{ Params: { ws: string }; Querystring: { lane?: string; holder?: string; limit?: string } }>(
    '/workspaces/:ws/kanban',
    async (req, reply) => {
      const q = req.query ?? {};
      const r = boardOf(req.params.ws, { lane: q.lane, holder: q.holder, limit: q.limit ? Number(q.limit) : undefined });
      if ('ok' in r && r.ok === false) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );

  // The kanban report (plan K1): built from the board each time, never stored — read only; no change token (it reads the clock)
  app.get<{ Params: { ws: string } }>('/workspaces/:ws/kanban/report', async (req, reply) => {
    const r = kanbanReport(req.params.ws);
    if (!r.ok) {
      reply.status(r.status);
      return refusalBody(r);
    }
    const { ok: _ok, ...report } = r;
    return report;
  });

  // One card with its history (the review panel)
  app.get<{ Params: { ws: string; id: string } }>('/workspaces/:ws/kanban/cards/:id', async (req, reply) => {
    const id = cardIdOf(req.params.id);
    if (id === null) {
      reply.status(404);
      return badId(req.params.ws, req.params.id);
    }
    const r = cardDetail(req.params.ws, id);
    if (!r.ok) {
      reply.status(r.status);
      return refusalBody(r);
    }
    return r;
  });

  // A person's instruction card (plan Q1) — lands in todo, any agent may claim it
  app.post<{ Params: { ws: string }; Body: { title?: unknown; why?: unknown; body?: unknown; checklist?: unknown } }>(
    '/workspaces/:ws/kanban/cards',
    async (req, reply) => {
      const b = req.body ?? {};
      const r = createCard({
        ws: req.params.ws,
        actor: PERSON,
        via: 'dashboard',
        title: b.title,
        why: b.why,
        body: b.body,
        checklist: b.checklist,
        who: whoOf(req),
      });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      reply.status(201);
      return r;
    },
  );

  // A person's decision on one card: approve · reject (comment required) · drop (reason required)
  app.post<{ Params: { ws: string; id: string }; Body: { verdict?: unknown; note?: unknown } }>(
    '/workspaces/:ws/kanban/cards/:id/decide',
    async (req, reply) => {
      const id = cardIdOf(req.params.id);
      if (id === null) {
        reply.status(404);
        return badId(req.params.ws, req.params.id);
      }
      const verdict = (req.body ?? {}).verdict;
      if (typeof verdict !== 'string' || !(VERDICTS as readonly string[]).includes(verdict)) {
        reply.status(400);
        return { error: 'invalid_verdict', message: `verdict must be one of ${VERDICTS.join(' · ')}` };
      }
      const r = decideCard(verdict as Verdict, { ws: req.params.ws, cardId: id, note: req.body?.note, who: whoOf(req) });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );

  // Reopen a closed card (plan Q7): done → review · dropped → todo, with a reason
  app.post<{ Params: { ws: string; id: string }; Body: { note?: unknown } }>(
    '/workspaces/:ws/kanban/cards/:id/reopen',
    async (req, reply) => {
      const id = cardIdOf(req.params.id);
      if (id === null) {
        reply.status(404);
        return badId(req.params.ws, req.params.id);
      }
      const r = moveCard('reopen', { ws: req.params.ws, cardId: id, actor: PERSON, via: 'dashboard', note: req.body?.note, who: whoOf(req) });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );

  // Unstall (plan Q9): a doing card whose holder has been silent too long → todo, free for any agent
  app.post<{ Params: { ws: string; id: string }; Body: { note?: unknown } }>(
    '/workspaces/:ws/kanban/cards/:id/unstall',
    async (req, reply) => {
      const id = cardIdOf(req.params.id);
      if (id === null) {
        reply.status(404);
        return badId(req.params.ws, req.params.id);
      }
      const r = moveCard('unstall', { ws: req.params.ws, cardId: id, actor: PERSON, via: 'dashboard', note: req.body?.note, who: whoOf(req) });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );
}
