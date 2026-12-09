// zod validation for report block data. The full (recursive) schema validates
// inside the register_report handler; the MCP inputSchema stays loose
// (blocks: array) so the manifest's JSON-Schema export doesn't have to encode a
// recursive union. Agents learn the real shape from list_report_templates.
import { z } from 'zod';

export const BADGE_KINDS = [
  'done',
  'wip',
  'block',
  'defer',
  'next',
  'pri-now',
  'pri-short',
  'pri-mid',
  'pri-defer',
] as const;
export const TONES = ['teal', 'yellow', 'red', 'default'] as const;
export const CALLOUT_KINDS = ['info', 'warn', 'defer', 'good', 'acc'] as const;
// Theme-neutral semantic tone vocabulary for the editorial ("paper"-era) structural
// blocks — railPipeline dots, branchCompare headers, spotlight accent, table row
// tint. Names are semantic, NOT colors: each theme (dark/paper) maps them to its own
// palette via CSS vars, so a block authored with tone:'accent' renders under BOTH
// skins. Same XSS rule as badge/callout — agents pick an enum, never a raw color.
export const SEMANTIC_TONES = ['accent', 'good', 'warn', 'danger', 'muted', 'neutral'] as const;
// Series/ref-line colors for the chart block — fixed palette mapped to the
// .report-root CSS vars (--teal … --muted). Agents pick an enum only (never a raw
// color string), so styling stays code-controlled (same XSS rule as badge/tone).
export const CHART_TONES = ['teal', 'green', 'yellow', 'red', 'purple', 'muted'] as const;
// Progress-bar fill colors. Deliberately NOT the same list as CHART_TONES — a bar
// reads as a status (on track / slipping / blocked / inactive), so it takes the
// four status colors and not the series palette. Exported for the same reason as
// the others: the catalog must DERIVE its enum text, never re-type it.
export const PROGRESS_TONES = ['teal', 'yellow', 'red', 'muted'] as const;

const badge = z.object({ text: z.string(), kind: z.enum(BADGE_KINDS) });
const cell = z.union([
  z.string(),
  z.object({
    text: z.string().optional(),
    code: z.string().optional(),
    badge: badge.optional(),
  }),
]);

const hero = z.object({
  type: z.literal('hero'),
  eyebrow: z.string().optional(),
  title: z.string(),
  titleEm: z.string().optional(),
  subtitle: z.string().optional(),
  stats: z
    .array(z.object({ value: z.string(), label: z.string(), tone: z.enum(TONES).optional() }))
    .optional(),
});
const pillars = z.object({
  type: z.literal('pillars'),
  items: z.array(z.object({ icon: z.string().optional(), name: z.string(), sub: z.string().optional() })),
});
const cards = z.object({
  type: z.literal('cards'),
  subTitle: z.string().optional(),
  items: z.array(
    z.object({
      icon: z.string().optional(),
      title: z.string(),
      desc: z.string().optional(),
      badge: badge.optional(),
    }),
  ),
});
const bullets = z.object({
  type: z.literal('bullets'),
  subTitle: z.string().optional(),
  items: z.array(z.object({ text: z.string(), subItems: z.array(z.string()).optional() })),
});
// A row is either a bare cell array (back-compat with every existing report) or
// {cells, tone?} for semantic row tinting (e.g. mark the problematic row danger-red,
// the good row green). The renderer normalizes both shapes.
const tableRow = z.union([
  z.array(cell),
  z.object({ cells: z.array(cell), tone: z.enum(SEMANTIC_TONES).optional() }),
]);
const table = z.object({
  type: z.literal('table'),
  subTitle: z.string().optional(),
  desc: z.string().optional(),
  columns: z.array(z.string()),
  rows: z.array(tableRow),
});
const callout = z.object({
  type: z.literal('callout'),
  kind: z.enum(CALLOUT_KINDS),
  text: z.string(),
});
const pipeline = z.object({
  type: z.literal('pipeline'),
  subTitle: z.string().optional(),
  steps: z.array(z.object({ label: z.string().optional(), name: z.string(), desc: z.string().optional() })),
});
const conclusion = z.object({
  type: z.literal('conclusion'),
  title: z.string().optional(),
  body: z.union([z.string(), z.array(z.string())]),
});
// Verbatim multi-line code/command block. `content` renders as-is (newlines
// preserved, NO markdown) inside <pre> — JSX auto-escapes, so it is XSS-safe.
const code = z.object({
  type: z.literal('code'),
  subTitle: z.string().optional(),
  lang: z.string().optional(),
  content: z.string(),
});
// Diagram block. `content` is a mermaid DSL string rendered client-side to SVG
// with securityLevel:'strict' (DOMPurify-sanitized) — safe for agent input.
const mermaid = z.object({
  type: z.literal('mermaid'),
  subTitle: z.string().optional(),
  content: z.string(),
});
// Progress bars: each item renders a label + a bar filled to value/max (% default 100).
const progress = z.object({
  type: z.literal('progress'),
  subTitle: z.string().optional(),
  items: z.array(
    z.object({
      label: z.string(),
      sub: z.string().optional(),
      value: z.number(),
      max: z.number().optional(),
      tone: z.enum(PROGRESS_TONES).optional(),
    }),
  ),
});
// Collapsible drill-down: each item is a native <details>/<summary> disclosure —
// summary stays visible, detail expands on click. Native HTML (no JS), so it
// remains interactive in the downloaded self-contained .html. summary/detail are
// safe markdown; detail may be paragraphs (string[]). open=true starts expanded.
const disclosure = z.object({
  type: z.literal('disclosure'),
  subTitle: z.string().optional(),
  items: z.array(
    z.object({
      summary: z.string(),
      detail: z.union([z.string(), z.array(z.string())]),
      open: z.boolean().optional(),
    }),
  ),
});
// Native chart: agent submits structured numeric data only; rendered client-side
// to an inline <svg> (synchronous, no library, no canvas). Because it renders
// synchronously it survives BOTH the script-less download snapshot AND
// renderToStaticMarkup verification — unlike mermaid (async browser render).
// x is categorical (evenly spaced); multi-series share xLabels. Colors are enum
// tones only. line|bar covers the common progress/comparison shapes.
const chart = z.object({
  type: z.literal('chart'),
  subTitle: z.string().optional(),
  kind: z.enum(['line', 'bar']),
  series: z
    .array(
      z.object({
        name: z.string(),
        data: z.array(z.number()),
        tone: z.enum(CHART_TONES).optional(),
      }),
    )
    .min(1),
  xLabels: z.array(z.string()).optional(),
  yAxis: z
    .object({ label: z.string().optional(), min: z.number().optional(), max: z.number().optional() })
    .optional(),
  xAxisLabel: z.string().optional(),
  legend: z.boolean().optional(),
  refLines: z
    .array(
      z.object({
        axis: z.enum(['x', 'y']),
        value: z.number(),
        label: z.string().optional(),
        tone: z.enum(CHART_TONES).optional(),
      }),
    )
    .optional(),
});
// Raster image block. The agent uploads bytes out-of-band (REST POST /images,
// which re-encodes via sharp → strips EXIF/metadata, neutralizes polyglots, forces
// a real raster format) and receives an image_id; the block carries ONLY that id in
// `ref` — never raw bytes (block JSON stays small; bytes live in report_images).
// NO SVG, NO external URL (raster-only, agent never supplies a URL → no SSRF/XSS).
// `alt` is required (a11y + fallback text when the image is missing). The hub-ui
// resolves `ref` → an inlined base64 data URI so the downloaded .html is self-contained.
const image = z.object({
  type: z.literal('image'),
  ref: z.string(),                                            // image_id from POST /images
  alt: z.string(),                                            // required; plain text
  caption: z.string().optional(),                             // safe markdown (bold/code/link)
  maxWidth: z.number().int().positive().max(2000).optional(), // display px cap
  align: z.enum(['left', 'center', 'right']).optional(),
});
// ─── editorial ("paper"-era) structural blocks ───────────
// Ported from the hand-authored editorial sample. All theme-portable (semantic
// tones), all safe (agent submits structured data only; code owns the CSS).

// railPipeline: a vertical step flow — a rail of tone-colored dots + connectors,
// each step a titled node with description and an optional per-step badge. The
// horizontal `pipeline` block is the compact sibling; this is for longer annotated
// sequences (an inference path, a build pipeline, a decision flow).
const railStepBadge = z.object({ text: z.string(), tone: z.enum(SEMANTIC_TONES).optional() });
const railPipeline = z.object({
  type: z.literal('railPipeline'),
  subTitle: z.string().optional(),
  steps: z.array(
    z.object({
      name: z.string(),
      desc: z.string().optional(),
      tone: z.enum(SEMANTIC_TONES).optional(),
      badge: railStepBadge.optional(),
    }),
  ),
});
// branchCompare: 2–N typed columns side by side (A vs B comparison). Each column
// has a tone-colored header, an optional mono tag chip (a filename/function), and a
// paragraph body (one string or several).
const branchCompare = z.object({
  type: z.literal('branchCompare'),
  subTitle: z.string().optional(),
  columns: z
    .array(
      z.object({
        header: z.string(),
        tone: z.enum(SEMANTIC_TONES).optional(),
        tag: z.string().optional(),
        body: z.union([z.string(), z.array(z.string())]),
      }),
    )
    .min(1),
});
// defGrid: a definition/summary grid — term → value (+ optional sub-line), wrapping
// to a responsive grid. The compact "at a glance" strip (distinct from hero.stats:
// term-led, multi-line, wraps).
const defGrid = z.object({
  type: z.literal('defGrid'),
  subTitle: z.string().optional(),
  items: z.array(z.object({ term: z.string(), value: z.string(), sub: z.string().optional() })),
});
// spotlight: an emphasized "key insight / trap" box — tone-accented, a lead
// paragraph (or several), and an optional monospace causal chain (`path`) rendered
// as arrow-connected lines. For the one finding that deserves visual weight. Compose
// a plain `callout` after it if you need a trailing note (no nesting).
const spotlight = z.object({
  type: z.literal('spotlight'),
  title: z.string().optional(),
  tone: z.enum(SEMANTIC_TONES).optional(),
  body: z.union([z.string(), z.array(z.string())]),
  path: z.array(z.string()).optional(),
});
const section = z.object({
  type: z.literal('section'),
  num: z.string().optional(),
  title: z.string(),
  desc: z.string().optional(),
  // recursive: a section contains more blocks. lazy() defers the reference so
  // blockSchema is resolved at parse time (after module init), not at definition.
  blocks: z.array(z.lazy((): z.ZodTypeAny => blockSchema)).default([]),
});

export const blockSchema: z.ZodTypeAny = z.discriminatedUnion('type', [
  hero,
  pillars,
  section,
  cards,
  bullets,
  table,
  callout,
  pipeline,
  conclusion,
  code,
  mermaid,
  progress,
  disclosure,
  chart,
  image,
  railPipeline,
  branchCompare,
  defGrid,
  spotlight,
]);

export const reportDataSchema = z.object({
  blocks: z.array(blockSchema),
  // Known meta fields are typed (layout is a strict enum → an invalid layout is
  // rejected at register_report); .passthrough() still allows extra keys.
  meta: z
    .object({
      tag: z.string().optional(),
      date: z.string().optional(),
      footer: z.string().optional(),
      layout: z.enum(['full', 'plain']).optional(),
      // Visual skin, orthogonal to layout: 'dark' (default dashboard) | 'paper'
      // (light editorial — graph-paper ground, serif headings). Composes with either
      // layout. An invalid theme is rejected at register_report.
      theme: z.enum(['dark', 'paper']).optional(),
    })
    .passthrough()
    .optional(),
});
