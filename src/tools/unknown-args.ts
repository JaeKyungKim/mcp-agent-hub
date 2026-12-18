// 모르는 인자는 이름으로 거절한다 — 모든 툴(registerAllTools 길 · 2026-10-19 anchor #7610 ①).
//
// ■ 왜: 툴 인자 스키마를 raw shape 로 주면 SDK 가 z.object(shape) 로 읽어 **스키마에 없는 칸을 조용히 지운다**. 그래서
//   send_message 에 ref_msg_id 를 넣은 호출이 오류 없이 지나가고 답장 연결만 사라졌다(#7555 · #7571 · #7576 · #7586 에서 null).
//   한 툴만 고치면 같은 꼴이 다른 툴에서 또 난다 — 등록 길 한 곳에서 막는다.
// ■ 어떻게: 파싱만 느슨한 객체(z.looseObject)로 바꿔 여분 칸이 핸들러 앞까지 오게 하고, 핸들러를 부르기 **전에** 이름을 들어
//   거절한다(unknown_arguments · 받는 칸 목록 · 아는 실수면 힌트) — 아무것도 쓰지 않는다. 필수 칸 · 형 검사는 SDK 그대로.
//   알리는 스키마(tools/list)는 additionalProperties: {} 가 붙을 뿐 뜻이 같다(지금도 그 칸이 없어 여분 허용이다 — 10-19 라이브 76 툴 확인).
//   REST /tools 의 manifest 는 TOOL_REGISTRARS 를 가짜 서버로 돌리므로 바뀌지 않는다.
// ■ 로그: `[MCP] Unknown args: tool=… keys=… agent=…` — 칸 이름만(값은 싣지 않는다 · src/mcp/call-peek.ts 경계).
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { peekCall } from '../mcp/call-peek';
import { err } from './_response';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

type AnyHandler = (...a: unknown[]) => unknown;

/** 아는 실수 — 툴 · 칸 → 대신 쓸 길 */
export const UNKNOWN_ARG_HINTS: Readonly<Record<string, Readonly<Record<string, () => string>>>> = {
  send_message: { ref_msg_id: () => tr`답장은 reply_message(ref_msg_id=그 번호) — send_message 는 답장 연결을 만들지 않습니다` },
  // 10-19 17:48 라이브 실제 1건(로그 [MCP] Unknown args: tool=get_report, keys=report_id)
  get_report: { report_id: () => tr`번호로 열 때는 id 칸입니다 — get_report(id=그 번호) · 또는 workspace + name 으로 그 이름의 최신본` },
  // 12-18 옛 이름을 스키마에서 뺐다(include_hidden 과 같은 뜻이던 칸)
  list_reports: { include_closed: () => tr`옛 이름은 받지 않습니다 — 지금 이름은 include_hidden 입니다(같은 뜻)` },
};

/** 아는 실수의 안내(글의 언어 = tr) — 표에 없으면 undefined · 원형의 이름(constructor …)은 칸 이름일 뿐이다 */
function unknownArgHint(tool: string, key: string): string | undefined {
  const t = Object.hasOwn(UNKNOWN_ARG_HINTS, tool) ? UNKNOWN_ARG_HINTS[tool] : undefined;
  return t && Object.hasOwn(t, key) ? t[key]() : undefined;
}

/** raw shape(칸 이름 → zod 스키마의 평범한 객체)인가 — 이미 zod 스키마(객체 · union 등)면 손대지 않는다 */
export function isRawShape(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x) && !('_zod' in x) && !('_def' in x);
}

/**
 * 거절 응답 · 로그에 싣는 모르는 칸 이름의 상한(리포트 #2211 뼈대-4 · 11-14) — 이 거절은 응답 예산 가드가 재기 전에 돌아가 크기 상한이 없었다
 * (키 3,000 → 응답 156,992자 · 로그 한 줄 64,967자). 앞 SHOW 개만 · 이름마다 NAME_MAX 글자(코드포인트)까지 · 넘으면 `unknown_count`(전체 수)를
 * 더 싣는다 — 보통 거절(몇 칸 · 짧은 이름)은 예전과 바이트까지 같다.
 */
export const UNKNOWN_SHOW = 20;
const UNKNOWN_NAME_MAX = 100;
const shortName = (k: string): string => {
  const cps = Array.from(k);
  return cps.length > UNKNOWN_NAME_MAX ? `${cps.slice(0, UNKNOWN_NAME_MAX).join('')}...` : k;
};

export function rejectUnknownArgs(tool: string, accepted: readonly string[], handler: AnyHandler): AnyHandler {
  const allowed = new Set(accepted);
  return async (...a: unknown[]) => {
    const args = a[0];
    if (args && typeof args === 'object' && !Array.isArray(args)) {
      const unknown = Object.keys(args).filter((k) => !allowed.has(k));
      if (unknown.length) {
        const shown = unknown.slice(0, UNKNOWN_SHOW).map(shortName);
        const rest = unknown.length - shown.length;
        const cut = rest > 0 || shown.some((k, i) => k !== unknown[i]);
        const agent = peekCall({ method: 'tools/call', params: { name: tool, arguments: args } }).agent;
        log(EV.mcp.unknownArgs, { tool, keys: `${shown.join(',')}${rest > 0 ? ` (+${rest})` : ''}`, agent });
        const hints = unknown.map((k) => unknownArgHint(tool, k)).filter((h): h is string => !!h);
        return err(
          'unknown_arguments',
          tr`${tool} 는 칸 ${shown.join(' · ')}${rest > 0 ? tr` 외 ${rest}개` : ''} 를 받지 않습니다 — 아무것도 하지 않았습니다. 받는 칸: ${accepted.length ? accepted.join(' · ') : tr`없음`}`,
          {
            unknown: shown,
            ...(cut ? { unknown_count: unknown.length } : {}),
            accepted: [...accepted],
            ...(hints.length ? { hint: hints.join(' / ') } : {}),
          },
        );
      }
    }
    return handler(...a);
  };
}

/** registerTool 만 가로채는 서버 — raw shape 툴은 느슨하게 파싱하고 모르는 칸을 이름으로 거절한다. 나머지는 원래 서버 그대로. */
export function withStrictArgs(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: { inputSchema?: unknown }, handler: AnyHandler) => {
          const shape = config?.inputSchema;
          const strict = isRawShape(shape);
          return (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            strict ? { ...config, inputSchema: z.looseObject(shape as z.ZodRawShape) } : config,
            strict ? rejectUnknownArgs(name, Object.keys(shape), handler) : handler,
          );
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
