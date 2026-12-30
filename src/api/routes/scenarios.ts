// Scenarios REST — the dashboard's side (src/scenarios/wire.ts says what each address takes and answers). Same functions as the agents' tools
// (src/scenarios/store.ts); the session gate and CSRF come from src/auth/gate.ts (access rows). Handlers only parse, call and set the status.
//
// A person lists, runs and archives. There is no address that writes a scenario: that is an agent's, with its tools.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceExists } from '../../files/store';
import { findVersion, listScenarios, scenarioDetail, setArchived, type Refusal } from '../../scenarios/store';
import { clientIpOf } from '../../util/client-ip';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { notModified } from '../change-token';

const whoOf = (req: FastifyRequest) => `ip=${clientIpOf(req)}, ua=${String(req.headers['user-agent'] ?? '').slice(0, 120)}`;

const refusal = (reply: FastifyReply, r: Refusal) => {
  reply.status(r.status);
  return { error: r.error, message: r.message, ...r.extra };
};

/** As text, not as an object: the hook that puts a Z behind the timestamps of SQLite would do so to a text of the scenario as well */
const asWritten = (reply: FastifyReply, body: object) => {
  reply.type('application/json; charset=utf-8');
  return JSON.stringify(body);
};

export function registerScenarioRoutes(app: FastifyInstance) {
  // The list — `archived=1` adds the archived ones
  app.get<{ Params: { ws: string }; Querystring: { archived?: string } }>('/workspaces/:ws/scenarios', async (req, reply) => {
    const { ws } = req.params;
    const archived = req.query.archived === '1' || req.query.archived === 'true';
    if (workspaceExists(ws) && notModified(req, reply, `scenarios:${ws}:${archived ? 'all' : 'used'}`, ['scenarios'])) return '';
    const r = listScenarios(ws, { archived });
    if (!r.ok) return refusal(reply, r);
    const { ok: _ok, ...list } = r;
    return asWritten(reply, list);
  });

  // One version with everything it takes to run it — the newest, or `version=<n>`. Versions and objects never change, so the scenario's row says
  // whether the answer can have.
  app.get<{ Params: { ws: string; name: string }; Querystring: { version?: string } }>('/workspaces/:ws/scenarios/:name', async (req, reply) => {
    const { ws, name } = req.params;
    const at = findVersion(ws, name, req.query.version);
    if (!at.ok) return refusal(reply, at);
    if (notModified(req, reply, `scenario:${ws}/${name}:${at.number}`, ['scenarios'])) return '';
    const r = scenarioDetail(ws, name, at.number);
    if (!r.ok) return refusal(reply, r);
    const { ok: _ok, ...detail } = r;
    return asWritten(reply, detail);
  });

  // A person puts a scenario away or takes it out again
  app.post<{ Params: { ws: string; name: string }; Body: { archived?: unknown } | null }>('/workspaces/:ws/scenarios/:name/archive', async (req, reply) => {
    const { ws, name } = req.params;
    const r = setArchived(ws, name, req.body?.archived);
    if (!r.ok) return refusal(reply, r);
    log(EV.scenarios.archived, { ws, name, what: r.scenario.archivedAt === null ? 'taken out of the archive' : 'archived', who: whoOf(req) });
    return asWritten(reply, { scenario: r.scenario });
  });
}
