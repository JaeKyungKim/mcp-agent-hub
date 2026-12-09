// 툴 글(제목 · 설명 · 인자 설명)의 언어 — 덧씌우기 표(다국어 2단계 · 리포트 #2374 05 · docs/claude/i18n.md "툴 글").
//
// ⭐ 한국어가 정본 = 툴 파일(src/tools/*)의 글 그대로. ko 면 받은 설정을 **그대로(같은 객체)** 넘긴다 — HUB_LANG 이 없으면 tools/list ·
//   REST /tools · 툴 지문이 바이트까지 예전과 같다(배포 때 hub:tools 알림 0 · 시험 i18n-tools ①).
// en 이면 ./en.ts 의 표로 제목(한글이 있는 것만) · 설명 · 인자 설명을 바꾼 **새 설정** — 핸들러는 같고 스키마는 설명만 다르다(./relabel.ts ·
//   검사 · 기본값 · 칸 순서 그대로). 툴 정의는 기동 때 한 번 만들어 세션끼리 나누므로(src/tools/registry.ts) 이 일도 기동 때 한 번.
// 영어 칸은 한국어 원문의 도장(test/fixtures/i18n-tools.ko-stamp.json)과 짝 — 원문을 고치면 시험이 그 칸을 가리킨다(영어가 옛 뜻으로 남지
//   않게 · 손질 = scripts/i18n-tools.ts drift · stamp).
// ⛔ 표에 없는 툴 · 칸은 원문(한국어) 그대로 나간다 — 시험이 빠짐을 잡는다(새 툴 = 영어 칸 + 도장).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';

import type { HubLang } from '../lang';
import { TOOL_TEXT_EN } from './en';
import { relabelShape } from './relabel';

export { TOOL_TEXT_EN, type ToolTextEn } from './en';

interface ToolConfig {
  title?: string;
  description?: string;
  inputSchema?: Readonly<Record<string, z.ZodType>>;
}

/** 그 언어의 툴 설정 — ko 면 같은 객체 · en 이면 글만 바꾼 새 객체(표에 없는 툴은 같은 객체) */
export function localizeToolConfig<C extends ToolConfig>(name: string, config: C, lang: HubLang): C {
  if (lang === 'ko') return config;
  const en = TOOL_TEXT_EN[name];
  if (!en) return config;
  const next: C = { ...config };
  if (en.title !== undefined) next.title = en.title;
  if (config.description !== undefined) next.description = en.description;
  if (config.inputSchema && Object.keys(en.args).length > 0)
    next.inputSchema = relabelShape(config.inputSchema, en.args, name);
  return next;
}

/** registerTool 에 그 언어의 설정을 넘기는 겹 — ko 면 받은 서버 그대로(겹을 씌우지 않는다) */
export function withToolLang(server: McpServer, lang: HubLang): McpServer {
  if (lang === 'ko') return server;
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: ToolConfig, handler: unknown) =>
          (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            localizeToolConfig(name, config, lang),
            handler,
          );
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
