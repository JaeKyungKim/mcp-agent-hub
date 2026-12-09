// 실험용 preload(격리 허브에만) — 허브 프로세스 안에 앞단을 하나 더 연다(허브와 같이 죽고 같이 뜬다 = 재기동이 진짜 포트 닫힘).
//   EXP_FRONT_PORT        앞단 포트(클라이언트는 여기로)
//   EXP_TLS_CERT/KEY      있으면 HTTPS, 없으면 HTTP
//   EXP_REJECT            키(X-Hub-Agent-Key)가 없거나 '${' 그대로일 때: '' 통과 · '401' · '401www'(WWW-Authenticate 붙임) · 'toolerr'(tools/call 만 툴 오류로)
// 요청 본문은 모아서 넘기고(작다), 응답은 흘려보낸다(GET 스트림).
import './hdrlog.mjs';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { isMainThread } from 'node:worker_threads';

const FRONT = process.env.EXP_FRONT_PORT;
const TARGET = process.env.PORT_MCP;
const MODE = process.env.EXP_REJECT || '';
const LOG = process.env.EXP_HDR_LOG;
const note = (o) => LOG && fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, ev: 'front', ...o }) + '\n');

const keyState = (h) => {
  const v = h['x-hub-agent-key'];
  if (v === undefined || v === '') return 'absent';
  if (String(v).includes('${')) return 'client_env_missing';
  return 'present';
};
const guide = (st) => ({
  error: 'machine_not_enrolled',
  reason: st,
  message:
    st === 'client_env_missing'
      ? '이 머신의 Claude Code 설정에 허브 키(HUB_AGENT_KEY)가 없습니다 — MCP 헤더는 있지만 값이 비었습니다.'
      : '이 머신은 허브에 등록되지 않았습니다(키 없음).',
  how: '사용자에게 알려 주세요: 이 머신에서 허브 등록 스크립트를 실행 → 허브 PC 대시보드에서 승인 → Claude Code 재시작.',
});

// NODE_OPTIONS 의 --import 는 허브 안의 다른 스레드에서도 다시 돈다 — 앞단은 메인 스레드에서 한 번만 연다(EADDRINUSE 로 허브가 죽었다).
if (FRONT && isMainThread) {
  const handler = (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const st = keyState(req.headers);
      let rpc = null;
      try {
        const j = JSON.parse(body.toString('utf8') || 'null');
        rpc = j && !Array.isArray(j) ? j : null;
      } catch {}
      if (MODE && st !== 'present') {
        if (MODE === '401' || MODE === '401www') {
          const headers = { 'content-type': 'application/json; charset=utf-8' };
          if (MODE === '401www')
            headers['www-authenticate'] = `Bearer realm="mcphub", error="invalid_token", error_description="machine_not_enrolled"`;
          note({ reject: MODE, m: req.method, rpc: rpc?.method ?? null, st });
          res.writeHead(401, headers);
          res.end(JSON.stringify(guide(st)));
          return;
        }
        if (MODE === 'toolerr' && req.method === 'POST' && rpc?.method === 'tools/call') {
          note({ reject: MODE, m: req.method, rpc: rpc.method, tool: rpc.params?.name, st });
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { content: [{ type: 'text', text: JSON.stringify(guide(st), null, 2) }], isError: true } }));
          return;
        }
      }
      const up = http.request({ host: '127.0.0.1', port: TARGET, method: req.method, path: req.url, headers: req.headers }, (ur) => {
        res.writeHead(ur.statusCode, ur.headers);
        ur.pipe(res);
      });
      up.on('error', () => res.destroy());
      res.on('close', () => up.destroy());
      up.end(body);
    });
  };
  const tls = process.env.EXP_TLS_CERT;
  const srv = tls
    ? https.createServer({ cert: fs.readFileSync(tls), key: fs.readFileSync(process.env.EXP_TLS_KEY) }, handler)
    : http.createServer(handler);
  srv.on('tlsClientError', (e) => note({ tlsClientError: String(e.message).slice(0, 160) }));
  srv.on('error', (e) => note({ frontError: String(e.message).slice(0, 160) }));
  srv.listen(Number(FRONT), '127.0.0.1');
}
