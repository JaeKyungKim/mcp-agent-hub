// read_messages 응답 예산 — **받을 수 있는 만큼만 싣고, 못 실은 것은 이어 받는 법을 준다**(2026-10-15 · 보안·운영 비교 #1117 ②).
//
// 왜(2026-10-15 라이브 DB 사본 실측 · 크기 = `ok()` 가 pretty-print 한 문자 수 · 한도 4만 자):
//   · read_messages 는 최근 3주 tools/call 13,260건의 48%(6,402건)를 차지하는 가장 많이 불리는 툴인데 한도가 없었다.
//   · last_n=0 이면 120명 중 31명이 넘는다(최대 4,734,530자) · last_n=20 도 20명 · last_n=5 도 2명(68,865자).
//     넘으면 MCP 클라이언트가 결과를 **통째로 거부**했다 — 호출자는 0건도 아니고 아무것도 못 받았다(그때 판 · 지금 판은
//     5만 자를 넘으면 파일로 돌린다 — 본문이 대화에 안 실리기는 같다 · src/reports/store.ts).
//   · ⛔ 미읽 기본 모드가 더 나쁘다: 거부돼도 **허브는 이미 읽음 처리했다** — 오래 비운 에이전트에게 쌓인 미읽이
//     한도를 넘는 순간, 한 건도 못 본 메시지가 전부 읽은 것으로 남는다(지금 최대 15,757자라 아직 넘는 쪽은 0).
//
// 규칙:
//   ① 한도 안이면 **예전과 바이트까지 같은 응답** — 되던 호출은 그대로 된다(list_entries 와 같은 규약).
//   ② 넘으면 앞에서부터 들어가는 만큼만 싣는다 — 조회(last_n)는 최신부터, 미읽은 **오래된 것부터**(다음 호출이 이어 받는다).
//      `too_large`·`rendered_size`·`limit`·`truncated`·`note` 를 싣는다. **조용히 자르지 않는다.**
//   ③ 미읽은 **실은 것만 읽음 처리**한다 — 못 실은 것은 pending 그대로 남아 다음 호출에 온다(`remaining`).
//      조회 모드의 mark_read 도 실은 것만.
//   ④ 최소 1건은 싣는다 — 0건이면 이어 받기가 제자리를 돈다. 한 건만으로도 넘으면 그 건의 본문 앞부분만 싣고
//      `content_truncated`·`content_size`·`next_offset` → 나머지는 get_message(offset) 로(그 건은 받은 것으로 친다).
// 순수 함수 — DB·시계·env 를 안 읽는다(한도는 인자로). 무엇을 고르는지(필터·순서·last_n)는 핸들러 몫이다.
import { RESPONSE_SAFE_CHARS, renderedSize, largestFitting } from '../tools/response-budget';

export interface WireMessage {
  msg_id: number | null;
  content: string | null;
  [k: string]: unknown;
}

export interface CutFields {
  content_truncated: true;
  /** 본문 전체 길이(UTF-16 단위 — get_message 의 content_size 와 같은 단위) */
  content_size: number;
  /** get_message(offset=…) 로 이어 읽을 시작 위치 */
  next_offset: number;
}

export interface FittedMessages<T> {
  list: (T | (T & CutFields))[];
  /** 한도 때문에 모양을 바꿨나(= 응답에 too_large 칸을 싣는가) */
  shaped: boolean;
  /** 예전 모양 그대로 보냈을 때의 크기 — 모양 판정의 근거(응답의 rendered_size) */
  fullSize: number;
}

/** 목록에서 본문을 자른 메시지(④) — 응답의 안내문이 이것으로 "어디부터 이어 읽나"를 적는다. */
export function cutOf<T extends WireMessage>(list: readonly (T | (T & CutFields))[]): (T & CutFields) | null {
  for (const m of list) if ((m as Partial<CutFields>).content_truncated) return m as T & CutFields;
  return null;
}

/**
 * `build(list, shaped, fullSize)` = 실제로 내보낼 응답 전체(크기를 정확히 재려고 호출자가 만든다).
 * shaped=false 는 예전 모양, true 는 too_large 칸이 붙은 모양이다 — 안내문의 잘림 문구는 `cutOf(list)` 로 만든다.
 */
export function fitMessages<T extends WireMessage>(
  items: readonly T[],
  build: (list: readonly (T | (T & CutFields))[], shaped: boolean, fullSize: number) => unknown,
  limit = RESPONSE_SAFE_CHARS,
): FittedMessages<T> {
  const fullSize = renderedSize(build(items, false, 0));
  if (fullSize <= limit) return { list: [...items], shaped: false, fullSize };
  const fits = (list: readonly (T | (T & CutFields))[]) => renderedSize(build(list, true, fullSize)) <= limit;
  const k = largestFitting(items.length, (n) => fits(items.slice(0, n)));
  if (k >= 1) return { list: items.slice(0, k), shaped: true, fullSize };

  // ④ 한 건만으로도 넘는다 — 그 건의 본문 앞부분만(코드포인트 단위로 잘라 서로게이트 쌍을 가르지 않는다)
  const first = items[0];
  const full = first.content ?? '';
  const chars = [...full];
  const withHead = (n: number): T & CutFields => {
    const head = chars.slice(0, n).join('');
    return { ...first, content: head, content_truncated: true, content_size: full.length, next_offset: head.length };
  };
  const n = largestFitting(chars.length, (c) => fits([withHead(c)]));
  return { list: [withHead(n)], shaped: true, fullSize };
}
