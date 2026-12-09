// 실험용 preload(격리 허브에만 · NODE_OPTIONS=--import) — /mcp 요청마다 키 헤더가 왔는지 JSONL 로 남긴다.
// 값은 남기지 않는다: sha256 앞 8자 · 길이 · 펼쳐지지 않은 '${' 가 남았는지만.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';

const LOG = process.env.EXP_HDR_LOG;
const tag = (v) => {
  if (v === undefined) return null;
  const s = Array.isArray(v) ? v.join(',') : String(v);
  return { sha: crypto.createHash('sha256').update(s).digest('hex').slice(0, 8), len: s.length, literal: s.includes('${') };
};
const write = (o) => LOG && fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, ...o }) + '\n');

const orig = http.Server.prototype.emit;
http.Server.prototype.emit = function (ev, req, res) {
  const addr = typeof this.address === 'function' ? this.address() : null;
  const onHub = !process.env.PORT_MCP || (addr && String(addr.port) === process.env.PORT_MCP);
  if (ev === 'request' && onHub && req.url && req.url.startsWith('/mcp')) {
    const h = req.headers;
    const base = {
      m: req.method,
      sid: h['mcp-session-id'] ? h['mcp-session-id'].slice(0, 8) : null,
      auth: tag(h.authorization),
      xkey: tag(h['x-hub-agent-key']),
      ua: (h['user-agent'] || '').slice(0, 60),
    };
    write({ ev: 'req', ...base });
    res.once('finish', () => {
      const b = req.body;
      const one = Array.isArray(b) ? b[0] : b;
      write({ ev: 'end', ...base, status: res.statusCode, rpc: one?.method ?? null, tool: one?.params?.name ?? null });
    });
  }
  return orig.apply(this, arguments);
};
