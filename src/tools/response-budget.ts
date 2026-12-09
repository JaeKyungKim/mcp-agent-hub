// MCP 툴 응답 예산 — **클라이언트가 그대로 싣지 못할 크기를 보내지 않는다**(2026-10-15 · 보안·운영 비교 #1117 ③).
//
// ── 왜 (2026-10-15 라이브 DB 사본에서 읽기 툴을 실제 핸들러로 불러 잰 값 · 크기 = `ok()` 가 pretty-print 한 문자 수) ──
//   read_messages(last_n=0)   120명 중 31명이 4만 자 초과 · 최대 4,734,530자
//   read_messages(last_n=20)  20명 초과 · 최대 158,511자        (last_n=5 도 2명 · 68,865자)
//   get_flow_graph            12 워크스페이스 중 3 · 최대 1,565,169자
//   list_report_versions      판 125개 name 이 594,371자 (제목 평균 4,289자 · 최대 34,744자)
//   list_reports(기본 limit)  2 워크스페이스 · 최대 87,692자
//   list_agents(전체)         96,446자
// 경계 실측은 `src/reports/store.ts` 의 REPORT_SAFE_CHARS 주석(09-10 그때 판 = 49,728 성공 · 60,695 거부 — 거부되면 호출자는
// **아무것도 못 받았다** · 0건과도 다르다 / 11-12 Claude Code 2.1.321 = 5만 자를 넘으면 거부 대신 파일로 돌리고 자리만 알린다).
// 그래서 툴마다 따로 맞춘 곳(get_report · get_context · list_entries · get_machines 기간 이력 · get_message)이 있었는데,
// 따로 만들다 보니 빠진 곳이 위 표다.
//
// ── 두 겹 ─────────────────────────────────────────────────────────────────────
//   ① 자주 불리는 툴은 **스스로 맞춘다**(받을 수 있는 만큼 + 이어 받는 법) — read_messages · list_reports ·
//      list_report_versions · list_agents · 한 건짜리 읽기(아래 fitRecord · fitWindow — 2026-10-23).
//      한도 안이면 **예전과 바이트까지 같은 응답**(되던 호출은 그대로).
//   ② 그래도 넘는 응답은 이 가드가 **보내기 전에** `response_too_large` 오류로 바꾼다(좁히는 법 + 크기).
//      모든 툴에 걸린다(`registerAllTools`) — 새 툴이 한도를 잊어도 "클라이언트 문턱을 넘겨 본문이 안 실림"은 없다.
//      오류는 늘 한도 안이다(크기·한도·안내 몇 줄).
//      ⚠️ 가드는 핸들러 **뒤**에 잰다 — 쓰기 툴(`tool-effects.ts`)이면 이미 쓴 뒤라, 좁혀 다시 부르라 대신
//      "다시 부르지 말고 먼저 확인하라" + `write_may_have_committed`(2026-10-23 · create_entry #873).
// ⛔ 가드는 **잘라서 보내지 않는다** — 툴이 무엇을 잘라야 이어 받을 수 있는지 모르기 때문이다(JSON 을 반으로
//    자르면 깨진다). 자르는 것은 그 툴의 몫(①)이다.
// ⚠️ 한도는 불변식이 아니라 **클라이언트에 대한 사실**이다 — get_report 와 같은 값(`REPORT_SAFE_CHARS` env).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { REPORT_SAFE_CHARS, renderedSize } from '../reports/store';
import { peekCall } from '../mcp/call-peek';
import { err } from './_response';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';
import { splitsPair } from '../util/surrogate';
import { isWriteTool, VERIFY_HINTS, GENERIC_VERIFY_HINT } from './tool-effects';
import { tr } from '../i18n';

export { renderedSize };
export const RESPONSE_SAFE_CHARS = REPORT_SAFE_CHARS;

/**
 * 목록을 줄일 때 긴 글(제목·역할 설명)을 남기는 길이 — **정본**(리포트 #2211 §06 · 묶음 G2): list_entries 의 요약 머리(ENTRY_SUMMARY_HEAD ·
 * 소유자 10-10 "요약 160자") · 엔트리 한 건의 항목 머리(FIT_ITEM_HEAD) · 실행 히스토리의 리포트 제목(TITLE_HEAD)이 여기서 가져간다.
 */
export const ROW_TEXT_HEAD = 160;

/** 코드포인트 단위로 앞 n자 — 서로게이트 쌍(이모지)을 반으로 자르지 않는다. 잘랐으면 끝에 '…'. */
export function headText(s: string | null | undefined, n = ROW_TEXT_HEAD): string | null {
  if (s == null) return s ?? null;
  const chars = [...s];
  return chars.length > n ? chars.slice(0, n).join('') + '…' : s;
}

/**
 * 1..n 중 `fits(k)` 가 참인 가장 큰 k(앞에서 k 개를 실을 때). 하나도 안 맞으면 0.
 * fits 는 k 에 대해 단조(k 가 커지면 커지기만)라고 본다 — 앞에서부터 싣는 목록은 그렇다. 이분 탐색.
 */
export function largestFitting(n: number, fits: (k: number) => boolean): number {
  if (n <= 0 || !fits(1)) return 0;
  let lo = 1;
  let hi = n;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface ShapedRows {
  mode: 'full' | 'rows';
  /** 예전 응답의 크기 — 모드 판정의 근거(응답의 rendered_size) */
  fullSize: number;
  /** rows 모드에서 실은 줄 수 */
  k: number;
  payload: unknown;
}

/**
 * 목록 툴의 공통 모양 — list_entries(`src/entries/list.ts`)와 같은 규약:
 *   ① 예전 응답(`legacy`)이 한도 안이면 **그대로**(바이트까지 같다 — 되던 호출은 그대로 된다).
 *   ② 넘으면 줄인 줄(긴 글은 앞부분만)로 `build(k, fullSize)` — 앞 k 줄이 한도 안에 드는 가장 큰 k.
 *   ③ 최소 1줄 — 0줄이면 이어 받기(next_before_id)가 제자리를 돈다. 1줄도 넘치면 바깥 가드가 막는다.
 * 순수 함수 — 무엇을 고르는지(필터·순서·limit)는 호출자 몫이고 여기서는 "얼마나 싣나"만 정한다.
 */
export function shapeRows(a: {
  legacy: unknown;
  n: number;
  build: (k: number, fullSize: number) => unknown;
  limit?: number;
}): ShapedRows {
  const limit = a.limit ?? RESPONSE_SAFE_CHARS;
  const fullSize = renderedSize(a.legacy);
  if (fullSize <= limit) return { mode: 'full', fullSize, k: a.n, payload: a.legacy };
  const k = Math.max(1, largestFitting(a.n, (k) => renderedSize(a.build(k, fullSize)) <= limit));
  return { mode: 'rows', fullSize, k, payload: a.build(k, fullSize) };
}

// ── 한 건짜리 응답(2026-10-23 · 백로그 #1431 §01 ①) ─────────────────────────────────────────────
// 목록이 아니라 한 건을 돌려주는 읽기 툴(get_feature_guide · get_tech · get_context · get_context_snapshot · get_message)은
// 긴 글 칸이나 글 창(max_chars 상한 100,000 > 응답 한도) 하나로 한도를 넘을 수 있다 — fitEntry(src/entries/fit.ts)와 같은 결로 맞춘다.

/** 맨 위 글 칸을 남기는 길이 — **정본**(엔트리 요약 FIT_SUMMARY_HEAD 가 여기서 가져간다 · #2211 §06 G2). 배열 항목 · 항목 안의 글은 ROW_TEXT_HEAD. */
export const FIT_TEXT_HEAD = 1000;

/** 한 건짜리 응답에서 줄여도 되는 긴 글 칸 — 맨 위 칸 이름 · 객체 배열이면 항목 안에서 줄일 칸(나머지 — 경로 · id — 는 그대로). */
export interface LongField {
  key: string;
  itemKeys?: readonly string[];
}

export interface FittedRecord {
  mode: 'full' | 'head' | 'sizes';
  /** 예전 응답의 크기(응답의 rendered_size) */
  fullSize: number;
  payload: unknown;
}

function headField(v: unknown, f: LongField): unknown {
  if (typeof v === 'string') return headText(v, FIT_TEXT_HEAD);
  if (!Array.isArray(v)) return v;
  return v.map((x) => {
    if (typeof x === 'string') return headText(x);
    if (!f.itemKeys || x == null || typeof x !== 'object' || Array.isArray(x)) return x;
    const o = { ...(x as Record<string, unknown>) };
    for (const k of f.itemKeys) if (typeof o[k] === 'string') o[k] = headText(o[k] as string);
    return o;
  });
}

/**
 * 한 건짜리 읽기 응답을 받을 수 있는 크기로 — fitEntry 와 같은 결:
 *   ① 예전 응답(`legacy`)이 한도 안이면 **그대로**(바이트까지 같다)
 *   ② 넘으면 `fields` 칸만 앞부분(글 FIT_TEXT_HEAD자 · 배열 항목 · 항목 안의 글 ROW_TEXT_HEAD자 · 코드포인트 단위) +
 *      `too_large` · `rendered_size` · `limit` · `field_sizes`(칸마다 원래 크기) · `note`(나머지를 받는 법 = `rest`)
 *   ③ 그래도 넘으면(항목이 수천 개) 글 칸은 앞부분 · 목록 칸은 (앞부분으로도) 큰 것부터 하나씩 null + 크기만 —
 *      들어가면 멈춘다(원인인 칸만 빈다). 다 비워도 넘으면 바깥 가드가 막는다.
 * 순수 함수 — 무엇을 돌려주는지는 그대로 두고 얼마나 싣는지만 정한다.
 */
export function fitRecord(a: {
  legacy: Record<string, unknown>;
  fields: readonly LongField[];
  /** 안내문의 주어 — 예: '이 기능 가이드' */
  what: string;
  /** 전문을 받는 법 — 예: '대시보드 Guides 탭' */
  rest: string;
  limit?: number;
}): FittedRecord {
  const limit = a.limit ?? RESPONSE_SAFE_CHARS;
  const fullSize = renderedSize(a.legacy);
  if (fullSize <= limit) return { mode: 'full', fullSize, payload: a.legacy };
  const sizes = Object.fromEntries(a.fields.map((f) => [f.key, JSON.stringify(a.legacy[f.key] ?? null).length]));
  const shaped = (patch: Record<string, unknown>, how: string) =>
    withBudgetMarks(
      a.legacy,
      patch,
      { too_large: true, rendered_size: fullSize, limit, field_sizes: sizes },
      tr`${a.what}는 통째로 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — ${how}` +
        tr`(field_sizes = 칸마다 원래 크기). 저장된 내용은 그대로입니다 — 전문은 ${a.rest}.`,
    );
  const headed = shaped(
    Object.fromEntries(a.fields.map((f) => [f.key, headField(a.legacy[f.key], f)])),
    tr`긴 글 칸만 앞부분을 실었습니다(글 ${FIT_TEXT_HEAD.toLocaleString()}자 · 목록 항목 ${ROW_TEXT_HEAD}자)`,
  );
  if (renderedSize(headed) <= limit) return { mode: 'head', fullSize, payload: headed };
  // ③ 목록 칸을 **앞부분으로도 큰 것부터 하나씩** 비운다 — 원인인 칸만 비고 나머지(경로 · 자식 feature_key 같은 목록)는 남는다
  const patch: Record<string, unknown> = Object.fromEntries(a.fields.map((f) => [f.key, headField(a.legacy[f.key], f)]));
  const lists = a.fields
    .filter((f) => Array.isArray(a.legacy[f.key]))
    .map((f) => ({ key: f.key, size: JSON.stringify(patch[f.key]).length }))
    .sort((x, y) => y.size - x.size);
  const emptied: string[] = [];
  let bare = headed;
  for (const l of lists) {
    patch[l.key] = null;
    emptied.push(l.key);
    bare = shaped(
      { ...patch },
      tr`앞부분으로도 넘어 글 칸은 앞 ${FIT_TEXT_HEAD.toLocaleString()}자 · 목록 칸 ${emptied.join(' · ')} 은 비우고 크기만 실었습니다(큰 것부터 · 나머지 목록은 앞부분)`,
    );
    if (renderedSize(bare) <= limit) break;
  }
  return { mode: 'sizes', fullSize, payload: bare };
}

/** 글 창 — `sliceText`(src/util/limit.ts)의 결과와 같은 꼴. */
export interface TextWindowLike {
  text: string;
  totalSize: number;
  offset: number;
  returned: number;
  truncated: boolean;
  nextOffset: number | null;
}

/** `offset` 부터 k 단위(UTF-16)의 창 — 끝이 서로게이트 쌍을 가르면 한 칸 당기고, 그래서 비면 그 쌍을 통째로. */
export function windowAt(full: string, offset: number, k: number): TextWindowLike {
  let end = Math.min(full.length, offset + Math.max(0, k));
  if (end > offset && splitsPair(full, end)) end -= 1;
  if (end <= offset && offset < full.length) end = Math.min(full.length, offset + (splitsPair(full, offset + 1) ? 2 : 1));
  const text = full.slice(offset, end);
  const truncated = end < full.length;
  return { text, totalSize: full.length, offset, returned: text.length, truncated, nextOffset: truncated ? end : null };
}

export interface FittedWindow {
  shaped: boolean;
  fullSize: number;
  win: TextWindowLike;
  payload: unknown;
}

/**
 * 글 창 하나가 응답 한도를 넘을 때(max_chars 상한 100,000 · 이스케이프로 불어난 글) — 같은 offset 에서 **실을 수 있는 가장 큰 창**으로.
 * `build(win, fullSize)` = 그 창으로 만든 응답 전체 — fullSize 가 null 이면 예전 모양, 수면 too_large 칸까지 붙은 모양
 * (잴 때와 보낼 때 같은 함수 · 안내문의 이어 읽기 위치는 win.nextOffset 으로).
 *   ① 예전 창으로 한도 안이면 그대로(바이트까지) ② 넘으면 앞에서부터 들어가는 만큼 · 최소 한 글자(쌍은 통째로)
 * 1글자로도 넘으면(창 밖 칸이 큼) 바깥 가드가 막는다.
 */
export function fitWindow(
  full: string,
  win: TextWindowLike,
  build: (w: TextWindowLike, fullSize: number | null) => unknown,
  limit = RESPONSE_SAFE_CHARS,
): FittedWindow {
  const legacy = build(win, null);
  const fullSize = renderedSize(legacy);
  if (fullSize <= limit) return { shaped: false, fullSize, win, payload: legacy };
  const k = Math.max(1, largestFitting(win.returned, (n) => renderedSize(build(windowAt(full, win.offset, n), fullSize)) <= limit));
  const cut = windowAt(full, win.offset, k);
  return { shaped: true, fullSize, win: cut, payload: build(cut, fullSize) };
}

/** 넘을 때만 — 응답의 `summary` 칸(길이 상한 없음)이 FIT_TEXT_HEAD 보다 길면 앞부분으로. 칸이 없으면 아무것도 안 한다. */
export function cutSummary(legacy: Record<string, unknown>, rest: string): { patch: Record<string, unknown>; sizes: Record<string, number>; note: string } {
  if (!('summary' in legacy)) return { patch: {}, sizes: {}, note: '' };
  const s = legacy.summary;
  const sizes = { summary: JSON.stringify(s ?? null).length };
  if (typeof s !== 'string' || [...s].length <= FIT_TEXT_HEAD) return { patch: {}, sizes, note: '' };
  return {
    patch: { summary: headText(s, FIT_TEXT_HEAD) },
    sizes,
    note: tr` 요약(summary)이 ${[...s].length.toLocaleString()}자라 앞 ${FIT_TEXT_HEAD.toLocaleString()}자만 실었습니다 — 전문은 ${rest}.`,
  };
}

/** 예전 응답 + 바꾼 칸 + 넘었다는 칸(맨 뒤) — 예전 note 는 새 안내로 바뀐다. */
export function withBudgetMarks(legacy: Record<string, unknown>, patch: Record<string, unknown>, marks: Record<string, unknown>, note: string): Record<string, unknown> {
  const { note: _old, ...rest } = { ...legacy, ...patch };
  return { ...rest, ...marks, note };
}

/**
 * fitWindow 의 build 가 줄인 모양을 만들 때 — 그 창으로 만든 예전 응답(`legacy`) 뒤에 too_large · rendered_size · limit ·
 * field_sizes(창 칸 = 요청한 창의 JSON 크기 · summary) · note(실은 양 · 이어 읽을 offset). summary 칸이 있으면 cutSummary.
 */
export function shapeWindow(a: {
  legacy: Record<string, unknown>;
  /** 창이 실리는 칸 이름(value · content) */
  field: string;
  /** 요청한 그대로의 창 */
  requested: TextWindowLike;
  /** 실은 창 */
  w: TextWindowLike;
  fullSize: number;
  /** summary 전문을 받는 곳(summary 칸이 있을 때) */
  summaryRest?: string;
  /** 이어 읽기가 있을 때 덧붙일 안내(예: JSON 조각 경고) */
  tail?: string;
  limit?: number;
}): Record<string, unknown> {
  const limit = a.limit ?? RESPONSE_SAFE_CHARS;
  const sum = cutSummary(a.legacy, a.summaryRest ?? tr`대시보드`);
  const how =
    a.w.returned < a.requested.returned
      ? tr`실을 수 있는 만큼(${a.w.returned.toLocaleString()}자 · 요청 ${a.requested.returned.toLocaleString()}자)만 실었습니다.`
      : tr`창은 요청한 그대로입니다.`;
  const next = a.w.nextOffset !== null ? tr` offset=${a.w.nextOffset}로 이어 읽으세요(max_chars 는 이 크기 안쪽으로).${a.tail ? ' ' + a.tail : ''}` : '';
  return withBudgetMarks(
    a.legacy,
    sum.patch,
    { too_large: true, rendered_size: a.fullSize, limit, field_sizes: { ...sum.sizes, [a.field]: JSON.stringify(a.requested.text).length } },
    tr`이 창은 응답으로 ${a.fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — ${how}${next}${sum.note}`,
  );
}

/** 툴별 좁히는 법 — 가드가 오류에 싣는다. 없으면 GENERIC_HINT. */
export const NARROW_HINTS: Readonly<Record<string, () => string>> = {
  get_flow_graph: () => tr`mode="pairs"(짝마다 수 · 마지막 엣지) · agent(그 에이전트가 낀 엣지) · since(ISO 시각 뒤) · limit(최신부터 · 이어 받기 before_id)로 좁혀 다시 부르세요 — 그림 전체는 대시보드(REST GET /flow-graph?workspace=<ID>).`,
  list_agents: () => tr`workspace·project 로 좁혀 다시 부르세요.`,
  // 11-16 #2211 메시지-8 — 스스로 줄이지만 한 줄도 넘으면 가드가 막는다(summary 는 이미 앞부분 · 일반 문구의 project 는 이 툴에 없다)
  list_context: () => tr`prefix(key 접두)로 좁히거나 limit · after_key(key 순 이어 받기)로 나눠 받으세요.`,
  read_messages: () => tr`last_n 을 줄이세요(이어 받기는 before_id).`,
  list_reports: () => tr`limit 을 줄이거나 from_agent_id·status 로 좁히세요(이어 받기는 before_id).`,
  list_report_versions: () => tr`이어 받기는 before_id 로 하세요.`,
  get_report: () => tr`큰 블록은 창으로 나눠 받으세요 — get_report(…, block=i, field=<blocks_only 색인의 fields 의 path>) · 이어 받기는 next_offset · 머리만은 head=true.`,
  // 11-14 #2211 리포트-5 — 스스로 줄이지 않는 목록(가장 큰 워크스페이스가 한도의 8할) · 일반 문구의 limit 은 이 툴에 없는 인자다
  list_feature_guides: () => tr`prefix(경로 서브트리 — 예 "report" 는 report 와 report/* 만)·project 로 좁혀 다시 부르세요 — 전체 나무는 대시보드 Guides 탭.`,
};
export const GENERIC_HINT = (): string =>
  tr`인자로 범위를 좁혀(workspace·project·limit 등) 다시 부르세요. 사람이 볼 때는 대시보드를 쓰세요 — REST 에는 이 한도가 없습니다.`;

type ToolResult = { content?: { type: string; text?: string }[] };
type AnyHandler = (...a: unknown[]) => unknown;

function textSize(res: unknown): number {
  const content = (res as ToolResult | null)?.content;
  if (!Array.isArray(content)) return 0;
  let n = 0;
  for (const c of content) if (typeof c?.text === 'string') n += c.text.length;
  return n;
}

/**
 * 넘는 응답을 바꾼 오류 — 순수 함수(시험용으로 따로 둔다).
 * 쓰기 툴(`tool-effects.ts`)이면 핸들러가 이미 쓴 뒤다 — "좁혀 다시 부르라" 대신 "다시 부르지 말고 먼저 확인하라" +
 * `write_may_have_committed`(2026-10-23 · create_entry #873 이 저장됐는데 오류로 보여 두 번 더 쓰였다). 읽기 툴은 예전 그대로.
 */
export function oversizeError(tool: string, size: number, limit: number) {
  const head =
    tr`${tool} 의 응답이 ${size.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — ` +
    tr`보내지 않고 이 안내로 바꿨습니다. `;
  if (isWriteTool(tool)) {
    const hint = (Object.hasOwn(VERIFY_HINTS, tool) ? VERIFY_HINTS[tool] : GENERIC_VERIFY_HINT)();
    return err(
      'response_too_large',
      head + tr`${tool} 은 쓰기 툴이라 **쓰기는 이미 반영됐을 수 있습니다** — 같은 호출을 다시 하지 말고 먼저 확인하세요: ${hint}.`,
      { tool, rendered_size: size, limit, write_may_have_committed: true, hint },
    );
  }
  const hint = (Object.hasOwn(NARROW_HINTS, tool) ? NARROW_HINTS[tool] : GENERIC_HINT)();
  return err('response_too_large', head + hint, { tool, rendered_size: size, limit, hint });
}

/**
 * 핸들러를 감싼다 — 결과가 한도를 넘으면 `response_too_large` 로 바꾸고 로그 한 줄(툴 이름·크기·에이전트 ID 만 —
 * 인자 값은 싣지 않는다 · `src/mcp/call-peek.ts` 경계).
 * ⚠️ SDK 는 inputSchema 가 없는 툴을 `cb(extra)` 로, 있는 툴을 `cb(args, extra)` 로 부른다 — 인자를 그대로 넘긴다.
 */
export function guardHandler(tool: string, handler: AnyHandler, hasArgs: boolean, limit = RESPONSE_SAFE_CHARS): AnyHandler {
  const agentOf = (a: unknown[]) => peekCall({ method: 'tools/call', params: { name: tool, arguments: hasArgs ? a[0] : undefined } }).agent;
  return async (...a: unknown[]) => {
    let res: unknown;
    try {
      res = await handler(...a);
    } catch (e) {
      // 툴 안의 예외(10-28) — SDK 가 받는 쪽에 isError 로 돌려주지만 허브엔 안 남았다 · 남기고 그대로 던진다(받는 쪽 동작 무변경)
      log(EV.mcp.toolException, { tool, agent: agentOf(a), message: errorMessage(e) }, { err: e, group: tool });
      throw e;
    }
    // 툴 오류 봉투(err(code, …) — 11-07 부터 isError 도 달지만 판정은 예전처럼 본문으로) · 머리만 본다(파싱 없음 · err() 은 error 칸을 맨 앞에 쓴다)
    const code = toolErrorCode(res);
    if (code) log(EV.mcp.toolError, { tool, code, agent: agentOf(a) }, { group: `${tool} ${code}` });
    const size = textSize(res);
    if (size <= limit) return res;
    const write = isWriteTool(tool) ? ', write=may-have-committed' : '';
    log(EV.mcp.overBudget, { tool, size, limit, agent: agentOf(a), write });
    return oversizeError(tool, size, limit);
  };
}

/** err() 이 만든 봉투면 그 코드 — 줄바꿈 + 두 칸 들여쓴 `"error": "<code>"` 로 시작하는 첫 글(ok() 의 pretty-print) · 아니면 null. */
export function toolErrorCode(res: unknown): string | null {
  const t = (res as ToolResult | null)?.content?.[0]?.text;
  if (typeof t !== 'string') return null;
  const m = /^\{\n {2}"error": "([^"\\]{1,80})"/.exec(t.slice(0, 120));
  return m ? m[1] : null;
}

/** registerTool 만 가로채는 서버 — 나머지는 원래 서버 그대로. */
export function withResponseBudget(server: McpServer, limit = RESPONSE_SAFE_CHARS): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerTool') {
        return (name: string, config: { inputSchema?: unknown }, handler: AnyHandler) =>
          (target.registerTool as unknown as (...a: unknown[]) => unknown).call(
            target,
            name,
            config,
            guardHandler(name, handler, config?.inputSchema !== undefined, limit),
          );
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
