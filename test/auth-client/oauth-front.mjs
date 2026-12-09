// 실험용 OAuth 2.1 앞단(격리 허브 앞 · 단독 프로세스) — 권한 서버(AS) + 보호 자원(RS)을 한 포트에.
//   EXP_PORT(4152) · EXP_TARGET(허브 MCP 포트 4150) · EXP_LOG(JSONL) · EXP_ACCESS_TTL_S · EXP_REFRESH_ABS_S(가족 절대 수명)
//   EXP_AUTO_APPROVE=1 이면 /authorize 가 곧바로 redirect_uri 로 code 를 돌려준다(사람 승인 화면 대신).
// 토큰 원문은 로그에 남기지 않는다(sha256 앞 8자 · 종류 · 가족 번호).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import crypto from 'node:crypto';

const PORT = Number(process.env.EXP_PORT || 4152);
const TARGET = Number(process.env.EXP_TARGET || 4150);
const LOG = process.env.EXP_LOG;
const ACCESS_TTL = Number(process.env.EXP_ACCESS_TTL_S || 60) * 1000;
const REFRESH_ABS = Number(process.env.EXP_REFRESH_ABS_S || 300) * 1000;
let AUTO = process.env.EXP_AUTO_APPROVE === '1';
// EXP_TLS_CERT · EXP_TLS_KEY(파일 경로) 가 있으면 https — 데스크톱 앱은 http 로그인 주소를 안 연다(11-03 K1 "https여야 합니다")
const TLS = process.env.EXP_TLS_CERT && process.env.EXP_TLS_KEY ? { cert: fs.readFileSync(process.env.EXP_TLS_CERT), key: fs.readFileSync(process.env.EXP_TLS_KEY) } : null;
// EXP_HOST = 받는 주소(기본 127.0.0.1) · EXP_PUBLIC_HOST = 메타 · 주소에 싣는 호스트(LAN 실험 — 다른 머신의 클라이언트가 닿게 · 11-03 K4 우분투)
const HOST = process.env.EXP_HOST || '127.0.0.1';
const PUBLIC_HOST = process.env.EXP_PUBLIC_HOST || '127.0.0.1';
const BASE = `${TLS ? 'https' : 'http'}://${PUBLIC_HOST}:${PORT}`;
const h8 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
const rnd = () => crypto.randomBytes(32).toString('base64url');
const logRaw = (o) => LOG && fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
const log = logRaw;

const clients = new Map(); // client_id → {redirect_uris}
const codes = new Map(); // code → {client_id, redirect_uri, challenge, exp}
const access = new Map(); // token → {fam, exp}
const refresh = new Map(); // token → {fam, used}
const families = new Map(); // fam → {start, revoked, client_id}
let famSeq = 0;
// EXP_DEVICE_TOKEN = 짝짓기로 받은 기기 토큰 흉내(11-04 K8) — 설정 머리 `Authorization: Bearer` 로 오는 고정 토큰 · 가족 'dev' · 만료 없음 · 회수 = /__exp/revoke-all
//   회수된 기기 토큰의 거절 꼴 = DEVICE_DENY: oauth(401 + resource_metadata — 다른 토큰과 같다) · plain(401 · 안내 머리 없음) · forbidden(403)
let DEVICE_DENY = 'oauth';
if (process.env.EXP_DEVICE_TOKEN) {
  access.set(process.env.EXP_DEVICE_TOKEN, { fam: 'dev', exp: Infinity });
  families.set('dev', { start: Date.now(), revoked: false, client_id: null });
}

const json = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((r) => {
    const c = [];
    req.on('data', (d) => c.push(d));
    req.on('end', () => r(Buffer.concat(c)));
  });
const parseForm = (buf, ct = '') => {
  const s = buf.toString('utf8');
  if (ct.includes('json')) try { return JSON.parse(s); } catch { return {}; }
  return Object.fromEntries(new URLSearchParams(s));
};
const issue = (fam) => {
  const a = rnd();
  const r = rnd();
  access.set(a, { fam, exp: Date.now() + ACCESS_TTL });
  refresh.set(r, { fam, used: false });
  return { access_token: a, token_type: 'Bearer', expires_in: Math.round(ACCESS_TTL / 1000), refresh_token: r };
};
const prm = { resource: `${BASE}/mcp`, authorization_servers: [BASE], bearer_methods_supported: ['header'] };
const asMeta = {
  issuer: BASE,
  authorization_endpoint: `${BASE}/authorize`,
  token_endpoint: `${BASE}/token`,
  registration_endpoint: `${BASE}/register`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
};

const handler = async (req, res) => {
  // 요청을 보낸 주소도 남긴다 — 어느 머신이 등록 · 승인 · 토큰 교환 · MCP 를 했나(LAN 실험)
  const log = (o) => logRaw({ ip: req.socket.remoteAddress, ...o });
  const url = new URL(req.url, BASE);
  const p = url.pathname;
  if (p.startsWith('/.well-known/oauth-protected-resource')) { log({ ev: 'prm', p }); return json(res, 200, prm); }
  if (p.startsWith('/.well-known/oauth-authorization-server') || p.startsWith('/.well-known/openid-configuration')) { log({ ev: 'as_meta', p }); return json(res, 200, asMeta); }
  if (p === '/register' && req.method === 'POST') {
    const b = parseForm(await readBody(req), req.headers['content-type']);
    const id = 'cli_' + crypto.randomBytes(6).toString('hex');
    clients.set(id, { redirect_uris: b.redirect_uris || [] });
    log({ ev: 'register', client: id, redirect_uris: b.redirect_uris, name: b.client_name, auth: b.token_endpoint_auth_method, grants: b.grant_types });
    return json(res, 201, { client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: b.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  }
  if (p === '/authorize') {
    const q = Object.fromEntries(url.searchParams);
    log({ ev: 'authorize', client: q.client_id, redirect_uri: q.redirect_uri, method: q.code_challenge_method, resource: q.resource, scope: q.scope, auto: AUTO, ua: (req.headers['user-agent'] || '').slice(0, 40) });
    if (!clients.has(q.client_id)) return json(res, 400, { error: 'invalid_client' });
    const code = rnd();
    codes.set(code, { client_id: q.client_id, redirect_uri: q.redirect_uri, challenge: q.code_challenge, exp: Date.now() + 120000 });
    const to = `${q.redirect_uri}${q.redirect_uri.includes('?') ? '&' : '?'}code=${encodeURIComponent(code)}&state=${encodeURIComponent(q.state || '')}`;
    if (AUTO) {
      // 브라우저 대신(BROWSER=curl 이 이 주소를 GET 한다) — 서버가 승인하고 클라이언트 콜백을 직접 부른다(사용자 브라우저를 안 띄운다).
      setTimeout(() => fetch(to).then((r) => log({ ev: 'callback', status: r.status }), (e) => log({ ev: 'callback', error: String(e.cause?.code || e.message) })), 300);
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('approved');
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<p>실험 승인 화면</p><a id="ok" href="${to}">승인</a>`);
  }
  if (p === '/token' && req.method === 'POST') {
    const b = parseForm(await readBody(req), req.headers['content-type']);
    if (b.grant_type === 'authorization_code') {
      const c = codes.get(b.code);
      codes.delete(b.code);
      const okPkce = c && crypto.createHash('sha256').update(String(b.code_verifier || '')).digest('base64url') === c.challenge;
      if (!c || c.exp < Date.now() || !okPkce || c.redirect_uri !== b.redirect_uri) {
        log({ ev: 'token', grant: 'code', ok: false, pkce: okPkce });
        return json(res, 400, { error: 'invalid_grant' });
      }
      const fam = ++famSeq;
      families.set(fam, { start: Date.now(), revoked: false, client_id: c.client_id });
      const t = issue(fam);
      log({ ev: 'token', grant: 'code', ok: true, fam, a: h8(t.access_token), r: h8(t.refresh_token), resource: b.resource });
      return json(res, 200, t);
    }
    if (b.grant_type === 'refresh_token') {
      const r = refresh.get(b.refresh_token);
      if (!r) { log({ ev: 'token', grant: 'refresh', ok: false, why: 'unknown', r: h8(b.refresh_token) }); return json(res, 400, { error: 'invalid_grant' }); }
      const f = families.get(r.fam);
      if (r.used) {
        f.revoked = true; // ⭐ 재사용 = 탈취 신호 → 가족 전체 폐기
        log({ ev: 'token', grant: 'refresh', ok: false, why: 'reuse_detected', fam: r.fam, r: h8(b.refresh_token) });
        return json(res, 400, { error: 'invalid_grant', error_description: 'refresh token reuse detected' });
      }
      if (f.revoked) { log({ ev: 'token', grant: 'refresh', ok: false, why: 'family_revoked', fam: r.fam }); return json(res, 400, { error: 'invalid_grant' }); }
      if (Date.now() - f.start > REFRESH_ABS) { log({ ev: 'token', grant: 'refresh', ok: false, why: 'absolute_expired', fam: r.fam }); return json(res, 400, { error: 'invalid_grant', error_description: 'session lifetime ended' }); }
      r.used = true;
      const t = issue(r.fam);
      log({ ev: 'token', grant: 'refresh', ok: true, fam: r.fam, old: h8(b.refresh_token), a: h8(t.access_token), r: h8(t.refresh_token) });
      return json(res, 200, t);
    }
    log({ ev: 'token', grant: b.grant_type, ok: false, why: 'unsupported' });
    return json(res, 400, { error: 'unsupported_grant_type' });
  }
  if (p === '/__exp/auto' && req.method === 'POST') {
    AUTO = url.searchParams.get('on') === '1';
    log({ ev: 'auto', on: AUTO });
    return json(res, 200, { auto: AUTO });
  }
  if (p === '/__exp/revoke-all' && req.method === 'POST') {
    for (const f of families.values()) f.revoked = true;
    log({ ev: 'revoke_all' });
    return json(res, 200, { ok: true });
  }
  if (p === '/__exp/device' && req.method === 'POST') {
    const f = families.get('dev');
    if (f && url.searchParams.has('revoked')) f.revoked = url.searchParams.get('revoked') === '1';
    if (url.searchParams.has('deny')) DEVICE_DENY = url.searchParams.get('deny');
    log({ ev: 'device', revoked: f?.revoked ?? null, deny: DEVICE_DENY });
    return json(res, 200, { revoked: f?.revoked ?? null, deny: DEVICE_DENY });
  }
  if (p.startsWith('/mcp')) {
    const body = await readBody(req);
    let rpc = null;
    try { const j = JSON.parse(body.toString('utf8') || 'null'); rpc = j && !Array.isArray(j) ? j : null; } catch {}
    const auth = req.headers.authorization || '';
    const tok = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const a = tok ? access.get(tok) : null;
    const fam = a ? families.get(a.fam) : null;
    const why = !tok ? 'absent' : !a ? 'unknown' : fam?.revoked ? 'revoked' : a.exp < Date.now() ? 'expired' : null;
    log({ ev: 'mcp', m: req.method, rpc: rpc?.method ?? null, tool: rpc?.params?.name ?? null, a: tok ? h8(tok) : null, fam: a?.fam ?? null, deny: why });
    if (why && a?.fam === 'dev' && DEVICE_DENY !== 'oauth') {
      const message = `hub: 이 기기의 허브 연결이 끝났습니다(${why}) — 사람에게 알리세요 · 다시 짝짓기 = 대시보드 접속 기기 + 그 머신에서 setup-hub-tls.sh --pair`;
      return json(res, DEVICE_DENY === 'forbidden' ? 403 : 401, { jsonrpc: '2.0', error: { code: -32001, message }, id: rpc?.id ?? null });
    }
    if (why) {
      return json(res, 401, { error: 'invalid_token', error_description: why }, {
        'www-authenticate': `Bearer error="invalid_token", error_description="${why}", resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`,
      });
    }
    const headers = { ...req.headers };
    delete headers.authorization;
    const up = http.request({ host: '127.0.0.1', port: TARGET, method: req.method, path: req.url, headers }, (ur) => {
      res.writeHead(ur.statusCode, ur.headers);
      ur.pipe(res);
    });
    up.on('error', () => res.destroy());
    res.on('close', () => up.destroy());
    return up.end(body);
  }
  log({ ev: 'other', m: req.method, p });
  json(res, 404, { error: 'not_found' });
};
const server = TLS ? https.createServer(TLS, handler) : http.createServer(handler);
server.listen(PORT, HOST, () => log({ ev: 'listen', PORT, HOST, BASE, ACCESS_TTL, REFRESH_ABS, AUTO, tls: !!TLS }));
