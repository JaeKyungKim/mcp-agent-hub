// 머신 사용 이력 — 기간을 주고 그 동안의 잠금을 **전부** 받는 길(2026-10-14 · anchor #7199 관찰 1).
//
// 왜: 머신 상세(`get_machines(machine)` · `GET /machines/:name`)는 화면용이라 끝난 잠금 20건 · 사건 50건만 준다.
//     team_a 가 하루 치 통지 ↔ 잠금 대조를 하려다(그날 잠금 55건) 앞쪽 34건을 못 봤다. 상세의 칸 수를 늘리면 화면·MCP 응답이
//     같이 부푼다 → 상세는 그대로 두고 **기간 조회를 따로** 둔다.
//
// 이 파일은 순수 함수다(DB·시계·env 없음): 시각 인자 읽기 · MCP 응답을 클라이언트가 받을 수 있는 크기로 맞추기.
// 조회는 store.ts 의 machineHistory · 입구는 MCP get_machines(since/until) 와 REST GET /machines/:name/history ·
// 운영 집계 스크립트 둘(scripts/machine-lock-usage.ts · notice-hourly.ts)의 --since 도 이 함수다(사본을 두지 않는다).
import { isDay, localDayStartMs } from '../util/local-time';
import { tr } from '../i18n';

/**
 * `YYYY-MM-DD` = 허브 현지 그날 자정 · 그 밖은 ISO 시각. 못 읽으면 null(부르는 쪽이 거절한다 — 조용히 넓히지 않는다).
 * 달력에 없는 날도 null(리포트 #2211 머신-7 · 11-14) — 그 전엔 2026-13-01 이 2027-01-01 로 · ISO 의 2026-02-30T… 는 Date.parse 가
 * 3월 2일로 굴렸다(V8 은 ISO 의 날 칸 넘침을 받는다).
 */
export function parseTimeArg(v: unknown): number | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return localDayStartMs(s);
  const datePart = /^(\d{4}-\d{2}-\d{2})T/.exec(s);
  if (datePart && !isDay(datePart[1])) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

export interface FitInput {
  /** 응답 머리(머신 · 기간 · 개수) — 잘라도 그대로 실린다. */
  head: Record<string, unknown>;
  /** 옛것부터(요청 시각 오름차순) — 자를 때 뒤를 자르고 next_since = 첫 생략 잠금의 요청 시각. */
  claims: { requested_at: string }[];
  /** include_events 일 때만 — 넘치면 이것부터 뺀다. */
  events?: unknown[];
}
export interface Fitted {
  payload: Record<string, unknown>;
  size: number;
}

/**
 * MCP 응답을 한도 안에 맞춘다(list_entries · get_report 와 같은 결 — 클라이언트 문턱을 넘겨 못 받게 하느니 줄여서 말한다):
 *  ① 다 실어 한도 안이면 그대로(`truncated: false`) ② 넘치면 사건부터 뺀다(`events_omitted: true`)
 *  ③ 그래도 넘치면 잠금을 뒤에서 자른다(`truncated: true` · `next_since` = 이어 받을 시각 · 최소 1건 — 0건이면 이어 받기가 제자리에서 돈다).
 */
export function fitHistory(input: FitInput, safeChars: number): Fitted {
  const size = (p: unknown) => JSON.stringify(p, null, 2).length;
  const build = (k: number, withEvents: boolean) => {
    const cut = k < input.claims.length;
    return {
      ...input.head,
      returned: k,
      truncated: cut,
      ...(cut ? { next_since: input.claims[k].requested_at } : {}),
      claims: input.claims.slice(0, k),
      ...(input.events !== undefined
        ? withEvents
          ? { events: input.events }
          : { events_omitted: true }
        : {}),
      ...(cut || (input.events !== undefined && !withEvents)
        ? {
            note:
              tr`한 번에 실으면 허브의 응답 한도를 넘는 크기라(한도 ${safeChars.toLocaleString()}자) ` +
              (input.events !== undefined && !withEvents ? tr`사건(events)을 뺐고 ` : '') +
              (cut
                ? tr`잠금 ${k}건까지만 실었습니다 — 이어 받기: 같은 machine · until 에 since="${input.claims[k].requested_at}". `
                : '') +
              tr`전부 한 번에 보려면 REST GET /machines/<이름>/history 를 쓰세요(이 한도가 없다).`,
          }
        : {}),
    };
  };
  const all = build(input.claims.length, true);
  if (size(all) <= safeChars) return { payload: all, size: size(all) };
  // 넘치면 사건을 빼고 잠금을 실을 수 있는 만큼 — 다 들어가면 그대로 전부(사건만 빠진 응답)가 된다.
  let lo = 1;
  let hi = Math.max(1, input.claims.length);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (size(build(mid, false)) <= safeChars) lo = mid;
    else hi = mid - 1;
  }
  const p = build(Math.min(lo, input.claims.length), false);
  return { payload: p, size: size(p) };
}
