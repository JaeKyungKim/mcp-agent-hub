// 툴 글(제목 · 설명 · 인자 설명)의 영어 표 — 공통(다국어 2단계 · src/i18n/tools) · test/i18n-tools.test.ts 와 scripts/i18n-tools.ts 가 같이 쓴다.
// ⛔ 허브를 띄우지 않는다 — registerAllTools 를 메모리 안 MCP 서버에 걸어 tools/list 를 읽는다(라이브와 같은 등록 길 · 같은 글).
// 인자 경로 = test/i18n-exp/schema-walk.mjs 와 같은 규칙(칸 a · 안쪽 a.b · 배열 항목 a[] · 순서 항목 a[0] · 갈래 a|anyOf0 · 그 밖 a{} · 정의 a#$defs/x)
// — 영어 초안(test/i18n-exp/tools.en.json)이 그 경로로 만들어졌다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { registerAllTools } from '../src/tools/registry';
import { setHubLangForTest, type HubLang } from '../src/i18n/lang';
import { TOOL_TEXT_EN } from '../src/i18n/tools/en';

export interface ToolText {
  title: string | null;
  description: string | null;
  /** 인자 경로 → 설명 */
  args: Record<string, string>;
}
export interface KoToolText {
  _meta?: Record<string, unknown>;
  tools: Record<string, ToolText>;
}

type JsonNode = Record<string, unknown>;

/** JSON Schema 의 description 자리를 경로로 훑는다(schema-walk.mjs 와 같은 규칙 · 읽기만) */
export function walkDescriptions(schema: unknown, visit: (path: string, node: JsonNode) => void, path = ''): void {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return;
  const s = schema as JsonNode & Record<string, any>;
  if (typeof s.description === 'string') visit(path === '' ? '$' : path, s);
  if (s.properties && typeof s.properties === 'object')
    for (const [k, v] of Object.entries(s.properties)) walkDescriptions(v, visit, path ? `${path}.${k}` : k);
  if (Array.isArray(s.prefixItems)) s.prefixItems.forEach((v: unknown, i: number) => walkDescriptions(v, visit, `${path}[${i}]`));
  if (Array.isArray(s.items)) s.items.forEach((v: unknown, i: number) => walkDescriptions(v, visit, `${path}[${i}]`));
  else if (s.items) walkDescriptions(s.items, visit, `${path}[]`);
  for (const key of ['anyOf', 'oneOf', 'allOf'])
    if (Array.isArray(s[key])) s[key].forEach((v: unknown, i: number) => walkDescriptions(v, visit, `${path}|${key}${i}`));
  if (s.additionalProperties && typeof s.additionalProperties === 'object')
    walkDescriptions(s.additionalProperties, visit, `${path}{}`);
  for (const key of ['$defs', 'definitions'])
    if (s[key] && typeof s[key] === 'object')
      for (const [k, v] of Object.entries(s[key])) walkDescriptions(v, visit, `${path}#${key}/${k}`);
}

export interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: unknown;
  annotations?: { title?: string };
}

/** 그 언어로 만든 툴 정의의 tools/list(메모리 안 MCP 서버 · registerAllTools 그대로) + 받은 그대로의 글 */
export async function listTools(lang: HubLang, instructions?: string): Promise<{ tools: ListedTool[]; text: string; instructions: string }> {
  const restore = setHubLangForTest(lang);
  try {
    const server = new McpServer(
      { name: 'mcp-agent-hub', version: '1.0.0' },
      { capabilities: { logging: {} }, ...(instructions === undefined ? {} : { instructions }) },
    );
    registerAllTools(server);
    const c = new Client({ name: 'c', version: '1' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    await c.connect(ct);
    const r = await c.listTools();
    const got = c.getInstructions() ?? '';
    await c.close();
    return { tools: r.tools as ListedTool[], text: JSON.stringify(r), instructions: got };
  } finally {
    restore();
  }
}

/** 툴마다 제목 · 설명 · 인자 설명(경로) */
export function toolTextOf(tools: ListedTool[]): Record<string, ToolText> {
  const out: Record<string, ToolText> = {};
  for (const t of tools) {
    const args: Record<string, string> = {};
    walkDescriptions(t.inputSchema, (p, node) => {
      args[p] = node.description as string;
    });
    out[t.name] = { title: t.title ?? null, description: t.description ?? null, args };
  }
  return out;
}

/** 지금 한국어 원문(test/i18n-exp/tools.ko.json 의 tools 꼴) */
export async function koToolText(): Promise<KoToolText> {
  const { tools } = await listTools('ko');
  return { tools: toolTextOf(tools) };
}

/** 칸 이름 → 한국어 원문(도장을 거는 단위 — `<툴>.title` · `<툴>.description` · `<툴>:<인자 경로>`) */
export function flatKo(ko: KoToolText): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, t] of Object.entries(ko.tools)) {
    if (t.title !== null) out[`${name}.title`] = t.title;
    if (t.description !== null) out[`${name}.description`] = t.description;
    for (const [p, v] of Object.entries(t.args)) out[`${name}:${p}`] = v;
  }
  return out;
}

/** 영어 표의 칸 이름 → 영어(제목은 따로 적은 툴만) */
export function flatEn(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, t] of Object.entries(TOOL_TEXT_EN)) {
    if (t.title !== undefined) out[`${name}.title`] = t.title;
    out[`${name}.description`] = t.description;
    for (const [p, v] of Object.entries(t.args)) out[`${name}:${p}`] = v;
  }
  return out;
}

/** 도장 = 영어가 옮긴 한국어 원문의 sha256 앞 12자 */
export const stampOf = (ko: string) => createHash('sha256').update(ko, 'utf8').digest('hex').slice(0, 12);
export const STAMP_FILE = join(__dirname, 'fixtures', 'i18n-tools.ko-stamp.json');
export const readStamps = (): Record<string, string> => JSON.parse(readFileSync(STAMP_FILE, 'utf8')) as Record<string, string>;

/** 제목은 한글이 없으면 영어 표에 안 적는다(원문 그대로 나간다) — 한글이 있는 제목만 칸이 있어야 한다 */
export const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
export const titleNeedsEnglish = (title: string | null) => title !== null && HANGUL.test(title);

/**
 * 영어 표가 지금 원문과 어긋난 칸 — 빠짐(원문에 있는데 영어 없음) · 남음(원문에 없는 칸) · 낡음(도장 ≠ 지금 원문) · 도장 없음.
 * 제목은 한글이 있을 때만 영어 칸이 필요하다(없으면 원문 제목이 그대로 나간다).
 */
export function driftReport(ko: KoToolText, en = flatEn(), stamps = readStamps()): string[] {
  const k = flatKo(ko);
  const lines: string[] = [];
  for (const [key, v] of Object.entries(k)) {
    const isTitle = key.endsWith('.title');
    if (isTitle && !titleNeedsEnglish(v)) {
      if (key in en) lines.push(`남음 ${key} — 한글 없는 제목은 원문 그대로 나간다(영어 칸을 지운다)`);
      continue;
    }
    if (!(key in en)) lines.push(`빠짐 ${key}`);
    else if (!(key in stamps)) lines.push(`도장 없음 ${key}`);
    else if (stamps[key] !== stampOf(v)) lines.push(`낡음 ${key} — 옮긴 뒤 원문이 바뀌었다(영어를 다시 옮기고 stamp)`);
  }
  for (const key of Object.keys(en)) if (!(key in k)) lines.push(`남음 ${key} — 원문에 없는 칸`);
  for (const key of Object.keys(stamps)) if (!(key in k) || !(key in en)) lines.push(`남은 도장 ${key}`);
  return lines;
}
