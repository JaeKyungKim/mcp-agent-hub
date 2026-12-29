// Where things go on a day line (pure) — BriefBlocks.tsx draws it, briefCss.ts gives the sizes.
//
// Nothing measures text in the browser: a downloaded report has no script and a print has no second pass. So the width of a
// label is estimated here, for two pictures — the wide one, and the compact one a narrow column gets (a phone) — and each label
// goes where it touches no other. One that fits nowhere is left out of the picture; its event keeps the dot, the tooltip and
// the text for a screen reader.

export interface DayPoint {
  at: string;
  text: string;
  label?: string;
  kind?: string;
}
export interface DaySpan {
  from: string;
  to: string;
  label: string;
}
export interface DayLane {
  name: string;
  kind?: string;
  points?: DayPoint[];
  spans?: DaySpan[];
}

/** The narrowest plot each picture is drawn on, in px: the block switches at WIDE_BLOCK (briefCss.ts), the lane names take the rest */
export const WIDE_BLOCK = 660;
export const WIDE_PLOT = 530;
export const COMPACT_PLOT = 186;
/** Font size of the labels in the plot (briefCss.ts) */
const LABEL_PX = 13;
/** A label may reach this far past the ends of the plot */
const PAST_START = 4;
const PAST_END = 12;
const GAP = 8;
/** An event without a label that divided the day shows its text, when that is short */
const TEXT_AS_LABEL_PX = 170;

const CJK_FROM = 0x1100;
/** Estimated width of a text: a Korean letter is as wide as the font size, a Latin one a little over half */
export function textPx(s: string, size: number, bold = false): number {
  let em = 0;
  for (const ch of s) em += (ch.codePointAt(0) ?? 0) >= CJK_FROM ? 0.96 : 0.6;
  return em * size * (bold ? 1.06 : 1);
}

/** 'HH:MM' → minutes since midnight */
export function minutesOf(t: string): number {
  const [h, m] = t.split(':');
  return (parseInt(h, 10) || 0) * 60 + (parseInt(m, 10) || 0);
}

type Box = [from: number, to: number];
const touches = (a: Box, b: Box): boolean => a[0] < b[1] && a[1] > b[0];

/** Where a point's label stands: above · below its dot, or beside it */
export type PointSide = 'up' | 'dn' | 'rt' | 'lf';
/** How an above/below label lines up with the dot: centered, or kept inside the plot at its start · end */
export type PointAlign = 'c' | 's' | 'e';
export interface PointSpot {
  side: PointSide;
  align: PointAlign;
}
/** Where a span's label stands: in the bar, beside it, or in the bar and cut */
export type SpanSpot = 'in' | 'rt' | 'lf' | 'cut';

interface Placed {
  /** Position in the plot, 0 ~ 100 */
  x: number;
  key: boolean;
  label?: string;
}

/** Key events first, then by time — when two labels want one place, the one that divided the day gets it */
const byImportance = (points: Placed[]): number[] =>
  points.map((_, i) => i).sort((a, b) => Number(points[b].key) - Number(points[a].key) || points[a].x - points[b].x);

/** Labels above and below the dots */
function stackLabels(points: Placed[], plot: number): (PointSpot | null)[] {
  const taken: Record<'up' | 'dn', Box[]> = { up: [], dn: [] };
  const out: (PointSpot | null)[] = points.map(() => null);
  for (const i of byImportance(points)) {
    const p = points[i];
    if (!p.label) continue;
    const w = textPx(p.label, LABEL_PX, p.key);
    const at = (p.x / 100) * plot;
    const align: PointAlign = at - w / 2 < -PAST_START ? 's' : at + w / 2 > plot + PAST_END ? 'e' : 'c';
    const from = align === 's' ? at - PAST_START : align === 'e' ? at + PAST_END - w : at - w / 2;
    if (from < -PAST_START - 1 || from + w > plot + PAST_END + 1) continue;
    const box: Box = [from - GAP / 2, from + w + GAP / 2];
    const side = (['up', 'dn'] as const).find((s) => !taken[s].some((t) => touches(t, box)));
    if (!side) continue;
    taken[side].push(box);
    out[i] = { side, align };
  }
  return out;
}

/** Labels beside the ticks — over no other label and no other tick */
function sideLabels(points: Placed[], plot: number): (PointSpot | null)[] {
  const taken: Box[] = [];
  const out: (PointSpot | null)[] = points.map(() => null);
  for (const i of byImportance(points)) {
    const p = points[i];
    if (!p.label) continue;
    const w = textPx(p.label, LABEL_PX, p.key);
    const at = (p.x / 100) * plot;
    const free = (box: Box): boolean =>
      box[0] >= -PAST_START &&
      box[1] <= plot + PAST_END &&
      !taken.some((t) => touches(t, box)) &&
      !points.some((q, j) => j !== i && (q.x / 100) * plot > box[0] - GAP / 2 && (q.x / 100) * plot < box[1] + GAP / 2);
    const right: Box = [at + 6, at + 6 + w];
    const left: Box = [at - 6 - w, at - 6];
    const side = free(right) ? 'rt' : free(left) ? 'lf' : null;
    if (!side) continue;
    taken.push(side === 'rt' ? right : left);
    out[i] = { side, align: 'c' };
  }
  return out;
}

/** Where a span's label goes when `busy` is taken in its row */
function spanLabel(bar: Box, w: number, plot: number, busy: Box[]): { spot: SpanSpot; box: Box } {
  const free = (box: Box): boolean => box[0] >= -PAST_START && box[1] <= plot + PAST_END && !busy.some((b) => touches(b, box));
  if (w + 12 <= bar[1] - bar[0]) return { spot: 'in', box: bar };
  if (free([bar[1], bar[1] + GAP + w])) return { spot: 'rt', box: [bar[0], bar[1] + GAP + w] };
  if (free([bar[0] - GAP - w, bar[0]])) return { spot: 'lf', box: [bar[0] - GAP - w, bar[1]] };
  return { spot: 'cut', box: bar };
}

export interface PlannedPoint {
  point: DayPoint;
  x: number;
  key: boolean;
  /** The words drawn beside the dot — undefined when the event has none */
  label?: string;
  wide: PointSpot | null;
  compact: PointSpot | null;
  /** Which way the tooltip opens, so it stays inside the block */
  tip: PointAlign;
}
export interface PlannedSpan {
  span: DaySpan;
  x: number;
  w: number;
  wide: SpanSpot;
  compact: SpanSpot;
  tip: PointAlign;
}
export interface PlannedLane {
  name: string;
  tick: boolean;
  /** The labels stand above and below the dots (two rows), not beside them — in the wide picture · in the compact one */
  tall: boolean;
  compactTall: boolean;
  points: PlannedPoint[];
  /** Spans that overlap go on rows of their own */
  spanRows: PlannedSpan[][];
}
export interface PlannedDay {
  /** `alt` = left out on a narrow column */
  hours: { hour: number; x: number; end?: 'first' | 'last'; alt: boolean }[];
  lanes: PlannedLane[];
}

const STEPS = [1, 2, 3, 4, 6];
const MAX_TICKS = 10;
const MIN_HOURS = 3;

/** The hours a day line spans: whole hours around the events, three at least */
export function hoursOf(lanes: DayLane[]): { start: number; end: number; step: number } {
  const all = lanes.flatMap((l) => [
    ...(l.points ?? []).map((p) => minutesOf(p.at)),
    ...(l.spans ?? []).flatMap((s) => [minutesOf(s.from), minutesOf(s.to)]),
  ]);
  if (!all.length) return { start: 9, end: 18, step: 1 };
  let start = Math.floor(Math.min(...all) / 60);
  let end = Math.min(24, Math.ceil(Math.max(...all) / 60));
  if (end - start < MIN_HOURS) end = Math.min(24, start + MIN_HOURS);
  if (end - start < MIN_HOURS) start = end - MIN_HOURS;
  const step = STEPS.find((s) => (end - start) / s <= MAX_TICKS) ?? STEPS[STEPS.length - 1];
  return { start, end, step };
}

const tipSide = (x: number): PointAlign => (x < 30 ? 's' : x > 70 ? 'e' : 'c');

export function planDay(lanes: DayLane[], plain: (s: string) => string = (s) => s): PlannedDay {
  const { start, end, step } = hoursOf(lanes);
  const span = (end - start) * 60;
  const xOf = (t: string): number => ((minutesOf(t) - start * 60) / span) * 100;

  const hours: PlannedDay['hours'] = [];
  const crowded = (end - start) / step > 5;
  for (let h = start, i = 0; h <= end; h += step, i++) {
    const x = ((h - start) / (end - start)) * 100;
    hours.push({ hour: h, x, alt: crowded && i % 2 === 1, ...(x === 0 ? { end: 'first' as const } : x === 100 ? { end: 'last' as const } : {}) });
  }

  return {
    hours,
    lanes: lanes.map((l) => {
      const tick = l.kind === 'tick';
      const sorted = [...(l.points ?? [])].sort((a, b) => minutesOf(a.at) - minutesOf(b.at));
      const placed: Placed[] = sorted.map((p) => {
        const key = p.kind === 'key';
        const short = key && textPx(plain(p.text), LABEL_PX, true) <= TEXT_AS_LABEL_PX ? p.text : undefined;
        const label = p.label?.trim() ? p.label : short;
        return { x: xOf(p.at), key, ...(label ? { label: plain(label) } : {}) };
      });
      // Ticks read best with the words beside them. When the labels do not all fit there, the lane gets the two rows of a dot lane.
      const beside = tick ? sideLabels(placed, WIDE_PLOT) : null;
      const tall = !beside || placed.some((p, i) => p.label !== undefined && !beside[i]);
      const wide = tall ? stackLabels(placed, WIDE_PLOT) : beside!;
      // On a narrow column only the events that divided the day keep their words.
      const keys = placed.map((p): Placed => (p.key ? p : { x: p.x, key: false }));
      const compactBeside = tick ? sideLabels(keys, COMPACT_PLOT) : null;
      const compactTall = !compactBeside || keys.some((p, i) => p.label !== undefined && !compactBeside[i]);
      const compact = compactTall ? stackLabels(keys, COMPACT_PLOT) : compactBeside!;

      const rows: { spans: PlannedSpan[]; widths: number[]; busy: Box[] }[] = [];
      for (const s of [...(l.spans ?? [])].sort((a, b) => minutesOf(a.from) - minutesOf(b.from))) {
        const x = xOf(s.from);
        const w = xOf(s.to) - x;
        const px = textPx(plain(s.label), LABEL_PX, true);
        const bar: Box = [(x / 100) * WIDE_PLOT, ((x + w) / 100) * WIDE_PLOT];
        let row = rows.find((r) => !r.busy.some((b) => touches(b, bar)) && spanLabel(bar, px, WIDE_PLOT, r.busy).spot !== 'cut');
        if (!row) rows.push((row = { spans: [], widths: [], busy: [] }));
        const at = spanLabel(bar, px, WIDE_PLOT, row.busy);
        row.busy.push(at.box);
        row.widths.push(px);
        row.spans.push({ span: s, x, w, wide: at.spot, compact: 'in', tip: tipSide(x + w / 2) });
      }
      for (const r of rows) {
        const bars = r.spans.map((s): Box => [(s.x / 100) * COMPACT_PLOT, ((s.x + s.w) / 100) * COMPACT_PLOT]);
        const labels: Box[] = [];
        r.spans.forEach((s, i) => {
          const at = spanLabel(bars[i], r.widths[i], COMPACT_PLOT, [...bars.filter((_, j) => j !== i), ...labels]);
          s.compact = at.spot;
          labels.push(at.box);
        });
      }

      return {
        name: l.name,
        tick,
        tall,
        compactTall,
        points: sorted.map((point, i) => ({
          point,
          x: placed[i].x,
          key: placed[i].key,
          ...(placed[i].label !== undefined ? { label: placed[i].label } : {}),
          wide: wide[i],
          compact: compact[i],
          tip: tipSide(placed[i].x),
        })),
        spanRows: rows.map((r) => r.spans),
      };
    }),
  };
}
