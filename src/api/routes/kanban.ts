// Kanban REST — the dashboard's side of the boards (dev plan hub-kanban-plan v3 step 1 · v4 step 2c for boards).
// Same service as the MCP tools (src/kanban/store.ts). The session gate and CSRF come from src/auth/gate.ts (access rows);
// handlers only parse, call the service and set the status.
//
// ⛔ The board carries no change token: stall marks read the clock (AGENTS.md — responses that read outside the DB get none).
//    The dashboard re-reads on the `kanban_cards` change event instead.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  boardOf,
  boardsOf,
  cardDetail,
  createBoard,
  createCard,
  decideCard,
  findCard,
  kanbanReport,
  moveCard,
  setBoardArchived,
  hubBoards,
  updateBoard,
  type Refusal,
} from '../../kanban/store';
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
  // One board (?board=<id>) or every board of the workspace: counts, progress, WIP, stall marks and cards (lane order ·
  // oldest first in each lane · each card names its board)
  app.get<{ Params: { ws: string }; Querystring: { board?: string; lane?: string; holder?: string; limit?: string } }>(
    '/workspaces/:ws/kanban',
    async (req, reply) => {
      const q = req.query ?? {};
      const r = boardOf(req.params.ws, { board: q.board, lane: q.lane, holder: q.holder, limit: q.limit ? Number(q.limit) : undefined });
      if ('ok' in r && r.ok === false) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );

  // The kanban report of one board (plan K1 · M6): built from the board each time, never stored — read only; no change token
  // (it reads the clock)
  app.get<{ Params: { ws: string; board: string } }>('/workspaces/:ws/kanban/boards/:board/report', async (req, reply) => {
    const r = kanbanReport(req.params.ws, req.params.board);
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

  // The card with this number, whatever its workspace and board — the dashboard's search by card number
  app.get<{ Params: { id: string } }>('/kanban/cards/:id', async (req, reply) => {
    const id = cardIdOf(req.params.id);
    if (id === null) {
      reply.status(404);
      return { error: 'card_not_found', message: `no card ${JSON.stringify(req.params.id)}` };
    }
    const r = findCard(id);
    if (!r.ok) {
      reply.status(r.status);
      return refusalBody(r);
    }
    const { ok: _ok, ...place } = r;
    return place;
  });

  // A person's instruction card (plan Q1) — lands in todo on the board named (or the only open one · the default one), and a
  // participant of that board claims it
  app.post<{ Params: { ws: string }; Body: { board?: unknown; title?: unknown; why?: unknown; body?: unknown; checklist?: unknown } }>(
    '/workspaces/:ws/kanban/cards',
    async (req, reply) => {
      const b = req.body ?? {};
      const r = createCard({
        ws: req.params.ws,
        board: b.board,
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

  // ─── Boards (plan v4 · step 2c) — a person may create, change, archive and unarchive any board ───

  // The boards of every workspace (step 2d — the workspace picker's counts and the Kanban tab's board list) · no change token
  app.get<{ Querystring: { archived?: string; limit?: string } }>('/kanban/boards', async (req) => {
    const q = req.query ?? {};
    return hubBoards({ includeArchived: q.archived === '1' || q.archived === 'true', limit: q.limit ? Number(q.limit) : undefined });
  });

  // The boards of a workspace with their numbers (waiting first · archived only with ?archived=1, last)
  app.get<{ Params: { ws: string }; Querystring: { archived?: string; limit?: string } }>('/workspaces/:ws/kanban/boards', async (req, reply) => {
    const q = req.query ?? {};
    const r = boardsOf(req.params.ws, { includeArchived: q.archived === '1' || q.archived === 'true', limit: q.limit ? Number(q.limit) : undefined });
    if ('ok' in r && r.ok === false) {
      reply.status(r.status);
      return refusalBody(r);
    }
    return r;
  });

  // A person's board — owner 'user'; participants are agents of the same workspace
  app.post<{ Params: { ws: string }; Body: { name?: unknown; purpose?: unknown; participants?: unknown } }>(
    '/workspaces/:ws/kanban/boards',
    async (req, reply) => {
      const b = req.body ?? {};
      const r = createBoard({ ws: req.params.ws, actor: PERSON, via: 'dashboard', name: b.name, purpose: b.purpose, participants: b.participants, who: whoOf(req) });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      reply.status(201);
      return r;
    },
  );

  // Rename · purpose ('' clears it) · add and remove participants
  app.patch<{ Params: { ws: string; board: string }; Body: { name?: unknown; purpose?: unknown; add?: unknown; remove?: unknown } }>(
    '/workspaces/:ws/kanban/boards/:board',
    async (req, reply) => {
      const b = req.body ?? {};
      const r = updateBoard({
        ws: req.params.ws,
        boardId: req.params.board,
        actor: PERSON,
        via: 'dashboard',
        name: b.name,
        purpose: b.purpose,
        add: b.add,
        remove: b.remove,
        who: whoOf(req),
      });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    },
  );

  // Archive (no card left in doing or review) · unarchive (a person only) — boards are never deleted
  for (const [path, archive] of [
    ['/workspaces/:ws/kanban/boards/:board/archive', true],
    ['/workspaces/:ws/kanban/boards/:board/unarchive', false],
  ] as const) {
    app.post<{ Params: { ws: string; board: string }; Body: { note?: unknown } }>(path, async (req, reply) => {
      const r = setBoardArchived(archive, {
        ws: req.params.ws,
        boardId: req.params.board,
        actor: PERSON,
        via: 'dashboard',
        note: req.body?.note,
        who: whoOf(req),
      });
      if (!r.ok) {
        reply.status(r.status);
        return refusalBody(r);
      }
      return r;
    });
  }
}
