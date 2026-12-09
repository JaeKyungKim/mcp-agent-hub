// 엔트리 "보관" = **읽을 때 접기** — 원본은 그대로 두고, 오래된 끝난 엔트리를 달별 서랍으로 묶어 본문 없이 색인만 준다.
//
// 왜(2026-10-10 측정 · 소유자 요청 "개월 별로 압축해서 보관 · 삭제는 안 됩니다"):
//   · 저장은 문제가 아니다 — 676건 · 5.28MB(hub.db 의 약 5%) · 한 달 1~1.7MB.
//   · 읽기가 문제다 — 91% 가 이미 끝난 것(acked·superseded)인데 `GET /agents/:id/entries` 가 전부를 본문째 준다:
//     가장 무거운 수신 role(`dds-core-phase2_5`) 120건 = 898,527B(진행 중 6건).
//   · 저장까지 압축하면(아카이브 표 + gzip) 옮기는 순간 원본 행을 지워야 해서 "삭제 금지"와 부딪히고, 변환 버그가 곧 자산
//     손실이며, 절감은 hub.db 의 3% 뿐이다 → 기각. 삭제·본문 수정은 DB 트리거가 막는다(drizzle/0027).
//
// 규칙(소유자 결정 2026-10-10 "진행 중 + 14일 + 최소 5건"):
//   펼침 = ① 진행 중(active) 전부 — 나이와 무관 ② 최근 `days` 일(기본 14) ③ 가장 최근 `minRecent` 건(기본 5 — 조용한 role 도
//          직전에 끝난 인계가 보이게)
//   접힘 = 나머지(오래되고 끝난 것) → 달별 서랍 `{month, count, acked, superseded}` · 서랍을 열면 그 달 본문.
//   ⛔ **달력의 달로 자르지 않는다** — 그러면 10월 1일에 어제(9월 30일) 것이 "지난 달"로 접힌다(소유자 지적 · 실측 재현:
//     sims-implementer 10-01 기준 어제 것 3건이 전부 접혔다). 달은 **오래된 것을 묶는 이름표**일 뿐이다.
//
// ⚠️ 창은 **일 단위**로 자른다(허브 프로세스의 현지 자정 기준) — 결과가 "DB + 오늘 날짜"에만 달리게 해서, 싼 변경 토큰
//    (`notModified` — "DB 가 안 바뀌었다"만 안다)의 identity 에 오늘 날짜를 넣으면 304 가 낡지 않는다. 밀리초 단위로 자르면
//    DB 가 가만히 있어도 결과가 계속 바뀌어 304 가 거짓이 된다(CLAUDE.md "Date.now() 를 읽는 응답" 경고).
// ⚠️ 시각을 못 읽는 행은 **펼친다** — 모르면 숨기지 않는다.

import { localDate, normalizeTs } from '../util/local-time';

export const ENTRY_OPEN_DAYS = 14;
export const ENTRY_MIN_RECENT = 5;
export const ENTRY_MAX_DAYS = 365;

export interface LightEntry {
  id: number;
  status: string | null;
  createdAt: string | null;
}

export interface MonthDrawer {
  /** 현지 시각 기준 `YYYY-MM` */
  month: string;
  count: number;
  acked: number;
  superseded: number;
  // active 칸은 없다 — 진행 중은 나이와 무관하게 항상 펼치므로 서랍에 들어오지 않는다.
}

export interface FoldResult {
  /** 펼칠 엔트리 id — 최신순 */
  openIds: number[];
  /** 접힌 엔트리의 달별 서랍 — 최신 달이 먼저 */
  months: MonthDrawer[];
  /** 이 날(현지 자정)부터는 나이만으로 펼친다 — `YYYY-MM-DD` */
  since: string;
}

/** 저장 시각 → ms. ISO(+Z) 와 SQLite CURRENT_TIMESTAMP(UTC · Z 없음) 둘 다(src/util/local-time.ts normalizeTs). 못 읽으면 null. */
export function entryTime(createdAt: string | null | undefined): number | null {
  if (!createdAt) return null;
  const t = Date.parse(normalizeTs(createdAt));
  return Number.isFinite(t) ? t : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 현지 달 `YYYY-MM`. */
export function monthKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** 오늘 현지 자정에서 `days` 일 전 자정(ms) — 이 시각 이후에 쓴 엔트리는 나이만으로 펼친다. */
export function windowStart(nowMs: number, days: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d.getTime();
}

/** `YYYY-MM` 인가(01~12). */
export const isMonthKey = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** 순수 함수 — 어떤 순서의 행이 와도 같은 답(최신순은 id 로 정한다). */
export function foldEntries(
  rows: readonly LightEntry[],
  opts: { now: number; days?: number; minRecent?: number },
): FoldResult {
  const days = opts.days ?? ENTRY_OPEN_DAYS;
  const minRecent = opts.minRecent ?? ENTRY_MIN_RECENT;
  const start = windowStart(opts.now, days);
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  const open: number[] = [];
  const drawers = new Map<string, MonthDrawer>();
  sorted.forEach((r, i) => {
    const t = entryTime(r.createdAt);
    const keep = r.status === 'active' || i < minRecent || t === null || t >= start;
    if (keep) {
      open.push(r.id);
      return;
    }
    const m = monthKey(t);
    const d = drawers.get(m) ?? { month: m, count: 0, acked: 0, superseded: 0 };
    d.count++;
    if (r.status === 'acked') d.acked++;
    else if (r.status === 'superseded') d.superseded++;
    drawers.set(m, d);
  });
  const months = [...drawers.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
  return { openIds: open, months, since: localDate(start) };
}
