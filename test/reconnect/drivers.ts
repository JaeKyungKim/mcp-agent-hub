// 모델 없는 클라이언트 드라이버(1층) — 사람이 쓰는 클라이언트가 허브에 하는 일을 그대로 한다:
// 붙고(initialize → initialized → GET 스트림), 툴을 부르고, 장애 뒤에 **다음 툴 호출**을 해 본다.
//
//   sdk-raw     공식 SDK 1.28 클라이언트 그대로 — 앱 쪽 복구가 하나도 없다. 전송 계층이 무슨 오류를
//               내는지(onerror)의 기준선이다. Claude Code 같은 앱은 이 오류들을 받아 자기 정책으로 판단한다.
//   sdk-ref     SDK + 규격이 요구하는 것: 세션 id 를 실은 요청이 404 면 **새 세션**(MCP Streamable HTTP ·
//               Session Management — client MUST) + 세션이 없으면 다음 호출 때 새로 붙기. "제대로 만든
//               클라이언트"의 기준선 — **이 열이 ❌ 면 허브(또는 규격)의 문제다.**
//   mcp-remote  데스크톱 앱 채팅이 허브에 붙는 다리(`npx mcp-remote <url>` · 기본 0.15.2 = 10-26 허브 로그의 판 ·
//               4778b26 기준표는 0.14.3 · http 주소면 `--allow-http`). 이 드라이버가 데스크톱 앱 자리(stdio 클라이언트)에 서서
//               실제 mcp-remote 를 자식으로 띄운다.
// HTTPS(--tls): 자식(mcp-remote · Claude Code)은 NODE_EXTRA_CA_CERTS = 시험 CA(셸이 물려준 라이브 CA 를 덮는다) · 시험대 안의
//               sdk 드라이버는 run.ts 가 tls.setDefaultCACertificates 로 시험 CA 를 더한다(내장 fetch 가 그것을 쓴다 · 10-27 실측).
//   cc-<판>     **2층** — 실제 Claude Code 헤드리스(아래 ClaudeCodeDriver). 모델이 툴을 부르므로 칸마다 모델 호출이 든다.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export type DriverKind = 'sdk-raw' | 'sdk-ref' | 'mcp-remote' | `cc-${string}`;

export interface DriverEvent {
  at: number;
  what: string;
}

export interface CallResult {
  ok: boolean;
  startAt: number;
  endAt: number;
  error?: string;
}

/**
 * 호출 박자 — 모델이 끼는 클라이언트는 한 번 부르는 데 수 초가 걸려 1층의 박자(+2초 뒤 5초마다 · 한도 10초)로는
 * 못 잰다. 없으면 1층 박자.
 */
export interface DriverPace {
  /** 기본 호출(장애 전) 하나의 한도 */
  baselineMs: number;
  /** 복구 뒤 호출 하나의 한도 */
  attemptMs: number;
  /** 복구 시각 기준으로 부르는 시각들(ms) — 앞 호출이 길어 시각을 넘기면 끝나자마자 부른다 */
  schedule: number[];
  /** 호출을 보낸 뒤 요청이 선에 실리기까지(모델이 생각하는 시간) — 호출 도중 시점이 응답을 붙잡길 기다리는 한도에 더한다 */
  leadMs: number;
}

export interface Driver {
  readonly kind: DriverKind;
  /** clientInfo.name — 허브 로그의 `Session initialized … client=<이름>` 에서 이 클라이언트를 찾는다(Claude Code 는 못 정한다 — 칸 이름일 뿐) */
  readonly name: string;
  readonly events: DriverEvent[];
  readonly pace?: DriverPace;
  connect(): Promise<void>;
  call(timeoutMs: number): Promise<CallResult>;
  /** 클라이언트가 아직 살아 있나(mcp-remote 프로세스가 죽으면 false — 데스크톱 앱은 되살리지 않는다) */
  alive(): boolean;
  close(): Promise<void>;
}

/** 부르는 툴 — 읽기만 하고 새 DB 에서도 성공한다(인자 없음 = 전체 목록 · 0명). */
const PROBE_TOOL = { name: 'list_agents', arguments: {} };

export function errText(e: unknown): string {
  if (!(e instanceof Error)) return String(e).slice(0, 200);
  const cause = (e as { cause?: { code?: string; message?: string } }).cause;
  const extra = cause?.code ? ` (${cause.code})` : cause?.message ? ` (${cause.message})` : '';
  return `${e.message}${extra}`.replace(/\s+/g, ' ').slice(0, 200);
}

function is404(e: unknown): boolean {
  return e instanceof StreamableHTTPError && e.code === 404;
}

/** GET 스트림을 열다 받은 404 — POST 의 404 도 onerror 로 먼저 오므로(전송이 던지기 전에 알린다) 가려야 한다. */
function isStream404(e: unknown): boolean {
  return is404(e) && (e as Error).message.includes('Failed to open SSE stream');
}

async function callProbe(client: Client, timeoutMs: number): Promise<void> {
  const r = await client.callTool(PROBE_TOOL, undefined, { timeout: timeoutMs });
  if (r.isError) {
    const text = (r.content as { text?: string }[] | undefined)?.[0]?.text ?? '';
    throw new Error(`툴이 isError 로 답했다: ${text.slice(0, 120)}`);
  }
}

export class SdkDriver implements Driver {
  readonly events: DriverEvent[] = [];
  private client: Client | null = null;
  private reinitInFlight: Promise<void> | null = null;

  constructor(
    readonly kind: 'sdk-raw' | 'sdk-ref',
    readonly name: string,
    private readonly url: string,
    private readonly now: () => number,
  ) {}

  private ev(what: string): void {
    this.events.push({ at: this.now(), what });
  }

  async connect(): Promise<void> {
    await this.open('연결');
  }

  private async open(why: string): Promise<void> {
    const transport = new StreamableHTTPClientTransport(new URL(this.url));
    const client = new Client({ name: this.name, version: '1.0.0' });
    client.onerror = (e) => this.onError(client, e);
    client.onclose = () => this.ev('onclose');
    try {
      await client.connect(transport);
    } catch (e) {
      this.ev(`${why} 실패: ${errText(e)}`);
      await client.close().catch(() => {});
      throw e;
    }
    this.client = client;
    this.ev(`${why} → sid=${transport.sessionId?.slice(0, 8)}`);
  }

  private onError(client: Client, e: unknown): void {
    this.ev(`onerror: ${errText(e)}`);
    // 규격: 세션 id 를 실은 요청이 404 면 새 세션을 시작해야 한다. POST 의 404 는 call() 이 받아 다시 부른다 —
    // 여기서도 새 세션을 열면 옛 클라이언트를 닫는 순간 그 호출이 404 대신 "Connection closed" 로 끝난다(시험 1회차에 당함).
    if (this.kind === 'sdk-ref' && client === this.client && isStream404(e))
      this.reinit('GET 404').catch(() => {});
  }

  private reinit(reason: string): Promise<void> {
    if (!this.reinitInFlight) {
      this.reinitInFlight = (async () => {
        const old = this.client;
        this.client = null;
        this.ev(`새 세션 시작(${reason})`);
        await old?.close().catch(() => {});
        await this.open('재초기화');
      })().finally(() => {
        this.reinitInFlight = null;
      });
    }
    return this.reinitInFlight;
  }

  alive(): boolean {
    return true;
  }

  async call(timeoutMs: number): Promise<CallResult> {
    const startAt = this.now();
    try {
      if (this.reinitInFlight) await this.reinitInFlight.catch(() => {});
      if (!this.client) {
        if (this.kind === 'sdk-raw') throw new Error('연결 없음 — SDK 는 스스로 다시 붙지 않는다');
        await this.open('늦은 연결');
      }
      try {
        await callProbe(this.client!, timeoutMs);
      } catch (e) {
        if (this.kind !== 'sdk-ref') throw e;
        if (is404(e)) await this.reinit('POST 404');
        else if (this.reinitInFlight)
          await this.reinitInFlight; // GET 404 가 막 새 세션을 여는 중이었다
        else throw e;
        await callProbe(this.client!, timeoutMs);
      }
      return { ok: true, startAt, endAt: this.now() };
    } catch (e) {
      return { ok: false, startAt, endAt: this.now(), error: errText(e) };
    }
  }

  async close(): Promise<void> {
    const c = this.client;
    this.client = null;
    await c?.close().catch(() => {});
  }
}

export interface McpRemoteInstall {
  proxyJs: string;
  version: string;
}

/**
 * mcp-remote 를 찾는다 — `MCP_REMOTE_PROXY_JS` 가 있으면 그것, 없으면 npx 캐시에서 원하는 판을 찾는다.
 * 판은 **경로로 못박는다**(`npx -y mcp-remote` 는 실행할 때마다 최신을 받을 수 있다). 없으면 null —
 * 그 열은 표에 "없음"으로 남는다(조용히 빠지지 않는다).
 */
export function findMcpRemote(version: string): McpRemoteInstall | null {
  const explicit = process.env.MCP_REMOTE_PROXY_JS;
  const candidates: string[] = explicit ? [explicit] : [];
  const caches = [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'npm-cache', '_npx'),
    join(homedir(), '.npm', '_npx'),
  ].filter((d): d is string => !!d && existsSync(d));
  for (const dir of caches)
    for (const h of readdirSync(dir))
      candidates.push(join(dir, h, 'node_modules', 'mcp-remote', 'dist', 'proxy.js'));
  for (const proxyJs of candidates) {
    if (!existsSync(proxyJs)) continue;
    try {
      const pkg = JSON.parse(readFileSync(join(proxyJs, '..', '..', 'package.json'), 'utf8')) as {
        version?: string;
      };
      if (explicit || pkg.version === version) return { proxyJs, version: pkg.version ?? '?' };
    } catch {}
  }
  return null;
}

/** mcp-remote 명령 인자 — 데스크톱 앱 설정과 같다(`npx -y mcp-remote <url>` · 옛 http 설정만 `--allow-http`). 순수. */
export function mcpRemoteArgs(proxyJs: string, url: string): string[] {
  return [proxyJs, url, ...(url.startsWith('http:') ? ['--allow-http'] : [])];
}

export class McpRemoteDriver implements Driver {
  readonly kind = 'mcp-remote' as const;
  readonly events: DriverEvent[] = [];
  private client: Client | null = null;
  private exited = false;

  constructor(
    readonly name: string,
    private readonly url: string,
    private readonly install: McpRemoteInstall,
    /** mcp-remote 의 인증·상태 폴더 — 클라이언트마다 따로(`MCP_REMOTE_CONFIG_DIR`) */
    private readonly configDir: string,
    private readonly now: () => number,
    /** https 주소일 때 믿을 CA 파일(시험 CA) */
    private readonly opts: { caFile?: string } = {},
  ) {}

  private ev(what: string): void {
    this.events.push({ at: this.now(), what });
  }

  async connect(): Promise<void> {
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      MCP_REMOTE_CONFIG_DIR: this.configDir,
    };
    if (this.opts.caFile) env.NODE_EXTRA_CA_CERTS = this.opts.caFile;
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: mcpRemoteArgs(this.install.proxyJs, this.url),
      env,
      stderr: 'pipe',
    });
    let buf = '';
    transport.stderr?.on('data', (chunk: Buffer | string) => {
      buf += chunk.toString();
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '').trim();
        buf = buf.slice(nl + 1);
        if (line) this.ev(`stderr: ${line.slice(0, 300)}`);
      }
    });
    const client = new Client({ name: this.name, version: '1.0.0' });
    client.onclose = () => {
      if (this.exited) return;
      this.exited = true;
      this.ev('stdio 닫힘 — mcp-remote 종료');
    };
    client.onerror = (e) => this.ev(`onerror: ${errText(e)}`);
    this.client = client;
    try {
      await client.connect(transport, { timeout: 60_000 });
    } catch (e) {
      this.ev(`연결 실패: ${errText(e)}`);
      throw e;
    }
    this.ev('연결(데스크톱 앱 자리 → mcp-remote → 허브)');
  }

  alive(): boolean {
    return this.client !== null && !this.exited;
  }

  async call(timeoutMs: number): Promise<CallResult> {
    const startAt = this.now();
    if (!this.alive())
      return { ok: false, startAt, endAt: startAt, error: 'mcp-remote 가 없다(종료됨)' };
    try {
      await callProbe(this.client!, timeoutMs);
      return { ok: true, startAt, endAt: this.now() };
    } catch (e) {
      return { ok: false, startAt, endAt: this.now(), error: errText(e) };
    }
  }

  async close(): Promise<void> {
    const c = this.client;
    this.exited = true;
    await c?.close().catch(() => {});
  }
}

// ── 2층: 실제 Claude Code 헤드리스 ─────────────────────────────────────────────────────────────────
// 앱의 재접속 정책(재시도 횟수·포기·새 세션)은 SDK 에 없고 앱에만 있다 — 운영에서 실패한 것은 이 층이다(10-08 .115
// 2.1.284 가 6초 재기동 뒤 포기). 모델이 툴을 부르므로 칸마다 모델 호출이 든다(구독 사용량 · 시작 때 인증 방식을 본다).
//   - 판은 **복사해 둔 바이너리**로 못박는다: `claudeCodeDir()/<판>/claude.exe`. 데스크톱 앱 업데이터가 옛 판을 지운다.
//   - 한 칸 = 한 프로세스 = 한 세션. stream-json 으로 지시를 여러 번 보낸다(기본 호출 → 장애 → 복구 뒤 호출들).
//   - 근거 셋: 대화 출력(tool_use · tool_result · is_error) · `--debug-file` 의 MCP 줄 · 중계기가 본 요청·응답.

export interface ClaudeCodeInstall {
  version: string;
  exe: string;
}

/** 판마다 `<여기>/<판>/claude.exe`. 데스크톱 앱 안에서 돌면 AppData 쓰기가 앱 패키지 폴더로 가상화되므로 홈 폴더에 둔다. */
export function claudeCodeDir(): string {
  return (
    process.env.RECONNECT_CC_DIR ?? join(homedir(), '.cache', 'mcphub-reconnect', 'claude-code')
  );
}

/**
 * 자식 Claude Code 의 환경 — 시험대를 띄운 쪽(데스크톱 앱이 띄운 Claude Code 등)이 물려준 `CLAUDE*`·`ANTHROPIC_*`·`MCP_*`
 * 를 지운다. 그대로 두면 자식이 부모의 메시징 소켓·인증 갱신 경로를 쓰거나(CLAUDE_CODE_MESSAGING_* ·
 * CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH) API 키로 과금되거나(ANTHROPIC_API_KEY) 앱이 정한 MCP 설정을 물려받는다.
 * 지운 **이름**은 표 머리에 남긴다(값은 안 남긴다). 원격 기능 플래그는 막지 않는다 — MCP 런타임이 그걸로 갈린다(debug 의
 * `mcp runtime arm`).
 */
export function claudeCodeEnv(): { env: Record<string, string>; stripped: string[] } {
  const env: Record<string, string> = {};
  const stripped: string[] = [];
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(CLAUDE|ANTHROPIC_|MCP_)/.test(k)) stripped.push(k);
    else env[k] = v;
  }
  env.DISABLE_AUTOUPDATER = '1';
  return { env, stripped: stripped.sort() };
}

/** 그 판의 사본을 찾는다 — 그 자리에 다른 판이 있으면 null(조용히 다른 판을 재지 않는다). */
export function findClaudeCode(version: string): ClaudeCodeInstall | null {
  const exe = join(
    claudeCodeDir(),
    version,
    process.platform === 'win32' ? 'claude.exe' : 'claude',
  );
  if (!existsSync(exe)) return null;
  try {
    const out = execFileSync(exe, ['--version'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: claudeCodeEnv().env,
    });
    return out.trim().startsWith(`${version} `) ? { version, exe } : null;
  } catch {
    return null;
  }
}

export interface ClaudeCodeAuth {
  loggedIn: boolean;
  authMethod: string;
  apiProvider: string;
  subscriptionType: string;
}

/** `claude auth status` 를 자식과 같은 환경으로 — 이메일·조직은 돌려주지 않는다. JSON 이 아니면 던진다. */
export function claudeCodeAuth(install: ClaudeCodeInstall): ClaudeCodeAuth {
  let out: string;
  try {
    out = execFileSync(install.exe, ['auth', 'status'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: claudeCodeEnv().env,
    });
  } catch (e) {
    out = String((e as { stdout?: unknown }).stdout ?? ''); // 로그인 안 됐으면 종료 코드가 0 이 아니다
  }
  const j = JSON.parse(out) as Record<string, unknown>;
  return {
    loggedIn: j.loggedIn === true,
    authMethod: String(j.authMethod ?? '?'),
    apiProvider: String(j.apiProvider ?? '?'),
    subscriptionType: String(j.subscriptionType ?? '?'),
  };
}

export interface CcToolCall {
  name: string;
  id: string;
  at: number;
  resultAt?: number;
  isError?: boolean;
  text?: string;
}

export interface CcUsage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface CcTurn {
  n: number;
  sentAt: number;
  endAt?: number;
  subtype?: string;
  toolCalls: CcToolCall[];
  finalText?: string;
  durationMs?: number;
  /** 그 턴의 result 가 준 값(누적인지 턴 몫인지는 판마다 확인 — raw 에 그대로 둔다) */
  usage?: CcUsage;
  costUsd?: number;
  /** 그 턴을 시작할 때 init 이 말한 허브 상태(connected · pending · failed …)와 허브 툴 수 — 모델이 무엇을 볼 수 있었나 */
  hubStatus?: string;
  hubTools?: number;
}

export interface CcInit {
  mcp: string;
  tools: number;
  hubTools: number;
  toolSearch: boolean;
  apiKeySource: string;
  model: string;
}

/** 지시 — 시험대가 박자를 정하므로 모델은 한 번만 부른다(다시 부르기는 시험대의 몫). */
const CC_PROMPT = (n: number) =>
  `허브 연결 시험 ${n}회차입니다. mcp__hub__list_agents 툴을 인자 없이 한 번 부르세요` +
  '(툴 목록에 바로 없으면 툴 검색으로 찾아서). 실패하거나 툴이 없어도 다시 부르지 말고, 결과를 ' +
  '"OK" 또는 "FAIL: <오류 문구 그대로>" 한 줄로만 답하세요.';

/**
 * 재접속 줄 하나 — 2.1.299 부터 사다리(5번) 뒤 **배경 재시도**가 붙었다(10-22 실측: `retrying in the background, up to 8 more
 * times` → 약 27~30초 뒤 `Background reconnect attempt 1/8` 에 복구). 문구는 2.1.310 바이너리에서 읽었다(10-27):
 *   `Reconnect attempt <n> did not connect (<종류>); next in <ms>ms` · `Still failing after <n> attempts` ·
 *   `Reconnect attempts spent; retrying in the background, up to <k> more times` · `Background reconnect attempt <n>/<k>[ skipped: …]` ·
 *   `Background reconnect attempt <n> did not connect (<종류>)` · `Reconnect gave up after <n> attempts: <종류>` · `Reconnected (attempt <n>)`
 * 옛 판(2.1.284 ~ 293)은 `Reconnect gave up after 5 attempts: failed` 로 끝났다. `… still in progress; leaving it to finish` 는
 * 다른 재접속이 도는 중이라는 뜻이라 **끝이 아니다**(final=false).
 * `SSE GET-stream reconnection exhausted; leaving transport up (POST still works)` 는 GET 스트림만 포기하고 전송은 살려 둔다는 뜻이라
 * 재접속이 아니다(10-27 AHW: 침묵 부재 +12분에 두 판 모두 이 줄 뒤 조용 · 사다리 없음 · 끝 포기 줄 없음).
 */
export type CcReconnectStep =
  | { kind: 'transport-closed' }
  | { kind: 'stream-gave-up' }
  | { kind: 'ladder-fail'; n: number; type: string; nextMs?: number }
  | { kind: 'still-failing'; n: number }
  | { kind: 'bg-announce'; max: number }
  | { kind: 'bg-attempt'; n: number; of: number; skipped: boolean }
  | { kind: 'bg-fail'; n: number; type: string }
  | { kind: 'gave-up'; n: number; why: string; final: boolean }
  | { kind: 'reconnected'; n: number };

/** debug 줄의 글(시각 · 수준 뒤) → 재접속 줄이면 그 모양, 아니면 null. 순수. */
export function parseReconnectLine(text: string): CcReconnectStep | null {
  let m: RegExpExecArray | null;
  if (/Closing transport \(max consecutive terminal errors\)/.test(text))
    return { kind: 'transport-closed' };
  if (/SSE GET-stream reconnection exhausted/.test(text)) return { kind: 'stream-gave-up' };
  if ((m = /Background reconnect attempt (\d+) did not connect \(([^)]*)\)/.exec(text)))
    return { kind: 'bg-fail', n: Number(m[1]), type: m[2] };
  if ((m = /Background reconnect attempt (\d+)\/(\d+)( skipped)?/.exec(text)))
    return { kind: 'bg-attempt', n: Number(m[1]), of: Number(m[2]), skipped: !!m[3] };
  if ((m = /Reconnect attempt (\d+) did not connect \(([^)]*)\)(?:; next in (\d+)ms)?/.exec(text)))
    return {
      kind: 'ladder-fail',
      n: Number(m[1]),
      type: m[2],
      ...(m[3] ? { nextMs: Number(m[3]) } : {}),
    };
  if ((m = /Still failing after (\d+) attempts/.exec(text)))
    return { kind: 'still-failing', n: Number(m[1]) };
  if ((m = /retrying in the background, up to (\d+) more times/.exec(text)))
    return { kind: 'bg-announce', max: Number(m[1]) };
  if ((m = /Reconnect gave up after (\d+) attempts(?::\s*(.*))?$/.exec(text))) {
    const why = (m[2] ?? '').trim();
    return { kind: 'gave-up', n: Number(m[1]), why, final: !/another reconnect/.test(why) };
  }
  if ((m = /Reconnected \(attempt (\d+)\)/.exec(text)))
    return { kind: 'reconnected', n: Number(m[1]) };
  return null;
}

export interface CcReconnectEntry {
  at: number;
  step: CcReconnectStep;
}

/** 재접속 줄을 표 근거 한 줄로 — 시각은 장애 기준. 줄이 없으면 null. 순수. */
export function summarizeReconnect(entries: CcReconnectEntry[], faultAt: number): string | null {
  if (!entries.length) return null;
  const t = (at: number) => `+${((at - faultAt) / 1000).toFixed(1)}s`;
  const of = <K extends CcReconnectStep['kind']>(k: K) =>
    entries.filter((e) => e.step.kind === k) as {
      at: number;
      step: Extract<CcReconnectStep, { kind: K }>;
    }[];
  const parts: string[] = [];
  const stream = of('stream-gave-up')[0];
  if (stream) parts.push(`GET 스트림 재연결 포기 ${t(stream.at)}(전송은 살려 둠)`);
  const ladder = of('ladder-fail');
  if (ladder.length)
    parts.push(
      `사다리 실패 ${ladder.length}번(마지막 ${t(ladder.at(-1)!.at)} · ${ladder.at(-1)!.step.type})`,
    );
  const ann = of('bg-announce')[0];
  if (ann) parts.push(`배경 재시도 알림 ${t(ann.at)}(최대 ${ann.step.max})`);
  const bg = of('bg-attempt');
  if (bg.length) {
    const gaps = bg.slice(1).map((e, i) => ((e.at - bg[i].at) / 1000).toFixed(0));
    const skipped = bg.filter((e) => e.step.skipped).length;
    parts.push(
      `배경 시도 ${bg.length}번(${bg.map((e) => `${e.step.n}/${e.step.of} ${t(e.at)}`).join(' · ')}${gaps.length ? ` · 간격 ${gaps.join('·')}초` : ''}${skipped ? ` · 건너뜀 ${skipped}` : ''})`,
    );
  }
  const bgFail = of('bg-fail');
  if (bgFail.length)
    parts.push(
      `배경 실패 ${bgFail.length}번(${[...new Set(bgFail.map((e) => e.step.type))].join('·')})`,
    );
  for (const g of of('gave-up'))
    parts.push(
      `포기 줄 ${t(g.at)}(시도 ${g.step.n} · ${g.step.why || '?'}${g.step.final ? '' : ' · 끝 아님'})`,
    );
  for (const r of of('reconnected')) parts.push(`복구 줄 ${t(r.at)}(시도 ${r.step.n})`);
  return parts.join(' · ');
}

/** 장애 뒤 클라이언트의 재접속 상태 — 조용(부재를 모르거나 이미 다시 붙음) · 재접속 중(사다리 · 배경) · 끝(끝 포기 줄) */
export type ReconnectState = 'quiet' | 'cycling' | 'final';

/**
 * since(장애 시각) 뒤의 재접속 줄로 지금 상태를 가린다. 순수.
 * 전송 닫힘 · 사다리 · 배경 줄 · 끝 아닌 포기면 재접속 중, 그 뒤 `Reconnected` 면 다시 조용, 끝 포기면 끝(그 뒤로는
 * `Reconnected` 만 바꾼다). GET 스트림 포기는 전송을 살려 둔 채라 상태를 안 바꾼다. 침묵 부재(AH120 · AH300 · AHW)의
 * 클라이언트는 요청을 보내기 전까지 부재를 모른다 — 늘 조용하다.
 */
export function reconnectStateSince(
  entries: readonly CcReconnectEntry[],
  since: number,
): ReconnectState {
  let state: ReconnectState = 'quiet';
  for (const e of entries) {
    if (e.at < since) continue;
    const s = e.step;
    if (s.kind === 'reconnected') state = 'quiet';
    else if (s.kind === 'gave-up' && s.final) state = 'final';
    else if (s.kind !== 'stream-gave-up' && state !== 'final') state = 'cycling';
  }
  return state;
}

/** 복구 뒤 재접속을 기다린 끝 — 다시 붙음 · 끝 포기 줄 · 프로세스 종료 · 기한까지 줄 없음 */
export type ReconnectSettle = 'reconnected' | 'gave-up' | 'exited' | 'timeout';

/**
 * 늦은 복구 관찰(2층 긴 장면 · 10-27) — 허브가 돌아온 뒤(since) 클라이언트가 **스스로** 다시 붙거나(연결 줄 · `Reconnected`) 끝 포기
 * 줄을 썼거나 끝날 때까지 기다린다(until 까지). 사다리를 다 쓴 클라이언트는 다음 **배경 시도** 때에야 붙는다 — 10-27 AW 탐침의
 * 간격은 29 ~ 206초였다. 그 사이에 지시를 보내면 늦은 복구를 ❌ 로 센다(옛 박자 +2 · 20 · 45초 · 기한 60초).
 * 끝 포기가 복구 **전**에 났으면(A900 처럼 부재가 배경 재시도보다 길면) 기다리지 않고 바로 돌아온다.
 */
export async function waitReconnectSettled(
  d: Pick<ClaudeCodeDriver, 'pollDebug' | 'connectedSince' | 'alive' | 'reconnectFinal'>,
  since: number,
  until: number,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
): Promise<ReconnectSettle> {
  for (;;) {
    d.pollDebug();
    if (d.connectedSince(since)) return 'reconnected';
    if (!d.alive()) return 'exited';
    if (d.reconnectFinal()) return 'gave-up';
    if (now() >= until) return 'timeout';
    await sleep(500);
  }
}

/** 늦은 복구 관찰의 끝 — ReconnectSettle 에 '조용'(재접속 중이 아니라 기다리지 않음)을 더한 것 */
export type LateWhy = ReconnectSettle | 'quiet';

/**
 * 늦은 복구 관찰(2층 긴 장면) — 복구 시각에 클라이언트가 **재접속 중일 때만** 줄을 기다린다(10-27 본 실행 뒤 고침).
 * 침묵 부재의 클라이언트는 부재를 몰라 줄이 영영 안 나온다 — 기다리면 기한(255초)을 통째로 쓰고 그 시간이 복구 시간처럼
 * 찍혔다(AH120 · AH300 · AHW "✅ +259초" — 시험대의 첫 호출에 1초 안에 다시 붙었다). 조용하면 바로 돌아온다(복구 시각부터
 * 같은 박자로). 끝 포기 · 프로세스 종료면 waitReconnectSettled 가 바로 돌려준다.
 */
export async function observeLate(
  d: Pick<
    ClaudeCodeDriver,
    'pollDebug' | 'connectedSince' | 'alive' | 'reconnectFinal' | 'reconnectState'
  >,
  faultAt: number,
  restoreAt: number,
  until: number,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
): Promise<{ why: LateWhy; at: number }> {
  d.pollDebug();
  if (d.alive() && d.reconnectState(faultAt) === 'quiet') return { why: 'quiet', at: now() };
  const why = await waitReconnectSettled(d, restoreAt, until, now, sleep);
  return { why, at: now() };
}

/** debug 줄 중 근거가 안 되는 것(매 요청마다 반복되는 것) */
const CC_DEBUG_NOISE =
  /No token data found|Node version|Environment: \{|HTTP transport options|Parsed URL|Using loopback|Testing basic HTTP connectivity|HTTP transport created/;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function onLines(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void): void {
  if (!stream) return;
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      if (line.trim()) onLine(line);
    }
  });
}

export class ClaudeCodeDriver implements Driver {
  readonly events: DriverEvent[] = [];
  readonly turns: CcTurn[] = [];
  /** 칸의 사용량 — 토큰은 턴마다 result 의 usage 를 더하고, calls 는 모델 호출(assistant 메시지 id) 수 */
  readonly usage: CcUsage & { calls: number } = {
    calls: 0,
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
  };
  readonly pace: DriverPace = {
    baselineMs: 90_000,
    attemptMs: 45_000,
    schedule: [2_000, 20_000, 45_000],
    leadMs: 30_000,
  };
  init?: CcInit;
  /** 재접속 줄(사다리 · 배경 · 포기 · 복구) — parseReconnectLine */
  readonly reconnect: CcReconnectEntry[] = [];
  /** debug 의 `MCP server "hub": Successfully connected` 시각들(첫 연결 · 재접속 모두) — connectedSince */
  readonly connectedAt: number[] = [];
  /** debug 의 `mcp runtime arm: …` — MCP 클라이언트 구현이 원격 기능 플래그로 갈린다(10-08 2.1.293 = v2 · growthbook) */
  runtimeArm?: string;
  /** Claude Code 가 낸 세션 누적 추정(API 가격 환산 — 구독이면 청구액이 아니다) */
  costUsd?: number;
  private child: ChildProcess | null = null;
  private exited = false;
  private readonly seenMsg = new Set<string>();
  private readonly turnWaiters = new Map<CcTurn, () => void>();
  private hubState: 'connecting' | 'connected' | 'failed' = 'connecting';
  private hubWaiter: (() => void) | null = null;
  private debugPos = 0;
  private debugBuf = '';
  private readonly debugDecoder = new StringDecoder('utf8');
  private debugTimer: NodeJS.Timeout | null = null;

  constructor(
    /** `cc-<판>` */
    readonly kind: DriverKind,
    readonly name: string,
    private readonly url: string,
    private readonly install: ClaudeCodeInstall,
    /** 이 칸의 파일(mcp 설정 · debug 로그) — 결과 폴더 안 */
    private readonly dir: string,
    /** 작업 폴더 — 모든 칸이 같은 빈 폴더를 쓴다(Claude Code 가 `~/.claude.json` 에 폴더마다 항목을 남긴다) */
    private readonly cwd: string,
    private readonly now: () => number,
    private readonly opts: {
      model: string;
      budgetUsd: number;
      arm?: 'v1' | 'v2';
      /** https 주소일 때 믿을 CA 파일(시험 CA) */
      caFile?: string;
    },
  ) {}

  get debugFile(): string {
    return join(this.dir, 'debug.log');
  }

  /**
   * 재접속을 끝냈나 — 끝 포기 줄(`Reconnect gave up …` · 다른 재접속이 도는 중인 것은 빼고)을 썼거나 프로세스가 끝났다.
   * 장면 AW · AHW(끝까지 지켜보기)가 이걸 보고 부재를 끝낸다.
   */
  reconnectFinal(): boolean {
    return this.exited || this.reconnect.some((e) => e.step.kind === 'gave-up' && e.step.final);
  }

  /** 장애(since) 뒤 재접속 상태 — reconnectStateSince(debug 줄만 · 프로세스 종료는 alive 로 본다) */
  reconnectState(since: number): ReconnectState {
    return reconnectStateSince(this.reconnect, since);
  }

  /** t(시험대 시계) 뒤에 허브에 다시 붙었나 — 연결 성공 줄이나 `Reconnected (attempt N)` 줄 */
  connectedSince(t: number): boolean {
    return (
      this.connectedAt.some((a) => a >= t) ||
      this.reconnect.some((e) => e.step.kind === 'reconnected' && e.at >= t)
    );
  }

  /** debug 파일을 지금 읽는다 — 0.2초 타이머를 기다리지 않고(waitReconnectSettled) */
  pollDebug(): void {
    this.readDebug();
  }

  private ev(what: string, at = this.now()): void {
    this.events.push({ at, what });
  }

  async connect(): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(this.cwd, { recursive: true });
    const mcpConfig = join(this.dir, 'mcp.json');
    writeFileSync(
      mcpConfig,
      JSON.stringify({ mcpServers: { hub: { type: 'http', url: this.url } } }, null, 1),
    );
    const args = [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--mcp-config',
      mcpConfig,
      '--strict-mcp-config',
      // 내장 툴은 툴 검색 하나만 — 실제 세션처럼 허브 툴 62개가 **지연 로딩**된다. `--tools ""` 로 두면 툴 검색까지
      // 꺼져 허브 툴 설명 약 8만 토큰이 매 호출 문맥에 통째로 실린다(시범 10-08: 칸 하나 환산 $0.19 — 5배).
      '--tools',
      'ToolSearch',
      '--allowedTools',
      'mcp__hub__list_agents,ToolSearch',
      '--setting-sources',
      'project,local',
      '--no-session-persistence',
      '--debug-file',
      this.debugFile,
      '--model',
      this.opts.model,
      '--max-budget-usd',
      String(this.opts.budgetUsd),
    ];
    const { env } = claudeCodeEnv();
    // MCP 런타임 고정 — 없으면 원격 기능 플래그(tengu_brindle_causeway)가 정한다. 고정하면 debug 에 `(source: env)`
    if (this.opts.arm) env.MCP_SDK_GENERATION = this.opts.arm;
    // 시험 CA — `--setting-sources project,local` 라 사용자 settings 의 CA 는 안 읽힌다 · 셸이 물려준 라이브 CA 를 덮는다
    if (this.opts.caFile) env.NODE_EXTRA_CA_CERTS = this.opts.caFile;
    const child = spawn(this.install.exe, args, {
      cwd: this.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    this.ev(
      `시작(pid ${child.pid}${this.opts.arm ? ` · MCP_SDK_GENERATION=${this.opts.arm}` : ''})`,
    );
    onLines(child.stdout, (l) => this.onStdout(l));
    onLines(child.stderr, (l) => this.ev(`stderr: ${l.slice(0, 300)}`));
    child.stdin?.on('error', () => {}); // 죽은 뒤 쓰면 EPIPE — 종료는 exit 로 안다
    child.on('exit', (code, signal) => {
      this.exited = true;
      this.ev(`프로세스 종료(code=${code}${signal ? ` · ${signal}` : ''})`);
      for (const wake of [...this.turnWaiters.values()]) wake();
      this.hubWaiter?.();
    });
    this.debugTimer = setInterval(() => this.readDebug(), 200);
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(done, 60_000);
      this.hubWaiter = done;
      if (this.hubState !== 'connecting' || this.exited) done();
    });
    this.hubWaiter = null;
    if (this.hubState !== 'connected')
      throw new Error(
        this.exited
          ? 'Claude Code 가 허브에 붙기 전에 끝났다'
          : `허브 첫 연결이 안 됐다(${this.hubState === 'failed' ? '실패 줄' : '60초 안에 연결 줄 없음'})`,
      );
    this.ev('연결(Claude Code → 허브)');
  }

  alive(): boolean {
    return this.child !== null && !this.exited;
  }

  async call(timeoutMs: number): Promise<CallResult> {
    const startAt = this.now();
    const fail = (error: string, endAt = this.now()): CallResult => ({
      ok: false,
      startAt,
      endAt,
      error,
    });
    if (!this.alive()) return fail('Claude Code 가 없다(종료됨)');
    // stream-json 은 지시를 줄 세운다 — 앞 턴이 안 끝난 채 보내면 그 뒤에 돌아 시각이 어긋난다
    const prev = this.turns.at(-1);
    if (prev && prev.endAt === undefined) {
      await this.waitTurn(prev, timeoutMs);
      if (prev.endAt === undefined) return fail('앞 턴이 아직 안 끝났다(시간 초과)');
    }
    const turn: CcTurn = { n: this.turns.length + 1, sentAt: this.now(), toolCalls: [] };
    this.turns.push(turn);
    const msg = {
      type: 'user',
      message: { role: 'user', content: CC_PROMPT(turn.n) },
      parent_tool_use_id: null,
      session_id: '',
    };
    this.child!.stdin!.write(`${JSON.stringify(msg)}\n`);
    this.ev(`턴${turn.n} 보냄`);
    await this.waitTurn(turn, timeoutMs - (this.now() - startAt));
    if (turn.endAt === undefined)
      return fail(
        this.exited
          ? 'Claude Code 가 턴 도중 끝났다'
          : `시간 초과 — ${(timeoutMs / 1000).toFixed(0)}초 안에 턴이 안 끝났다`,
      );
    const calls = turn.toolCalls.filter((c) => /(^|__)list_agents$/.test(c.name));
    // 허브 툴이 아예 없던 턴은 모델 탓이 아니다 — 부를 툴이 없었다(시작 때 못 붙은 세션 · 10-09 C10 에서 모델이 호출 문법을
    // 글로 흉내 냈다). 판정은 같지만(실패) 사유를 갈라 둔다.
    if (calls.length === 0)
      return fail(
        turn.hubTools === 0
          ? `허브 툴 없음(허브 ${turn.hubStatus ?? '?'}) — 모델이 부를 툴이 없었다`
          : `툴을 안 불렀다 — 모델: "${oneLine(turn.finalText ?? '').slice(0, 120)}"`,
        turn.endAt,
      );
    const last = calls.at(-1)!;
    if (last.resultAt === undefined) return fail('툴 결과가 없다', turn.endAt);
    if (last.isError)
      return fail(`툴 오류: ${oneLine(last.text ?? '').slice(0, 160)}`, last.resultAt);
    if (!/"agents"/.test(last.text ?? ''))
      return fail(`허브 응답이 아니다: ${oneLine(last.text ?? '').slice(0, 120)}`, last.resultAt);
    return { ok: true, startAt, endAt: last.resultAt };
  }

  private waitTurn(turn: CcTurn, ms: number): Promise<void> {
    if (turn.endAt !== undefined || this.exited) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.turnWaiters.delete(turn);
        resolve();
      };
      const t = setTimeout(done, Math.max(0, ms));
      this.turnWaiters.set(turn, done);
    });
  }

  private onStdout(line: string): void {
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      this.ev(`stdout(JSON 아님): ${line.slice(0, 200)}`);
      return;
    }
    const at = this.now();
    const turn = this.turns.at(-1);
    if (m.type === 'system' && m.subtype === 'init') {
      const tools: string[] = Array.isArray(m.tools) ? m.tools : [];
      const hub = (Array.isArray(m.mcp_servers) ? m.mcp_servers : []).find(
        (s: { name?: string }) => s.name === 'hub',
      );
      const init: CcInit = {
        mcp: String(hub?.status ?? '없음'),
        tools: tools.length,
        hubTools: tools.filter((t) => t.startsWith('mcp__hub__')).length,
        toolSearch: tools.includes('ToolSearch'),
        apiKeySource: String(m.apiKeySource ?? '?'),
        model: String(m.model ?? '?'),
      };
      if (JSON.stringify(init) !== JSON.stringify(this.init))
        this.ev(
          `init: 허브 ${init.mcp} · 툴 ${init.tools}개(허브 ${init.hubTools}${init.toolSearch ? ' · ToolSearch 있음' : ''}) · apiKeySource=${init.apiKeySource} · ${init.model}`,
          at,
        );
      this.init = init; // 마지막 init — 턴마다의 값은 turn.hubStatus 에
      if (turn && turn.hubStatus === undefined) {
        turn.hubStatus = init.mcp;
        turn.hubTools = init.hubTools;
      }
      return;
    }
    if (m.type === 'system' && m.subtype === 'thinking_tokens') return; // 생각 토큰 추정치 — 근거가 아니다
    if (m.type === 'assistant' && m.message) {
      // 모델 호출 수만 여기서 센다 — 메시지 조각의 usage 는 출력 토큰이 덜 찬 값이다(시범 10-08: 15 vs result 493)
      const id = m.message.id as string | undefined;
      if (id && !this.seenMsg.has(id)) {
        this.seenMsg.add(id);
        this.usage.calls++;
      }
      for (const b of Array.isArray(m.message.content) ? m.message.content : []) {
        if (!turn) continue;
        if (b.type === 'tool_use') {
          turn.toolCalls.push({ name: String(b.name), id: String(b.id), at });
          this.ev(`턴${turn.n}: ${b.name} 부름`, at);
        } else if (b.type === 'text') turn.finalText = String(b.text ?? '');
      }
      return;
    }
    if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
      for (const b of m.message.content) {
        if (b.type !== 'tool_result' || !turn) continue;
        const c = turn.toolCalls.find((x) => x.id === b.tool_use_id);
        const text =
          typeof b.content === 'string'
            ? b.content
            : (Array.isArray(b.content) ? b.content : [])
                .map((x: { text?: string }) => x.text ?? '')
                .join(' ');
        if (c) {
          c.resultAt = at;
          c.isError = b.is_error === true;
          c.text = text.slice(0, 2000);
        }
        this.ev(
          `턴${turn.n}: ${c?.name ?? '?'} ${b.is_error ? '✗' : '✓'} ${oneLine(text).slice(0, 160)}`,
          at,
        );
      }
      return;
    }
    if (m.type === 'result') {
      if (turn && turn.endAt === undefined) {
        turn.endAt = at;
        turn.subtype = String(m.subtype ?? '?');
        turn.durationMs = m.duration_ms;
        // total_cost_usd 는 세션 누적(시범 10-08: 0.171 → 0.189) · usage 는 그 턴 몫
        turn.costUsd = m.total_cost_usd;
        if (typeof m.total_cost_usd === 'number') this.costUsd = m.total_cost_usd;
        const u = m.usage;
        if (u) {
          turn.usage = {
            input: u.input_tokens ?? 0,
            cacheWrite: u.cache_creation_input_tokens ?? 0,
            cacheRead: u.cache_read_input_tokens ?? 0,
            output: u.output_tokens ?? 0,
          };
          this.usage.input += turn.usage.input;
          this.usage.cacheWrite += turn.usage.cacheWrite;
          this.usage.cacheRead += turn.usage.cacheRead;
          this.usage.output += turn.usage.output;
        }
        this.ev(
          `턴${turn.n} 끝(${turn.subtype}${m.is_error ? ' · is_error' : ''} · ${((m.duration_ms ?? 0) / 1000).toFixed(1)}s)`,
          at,
        );
        this.turnWaiters.get(turn)?.();
      }
      return;
    }
    // 그 밖의 줄은 종류만(system 은 내용 앞부분까지) — MCP 상태 변화가 여기 올 수 있다
    this.ev(
      `stdout ${m.type}${m.subtype ? `/${m.subtype}` : ''}${m.type === 'system' ? ` ${oneLine(JSON.stringify(m)).slice(0, 200)}` : ''}`,
      at,
    );
  }

  private readDebug(): void {
    let fd: number;
    try {
      fd = openSync(this.debugFile, 'r');
    } catch {
      return; // 아직 안 생겼다
    }
    try {
      const size = fstatSync(fd).size;
      if (size <= this.debugPos) return;
      const buf = Buffer.alloc(size - this.debugPos);
      const n = readSync(fd, buf, 0, buf.length, this.debugPos);
      this.debugPos += n;
      this.debugBuf += this.debugDecoder.write(buf.subarray(0, n));
    } finally {
      closeSync(fd);
    }
    let nl: number;
    while ((nl = this.debugBuf.indexOf('\n')) >= 0) {
      const line = this.debugBuf.slice(0, nl).replace(/\r$/, '');
      this.debugBuf = this.debugBuf.slice(nl + 1);
      this.onDebug(line);
    }
  }

  private onDebug(line: string): void {
    const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) \[(\w+)\] (.*)$/.exec(line);
    if (!m) return;
    const [, ts, level, text] = m;
    // 줄의 시각을 시험대 시계로 — 0.2초마다 읽으므로 읽은 시각을 쓰면 그만큼 늦다
    const at = this.now() - (Date.now() - Date.parse(ts));
    const arm = /mcp runtime arm: (.+)$/.exec(text);
    if (arm) {
      this.runtimeArm = arm[1];
      this.ev(`debug: ${text}`, at);
      return;
    }
    // 재접속 줄은 머리(`MCP server "hub":`)가 없어도 모은다 — 이 세션의 MCP 서버는 hub 하나뿐이다
    const step = parseReconnectLine(text);
    if (step) this.reconnect.push({ at, step });
    if (!step && (!/MCP server "hub"|\[MCP\]/.test(text) || CC_DEBUG_NOISE.test(text))) return;
    if (/MCP server "hub": Successfully connected/.test(text)) {
      this.connectedAt.push(at);
      if (this.hubState === 'connecting') {
        this.hubState = 'connected';
        this.hubWaiter?.();
      }
    } else if (
      this.hubState === 'connecting' &&
      /MCP server "hub":? .*(connection failed|failed to connect|timed out|error)/i.test(text)
    ) {
      this.hubState = 'failed';
      this.hubWaiter?.();
    }
    this.ev(`debug: ${level === 'DEBUG' ? '' : `${level} `}${text.slice(0, 300)}`, at);
  }

  async close(): Promise<void> {
    const child = this.child;
    if (child && !this.exited) {
      const gone = new Promise((r) => child.once('exit', r));
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      child.stdin?.end(); // 입력이 끝나면 스스로 닫는다(탐침 10-08: 약 10초)
      await Promise.race([gone, wait(15_000)]);
      if (!this.exited) {
        this.ev('15초 안에 안 끝나 kill');
        child.kill();
        await Promise.race([gone, wait(5_000)]);
      }
    }
    if (this.debugTimer) clearInterval(this.debugTimer);
    this.debugTimer = null;
    this.readDebug();
  }
}
