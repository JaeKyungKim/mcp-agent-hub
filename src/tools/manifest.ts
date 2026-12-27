/**
 * Tool manifest collector.
 *
 * Each registerXxx() function calls `server.registerTool(name, config, handler)`.
 * We pass a duck-typed fake server to capture those calls and build a
 * serializable manifest — no need to duplicate descriptions in a separate file.
 *
 * Single source of truth = the register functions themselves.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { TOOL_REGISTRARS } from './registry';
import type { HubLang } from '../i18n/lang';
import { withToolLang } from '../i18n/tools';
import { inKo } from '../i18n';

export interface ToolParam {
  name: string;
  type: string;
  description: string | null;
  required: boolean;
  default: unknown | null;
}

export interface ToolMeta {
  name: string;
  title: string | null;
  description: string | null;
  params: ToolParam[];
}

// ─── zod → JSON Schema property → serializable param ──────
// Wrap the input shape as a z.object so zod-to-json-schema yields a single
// schema with `properties` + `required`. Then walk that for per-param info.
interface JsonSchemaProp {
  type?: string | string[];
  description?: string;
  default?: unknown;
  enum?: unknown[];
  items?: { type?: string };
  /** a field that takes one of several shapes (z.union) */
  anyOf?: { type?: string; const?: unknown }[];
}

function serializeInputSchema(schemaObj: Record<string, z.ZodTypeAny> | undefined): ToolParam[] {
  if (!schemaObj || Object.keys(schemaObj).length === 0) return [];
  const obj = z.object(schemaObj);
  // Zod v4 native JSON Schema export
  const json = z.toJSONSchema(obj) as {
    properties?: Record<string, JsonSchemaProp>;
    required?: string[];
  };
  const required = new Set(json.required ?? []);
  return Object.entries(schemaObj).map(([key]) => {
    const prop = json.properties?.[key] ?? {};
    const rawType = prop.type;
    let type: string;
    if (Array.isArray(rawType)) type = rawType.join('|');
    else if (typeof rawType === 'string') type = rawType;
    else if (prop.items?.type) type = `${prop.items.type}[]`;
    else if (prop.anyOf) type = prop.anyOf.map((o) => (o.const === undefined ? (o.type ?? 'unknown') : JSON.stringify(o.const))).join('|');
    else type = 'unknown';
    return {
      name: key,
      type,
      description: prop.description ?? null,
      required: required.has(key),
      default: 'default' in prop ? prop.default ?? null : null,
    };
  });
}

// ─── Capturing fake McpServer ─────────────────────────────
function buildCapturingServer(): { server: McpServer; collected: ToolMeta[] } {
  const collected: ToolMeta[] = [];
  const fake = {
    registerTool(
      name: string,
      config: { title?: string; description?: string; inputSchema?: Record<string, z.ZodTypeAny> },
      _handler: unknown,
    ) {
      collected.push({
        name,
        title: config.title ?? null,
        description: config.description ?? null,
        params: serializeInputSchema(config.inputSchema),
      });
    },
  };
  return { server: fake as unknown as McpServer, collected };
}

// ─── Build once at module load ────────────────────────────
// 언어(다국어 2단계 · src/i18n/tools): ko = 툴 파일의 글 그대로(겹 없음 — 예전과 바이트까지 같다) · en = 영어 표로 바꾼 글.
function build(lang: HubLang): ToolMeta[] {
  const { server, collected } = buildCapturingServer();
  const localized = withToolLang(server, lang);
  // 원문은 늘 한국어로(registry.ts buildToolDefs 와 같은 까닭)
  inKo(() => {
    for (const register of TOOL_REGISTRARS) register(localized);
  });
  return collected;
}

/** 한국어 manifest(정본 · 툴 이름 · /health 툴 수 · 평문 안내 서버가 쓴다) */
export const TOOL_MANIFEST: ToolMeta[] = build('ko');

const byLang: Partial<Record<HubLang, ToolMeta[]>> = { ko: TOOL_MANIFEST };

/** 그 언어의 manifest — 툴 지문(기동 때 허브 언어로 · tool-changes.ts)과 REST /tools(요청 언어)가 쓴다 · 언어마다 한 번 만든다 */
export function toolManifestFor(lang: HubLang): ToolMeta[] {
  return (byLang[lang] ??= build(lang));
}
