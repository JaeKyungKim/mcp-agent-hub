// Scenarios REST — the dashboard's side (src/scenarios/wire.ts says what each address takes and answers). Same functions as the agents' tools
// (src/scenarios/store.ts); the session gate and CSRF come from src/auth/gate.ts (access rows). Handlers only parse, call and set the status.
//
// A person lists, runs, captures and archives. There is no address that writes a scenario: that is an agent's, with its tools.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { workspaceExists } from '../../files/store';
import { withLang } from '../../i18n';
import { saveCapture, tooLarge } from '../../scenarios/captures';
import { findVersion, hubScenarios, listScenarios, scenarioDetail, setArchived, type Refusal } from '../../scenarios/store';
import { CAPTURE_MAX_BYTES } from '../../scenarios/wire';
import { clientIpOf } from '../../util/client-ip';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { notModified } from '../change-token';
import { requestLang } from '../req-lang';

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

type ListQuery = { archived?: string };
const withArchived = (q: ListQuery): boolean => q.archived === '1' || q.archived === 'true';

export function registerScenarioRoutes(app: FastifyInstance) {
  // The list of every workspace — `archived=1` adds the archived ones
  app.get<{ Querystring: ListQuery }>('/scenarios', async (req, reply) => {
    const archived = withArchived(req.query);
    if (notModified(req, reply, `hub-scenarios:${archived ? 'all' : 'used'}`, ['scenarios'])) return '';
    return asWritten(reply, hubScenarios({ archived }));
  });

  // The list of one workspace
  app.get<{ Params: { ws: string }; Querystring: ListQuery }>('/workspaces/:ws/scenarios', async (req, reply) => {
    const { ws } = req.params;
    const archived = withArchived(req.query);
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

  // A person captures the moment they see. Its picture comes in the body, so this address alone takes a large one.
  app.post<{ Params: { ws: string; name: string } }>(
    '/workspaces/:ws/scenarios/:name/captures',
    {
      // the picture as base64: at most 3 MB of it are left once the hub has written it anew (./images.ts)
      bodyLimit: CAPTURE_MAX_BYTES,
      // cut off while it was read — everything else goes on to the hub's own handler
      errorHandler: (err, req, reply) => {
        if (err.code !== 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.send(err);
        return withLang(requestLang(req), () => reply.send(refusal(reply, tooLarge())));
      },
    },
    async (req, reply) => {
      const { ws, name } = req.params;
      const r = await saveCapture(ws, name, req.body);
      if (!r.ok) return refusal(reply, r);
      const { fileId, fileName, version, place } = r.reply;
      log(EV.scenarios.captured, { ws, name, version, place, id: fileId, file: fileName, size: r.size, who: whoOf(req) });
      reply.status(201);
      return asWritten(reply, r.reply);
    },
  );
}
