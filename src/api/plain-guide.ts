// REST 4001 의 평문(HTTP) 갈래 — 옛 설정(http://…:4001)으로 온 요청에 **안내만** 준다(docs/DESIGN-hub-auth.md 0-1 ·
// src/util/dual-port.ts 가 평문 연결을 여기로 넘긴다).
//
// 예외 둘만 HTTP 로 내준다 — 아직 허브 인증서를 믿지 못하는 머신이 처음 받을 것:
//   ① `GET /tls/ca.pem` — 허브 CA(공개 · 응답 머리 `x-hub-ca-sha256`) · `GET /tls/ca.crl` — 폐기 목록(서버 인증서의 폐기 목록
//      주소가 여기다 — Windows curl 이 받아 본다)
//   ② `GET /scripts/setup-hub-tls.sh|.ps1` — 설정 스크립트(인증서 받기 · 지문 대조 · Claude Code 설정 · `?lang=ko|en` = 찍는 글의 언어)
// 그 밖은 전부 426 + 안내 JSON(데이터 0). ⚠️ HTTP 라 바꿔치기될 수 있다 — 스크립트가 지문을 보여 주고 사용자가 허브 PC 의
// 값과 대조한다(안내 글이 그렇게 말한다).
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { httpsGuide, safeHostOf, SETUP_PS1, SETUP_SH } from '../util/https-guide';
import { LANG_VARY, pickLang } from '../util/accept-language';
import { isSafeBase, langParam, renderAgentScript } from '../agent-scripts/catalog';
import { hubLang } from '../i18n/lang';
import { clientIpOf } from '../util/client-ip';
import { log } from '../util/log';
import { EV } from '../util/log-events';

export interface PlainRestInfo {
  mcpPort: number;
  apiPort: number;
  fingerprint: string | null;
  caPem: Buffer | null;
  crl: Buffer | null;
}

const BOOTSTRAP = new Set([SETUP_SH, SETUP_PS1]);
const seen = new Map<string, number>();

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

export function createPlainRestGuide(info: () => PlainRestInfo): RequestListener {
  return (req: IncomingMessage, res: ServerResponse) => {
    const i = info();
    const lang = pickLang(req.headers['accept-language']);
    const g = httpsGuide(req.headers.host, i, lang);
    const ip = clientIpOf(req as unknown as Parameters<typeof clientIpOf>[0]);
    const n = (seen.get(ip) ?? 0) + 1;
    seen.set(ip, n);
    if (n === 1) log(EV.tls.plainRest, { ip, method: String(req.method), path: String(req.url).split('?')[0] });
    const path = String(req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && path === '/tls/ca.pem' && i.caPem) {
      res.writeHead(200, {
        'content-type': 'application/x-pem-file',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        ...(i.fingerprint ? { 'x-hub-ca-sha256': i.fingerprint } : {}),
      });
      res.end(i.caPem);
      return;
    }
    if (req.method === 'GET' && path === '/tls/ca.crl' && i.crl) {
      res.writeHead(200, { 'content-type': 'application/pkix-crl' });
      res.end(i.crl);
      return;
    }
    const m = /^\/scripts\/([a-z0-9.-]+)$/.exec(path);
    if (req.method === 'GET' && m && BOOTSTRAP.has(m[1])) {
      const host = safeHostOf(req.headers.host);
      const base = host ? `https://${host}:${i.apiPort}` : '';
      // 스크립트가 찍는 글의 언어 = ?lang=ko|en › 허브 언어(HTTPS 의 GET /scripts/:file 과 같은 규칙 · Accept-Language 는 안 본다 — 다국어 3단계)
      const query = Object.fromEntries(new URLSearchParams(String(req.url ?? '').split('?')[1] ?? ''));
      const text = host && isSafeBase(base) ? renderAgentScript(m[1], base, langParam(query) ?? hubLang()) : undefined;
      if (text === undefined)
        return json(res, 404, { ...g, detail: lang === 'en' ? `cannot serve ${m[1]} (Host header shape · file)` : `${m[1]} 를 내줄 수 없다(Host 헤더 모양 · 파일)` }, LANG_VARY);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
      res.end(text);
      return;
    }
    json(res, 426, g, { upgrade: 'TLS/1.2, HTTP/1.1', ...LANG_VARY });
  };
}
