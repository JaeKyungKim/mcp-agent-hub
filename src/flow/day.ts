// 하루 · 7일 경계 — Flow 탭(메인 화면)의 기간(순수 · DB 없음).
//
// 하루 = 허브 현지 자정 ~ 다음 자정(기획 #2196 D3 "오늘(KST 자정부터)" — 허브는 KST 에서 돈다). 시간대를 소스에 얼리지 않는다
// (src/util/local-time.ts 와 같은 결 · 머신 기간 이력 parseTimeArg 의 YYYY-MM-DD 와 같은 뜻).
// 7일 = 지금을 **시 단위로 내린** 시각에서 7일 전(D2) — 응답이 시계가 아니라 이 경계에만 기대게 해 변경 토큰의 identity 에 싣는다
// (한 시간 동안 같은 토큰 · 시가 바뀌면 새 토큰 — src/api/routes/flow.ts).
import { DAY_MS, HOUR_MS } from '../util/time-units';
import { localDate } from '../util/local-time';

export interface DayRange {
  /** YYYY-MM-DD(허브 현지) */
  date: string;
  startMs: number;
  endMs: number;
  /** 앞 날 · 다음 날(다음 날이 오늘 뒤면 null — 화면의 넘기기 단추) */
  prevDate: string;
  nextDate: string | null;
  /** 오늘인가(허브 현지) */
  today: boolean;
}

/** date 를 안 주면 오늘. 못 읽는 날짜(꼴 · 없는 날 2026-02-30)는 null — 조용히 오늘로 바꾸지 않는다. */
export function dayRange(date: string | undefined, nowMs: number = Date.now()): DayRange | null {
  const today = localDate(nowMs);
  const s = date === undefined || date === '' ? today : date;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const start = new Date(y, mo, d);
  if (start.getFullYear() !== y || start.getMonth() !== mo || start.getDate() !== d) return null;
  const end = new Date(y, mo, d + 1);
  const next = localDate(end.getTime());
  return {
    date: s,
    startMs: start.getTime(),
    endMs: end.getTime(),
    prevDate: localDate(new Date(y, mo, d - 1).getTime()),
    nextDate: next > today ? null : next,
    today: s === today,
  };
}

export const WEEK_MS = 7 * DAY_MS;

/** 7일 경계(D2) — 지금을 시 단위로 내린 뒤 7일 전 */
export function weekSince(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / HOUR_MS) * HOUR_MS - WEEK_MS;
}
