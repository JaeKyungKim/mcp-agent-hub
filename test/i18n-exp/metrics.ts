// stream-json(헤드리스 Claude Code 출력) → 한 실행의 수치. 근거는 출력 줄뿐(대화 파일은 --no-session-persistence 로 안 남긴다).
//   툴 호출(허브 · 그 밖) · 툴 오류(isError · 허브 오류 code · 클라이언트 검증) · API 호출 수 · 토큰(첫 호출 = 프롬프트 크기) · 턴 · 시간 · 인자 글의 한글 비율.
import { readFileSync } from 'node:fs';
import { hangulRatio } from './common';

export interface Call {
  name: string;
  hub: boolean;
  input: unknown;
  isError: boolean;
  /** 허브 오류 본문의 error · 아니면 클라이언트 쪽 꼴(input_validation · permission · mcp_error · other) */
  errorCode: string | null;
  /** 정의를 싣지 않고 불렀다(결과에 UNLOADED_NOTE) */
  unloaded: boolean;
}

export interface RunMetrics {
  init: {
    model: string | null;
    version: string | null;
    mcp: string | null;
    tools: number;
    hubTools: number;
    deferredHint: boolean;
  };
  calls: Call[];
  hubSeq: string[];
  apiCalls: number;
  /** 첫 API 호출의 입력 토큰(새 + 캐시 쓰기 + 캐시 읽기) = 시스템 프롬프트 + 툴 정의 + 과제 글 */
  firstPromptTokens: number | null;
  usage: { input: number; cacheWrite: number; cacheRead: number; output: number };
  result: {
    subtype: string | null;
    isError: boolean;
    numTurns: number | null;
    durationMs: number | null;
    costUsd: number | null;
    text: string;
    denials: number;
  };
  /** 허브 툴에 넣은 사람 글(띄어쓰기가 든 8자 이상)의 한글 비율 · 글자 수 */
  argText: { ratio: number | null; chars: number };
  modelUsage: Record<string, unknown> | null;
}

const FREE_TEXT_MIN = 8;

function freeText(v: unknown, out: string[]): void {
  if (typeof v === 'string') {
    if (v.length >= FREE_TEXT_MIN && /\s/.test(v)) out.push(v);
  } else if (Array.isArray(v)) v.forEach((x) => freeText(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => freeText(x, out));
}

function resultText(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c))
    return c
      .map((x) => (x && typeof x === 'object' && 'text' in x ? String((x as any).text) : ''))
      .join('');
  return '';
}

/** 정의를 싣지 않은 채 부른 툴의 결과에 Claude Code 가 덧붙이는 글(2.1.321) — 이 꼴이면 모델은 그 툴 설명을 안 읽고 불렀다 */
export const UNLOADED_NOTE = "This tool's input schema was not in your prompt when you called it";

export function classifyError(text: string): string {
  const t = text.trim();
  try {
    const j = JSON.parse(t);
    if (j && typeof j.error === 'string') return j.error;
  } catch {}
  // 허브 오류 본문 뒤에 클라이언트가 글을 덧붙인 꼴(UNLOADED_NOTE 등) — 머리의 error 칸을 읽는다
  const head = /^\{\s*"error":\s*"([a-z0-9_]+)"/.exec(t);
  if (head) return head[1];
  if (
    /MCP error -32602|Input validation error|InputValidationError|invalid_type|Invalid input|Expected .* received/i.test(
      t,
    )
  )
    return 'input_validation';
  if (/permission|requires approval|not allowed|was blocked/i.test(t)) return 'permission';
  if (/MCP error|-32\d{3}/.test(t)) return 'mcp_error';
  return 'other';
}

export function parseStream(file: string, serverName: string): RunMetrics {
  const prefix = `mcp__${serverName}__`;
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const m: RunMetrics = {
    init: { model: null, version: null, mcp: null, tools: 0, hubTools: 0, deferredHint: false },
    calls: [],
    hubSeq: [],
    apiCalls: 0,
    firstPromptTokens: null,
    usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 },
    result: {
      subtype: null,
      isError: false,
      numTurns: null,
      durationMs: null,
      costUsd: null,
      text: '',
      denials: 0,
    },
    argText: { ratio: null, chars: 0 },
    modelUsage: null,
  };
  const byId = new Map<string, Call>();
  const seenMsg = new Set<string>();
  const texts: string[] = [];
  for (const line of lines) {
    let ev: any;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === 'system' && ev.subtype === 'init') {
      const tools: string[] = ev.tools ?? [];
      m.init = {
        model: ev.model ?? null,
        version: ev.claude_code_version ?? null,
        mcp: (ev.mcp_servers ?? []).map((s: any) => `${s.name}:${s.status}`).join(',') || null,
        tools: tools.length,
        hubTools: tools.filter((t) => t.startsWith(prefix)).length,
        deferredHint: tools.includes('ToolSearch'),
      };
    } else if (ev.type === 'assistant' && ev.message) {
      const msg = ev.message;
      if (msg.id && !seenMsg.has(msg.id)) {
        seenMsg.add(msg.id);
        m.apiCalls++;
        const u = msg.usage ?? {};
        const inTok =
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0);
        if (m.firstPromptTokens === null) m.firstPromptTokens = inTok;
        // 입력 쪽은 시작 때 정해지므로 여기서 더해 두고(result 가 없을 때의 값) · 출력은 result 의 합계로 덮는다
        m.usage.input += u.input_tokens ?? 0;
        m.usage.cacheWrite += u.cache_creation_input_tokens ?? 0;
        m.usage.cacheRead += u.cache_read_input_tokens ?? 0;
        m.usage.output += u.output_tokens ?? 0;
      }
      for (const b of msg.content ?? []) {
        if (b.type !== 'tool_use') continue;
        const hub = typeof b.name === 'string' && b.name.startsWith(prefix);
        const c: Call = {
          name: hub ? b.name.slice(prefix.length) : b.name,
          hub,
          input: b.input,
          isError: false,
          errorCode: null,
          unloaded: false,
        };
        m.calls.push(c);
        byId.set(b.id, c);
        if (hub) {
          m.hubSeq.push(c.name);
          freeText(b.input, texts);
        }
      }
    } else if (ev.type === 'user' && ev.message) {
      for (const b of ev.message.content ?? []) {
        if (b.type !== 'tool_result') continue;
        const c = byId.get(b.tool_use_id);
        if (!c) continue;
        const text = resultText(b.content);
        if (text.includes(UNLOADED_NOTE)) c.unloaded = true;
        if (b.is_error) {
          c.isError = true;
          c.errorCode = classifyError(text);
        } else {
          // 허브는 isError 를 단다(src/tools/_response.ts) — 그래도 본문 머리가 오류 꼴이면 센다(옛 판 · 다른 길)
          try {
            const j = JSON.parse(text);
            if (j && typeof j.error === 'string' && typeof j.message === 'string') {
              c.isError = true;
              c.errorCode = j.error;
            }
          } catch {}
        }
      }
    } else if (ev.type === 'result') {
      m.result = {
        subtype: ev.subtype ?? null,
        isError: ev.is_error === true,
        numTurns: ev.num_turns ?? null,
        durationMs: ev.duration_ms ?? null,
        costUsd: ev.total_cost_usd ?? null,
        text: typeof ev.result === 'string' ? ev.result : '',
        denials: Array.isArray(ev.permission_denials) ? ev.permission_denials.length : 0,
      };
      m.modelUsage = ev.modelUsage ?? null;
      // 합계는 result 의 것이 정본 — assistant 줄의 usage 는 응답이 시작될 때 찍힌 값이라 출력 토큰이 거의 0 이다(11-14 스모크)
      const u = ev.usage;
      if (u && typeof u.output_tokens === 'number')
        m.usage = {
          input: u.input_tokens ?? 0,
          cacheWrite: u.cache_creation_input_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0,
          output: u.output_tokens,
        };
    }
  }
  const joined = texts.join('\n');
  m.argText = { ratio: hangulRatio(joined), chars: joined.length };
  return m;
}

/** 같은 툴 되풀이 — 허브 호출 수 − 서로 다른 툴 수 · 바로 이어 같은 툴 */
export function repeats(seq: string[]): { extra: number; backToBack: number } {
  let b2b = 0;
  for (let i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) b2b++;
  return { extra: seq.length - new Set(seq).size, backToBack: b2b };
}
