// create_entry 응답 경고 — 앞 엔트리 되풀이 · 크기(2026-12-07 · 소유자 "네, 만들기" · 기획 #3611 리뷰 · 권고 DM #11164).
//
// 왜(12-07 실측 · 11-07 ~ 12-07 handoff 324건):
//   · 한 워크스페이스의 인계 세 칸(decided · pending · next_actions) 188만 자 중 65% 가 같은 to_role 바로 앞 인계와
//     같거나 거의 같았다(한 역할은 84% · next_actions 만 보면 92%) — 쓰는 쪽은 다시 쓰고 인수자는 다시 읽는다.
//   · 쓰는 법을 한 번 알리는 것으로는 오래가지 않았다(그쪽이 제안한 inflight · checks 관례는 3건 뒤 0 · 이 저장소의
//     메모리 색인도 10-15 에 줄였다가 다시 자랐다) → 쓰는 그 순간 숫자를 돌려준다.
//
// 규칙:
//   ① **막지 않는다** — 저장은 그대로 · 응답 `warnings` 에만 싣는다(리포트 등록 툴의 warnings 와 같은 결) · 없으면 칸도 없다
//      (응답 바이트까지 예전과 같다). 사실(번호 · 수 · 비율)만 — 무엇을 하라는 글은 쓰지 않는다.
//   ② repeats_previous = 같은 워크스페이스 · kind · to_role 의 바로 앞 엔트리(상태 무관)와 견줘, 세 칸의 항목 중 글자 그대로
//      같거나 거의 같은(글자 두 개씩 묶음의 겹침 Dice ≥ REPEAT_SIMILAR) 것의 글자가 세 칸 글의 REPEAT_WARN_RATIO 이상이고
//      REPEAT_WARN_MIN_CHARS 이상일 때만. 칸끼리만 견준다(decided 는 앞 decided 와). summary · pointers 는 보지 않는다.
//   ③ near_size_limit = 이 엔트리가 가장 크게 실릴 꼴(src/entries/fit.ts 의 거절 판정과 같은 값)이 한도의 NEAR_LIMIT_RATIO 이상.
//   ④ 거절 판정(entry_too_large)은 경고 없는 응답으로 잰 예전 그대로 — 경고 때문에 응답이 한도를 넘으면 글(message)을 빼고,
//      그래도 넘으면 경고를 뺀다(`fitWarnings`) · 계산이 던지면 경고 없이 저장(쓰기 뒤 오류로 보이지 않게).
//   ⑤ 글자 비교는 칸마다 항목 쌍이 FUZZY_PAIR_CAP 을 넘으면 "글자 그대로 같음"만 본다 — 항목이 수천인 엔트리에서 시간을 묶지 않게.
import { renderedSize } from '../reports/store';
import { tr } from '../i18n';

export const REPEAT_FIELDS = ['decided', 'pending', 'next_actions'] as const;
export type RepeatFieldName = (typeof REPEAT_FIELDS)[number];

/** 거의 같음 — 글자 두 개씩 묶음의 겹침(Dice) */
export const REPEAT_SIMILAR = 0.8;
/** 세 칸 글 중 되풀이 비율이 이 이상이고 */
export const REPEAT_WARN_RATIO = 0.3;
/** 되풀이 글자가 이 이상일 때만 알린다(짧은 인계의 몇 줄은 알리지 않는다) */
export const REPEAT_WARN_MIN_CHARS = 1000;
/** 가장 크게 실릴 꼴이 한도의 이 비율 이상이면 알린다 */
export const NEAR_LIMIT_RATIO = 0.8;
/** 칸마다 거의 같음을 견줄 항목 쌍의 상한 — 넘으면 글자 그대로 같음만 */
export const FUZZY_PAIR_CAP = 40_000;

export interface RepeatFieldStat {
  items: number;
  chars: number;
}
export interface RepeatStats {
  /** 되풀이한 항목 수(세 칸 합) */
  items: number;
  repeated_chars: number;
  /** 세 칸 글의 합 */
  total_chars: number;
  /** 되풀이가 있는 칸만 */
  fields: Partial<Record<RepeatFieldName, RepeatFieldStat>>;
}

export type EntryWarning =
  | {
      code: 'repeats_previous';
      previous_entry_id: number;
      items: number;
      repeated_chars: number;
      total_chars: number;
      ratio: number;
      fields: Partial<Record<RepeatFieldName, RepeatFieldStat>>;
      message?: string;
    }
  | { code: 'near_size_limit'; rendered_size: number; limit: number; ratio: number; message?: string };

type Items = readonly unknown[] | null | undefined;

/** The texts an entry writes out — an item carried on by number (src/entries/items.ts `same`) writes none, so it is no repetition */
const strings = (v: Items): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : (x as { text?: unknown } | null)?.text)).filter((x): x is string => typeof x === 'string') : [];

/** 글자 두 개씩 묶음(코드포인트 · 빈칸은 하나로) */
function bigrams(s: string): { grams: Map<string, number>; n: number } {
  const cps = [...s.replace(/\s+/g, ' ').trim()];
  const grams = new Map<string, number>();
  for (let i = 0; i + 1 < cps.length; i++) {
    const g = cps[i] + cps[i + 1];
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return { grams, n: Math.max(0, cps.length - 1) };
}

function dice(a: { grams: Map<string, number>; n: number }, b: { grams: Map<string, number>; n: number }): number {
  if (a.n + b.n === 0) return 0;
  let inter = 0;
  const [small, big] = a.grams.size <= b.grams.size ? [a.grams, b.grams] : [b.grams, a.grams];
  for (const [g, v] of small) {
    const w = big.get(g);
    if (w) inter += Math.min(v, w);
  }
  return (2 * inter) / (a.n + b.n);
}

/** 두 글의 거의 같음(0 ~ 1) — 같으면 1 */
export function similarity(a: string, b: string): number {
  return a === b ? 1 : dice(bigrams(a), bigrams(b));
}

/** 칸마다 지금 항목이 앞 항목과 같거나 거의 같은가 — 순수 함수 */
export function repeatStats(cur: Partial<Record<RepeatFieldName, Items>>, prev: Partial<Record<RepeatFieldName, Items>>): RepeatStats {
  const out: RepeatStats = { items: 0, repeated_chars: 0, total_chars: 0, fields: {} };
  for (const f of REPEAT_FIELDS) {
    const now = strings(cur[f]);
    const before = strings(prev[f]);
    for (const x of now) out.total_chars += x.length;
    if (!now.length || !before.length) continue;
    const exact = new Set(before);
    const fuzzy = now.length * before.length <= FUZZY_PAIR_CAP;
    const prevGrams = fuzzy ? before.map(bigrams) : [];
    let items = 0;
    let chars = 0;
    for (const x of now) {
      let hit = exact.has(x);
      if (!hit && fuzzy) {
        const g = bigrams(x);
        for (const p of prevGrams) {
          // 겹침의 상한 = 2·min/(합) — 길이가 너무 다르면 견주지 않는다
          if ((2 * Math.min(g.n, p.n)) / (g.n + p.n || 1) < REPEAT_SIMILAR) continue;
          if (dice(g, p) >= REPEAT_SIMILAR) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        items += 1;
        chars += x.length;
      }
    }
    if (items) {
      out.fields[f] = { items, chars };
      out.items += items;
      out.repeated_chars += chars;
    }
  }
  return out;
}

const pct = (r: number) => Math.round(r * 100);
const round2 = (r: number) => Math.round(r * 100) / 100;

/** 경고 목록 — 알릴 것이 없으면 빈 배열 */
export function entryWarnings(input: {
  previousId: number | null;
  stats: RepeatStats | null;
  /** fit.ts 거절 판정과 같은 값(가장 크게 실릴 꼴) */
  ceiling: number;
  limit: number;
}): EntryWarning[] {
  const out: EntryWarning[] = [];
  const { previousId, stats, ceiling, limit } = input;
  if (previousId !== null && stats && stats.total_chars > 0) {
    const ratio = stats.repeated_chars / stats.total_chars;
    if (ratio >= REPEAT_WARN_RATIO && stats.repeated_chars >= REPEAT_WARN_MIN_CHARS) {
      out.push({
        code: 'repeats_previous',
        previous_entry_id: previousId,
        items: stats.items,
        repeated_chars: stats.repeated_chars,
        total_chars: stats.total_chars,
        ratio: round2(ratio),
        fields: stats.fields,
        message:
          tr`decided · pending · next_actions 글의 ${pct(ratio)}%(${stats.repeated_chars.toLocaleString()}자 · 항목 ${stats.items}개)가 ` +
          tr`같은 to_role 의 바로 앞 엔트리 #${previousId}와 같거나 거의 같습니다 — 저장은 그대로입니다. ` +
          tr`엔트리는 지울 수도 고칠 수도 없어 #${previousId}는 get_entry 로 언제든 열립니다.`,
      });
    }
  }
  if (limit > 0 && ceiling >= limit * NEAR_LIMIT_RATIO) {
    const ratio = ceiling / limit;
    out.push({
      code: 'near_size_limit',
      rendered_size: ceiling,
      limit,
      ratio: round2(ratio),
      message:
        tr`이 엔트리는 가장 크게 실릴 때 ${ceiling.toLocaleString()}자로 허브 응답 한도(${limit.toLocaleString()}자)의 ${pct(ratio)}%입니다 — ` +
        tr`한도를 넘는 엔트리는 entry_too_large 로 저장되지 않습니다.`,
    });
  }
  return out;
}

/**
 * 경고를 붙여도 응답이 한도 안에 들게 — 그대로 · 글(message) 뺀 꼴 · 경고 없음 차례로.
 * `build(w)` = 그 경고로 만든 응답(경고가 없으면 예전 응답 그대로).
 */
export function fitWarnings<T>(warnings: EntryWarning[], build: (w: EntryWarning[]) => T, limit: number): T {
  if (!warnings.length) return build([]);
  const full = build(warnings);
  if (renderedSize(full) <= limit) return full;
  const bare = build(
    warnings.map((w) => {
      const c = { ...w };
      delete c.message;
      return c;
    }),
  );
  if (renderedSize(bare) <= limit) return bare;
  return build([]);
}
