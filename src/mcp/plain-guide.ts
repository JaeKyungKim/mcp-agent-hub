// MCP 4000 의 평문(HTTP) 갈래 — 옛 설정(http://…/mcp)의 클라이언트에게 **안내만** 주는 MCP 서버
// (docs/DESIGN-hub-auth.md 0-1 · src/util/dual-port.ts 가 평문 연결을 여기로 넘긴다).
//
// 왜 MCP 로 답하나: HTTP 오류(401 등)로 끊으면 Claude Code 는 서버를 failed 로 두고 모델은 사유를 거의 못 본다(10-19
// 실측 E1·E2). 연결을 받아 주고 ① 서버 안내문(instructions — 세션 시작 때 모델에게 실린다) 첫 줄과 ② **모든 툴 호출**의
// 툴 오류로 같은 안내를 주면, 모델이 사유와 할 일을 그대로 사용자에게 전한다(10-19 실측 E3·E4).
// ⛔ 데이터는 한 바이트도 주지 않는다 — 툴 이름은 진짜와 같게 보여 주되(모델이 평소 부르던 툴이 "없다"고 헤매지 않게)
//    모든 호출이 안내 오류다. 이 서버는 registerAllTools 를 쓰지 않는다(진짜 툴 표면이 아니다 · 응답 예산 가드 불필요 —
//    안내 글은 짧다).
// 세션 없는 방식(stateless) — 요청마다 서버를 새로 만든다(GET 스트림 405 · 안내에 상태가 필요 없다).
import express from 'express';
import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { toolManifestFor } from '../tools/manifest';
import { tr } from '../i18n';
import { hubLang } from '../i18n/lang';
import { httpsGuide } from '../util/https-guide';
import { LANG_VARY, pickLang } from '../util/accept-language';
import { clientIpOf } from '../util/client-ip';
import { SERVER_INFO } from '../util/build-info';
import { log } from '../util/log';
import { EV } from '../util/log-events';

export interface PlainGuideInfo {
  mcpPort: number;
  apiPort: number;
  fingerprint: string | null;
}

/** 클라이언트 종류 = user-agent 의 첫 토큰(claude-code · undici(mcp-remote — 데스크톱 채팅) · curl …). */
export function uaKind(ua: string | undefined): string {
  const k = String(ua ?? '').split(/[/\s]/)[0].slice(0, 40);
  return k || '(없음)';
}

/** 옛 주소로 온 클라이언트를 **IP · 클라이언트 종류**마다 처음 한 번만 찍는다(로그를 덮지 않게) — 수는 센다.
 *  B3(10-20): IP 마다 한 번이면 한 기계에서 Claude Code 가 먼저 온 뒤 같은 기계의 데스크톱 채팅(mcp-remote)이 옛 주소로 와도
 *  로그에 안 남는다 — 어느 기계의 어느 클라이언트가 아직 옛 주소인지 볼 수 없었다. */
const seen = new Map<string, number>();

export function createPlainMcpGuideApp(info: () => PlainGuideInfo): express.Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/mcp', async (req: Request, res: Response) => {
    // 모델에게 가는 글(서버 안내문 · 툴 오류 · 툴 설명) = 허브 언어(HUB_LANG · 다국어 2단계) — 한국어면 예전과 바이트까지 같다
    const lang = hubLang();
    const g = httpsGuide(req.headers.host, info(), lang);
    const ip = clientIpOf(req);
    const ua = String(req.headers['user-agent'] ?? '');
    const key = `${ip} ${uaKind(ua)}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) {
      const name = (req.body as { params?: { clientInfo?: { name?: unknown } } } | undefined)?.params?.clientInfo?.name;
      const client = typeof name === 'string' ? `, client=${name.slice(0, 80)}` : '';
      log(EV.tls.plainMcp, { ip, client, ua: ua.slice(0, 80) });
    }
    const server = new McpServer(SERVER_INFO, { instructions: g.text });
    const note = tr`⚠️ 허브가 HTTPS 로 옮겼습니다 — 이 연결(옛 http 주소)로는 쓸 수 없습니다. 부르면 설정 안내를 받습니다.`;
    for (const tool of toolManifestFor(lang)) {
      server.registerTool(tool.name, { title: tool.title ?? undefined, description: note }, async () => ({
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ...g, text: undefined, guide: g.text }, null, 2) }],
      }));
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ ...httpsGuide(req.headers.host, info()), detail: (e as Error).message });
    }
  });

  // 세션 없는 서버 — GET 스트림 · DELETE 는 없다. 나머지(/ · /health · 아무 경로)는 안내 JSON(426 Upgrade Required).
  // 이 둘은 브라우저로도 열린다 → 언어 = Accept-Language(위 POST /mcp 는 모델에게 가는 글이라 허브 언어 — HUB_LANG).
  app.all('/mcp', (req: Request, res: Response) => {
    res.status(405).set(LANG_VARY).json(httpsGuide(req.headers.host, info(), pickLang(req.headers['accept-language'])));
  });
  app.use((req: Request, res: Response) => {
    res
      .status(426)
      .set({ upgrade: 'TLS/1.2, HTTP/1.1', ...LANG_VARY })
      .json(httpsGuide(req.headers.host, info(), pickLang(req.headers['accept-language'])));
  });
  return app;
}
