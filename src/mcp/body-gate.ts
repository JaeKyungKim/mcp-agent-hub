// Port 4000 reads a large request body only for a caller the hub knows (audit #3780 B-3).
//
// MCP_BODY_LIMIT is 16 MB because a report can be that big. The JSON parser used to run before the login door (gateMcp), so anyone who
// could reach the port could make the hub buffer and parse 16 MB per request. Now a body that may be large waits for the token check,
// which needs only the headers. A refused one is never read into memory: the request goes on without a body and the door answers
// exactly as it does for a small one (401 · 503); Node discards the rest of the upload.
// Small bodies keep the old path — no second token check for the everyday calls.
import express from 'express';
import type { Request, RequestHandler } from 'express';

/** Bodies up to this size are read for anyone (initialize · everyday tool calls) */
export const OPEN_BODY_BYTES = 64 * 1024;

/** May this request carry more than OPEN_BODY_BYTES? Unknown length (chunked) and compressed bodies count as large — 64 KB of gzip can unpack to the full limit. */
export function mayBeLarge(headers: Request['headers']): boolean {
  if (headers['transfer-encoding'] !== undefined) return true;
  const length = headers['content-length'];
  if (length === undefined) return false; // no body
  const encoding = headers['content-encoding'];
  if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity') return true;
  return !(Number(length) <= OPEN_BODY_BYTES);
}

/** express.json with the hub's limit, behind the login for large bodies. known = the token check of this request (headers only). */
export function mcpBodyParser(limit: string, known: (req: Request) => boolean): RequestHandler {
  const json = express.json({ limit });
  return (req, res, next) => (mayBeLarge(req.headers) && !known(req) ? next() : json(req, res, next));
}
