import type { FastifyInstance, FastifyRequest } from 'fastify';
import { filesConfig, restBase } from '../../files/store';
import {
  agentScriptIndex,
  availableScripts,
  isSafeBase,
  langParam,
  renderAgentScript,
} from '../../agent-scripts/catalog';
import { currentLang, tr, withLang } from '../../i18n';
import { hubLang } from '../../i18n/lang';

/** 요청이 들어온 호스트로 만든 REST 주소 — 스크립트 안에 들어가므로 모양이 엄격해야 한다(src/agent-scripts/catalog.ts). */
function baseOf(req: FastifyRequest): string {
  return restBase(filesConfig(), `http://${req.headers.host ?? '127.0.0.1'}${req.url}`);
}
const unsafe = (base: string) => ({
  error: tr`허브 주소를 스크립트에 넣을 수 없는 모양이다: ${JSON.stringify(base)} — Host 헤더(또는 HUB_FILES_PUBLIC_BASE)를 확인하세요`,
});

export function registerAgentScriptRoutes(app: FastifyInstance) {
  // ─── GET /scripts ───────────────────────────────────────
  // 허브가 권하는 스크립트 목록 — 무엇·쓰는 법·필요한 것·종료 코드·받을 주소·sha256.
  // 언어(다국어 3단계 · docs/claude/i18n.md) = ?lang=ko|en › 요청 언어(Accept-Language › 허브 언어) — 목록의 글과 항목의 url · sha256 이
  // 같은 언어(url 은 허브 언어가 아니면 ?lang= 를 단다 — 받은 바이트 = sha256). 본문 해시 ETag 는 언어마다 저절로 갈린다(Vary 는 전역 훅).
  app.get('/scripts', async (req, reply) => {
    const base = baseOf(req);
    if (!isSafeBase(base)) {
      reply.status(400);
      return unsafe(base);
    }
    const lang = langParam(req.query) ?? currentLang();
    return withLang(lang, () => agentScriptIndex(base, lang));
  });

  // ─── GET /scripts/:file ─────────────────────────────────
  // 스크립트 본문 — 허브 주소를 요청한 호스트로 채워서. 받은 그대로 `bash <file>` 로 돈다.
  // 스크립트가 찍는 글의 언어 = ?lang=ko|en › 허브 언어(Accept-Language 는 안 본다 — curl 은 안 보내고, 브라우저 언어가 셸 글을 정하지 않게).
  app.get<{ Params: { file: string } }>('/scripts/:file', async (req, reply) => {
    const base = baseOf(req);
    if (!isSafeBase(base)) {
      reply.status(400);
      return unsafe(base);
    }
    const text = renderAgentScript(req.params.file, base, langParam(req.query) ?? hubLang());
    if (text === undefined) {
      reply.status(404);
      return {
        error: `Script ${req.params.file} not found`,
        available: availableScripts().map((s) => s.file),
      };
    }
    reply.header('content-type', 'text/plain; charset=utf-8');
    reply.header('x-content-type-options', 'nosniff');
    return text;
  });
}
