// The four blocks that came with the "brief" look (src/reports/schema.ts): what a reader has to answer, where the work stands,
// how the day went, and how much nobody has looked at yet. HTML and CSS only — a downloaded file (no script) and a print show the
// same picture. They read in every theme: the base styles are BRIEF_BLOCKS_CSS (briefCss.ts), the brief theme refines them.
//
// Color is never the only sign: a step says done · now · next by its mark, a verdict by its pattern and its words, and what the
// picture shows only on hover is there as text for a screen reader (.sr).
import type { ReactNode } from 'react';
import Label from './Label';
import Md from './Md';
import { labelText } from './labelParts';
import { planDay, textPx, type DayLane, type PlannedPoint, type PlannedSpan } from './dayline';
import { t } from '../../i18n';

// ─── block types (mirror src/reports/schema.ts) ───────────
export interface AsksBlock {
  type: 'asks';
  subTitle?: string;
  items: { question: string; reason?: string; who: string; when?: string; kind?: string }[];
}
export interface TrackBlock {
  type: 'track';
  title: string;
  steps: { name: string; desc?: string; kind?: string }[];
  note?: string;
}
export interface DaylineBlock {
  type: 'dayline';
  title: string;
  lanes: DayLane[];
  note?: string;
}
export interface TallyBlock {
  type: 'tally';
  title: string;
  items: { label: string; count: number; kind: string }[];
  note?: string;
}

/** A picture with its one-sentence message on top and an optional note below */
function Figure({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="gfx">
      <p className="gfx-t">
        <Label>{title}</Label>
      </p>
      {children}
      {note && (
        <p className="gfx-n">
          <Md>{note}</Md>
        </p>
      )}
    </div>
  );
}

// ─── asks ─────────────────────────────────────────────────
export function Asks({ b }: { b: AsksBlock }) {
  const L = t().reports.blocks;
  return (
    <div className="sub-section asks-box">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <ol className="asks">
        {b.items.map((it, i) => (
          <li className="ask" key={i}>
            <span className="ask-no" aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <div className="ask-q">
                <Label>{it.question}</Label>
              </div>
              {it.reason && (
                <div className="ask-why">
                  <Md>{it.reason}</Md>
                </div>
              )}
            </div>
            <div className="ask-side">
              <div>
                {it.kind === 'do' ? L.askDo : L.askDecide}{' '}
                <b>
                  <Label>{it.who}</Label>
                </b>
              </div>
              {it.when && (
                <div>
                  {L.askWhen}{' '}
                  <b>
                    <Label>{it.when}</Label>
                  </b>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ─── track ────────────────────────────────────────────────
/** More steps than this need a wider column before their names fit under the line */
const MANY_STEPS = 6;

export function Track({ b }: { b: TrackBlock }) {
  const L = t().reports.blocks;
  const word: Record<string, string> = { done: L.stepDone, now: L.stepNow, next: L.stepNext };
  return (
    <Figure title={b.title} note={b.note}>
      <ol className={`track${b.steps.length > MANY_STEPS ? ' many' : ''}`}>
        {b.steps.map((s, i) => {
          const kind = s.kind === 'done' || s.kind === 'now' ? s.kind : 'next';
          return (
            <li className={kind} key={i} aria-current={kind === 'now' ? 'step' : undefined}>
              <i aria-hidden="true">{kind === 'done' ? '✓' : i + 1}</i>
              <span className="step">
                <span className="sr">{word[kind]}: </span>
                <b>
                  <Label>{s.name}</Label>
                </b>
                {s.desc && (
                  <span className="step-desc">
                    <Md>{s.desc}</Md>
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </Figure>
  );
}

// ─── dayline ──────────────────────────────────────────────
const pct = (x: number): string => `${Number(x.toFixed(2))}%`;
/** Everything about one event in one line — the tooltip, and what a screen reader reads */
const aboutPoint = ({ point }: PlannedPoint): string => {
  const [at, label, text] = [point.at, point.label ?? '', point.text].map(labelText);
  return [at, label && !text.includes(label) ? label : '', text].filter(Boolean).join(' · ');
};

function Point({ p }: { p: PlannedPoint }) {
  const about = aboutPoint(p);
  const cls = [
    'pt',
    p.key ? 'key' : '',
    p.wide ? `${p.wide.side} a-${p.wide.align}` : '',
    p.compact ? `n-${p.compact.side} na-${p.compact.align}` : '',
    `tip-${p.tip}`,
  ];
  return (
    <li className={cls.filter(Boolean).join(' ')} style={{ left: pct(p.x) }} data-tip={about}>
      <span className="sr">{about}</span>
      {p.label !== undefined && (p.wide || p.compact) && <b aria-hidden="true">{p.label}</b>}
    </li>
  );
}

function Span({ s }: { s: PlannedSpan }) {
  const label = labelText(s.span.label);
  const about = `${labelText(t().reports.blocks.dayRange(s.span.from, s.span.to))} · ${label}`;
  return (
    <li className={`span ${s.wide} n-${s.compact} tip-${s.tip}`} style={{ left: pct(s.x), width: pct(s.w) }} data-tip={about}>
      <span className="sr">{about}</span>
      <b aria-hidden="true">{label}</b>
    </li>
  );
}

export function Dayline({ b }: { b: DaylineBlock }) {
  const L = t().reports.blocks;
  const day = planDay(b.lanes, labelText);
  const lines = day.hours.map((h) => <i className="hr" key={h.hour} style={{ left: pct(h.x) }} />);
  return (
    <Figure title={b.title} note={b.note}>
      <div className="day">
        {day.lanes.map((l, i) => (
          <div className="lane" key={i}>
            <div className="lane-name">
              <Label>{l.name}</Label>
            </div>
            <div className="plot">
              {lines}
              {l.points.length > 0 && (
                <ul className={`row ${l.tick ? 'ticks' : 'dots'}${l.tall ? ' tall' : ''}${l.compactTall ? ' n-tall' : ''}`}>
                  {l.points.map((p, j) => (
                    <Point p={p} key={j} />
                  ))}
                </ul>
              )}
              {l.spanRows.map((row, j) => (
                <ul className="row spans" key={j}>
                  {row.map((s, k) => (
                    <Span s={s} key={k} />
                  ))}
                </ul>
              ))}
            </div>
          </div>
        ))}
        <div className="hours" aria-hidden="true">
          {day.hours.map((h) => (
            <span className={[h.end, h.alt ? 'alt' : ''].filter(Boolean).join(' ') || undefined} key={h.hour} style={{ left: pct(h.x) }}>
              {L.dayHour(h.hour)}
            </span>
          ))}
        </div>
      </div>
    </Figure>
  );
}

// ─── tally ────────────────────────────────────────────────
/** The bar a phone gives, in px — the words stand under their own part of the bar only if every one fits there */
const TALLY_PX = 300;
const TALLY_KINDS = new Set(['pass', 'partial', 'fail', 'unseen', 'na']);
const tallyKind = (k: string): string => `k-${TALLY_KINDS.has(k) ? k : 'na'}`;

export function Tally({ b }: { b: TallyBlock }) {
  const total = b.items.reduce((n, it) => n + it.count, 0) || 1;
  const under = b.items.every((it) => textPx(`${labelText(it.label)} ${it.count}`, 14) + 6 <= (it.count / total) * TALLY_PX);
  return (
    <Figure title={b.title} note={b.note}>
      <div className={`tally ${under ? 'under' : 'keyed'}`}>
        <div className="tally-bar" aria-hidden="true">
          {b.items
            .filter((it) => it.count > 0)
            .map((it, i) => (
              <i className={tallyKind(it.kind)} style={{ flexGrow: it.count }} key={i} />
            ))}
        </div>
        <ul className="tally-key">
          {b.items.map((it, i) => (
            <li key={i} style={under ? { flexGrow: it.count } : undefined}>
              {!under && <i className={tallyKind(it.kind)} aria-hidden="true" />}
              <Label>{it.label}</Label> <b>{it.count}</b>
            </li>
          ))}
        </ul>
      </div>
    </Figure>
  );
}
