// The report blocks rendered natively in React (no iframe, no server HTML).
// Structure mirrors the former *.mustache partials; all agent text flows through
// <Md> (bold/code only) or plain JSX children, both auto-escaped.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Md from './Md';
import Label from './Label';
import { isShortCode, labelText } from './labelParts';
import { highlightLang } from './codeHighlight';
import { Asks, Dayline, Tally, Track, type AsksBlock, type DaylineBlock, type TallyBlock, type TrackBlock } from './BriefBlocks';
import { t } from '../../i18n';
import { noteChunkError } from '../../frame/newBuild';

// ─── block types (mirror src/reports/schema.ts) ───────────
interface Badge {
  text: string;
  kind: string;
}
type Cell = string | { text?: string; code?: string; badge?: Badge };
// A row is a bare cell array (back-compat) or {cells, tone?} for semantic row tint.
type TableRow = Cell[] | { cells: Cell[]; tone?: string };

export interface HeroBlock {
  type: 'hero';
  eyebrow?: string;
  title: string;
  titleEm?: string;
  subtitle?: string;
  stats?: { value: string; label: string; tone?: string }[];
}
export interface PillarsBlock {
  type: 'pillars';
  items: { icon?: string; name: string; sub?: string }[];
}
export interface SectionBlock {
  type: 'section';
  id?: string;
  num?: string;
  title: string;
  desc?: string;
  blocks: Block[];
}
export interface CardsBlock {
  type: 'cards';
  subTitle?: string;
  items: { icon?: string; title: string; desc?: string; badge?: Badge }[];
}
export interface BulletsBlock {
  type: 'bullets';
  subTitle?: string;
  items: { text: string; subItems?: string[] }[];
}
export interface TableBlock {
  type: 'table';
  subTitle?: string;
  desc?: string;
  columns: string[];
  rows: TableRow[];
}
export interface CalloutBlock {
  type: 'callout';
  kind: string;
  text: string;
}
export interface PipelineBlock {
  type: 'pipeline';
  subTitle?: string;
  steps: { label?: string; name: string; desc?: string }[];
}
export interface ConclusionBlock {
  type: 'conclusion';
  title?: string;
  body: string | string[];
}
export interface CodeBlock {
  type: 'code';
  subTitle?: string;
  lang?: string;
  content: string;
}
export interface MermaidBlock {
  type: 'mermaid';
  subTitle?: string;
  content: string;
}
export interface ProgressBlock {
  type: 'progress';
  subTitle?: string;
  items: { label: string; sub?: string; value: number; max?: number; tone?: string }[];
}
export interface DisclosureBlock {
  type: 'disclosure';
  subTitle?: string;
  items: { summary: string; detail: string | string[]; open?: boolean }[];
}
export interface ChartBlock {
  type: 'chart';
  subTitle?: string;
  kind: 'line' | 'bar';
  series: { name: string; data: number[]; tone?: string }[];
  xLabels?: string[];
  yAxis?: { label?: string; min?: number; max?: number };
  xAxisLabel?: string;
  legend?: boolean;
  refLines?: { axis: 'x' | 'y'; value: number; label?: string; tone?: string }[];
}
export interface ImageBlock {
  type: 'image';
  ref: string;
  alt: string;
  caption?: string;
  maxWidth?: number;
  align?: 'left' | 'center' | 'right';
}

// ─── editorial ("paper"-era) structural blocks (mirror src/reports/schema.ts) ───
export interface RailPipelineBlock {
  type: 'railPipeline';
  subTitle?: string;
  steps: { name: string; desc?: string; tone?: string; badge?: { text: string; tone?: string } }[];
}
export interface BranchCompareBlock {
  type: 'branchCompare';
  subTitle?: string;
  columns: { header: string; tone?: string; tag?: string; body: string | string[] }[];
}
export interface DefGridBlock {
  type: 'defGrid';
  subTitle?: string;
  items: { term: string; value: string; sub?: string }[];
}
export interface SpotlightBlock {
  type: 'spotlight';
  title?: string;
  tone?: string;
  body: string | string[];
  path?: string[];
}

export type Block =
  | HeroBlock
  | PillarsBlock
  | SectionBlock
  | CardsBlock
  | BulletsBlock
  | TableBlock
  | CalloutBlock
  | PipelineBlock
  | ConclusionBlock
  | CodeBlock
  | MermaidBlock
  | ProgressBlock
  | DisclosureBlock
  | ChartBlock
  | ImageBlock
  | RailPipelineBlock
  | BranchCompareBlock
  | DefGridBlock
  | SpotlightBlock
  | AsksBlock
  | TrackBlock
  | DaylineBlock
  | TallyBlock;

// ─── image data resolution ────────────────────────────────
// The image block carries only a `ref` (image_id); the bytes live server-side. To
// keep the downloaded .html self-contained (the script-less synchronous outerHTML
// snapshot), ReportView pre-fetches every referenced image and inlines it as a
// base64 `data:` URI, exposing a resolver here. The Image block then renders
// SYNCHRONOUSLY (like chart) — the live DOM already carries the data: URI, so the
// download snapshot needs no network and no script. A resolver returning null
// (SSR with no map, or a ref that failed/missing) renders a placeholder — never a
// network <img src> (which would break offline self-containment).
export type ImageResolver = (ref: string) => string | null;
export const ImageDataContext = createContext<ImageResolver>(() => null);

// ─── enum → CSS class (agent sends semantic enum only) ────
const BADGE_CLS: Record<string, string> = {
  done: 'card-badge badge-done',
  wip: 'card-badge badge-wip',
  block: 'card-badge badge-block',
  defer: 'card-badge badge-defer',
  next: 'card-badge badge-next',
  'pri-now': 'pri-tag pri-now',
  'pri-short': 'pri-tag pri-short',
  'pri-mid': 'pri-tag pri-mid',
  'pri-defer': 'pri-tag pri-defer',
};
const badgeClass = (kind?: string): string => BADGE_CLS[kind ?? ''] ?? 'card-badge badge-defer';

const TONE_CLS: Record<string, string> = { teal: 'teal', yellow: 'yellow', red: 'red', default: '' };
const toneClass = (t?: string): string => TONE_CLS[t ?? 'default'] ?? '';

// Semantic tone → modifier class for the editorial blocks (railPipeline dots,
// branchCompare headers, spotlight, table rows). The concrete color is set per
// component in reportCss.ts (`.rail-dot.tone-good`, `tr.tone-danger td`, …) and
// resolves against theme-supplied vars, so one tone works under dark AND paper.
const SEM_TONES = new Set(['accent', 'good', 'warn', 'danger', 'muted', 'neutral']);
const semToneCls = (t?: string, fallback?: string): string => {
  const v = t && SEM_TONES.has(t) ? t : fallback && SEM_TONES.has(fallback) ? fallback : '';
  return v ? `tone-${v}` : '';
};

const CALLOUT: Record<string, { box: string; icon: string }> = {
  info: { box: 'info-box', icon: 'ℹ️' },
  warn: { box: 'warn-box', icon: '⚠️' },
  defer: { box: 'defer-box', icon: '⏸' },
  good: { box: 'good-box', icon: '✅' },
  acc: { box: 'acc-box', icon: '◆' },
};

// ─── blocks ───────────────────────────────────────────────
/** The subtitle opens with a bold sentence — the conclusion, which the brief theme shows as the largest text (briefCss.ts) */
const hasLead = (subtitle?: string): boolean => /^\s*\*\*[^*\s]/.test(subtitle ?? '');

function Hero({ b }: { b: HeroBlock }) {
  return (
    <div className={hasLead(b.subtitle) ? 'hero has-lead' : 'hero'}>
      {b.eyebrow && (
        <div className="hero-eyebrow">
          <Label>{b.eyebrow}</Label>
        </div>
      )}
      <h1>
        <Label>{b.title}</Label>
        {b.titleEm && (
          <>
            <br />
            <em>
              <Label>{b.titleEm}</Label>
            </em>
          </>
        )}
      </h1>
      {b.subtitle && (
        <p className="hero-sub">
          <Md>{b.subtitle}</Md>
        </p>
      )}
      {b.stats && b.stats.length > 0 && (
        <div className="hero-stats">
          {b.stats.map((s, i) => (
            <div className="stat-item" key={i}>
              <span className={`stat-val ${toneClass(s.tone)}`.trim()}>
                <Label>{s.value}</Label>
              </span>
              <span className="stat-label">
                <Label>{s.label}</Label>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Pillars({ b }: { b: PillarsBlock }) {
  return (
    <div className="five-pillars">
      {b.items.map((p, i) => (
        <div className="pillar" key={i}>
          {p.icon && <div className="pillar-icon">{p.icon}</div>}
          <div className="pillar-name">
            <Label>{p.name}</Label>
          </div>
          {p.sub && (
            <div className="pillar-sub">
              <Md>{p.sub}</Md>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Section({ b }: { b: SectionBlock }) {
  return (
    <div className="section visible" id={b.id}>
      <div className="section-header">
        {b.num && <span className="section-num">{b.num}</span>}
        <h2 className="section-title">
          <Label>{b.title}</Label>
        </h2>
      </div>
      {b.desc && (
        <p className="section-desc">
          <Md>{b.desc}</Md>
        </p>
      )}
      {(b.blocks ?? []).map((child, i) => (
        <BlockNode block={child} key={i} />
      ))}
    </div>
  );
}

function Cards({ b }: { b: CardsBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="card-grid">
        {b.items.map((c, i) => (
          <div className="card" key={i}>
            {c.icon && <div className="card-icon">{c.icon}</div>}
            <div className="card-title">
              <Label>{c.title}</Label>
            </div>
            {c.desc && (
              <div className="card-desc">
                <Md>{c.desc}</Md>
              </div>
            )}
            {c.badge && (
              <span className={badgeClass(c.badge.kind)}>
                <Label>{c.badge.text}</Label>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Bullets({ b }: { b: BulletsBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <ul className="bullet-list">
        {b.items.map((it, i) => (
          <li key={i}>
            <Md>{it.text}</Md>
            {(it.subItems ?? []).map((s, j) => (
              <span className="sub-item" key={j}>
                <Md>{s}</Md>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CellView({ c }: { c: Cell }) {
  if (typeof c === 'string') return <Md>{c}</Md>;
  const parts: ReactNode[] = [];
  if (c.text) parts.push(<Md key="t">{c.text}</Md>);
  if (c.code) parts.push(<code key="c" data-short={isShortCode(c.code) ? '' : undefined}>{c.code}</code>);
  if (c.badge)
    parts.push(
      <span key="b" className={badgeClass(c.badge.kind)}>
        <Label>{c.badge.text}</Label>
      </span>,
    );
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 ? ' ' : ''}
          {p}
        </span>
      ))}
    </>
  );
}

function Table({ b }: { b: TableBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      {b.desc && (
        <p className="section-desc" style={{ marginBottom: 16 }}>
          <Md>{b.desc}</Md>
        </p>
      )}
      <table className="data-table">
        <thead>
          <tr>
            {b.columns.map((col, i) => (
              <th key={i}>
                <Label>{col}</Label>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.map((row, i) => {
            const cells = Array.isArray(row) ? row : row.cells;
            const tone = Array.isArray(row) ? undefined : row.tone;
            return (
              <tr key={i} className={semToneCls(tone)}>
                {cells.map((cell, j) => (
                  <td key={j} data-col={b.columns[j] === undefined ? undefined : labelText(b.columns[j])}>
                    <CellView c={cell} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Callout({ b }: { b: CalloutBlock }) {
  const c = CALLOUT[b.kind] ?? CALLOUT.info;
  return (
    <div className={c.box}>
      <span className="icon">{c.icon}</span>
      <span>
        <Md>{b.text}</Md>
      </span>
    </div>
  );
}

function Pipeline({ b }: { b: PipelineBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="pipeline">
        {b.steps.map((s, i) => (
          <div className="pipe-step" key={i}>
            {s.label && (
              <div className="pipe-label">
                <Label>{s.label}</Label>
              </div>
            )}
            <div className="pipe-name">
              <Label>{s.name}</Label>
            </div>
            {s.desc && (
              <div className="pipe-desc">
                <Md>{s.desc}</Md>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Conclusion({ b }: { b: ConclusionBlock }) {
  const paras = Array.isArray(b.body) ? b.body : [b.body];
  return (
    <div className="conclusion">
      {b.title && (
        <h3>
          <Label>{b.title}</Label>
        </h3>
      )}
      <p>
        {paras.map((para, i) => (
          <span key={i}>
            {i > 0 && (
              <>
                <br />
                <br />
              </>
            )}
            <Md>{para}</Md>
          </span>
        ))}
      </p>
    </div>
  );
}

// 구문 강조(10-29 · 규칙 = ./codeHighlight 머리) — 강조기는 처음 쓸 때 한 번 싣는다(mermaid 처럼 따로 떨어진 묶음).
// 싣기 전 · 실패 · 모르는 언어 · 큰 블록은 예전 마크업 그대로(`<code>` 에 class 없음).
let highlighterLoad: Promise<typeof import('./highlighter')> | null = null;

function useHighlighted(lang: string | undefined, content: string): ReactNode[] | null {
  const want = highlightLang(lang, content);
  const wantKey = want ? `${want}:${content}` : ''; // 문법 이름엔 ':' 가 없다 — 첫 ':' 앞이 문법
  const [done, setDone] = useState<{ key: string; nodes: ReactNode[] } | null>(null);
  useEffect(() => {
    if (!want) return;
    let cancelled = false;
    (highlighterLoad ??= import('./highlighter'))
      .then((h) => {
        const nodes = h.highlightToReact(want, content);
        if (!cancelled && nodes) setDone({ key: wantKey, nodes });
      })
      .catch((e: unknown) => {
        highlighterLoad = null; // 다음 블록이 다시 싣게
        noteChunkError(e, 'highlight'); // 조각을 못 불러옴 = 대시보드 새 판(띠 · frame/newBuild.ts) — 코드는 색 없이 그대로
      });
    return () => {
      cancelled = true;
    };
  }, [want, wantKey, content]);
  return want && done && done.key === wantKey ? done.nodes : null;
}

function Code({ b }: { b: CodeBlock }) {
  const hl = useHighlighted(b.lang, b.content);
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="code-wrap">
        {b.lang && <span className="code-lang">{b.lang}</span>}
        <pre className="code-block">
          <code className={hl ? 'hljs' : undefined}>{hl ?? b.content}</code>
        </pre>
      </div>
    </div>
  );
}

// mermaid is heavy → load it lazily (only when a report actually has a diagram).
let mermaidSeq = 0;
let mermaidReady = false;
/** A page-unique element id for one diagram — used as a useState initializer, so it runs once per diagram, not on every render. */
const nextMermaidId = (): string => `mmd-${(mermaidSeq += 1)}`;

/** 머메이드를 못 그렸을 때(11-14 #2211 묶음 I 아홉째) — 둘을 가른다(옛 화면은 둘 다 원문 글로 내려앉아 "그림 글이 틀렸다"로 보였다):
 *  load = 그림 조각을 못 불러옴(대시보드 새 판 · frame/newBuild.ts) → 안내 + [새로 고침] · 원문은 접어 둔다 ·
 *  parse = 그림 글(DSL)을 읽지 · 그리지 못함 → 원문 그대로 + "그림 글 오류" */
export function MermaidFallback({ kind, source, onReload = () => window.location.reload() }: { kind: 'load' | 'parse'; source: string; onReload?: () => void }) {
  const L = t().reports.blocks;
  if (kind === 'load')
    return (
      <div className="info-box" role="status" data-mermaid-fail="load">
        <span className="icon">↻</span>
        <div className="mermaid-reload">
          <div>{L.mermaidNewBuild}</div>
          <button type="button" className="reload-btn" onClick={onReload}>
            {L.reload}
          </button>
          <details className="mermaid-source">
            <summary>{L.mermaidSource}</summary>
            <pre className="code-block">
              <code>{source}</code>
            </pre>
          </details>
        </div>
      </div>
    );
  return (
    <div className="code-wrap" data-mermaid-fail="parse">
      <span className="code-lang">{L.mermaidParseError}</span>
      <pre className="code-block">
        <code>{source}</code>
      </pre>
    </div>
  );
}

function Mermaid({ b }: { b: MermaidBlock }) {
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState<'load' | 'parse' | null>(null);
  const [mermaidId] = useState(nextMermaidId);
  useEffect(() => {
    let cancelled = false;
    import('mermaid')
      .then(({ default: mermaid }) => {
        if (!mermaidReady) {
          mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'dark' });
          mermaidReady = true;
        }
        return mermaid.render(mermaidId, b.content);
      })
      .then(({ svg: out }) => {
        if (!cancelled) {
          setSvg(out);
          setFailed(null);
        }
      })
      .catch((e: unknown) => {
        // 조각을 못 불러옴(새 판 — 띠도 같이) ↔ 그림 글 오류 — 판정은 frame/newBuild.ts 한 곳
        const kind = noteChunkError(e, 'mermaid') ? 'load' : 'parse';
        if (!cancelled) setFailed(kind);
      });
    return () => {
      cancelled = true;
    };
  }, [b.content, mermaidId]);

  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      {failed ? (
        <MermaidFallback kind={failed} source={b.content} />
      ) : (
        // SVG is mermaid securityLevel:'strict' output (DOMPurify-sanitized) — trusted.
        <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
    </div>
  );
}

const PROGRESS_TONES = new Set(['teal', 'yellow', 'red', 'muted']);
const progressTone = (t?: string) => (t && PROGRESS_TONES.has(t) ? t : 'teal');

function Progress({ b }: { b: ProgressBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="progress-list">
        {b.items.map((it, i) => {
          const max = it.max && it.max > 0 ? it.max : 100;
          const pct = Math.max(0, Math.min(100, Math.round((it.value / max) * 100)));
          return (
            <div className="progress-item" key={i}>
              <div className="progress-head">
                <span className="progress-label">
                  <Label>{it.label}</Label>
                  {it.sub && (
                    <small className="progress-sub">
                      <Label>{it.sub}</Label>
                    </small>
                  )}
                </span>
                <span className="progress-val">{pct}%</span>
              </div>
              <div className="progress-track">
                <div className={`progress-fill ${progressTone(it.tone)}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Collapsible drill-down using the native <details> element — works with NO JS,
// so it stays interactive in the downloaded self-contained .html (which is a DOM
// snapshot without a React runtime). summary/detail render through <Md> (safe).
function Disclosure({ b }: { b: DisclosureBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="disclosure-list">
        {b.items.map((it, i) => {
          const paras = Array.isArray(it.detail) ? it.detail : [it.detail];
          return (
            <details className="disclosure" key={i} open={it.open}>
              <summary className="disclosure-summary">
                <Md>{it.summary}</Md>
              </summary>
              <div className="disclosure-detail">
                {paras.map((para, j) => (
                  <p key={j}>
                    <Md>{para}</Md>
                  </p>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

// ─── chart (native inline SVG) ────────────────────────────
// Pure, SYNCHRONOUS render (no library, no canvas, no effects). Because the SVG is
// produced synchronously it survives BOTH the script-less download snapshot AND
// renderToStaticMarkup verification — unlike mermaid (async browser render). Colors
// come from a fixed enum palette (agent never sends a raw color), mirroring the
// badge/progress enum→class safety rule.
const CHART_PALETTE = ['teal', 'green', 'yellow', 'red', 'purple', 'muted'] as const;
type ChartTone = (typeof CHART_PALETTE)[number];
// Concrete hex mirrors the .report-root CSS vars (reportCss.ts). Hex (not var()) so
// the paint survives in the standalone .html wherever the SVG is rendered — var() in
// SVG presentation attributes is not universally supported.
const CHART_HEX: Record<ChartTone, string> = {
  teal: '#00c9e0',
  green: '#06d6a0',
  yellow: '#ffd166',
  red: '#ff6b8a',
  purple: '#a78bfa',
  muted: '#64748b',
};
const isChartTone = (t: string | undefined): t is ChartTone => !!t && t in CHART_HEX;
const chartTone = (tone: string | undefined, i: number): ChartTone => (isChartTone(tone) ? tone : CHART_PALETTE[i % CHART_PALETTE.length]);

const fmtNum = (v: number): string => {
  if (!Number.isFinite(v)) return '';
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(1);
  return String(parseFloat(v.toFixed(2)));
};

// "nice" axis numbers (Heckbert): snap a range/step to 1·2·5·10^k.
const niceNum = (range: number, round: boolean): number => {
  const exp = Math.floor(Math.log10(range || 1));
  const f = range / Math.pow(10, exp);
  const nf = round
    ? f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10
    : f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nf * Math.pow(10, exp);
};
// domain + ~5 nicely-rounded ticks spanning [lo, hi].
const niceScale = (lo: number, hi: number, maxTicks = 5): { min: number; max: number; ticks: number[] } => {
  if (!(hi > lo)) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.1 : 1; // flat data → pad around it
    lo -= pad;
    hi += pad;
  }
  const step = niceNum(niceNum(hi - lo, false) / Math.max(1, maxTicks - 1), true);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step * 0.5; v += step) ticks.push(Number(v.toFixed(10)));
  return { min, max, ticks };
};

function Chart({ b }: { b: ChartBlock }) {
  // SVG <text> 는 <code> · <strong> 을 못 담는다 → 라벨 표시자만 뺀 글(B14)
  const series = (b.series ?? []).map((s) => ({ ...s, name: labelText(s.name) }));
  const catCount = Math.max(b.xLabels?.length ?? 0, ...series.map((s) => s.data.length), 1);
  const labels = (b.xLabels ?? Array.from({ length: catCount }, (_, i) => String(i + 1))).map(labelText);
  const refs = b.refLines ?? [];

  // ── y domain + ticks ──
  const yVals = series.flatMap((s) => s.data).filter((v) => Number.isFinite(v));
  const refYs = refs.filter((r) => r.axis === 'y').map((r) => r.value);
  let lo = Math.min(...yVals, ...refYs);
  let hi = Math.max(...yVals, ...refYs);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  if (b.kind === 'bar') lo = Math.min(lo, 0); // bars read from a 0 baseline
  const scale = niceScale(lo, hi, 5);
  const pinned = b.yAxis?.min != null || b.yAxis?.max != null;
  const yMin = b.yAxis?.min ?? scale.min;
  const yMax = b.yAxis?.max ?? scale.max;
  const yTicks = pinned
    ? Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4)
    : scale.ticks.filter((t) => t >= yMin - 1e-9 && t <= yMax + 1e-9);

  // ── layout (viewBox units; CSS scales to container width) ──
  const VBW = 720;
  const ML = 54;
  const MR = 18;
  const MT = 16;
  const plotH = 240;
  const plotW = VBW - ML - MR;
  const plotBottom = MT + plotH;
  const xLabelsH = 22;
  const xTitleH = b.xAxisLabel ? 18 : 0;
  const showLegend = b.legend ?? series.length > 1;

  // legend wraps greedily into rows (SVG has no auto-flow).
  const estW = (name: string) => 20 + name.length * 6.6 + 16;
  const legendRows: { name: string; tone: ChartTone; w: number }[][] = [[]];
  let rowW = 0;
  series.forEach((s, i) => {
    const w = estW(s.name);
    const cur = legendRows[legendRows.length - 1];
    if (rowW + w > VBW - ML && cur.length) {
      legendRows.push([]);
      rowW = 0;
    }
    legendRows[legendRows.length - 1].push({ name: s.name, tone: chartTone(s.tone, i), w });
    rowW += w;
  });
  const legendH = showLegend ? legendRows.length * 18 + 8 : 0;
  const VBH = MT + plotH + xLabelsH + xTitleH + legendH;

  // ── scales ──
  const span = yMax - yMin || 1;
  const yPos = (v: number) => MT + plotH * (1 - (v - yMin) / span);
  const bandW = plotW / catCount;
  const xBand = (i: number) => ML + bandW * (i + 0.5);
  const xLine = (i: number) => (catCount <= 1 ? ML + plotW / 2 : ML + (plotW * i) / (catCount - 1));
  const xAt = b.kind === 'bar' ? xBand : xLine;
  const baseY = Math.max(MT, Math.min(plotBottom, yPos(0)));
  const labelStep = catCount > 12 ? Math.ceil(catCount / 12) : 1; // thin crowded x labels
  const groupW = bandW * 0.7;
  const barW = b.kind === 'bar' ? groupW / Math.max(1, series.length) : 0;

  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="chart-block">
        <svg
          className="chart-svg"
          viewBox={`0 0 ${VBW} ${VBH}`}
          role="img"
          aria-label={`${b.kind} chart${b.subTitle ? `: ${labelText(b.subTitle)}` : ''} — ${series
            .map((s) => s.name)
            .join(', ')}`}
        >
          {/* y gridlines + tick labels */}
          {yTicks.map((t, i) => (
            <g key={`y${i}`}>
              <line className="chart-grid" x1={ML} y1={yPos(t)} x2={ML + plotW} y2={yPos(t)} />
              <text className="chart-tick" x={ML - 8} y={yPos(t) + 3.5} textAnchor="end">
                {fmtNum(t)}
              </text>
            </g>
          ))}

          {/* axes */}
          <line className="chart-axis-line" x1={ML} y1={MT} x2={ML} y2={plotBottom} />
          <line className="chart-axis-line" x1={ML} y1={baseY} x2={ML + plotW} y2={baseY} />

          {/* x category labels */}
          {labels.map((lab, i) =>
            i % labelStep === 0 ? (
              <text key={`x${i}`} className="chart-tick" x={xAt(i)} y={plotBottom + 15} textAnchor="middle">
                {lab}
              </text>
            ) : null,
          )}

          {/* series */}
          {b.kind === 'line'
            ? series.map((s, si) => {
                const tone = chartTone(s.tone, si);
                const color = CHART_HEX[tone];
                const pts = s.data.map((v, i) => `${xAt(i)},${yPos(v)}`).join(' ');
                return (
                  <g key={`s${si}`} data-tone={tone}>
                    <polyline className="chart-line" points={pts} stroke={color} />
                    {s.data.map((v, i) => (
                      <circle key={i} className="chart-dot" cx={xAt(i)} cy={yPos(v)} r={2.6} fill={color} />
                    ))}
                  </g>
                );
              })
            : series.map((s, si) =>
                s.data.map((v, i) => {
                  const x = xBand(i) - groupW / 2 + barW * si;
                  return (
                    <rect
                      key={`b${si}-${i}`}
                      className="chart-bar"
                      x={x}
                      y={Math.min(yPos(v), baseY)}
                      width={Math.max(1, barW - 2)}
                      height={Math.abs(yPos(v) - baseY)}
                      fill={CHART_HEX[chartTone(s.tone, si)]}
                      data-tone={chartTone(s.tone, si)}
                    />
                  );
                }),
              )}

          {/* reference lines (dashed) */}
          {refs.map((r, i) => {
            const tone = chartTone(r.tone ?? 'muted', 0);
            const color = CHART_HEX[tone];
            if (r.axis === 'y') {
              const y = yPos(r.value);
              return (
                <g key={`r${i}`} data-tone={tone}>
                  <line className="chart-refline" x1={ML} y1={y} x2={ML + plotW} y2={y} stroke={color} />
                  {r.label && (
                    <text className="chart-reflabel" x={ML + plotW - 4} y={y - 4} textAnchor="end" fill={color}>
                      {labelText(r.label)}
                    </text>
                  )}
                </g>
              );
            }
            const x = xAt(r.value);
            return (
              <g key={`r${i}`} data-tone={tone}>
                <line className="chart-refline" x1={x} y1={MT} x2={x} y2={plotBottom} stroke={color} />
                {r.label && (
                  <text className="chart-reflabel" x={x + 4} y={MT + 10} textAnchor="start" fill={color}>
                    {labelText(r.label)}
                  </text>
                )}
              </g>
            );
          })}

          {/* axis titles */}
          {b.yAxis?.label && (
            <text
              className="chart-axis-title"
              x={14}
              y={MT + plotH / 2}
              textAnchor="middle"
              transform={`rotate(-90 14 ${MT + plotH / 2})`}
            >
              {labelText(b.yAxis.label)}
            </text>
          )}
          {b.xAxisLabel && (
            <text
              className="chart-axis-title"
              x={ML + plotW / 2}
              y={plotBottom + xLabelsH + 12}
              textAnchor="middle"
            >
              {labelText(b.xAxisLabel)}
            </text>
          )}

          {/* legend */}
          {showLegend &&
            legendRows.map((row, ri) => {
              let x = ML;
              const y = MT + plotH + xLabelsH + xTitleH + 14 + ri * 18;
              return (
                <g key={`lg${ri}`}>
                  {row.map((it, ii) => {
                    const ix = x;
                    x += it.w;
                    return (
                      <g key={ii} data-tone={it.tone}>
                        <rect className="chart-legend-swatch" x={ix} y={y - 8} width={12} height={12} fill={CHART_HEX[it.tone]} />
                        <text className="chart-legend-text" x={ix + 18} y={y + 2}>
                          {it.name}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
        </svg>
      </div>
    </div>
  );
}

// ─── image (raster, inlined base64 data URI) ──────────────
// SYNCHRONOUS render from the resolved data: URI (ReportView pre-fetches → context).
// `src` is ALWAYS a data: URI we built from our own /images bytes (the agent supplies
// only `ref`, never a URL) → no SSRF, no external tracking, no javascript:/data:text
// vector. alt/caption are auto-escaped (JSX / <Md>); no dangerouslySetInnerHTML. NO
// SVG (raster-only, enforced server-side) → no inline-SVG <script> surface.
const IMG_ALIGN: Record<string, string> = { left: 'img-left', center: 'img-center', right: 'img-right' };

function ImageBlockView({ b }: { b: ImageBlock }) {
  const resolve = useContext(ImageDataContext);
  const src = resolve(b.ref);
  const alignCls = IMG_ALIGN[b.align ?? 'center'] ?? 'img-center';
  // Never wider than its column — a plain pixel cap would put the right side of the picture off a phone screen
  const cap = b.maxWidth ? { maxWidth: `min(100%, ${b.maxWidth}px)` } : undefined;
  return (
    <figure className={`report-image ${alignCls}`}>
      {src ? (
        <img className="report-image-img" src={src} alt={b.alt} style={cap} loading="lazy" />
      ) : (
        <div className="image-missing" style={cap}>
          <span className="image-missing-icon">🖼️</span>
          <span>{b.alt || t().reports.blocks.imageMissing}</span>
        </div>
      )}
      {b.caption && (
        <figcaption className="image-caption">
          <Md>{b.caption}</Md>
        </figcaption>
      )}
    </figure>
  );
}

// ─── editorial ("paper"-era) structural blocks ────────────
// railPipeline: vertical rail of tone-colored dots + connectors; each step a titled
// node with optional per-step badge. The vertical sibling of the horizontal Pipeline.
function RailPipeline({ b }: { b: RailPipelineBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="rail-pipeline">
        {b.steps.map((s, i) => (
          <div className="rail-step" key={i}>
            <div className="rail-gutter">
              <span className={`rail-dot ${semToneCls(s.tone, 'accent')}`} />
              <span className="rail-line" />
            </div>
            <div className="rail-body">
              <div className="rail-name">
                <Label>{s.name}</Label>
                {s.badge && (
                  <span className={`rail-badge ${semToneCls(s.badge.tone, 'accent')}`}>
                    <Label>{s.badge.text}</Label>
                  </span>
                )}
              </div>
              {s.desc && (
                <div className="rail-desc">
                  <Md>{s.desc}</Md>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// branchCompare: 2–N typed columns side by side (A vs B). Tone-colored header,
// optional mono tag chip, paragraph body.
function BranchCompare({ b }: { b: BranchCompareBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <div className="branch-compare">
        {b.columns.map((col, i) => {
          const paras = Array.isArray(col.body) ? col.body : [col.body];
          return (
            <div className={`branch-col ${semToneCls(col.tone, 'accent')}`} key={i}>
              <div className="branch-header">
                <Label>{col.header}</Label>
              </div>
              {col.tag && (
                <span className="branch-tag">
                  <Label>{col.tag}</Label>
                </span>
              )}
              {paras.map((p, j) => (
                <p className="branch-body" key={j}>
                  <Md>{p}</Md>
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// defGrid: definition/summary grid — term → value (+ optional sub), wrapping.
function DefGrid({ b }: { b: DefGridBlock }) {
  return (
    <div className="sub-section">
      {b.subTitle && (
        <div className="sub-title">
          <Label>{b.subTitle}</Label>
        </div>
      )}
      <dl className="def-grid">
        {b.items.map((it, i) => (
          <div className="def-item" key={i}>
            <dt className="def-term">
              <Label>{it.term}</Label>
            </dt>
            <dd className="def-value">
              <Label>{it.value}</Label>
              {it.sub && (
                <small className="def-sub">
                  <Md>{it.sub}</Md>
                </small>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// spotlight: emphasized insight/trap box — tone accent, lead paragraph(s), optional
// monospace causal chain (path) rendered as arrow-connected lines.
function Spotlight({ b }: { b: SpotlightBlock }) {
  const paras = Array.isArray(b.body) ? b.body : [b.body];
  return (
    <div className={`spotlight ${semToneCls(b.tone, 'accent')}`}>
      {b.title && (
        <div className="spotlight-title">
          <Label>{b.title}</Label>
        </div>
      )}
      {paras.map((p, i) => (
        <p className="spotlight-body" key={i}>
          <Md>{p}</Md>
        </p>
      ))}
      {b.path && b.path.length > 0 && (
        <div className="spotlight-path">
          {b.path.map((step, i) => (
            <div className="spotlight-path-step" key={i}>
              <Md>{step}</Md>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── dispatcher ───────────────────────────────────────────
export function BlockNode({ block }: { block: Block }) {
  switch (block.type) {
    case 'hero':
      return <Hero b={block} />;
    case 'pillars':
      return <Pillars b={block} />;
    case 'section':
      return <Section b={block} />;
    case 'cards':
      return <Cards b={block} />;
    case 'bullets':
      return <Bullets b={block} />;
    case 'table':
      return <Table b={block} />;
    case 'callout':
      return <Callout b={block} />;
    case 'pipeline':
      return <Pipeline b={block} />;
    case 'conclusion':
      return <Conclusion b={block} />;
    case 'code':
      return <Code b={block} />;
    case 'mermaid':
      return <Mermaid b={block} />;
    case 'progress':
      return <Progress b={block} />;
    case 'disclosure':
      return <Disclosure b={block} />;
    case 'chart':
      return <Chart b={block} />;
    case 'image':
      return <ImageBlockView b={block} />;
    case 'railPipeline':
      return <RailPipeline b={block} />;
    case 'branchCompare':
      return <BranchCompare b={block} />;
    case 'defGrid':
      return <DefGrid b={block} />;
    case 'spotlight':
      return <Spotlight b={block} />;
    case 'asks':
      return <Asks b={block} />;
    case 'track':
      return <Track b={block} />;
    case 'dayline':
      return <Dayline b={block} />;
    case 'tally':
      return <Tally b={block} />;
    default:
      return null;
  }
}
