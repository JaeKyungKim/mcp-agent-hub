// 다국어 2단계 앞 조건 실험(리포트 #2374 D6) — 공통: 자리 · 포트 · 격리 허브 · MCP 클라이언트 · 읽기 전용 DB.
// ⛔ 라이브(4000/4001/5173 · hub.db · mcphub-live)는 건드리지 않는다 — 허브는 test/reconnect/hub.ts 의 HubInstance(새 DB · 물려받은 HUB_* 지움 ·
// 라이브 자리면 띄우지 않음)로만 띄운다 · 포트 4160/4161(4150/4151 은 test/auth-client 가 쓴다) · HUB_TLS=off · HUB_HOST=127.0.0.1(로그인 꺼짐).
import { mkdirSync } from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';

export const REPO = resolve(__dirname, '..', '..');
export const HERE = __dirname;
export const RESULTS = join(HERE, 'results');
export const MCP_PORT = Number(process.env.I18N_EXP_MCP_PORT ?? 4160);
export const API_PORT = Number(process.env.I18N_EXP_API_PORT ?? 4161);
export const MCP_URL = `http://127.0.0.1:${MCP_PORT}/mcp`;
/** 원문 — 격리 허브의 tools/list · initialize 에서 extract.ts 가 뽑는다(손으로 고치지 않는다) */
export const KO_JSON = join(HERE, 'tools.ko.json');
/** 영어 초안 — 키 집합은 KO_JSON 과 같아야 한다(check.ts) · I18N_EXP_EN_JSON 은 preload 기계 시험용(가짜 초안) */
export const EN_JSON = resolve(process.env.I18N_EXP_EN_JSON ?? join(HERE, 'tools.en.json'));
export const PRELOAD = join(HERE, 'en-preload.mjs');
export const WALK = join(HERE, 'schema-walk.mjs');

export type Lang = 'ko' | 'en';

export interface ToolText {
  title: string | null;
  description: string | null;
  /** 인자 경로(schema-walk.mjs) → 설명 */
  args: Record<string, string>;
}

export interface Strings {
  _meta?: Record<string, unknown>;
  /** 서버 안내문 틀 — `{rest}` = REST 바탕 주소 · `{cacert}` = https 일 때의 CA 인자(없으면 빈 글) */
  instructions: string;
  tools: Record<string, ToolText>;
}

/** schema-walk.mjs(ESM)를 CJS 쪽에서 — 훑는 규칙은 preload 와 한 곳 */
export async function loadWalk(): Promise<{
  walkDescriptions: (
    s: unknown,
    visit: (path: string, node: Record<string, unknown>) => void,
  ) => void;
  instructionSlots: (original: string) => { rest: string; cacert: string } | null;
  fillInstructions: (template: string, slots: { rest: string; cacert: string }) => string;
}> {
  return import(pathToFileURL(WALK).href);
}

/** 그 포트에 누가 듣고 있나 — 듣고 있으면 이 실험은 띄우지 않는다(남의 허브 · 지난 실행의 찌꺼기) */
export function portBusy(port: number): Promise<boolean> {
  return new Promise((res) => {
    const s = net.connect({ host: '127.0.0.1', port });
    s.once('connect', () => {
      s.destroy();
      res(true);
    });
    s.once('error', () => res(false));
  });
}

export interface StartedHub {
  hub: HubInstance;
  dbPath: string;
  sink: HubLine[];
}

/** 새 DB(drizzle/*.sql)로 격리 허브 하나 — lang 'en' 이면 en-preload 를 싣는다(허브 소스는 그대로) */
export async function startHub(
  dir: string,
  lang: Lang,
  tag: string,
  enJson = EN_JSON,
): Promise<StartedHub> {
  for (const p of [MCP_PORT, API_PORT])
    if (await portBusy(p)) throw new Error(`포트 ${p} 를 누가 쓰고 있다 — 띄우지 않는다`);
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'hub.db');
  makeFreshDb(dbPath, join(REPO, 'drizzle'));
  const env: Record<string, string> = {
    HUB_HOST: '127.0.0.1',
    LOG_DIR: join(dir, 'logs'),
    FEATURE_GUIDE_REPOS: '{}',
  };
  if (lang === 'en') {
    env.NODE_OPTIONS = `--import ${pathToFileURL(PRELOAD).href}`;
    env.EXP_I18N_EN = enJson;
    env.EXP_I18N_LOG = join(dir, 'preload.jsonl');
  }
  const sink: HubLine[] = [];
  const hub = new HubInstance({
    tag,
    repoDir: REPO,
    dbPath,
    filesDir: join(dir, 'files'),
    mcpPort: MCP_PORT,
    apiPort: API_PORT,
    env,
    now: Date.now,
    sink,
  });
  await hub.start();
  return { hub, dbPath, sink };
}

export interface Probe {
  client: Client;
  close: () => Promise<void>;
}

/** 하네스 자신의 MCP 세션(씨앗 · 검사) — 끝낼 때 DELETE /mcp 로 닫는다 */
export async function probe(name = 'i18n-exp-harness'): Promise<Probe> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL));
  const client = new Client({ name, version: '0' });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await transport.terminateSession().catch(() => {});
      await client.close().catch(() => {});
    },
  };
}

/** 툴 하나 — 본문 JSON 을 푼다(허브 툴은 글 덩어리 하나 = JSON) */
export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; body: any }> {
  const r = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content?: { type: string; text?: string }[];
  };
  const text = r.content?.find((c) => c.type === 'text')?.text ?? '';
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { isError: r.isError === true, body };
}

/** 씨앗 툴 — 실패하면 던진다(씨앗이 틀리면 그 칸은 잴 수 없다) */
export async function must(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<any> {
  const r = await call(client, name, args);
  if (r.isError) throw new Error(`씨앗 ${name} 실패: ${JSON.stringify(r.body).slice(0, 400)}`);
  return r.body;
}

/**
 * 그 칸의 조건이 섰나 — 클라이언트가 받는 tools/list(설명 · 인자 설명)와 안내문이 기대한 언어의 글과 바이트까지 같은지.
 * 칸마다 헤드리스를 띄우기 전에 부른다(영어 칸에 preload 가 안 걸렸거나 한국어 칸에 걸렸으면 그 실행은 잴 수 없다).
 */
export async function verifyLang(
  client: Client,
  lang: Lang,
  ko: Strings,
  en: Strings,
): Promise<string[]> {
  const { instructionSlots, fillInstructions, walkDescriptions } = await loadWalk();
  const want = lang === 'en' ? en : ko;
  const bad: string[] = [];
  const { tools } = await client.listTools();
  if (tools.length !== Object.keys(ko.tools).length)
    bad.push(`tools ${tools.length} ≠ ${Object.keys(ko.tools).length}`);
  for (const t of tools) {
    const w = want.tools[t.name];
    if (!w) {
      bad.push(`${t.name}: 기대 글 없음`);
      continue;
    }
    if (t.description !== w.description) bad.push(`${t.name}.description`);
    walkDescriptions(t.inputSchema, (p, node) => {
      if (node.description !== w.args[p]) bad.push(`${t.name}.args[${p}]`);
    });
  }
  const instr = client.getInstructions() ?? '';
  const slots = instructionSlots(instr);
  if (!slots || fillInstructions(want.instructions, slots) !== instr) bad.push('instructions');
  return bad;
}

/** 판정용 — ⛔ 읽기 전용만(허브가 떠 있는 동안 WAL 을 같이 읽는다) */
export function openReadonly(dbPath: string): Database.Database {
  return new Database(dbPath, { readonly: true, fileMustExist: true });
}

/** 글의 한글 비율(한글 음절 · 자모 / 글자 · 숫자 · 기호 빼고) — 인자 값의 언어 */
export function hangulRatio(s: string): number | null {
  const letters = [...s].filter((c) => /\p{L}/u.test(c));
  if (letters.length === 0) return null;
  const ko = letters.filter((c) => /[ᄀ-ᇿ㄰-㆏가-힯]/.test(c)).length;
  return ko / letters.length;
}
