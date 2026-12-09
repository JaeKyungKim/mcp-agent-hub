// 허브 알림 싣기 층(2a-2 ⑤ · docs/DESIGN-auth-2a-2.md 10 절 싣기 ① ~ ④ · Q7) — registry.ts buildToolDefs 의 대리 사슬 맨 안쪽(capture 바로
// 위)에 둔다 = **실행 순서로 가장 바깥**: 모르는 인자 거절(unknown-args.ts) · 응답 예산 가드(response-budget.ts)가 다 본 뒤의 응답에만 붙인다.
//   ① 성공 응답에만 — 툴 오류 봉투(err() · toolErrorCode) · isError · 가드가 바꾼 response_too_large · 모르는 인자 거절에는 안 붙인다
//   ② **둘째 글 덩어리**로 — 첫 덩어리(JSON)는 바이트까지 그대로(오류 판정 toolErrorCode 와 스크립트가 첫 덩어리를 본다)
//   ③ 더해도 한도(REPORT_SAFE_CHARS — 가드와 같은 값) 안일 때만 — 넘으면 이번엔 안 싣고 다음 응답에(실을 수 있는 만큼 오래된 것부터)
//   ④ 세션당 같은 알림 한 번 · 누구에게 = src/auth/notices.ts noticesToDeliver(인증된 세션 · high · 종류마다 싣는 대상 DELIVER_RULE)
//   (옛 ⑤ 로그인 없는 세션의 옮기기 안내 ⓓ = 11-16 #2211 L → 11-20 사람 로그인 3단계 ① 에서 걷음 — 2a-3 강제 뒤 로그인 모드 허브엔 그런 세션이 없다)
// 툴 정의는 세션끼리 나눠 쓴다(registry.ts) — 세션별 상태는 notices.ts 의 sessionId 맵(cleanupSession 에서 지운다) · 세션 로그인은 신원 해석기로.
// ⛔ 던지지 않는다 — 알림 때문에 툴 응답이 깨지면 안 된다(실패 = error 줄 auth.notice_failed · 응답 그대로). 핸들러의 예외는 그대로 던진다.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { markNoticesDelivered, noticeBlock, noticesToDeliver, type HubNotice } from '../auth/notices';
import { resolvePrincipal } from '../auth/principal';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { RESPONSE_SAFE_CHARS, toolErrorCode } from './response-budget';

type ToolResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };
type AnyHandler = (...a: unknown[]) => unknown;

/** 응답의 글 크기 — 가드(response-budget.ts textSize)와 같은 셈(글 덩어리 text 길이의 합) */
function textChars(r: ToolResult): number {
  let n = 0;
  for (const c of r.content ?? []) if (typeof c?.text === 'string') n += c.text.length;
  return n;
}

/**
 * 응답에 이 세션의 알림을 붙인다(둘째 글 덩어리) — 붙일 것이 없거나 못 붙이면 **받은 응답 그대로**(같은 객체).
 * 순수에 가깝다: 읽기 = 세션 로그인 · 열린 알림 / 쓰기 = 세션 맵(실은 것) · 로그 한 줄.
 */
export function attachNotices(res: unknown, sid: string | undefined, tool = '?', limit = RESPONSE_SAFE_CHARS): unknown {
  if (!sid) return res;
  try {
    const r = res as ToolResult | null;
    if (!r || typeof r !== 'object' || r.isError === true || !Array.isArray(r.content) || r.content.length === 0) return res;
    if (toolErrorCode(r) !== null) return res;
    const login = resolvePrincipal({ sessionId: sid }).login;
    const pending = noticesToDeliver(sid, login);
    if (pending.length === 0) return res;
    const size = textChars(r);
    const chosen: HubNotice[] = [];
    for (const n of pending) {
      if (size + noticeBlock([...chosen, n]).length > limit) break;
      chosen.push(n);
    }
    if (chosen.length === 0) return res;
    const ids = chosen.map((n) => n.id);
    markNoticesDelivered(sid, ids);
    log(EV.auth.noticeDelivered, { sid: sid.slice(0, 12), tool, ids: ids.join(',') });
    return { ...r, content: [...r.content, { type: 'text', text: noticeBlock(chosen) }] };
  } catch (e) {
    log(EV.auth.noticeFailed, { what: 'deliver', message: errorMessage(e) });
    return res;
  }
}

/**
 * 핸들러를 감싼다 — 응답이 나온 뒤 알림을 붙인다.
 * ⚠️ SDK 는 inputSchema 가 없는 툴을 `cb(extra)` 로, 있는 툴을 `cb(args, extra)` 로 부른다(guardHandler 와 같은 판정).
 */
export function noticeHandler(tool: string, handler: AnyHandler, hasArgs: boolean, limit = RESPONSE_SAFE_CHARS): AnyHandler {
  return async (...a: unknown[]) => {
    const res = await handler(...a);
    const extra = (hasArgs ? a[1] : a[0]) as { sessionId?: unknown } | undefined;
    return attachNotices(res, typeof extra?.sessionId === 'string' ? extra.sessionId : undefined, tool, limit);
  };
}

/** registerTool 만 가로채는 서버(withResponseBudget 과 같은 꼴) — 나머지는 원래 서버 그대로 */
export function withHubNotices(server: McpServer, limit = RESPONSE_SAFE_CHARS): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: { inputSchema?: unknown }, handler: AnyHandler) =>
          (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            config,
            noticeHandler(name, handler, config?.inputSchema !== undefined, limit),
          );
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
