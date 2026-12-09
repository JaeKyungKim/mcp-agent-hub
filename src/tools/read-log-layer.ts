// 에이전트 열람 기록 층(사람 로그인 3단계 ② D · src/auth/agent-reads.ts · drizzle/0046) — registry.ts buildToolDefs 의 대리 사슬 맨 안쪽
// (capture 바로 위)에 둔다 = **실행 순서로 가장 바깥**: 모르는 인자 거절(unknown-args.ts) · 응답 예산 가드(response-budget.ts) ·
// 알림 층(notice-layer.ts)을 다 지난 응답으로 판정한다.
//   ① 본문 읽기 툴(READ_TARGET_ARGS 의 키)만 감싼다 — 다른 툴은 받은 핸들러 그대로(같은 객체 · 동작 0)
//   ② 성공 응답에만 적는다 — isError · 오류 봉투(toolErrorCode — 가드의 response_too_large · 모르는 인자 거절 포함)는 안 적는다
//   ③ 응답은 바꾸지 않는다(받은 객체 그대로) · 기록 실패는 agent-reads.ts 가 삼킨다(error 로그 한 줄) · 핸들러의 예외는 그대로 던진다
// 툴 정의는 세션끼리 나눠 쓴다(registry.ts) — 세션별 값은 호출마다 SDK 가 주는 extra.sessionId 로만.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { noteToolRead, READ_TARGET_ARGS } from '../auth/agent-reads';
import { toolErrorCode } from './response-budget';

type ToolResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };
type AnyHandler = (...a: unknown[]) => unknown;

/** 성공 응답인가 — 알림 층(attachNotices)과 같은 판정 */
export function readSucceeded(res: unknown): boolean {
  const r = res as ToolResult | null;
  if (!r || typeof r !== 'object' || r.isError === true || !Array.isArray(r.content) || r.content.length === 0) return false;
  return toolErrorCode(r) === null;
}

/**
 * 핸들러를 감싼다 — 응답이 나온 뒤 성공이면 열람 한 줄.
 * ⚠️ SDK 는 inputSchema 가 없는 툴을 `cb(extra)` 로, 있는 툴을 `cb(args, extra)` 로 부른다(noticeHandler 와 같은 판정).
 */
export function readLogHandler(tool: string, handler: AnyHandler, hasArgs: boolean): AnyHandler {
  return async (...a: unknown[]) => {
    const res = await handler(...a);
    if (readSucceeded(res)) {
      const extra = (hasArgs ? a[1] : a[0]) as { sessionId?: unknown } | undefined;
      noteToolRead(tool, hasArgs ? a[0] : undefined, typeof extra?.sessionId === 'string' ? extra.sessionId : undefined);
    }
    return res;
  };
}

/** registerTool 만 가로채는 서버(withHubNotices 와 같은 꼴) — 본문 읽기 툴만 감싸고 나머지는 원래 서버 그대로 */
export function withAgentReads(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: { inputSchema?: unknown }, handler: AnyHandler) =>
          (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            config,
            Object.hasOwn(READ_TARGET_ARGS, name) ? readLogHandler(name, handler, config?.inputSchema !== undefined) : handler,
          );
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
