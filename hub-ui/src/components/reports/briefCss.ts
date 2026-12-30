// Styles of the "brief" look — appended to REPORT_CSS (reportCss.ts), which stays the one string for the screen and the download.
//
//   BRIEF_BLOCKS_CSS  asks · track · dayline · tally in every theme. Colors come from the theme's variables only.
//   BRIEF_THEME_CSS   the theme itself (meta.theme 'brief'): the conclusion, the numbers and the open questions first; lines
//                     instead of boxes and color bands. Every block has a rule here, so a report never mixes two looks.
//
// Brightness: each color of the theme is a light-dark() pair and `color-scheme` picks one. The dashboard names it with a class
// (brief-dark · brief-light); without one the reader's system decides.
//
// The four blocks measure the column they stand in (container query `rb`), not the window — the dashboard's own menu and the
// section menu take a part of it. The two widths are the ones dayline.ts lays the labels out for.

export const BRIEF_BLOCKS_CSS = `
/* ═══════════════════════════════════════════════════════════
   asks · track · dayline · tally
   ═══════════════════════════════════════════════════════════ */
.report-root {
  --warn-line: rgba(255,209,102,0.32);
  --hair:      rgba(255,255,255,0.07);
  --fs:   14px;
  --fs-s: 13px;
}
.report-root.paper { --warn-line: #e6cb9a; --hair: #dde1e9; }
/* read aloud, not drawn */
.report-root .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.report-root :is(.gfx, .asks-box) { container: rb / inline-size; }
.report-root .gfx { margin: 20px 0 24px; }
.report-root .gfx-t { font-size: var(--fs); font-weight: 700; line-height: 1.55; color: var(--white); }
.report-root .gfx-n { font-size: var(--fs-s); color: var(--text2); margin-top: 8px; }

/* ── asks: what a person has to answer — the only wide orange area of a report ── */
.report-root .asks { list-style: none; background: var(--warn-soft); border: 1px solid var(--warn-line); border-radius: 6px; padding: 4px 20px; }
.report-root .ask { display: grid; grid-template-columns: 24px minmax(0, 1fr) 176px; gap: 2px 12px; padding: 13px 0; border-top: 1px solid var(--warn-line); }
.report-root .ask:first-child { border-top: 0; }
.report-root .ask-no { font-size: calc(var(--fs) + 1px); font-weight: 700; line-height: 1.6; color: var(--warn); font-variant-numeric: tabular-nums; }
.report-root .ask-q { font-size: calc(var(--fs) + 1px); font-weight: 700; line-height: 1.6; color: var(--white); }
.report-root .ask-why { font-size: var(--fs); color: var(--text2); }
.report-root .ask-side { font-size: var(--fs-s); line-height: 1.7; color: var(--text2); }
.report-root .ask-side b { color: var(--white); font-weight: 600; }
@container rb (width < 560px) {
  .report-root .asks { padding: 2px 14px; }
  .report-root .ask { grid-template-columns: 18px minmax(0, 1fr); }
  .report-root .ask-side { grid-column: 2; }
}

/* ── track: the steps and the one the work is at ── */
.report-root .track { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); list-style: none; margin-top: 12px; }
.report-root .track li { position: relative; padding: 30px 10px 0 0; font-size: var(--fs-s); line-height: 1.45; color: var(--text2); word-break: keep-all; overflow-wrap: anywhere; }
.report-root .track li::before { content: ''; position: absolute; top: 10px; left: 0; right: 0; height: 3px; background: var(--border); }
.report-root .track li:last-child::before { display: none; }
.report-root .track li.done::before { background: var(--good); }
.report-root .track i { position: absolute; top: 0; left: 0; width: 23px; height: 23px; display: grid; place-items: center; border-radius: 50%; border: 3px solid var(--border); background: var(--bg); box-shadow: 0 0 0 3px var(--bg); font: normal 700 13px/1 var(--font); color: var(--text2); font-variant-numeric: tabular-nums; }
.report-root .track .done i { background: var(--good); border-color: var(--good); color: var(--bg); }
.report-root .track .now i { background: var(--warn); border-color: var(--warn); color: var(--bg); }
.report-root .track b { display: block; font-weight: 600; color: var(--text); }
.report-root .track .now b { font-weight: 700; color: var(--white); }
.report-root .step-desc { display: block; }
@container rb (width < 460px) {
  .report-root .track:not(.many) { display: flex; }
  .report-root .track:not(.many) li { flex: 1; padding: 0; height: 23px; }
  .report-root .track:not(.many) li:last-child { flex: none; width: 23px; }
  .report-root .track:not(.many) .step { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
@container rb (width < 640px) {
  .report-root .track.many { display: flex; }
  .report-root .track.many li { flex: 1; padding: 0; height: 23px; }
  .report-root .track.many li:last-child { flex: none; width: 23px; }
  .report-root .track.many .step { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}

/* ── dayline: the day's events on a clock (positions and label places come from dayline.ts) ── */
.report-root .day { margin-top: 8px; padding-right: 14px; }
.report-root .lane { display: grid; grid-template-columns: 104px minmax(0, 1fr); column-gap: 8px; border-top: 1px solid var(--border); }
.report-root .lane-name { align-self: center; padding: 4px 0; font-size: var(--fs-s); line-height: 1.35; color: var(--text2); word-break: keep-all; overflow-wrap: anywhere; }
.report-root .plot { position: relative; display: flex; flex-direction: column; justify-content: center; }
.report-root .hr { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--hair); }
.report-root .day .row { position: relative; height: 40px; list-style: none; }
.report-root .day .row.spans { height: 46px; }
.report-root .pt { position: absolute; top: 50%; width: 24px; height: 24px; margin: -12px 0 0 -12px; }
.report-root .pt::before { content: ''; position: absolute; inset: 7px; border-radius: 50%; background: var(--good); box-shadow: 0 0 0 2px var(--bg); }
.report-root .pt.key::before { inset: 5px; background: var(--accent); }
.report-root .ticks .pt::before { inset: 3px 10.5px; border-radius: 1px; background: var(--text2); box-shadow: none; }
.report-root .ticks .pt.key::before { inset: 0 10px; background: var(--accent); }
.report-root .pt b { display: none; position: absolute; font: 500 13px/1 var(--font); white-space: nowrap; color: var(--text2); font-variant-numeric: tabular-nums; text-shadow: 0 0 3px var(--bg), 0 0 3px var(--bg); }
.report-root .pt.key b { font-weight: 700; color: var(--white); }
.report-root .day .span { position: absolute; top: 6px; bottom: 6px; min-width: 6px; display: grid; place-items: center; border-radius: 4px; border: 1px solid var(--warn); background: var(--warn-soft); }
.report-root .day .span b { font: 600 13px/1.2 var(--font); white-space: nowrap; color: var(--warn); }
.report-root :is(.pt, .span)::after { content: attr(data-tip); position: absolute; z-index: 3; bottom: 100%; display: none; width: max-content; max-width: 260px; padding: 5px 9px; border-radius: 4px; background: var(--white); color: var(--bg); font: 500 13px/1.45 var(--font); pointer-events: none; }
.report-root .lane:first-child :is(.pt, .span)::after { bottom: auto; top: 100%; }
.report-root :is(.pt, .span):hover::after { display: block; }
.report-root .tip-c::after { left: 50%; transform: translateX(-50%); }
.report-root .tip-s::after { left: 0; }
.report-root .tip-e::after { right: 0; }
.report-root .hours { position: relative; height: 26px; margin-left: 112px; border-top: 1px solid var(--muted); }
.report-root .hours span { position: absolute; top: 5px; transform: translateX(-50%); font-size: 13px; line-height: 1.4; color: var(--text2); white-space: nowrap; font-variant-numeric: tabular-nums; }
.report-root .hours .first { transform: none; }
.report-root .hours .last { transform: translateX(-100%); }
@container rb (width >= 660px) {
  .report-root .day .row.tall { height: 64px; }
  .report-root .ticks.tall .pt::before { inset-block: 7px; }
  .report-root .pt:is(.up, .dn, .rt, .lf) b { display: block; }
  .report-root .pt.up b { bottom: 19px; }
  .report-root .pt.dn b { top: 19px; }
  .report-root .pt:is(.up, .dn).a-c b { left: 50%; transform: translateX(-50%); }
  .report-root .pt:is(.up, .dn).a-s b { left: 8px; }
  .report-root .pt:is(.up, .dn).a-e b { right: 0; }
  .report-root .pt:is(.rt, .lf) b { top: 50%; transform: translateY(-50%); }
  .report-root .pt.rt b { left: 18px; }
  .report-root .pt.lf b { right: 18px; }
  .report-root .day .span:is(.rt, .lf) b { position: absolute; color: var(--text2); }
  .report-root .day .span.rt b { left: calc(100% + 8px); }
  .report-root .day .span.lf b { right: calc(100% + 8px); }
  .report-root .day .span.cut b { max-width: 100%; padding: 0 4px; overflow: hidden; text-overflow: ellipsis; }
}
@container rb (width < 660px) {
  .report-root .day { padding-right: 10px; }
  .report-root .day .row.n-tall { height: 64px; }
  .report-root .ticks.n-tall .pt::before { inset-block: 7px; }
  .report-root .lane { grid-template-columns: 76px minmax(0, 1fr); }
  .report-root .hours { margin-left: 84px; }
  .report-root .hours .alt { display: none; }
  .report-root :is(.pt, .span)::after { max-width: 190px; }
  .report-root .pt:is(.n-up, .n-dn, .n-rt, .n-lf) b { display: block; }
  .report-root .pt.n-up b { bottom: 19px; }
  .report-root .pt.n-dn b { top: 19px; }
  .report-root .pt:is(.n-up, .n-dn).na-c b { left: 50%; transform: translateX(-50%); }
  .report-root .pt:is(.n-up, .n-dn).na-s b { left: 8px; }
  .report-root .pt:is(.n-up, .n-dn).na-e b { right: 0; }
  .report-root .pt:is(.n-rt, .n-lf) b { top: 50%; transform: translateY(-50%); }
  .report-root .pt.n-rt b { left: 18px; }
  .report-root .pt.n-lf b { right: 18px; }
  .report-root .day .span:is(.n-rt, .n-lf) b { position: absolute; color: var(--text2); }
  .report-root .day .span.n-rt b { left: calc(100% + 8px); }
  .report-root .day .span.n-lf b { right: calc(100% + 8px); }
  .report-root .day .span.n-cut b { max-width: 100%; padding: 0 4px; overflow: hidden; text-overflow: ellipsis; }
}

/* ── tally: how many checks ended in which verdict — each verdict has its own pattern, so it reads without color ── */
.report-root .tally { margin-top: 8px; }
.report-root .tally-bar { display: flex; gap: 3px; }
.report-root .tally-bar i { display: block; flex: 1 1 0; min-width: 4px; height: 14px; }
.report-root .tally-bar i:first-child { border-radius: 4px 0 0 4px; }
.report-root .tally-bar i:last-child { border-radius: 0 4px 4px 0; }
.report-root .tally-bar i:only-child { border-radius: 4px; }
.report-root .k-pass    { background: var(--good); }
.report-root .k-partial { background: linear-gradient(to top, var(--warn) 50%, transparent 50%); box-shadow: inset 0 0 0 2px var(--warn); }
.report-root .k-fail    { background: repeating-linear-gradient(90deg, var(--danger) 0 6px, transparent 6px 8px); }
.report-root .k-unseen  { background: repeating-linear-gradient(135deg, var(--muted) 0 2px, transparent 2px 6px); box-shadow: inset 0 0 0 1px var(--muted); }
.report-root .k-na      { box-shadow: inset 0 0 0 1px var(--muted); }
.report-root .tally-key { display: flex; gap: 3px; list-style: none; margin-top: 5px; font-size: var(--fs-s); line-height: 1.5; color: var(--text2); }
.report-root .tally-key b { font-weight: 700; color: var(--white); font-variant-numeric: tabular-nums; }
.report-root .tally.under li { flex: 1 1 0; min-width: 0; white-space: nowrap; }
.report-root .tally.keyed .tally-key { flex-wrap: wrap; gap: 4px 18px; margin-top: 8px; }
.report-root .tally.keyed li { display: flex; align-items: center; gap: 6px; }
.report-root .tally.keyed li i { flex: none; width: 14px; height: 14px; border-radius: 3px; }

@media print {
  .report-root :is(.gfx, .ask) { break-inside: avoid; }
  .report-root :is(.gfx, .asks), .report-root :is(.gfx, .asks) * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`;

export const BRIEF_THEME_CSS = `
/* ═══════════════════════════════════════════════════════════
   BRIEF THEME — the conclusion and the open questions first.
   ═══════════════════════════════════════════════════════════ */
.report-root.brief {
  --bg:       light-dark(#ffffff, #121827);
  --surface:  light-dark(#ffffff, #121827);
  --surface2: light-dark(#f3f5f8, #202937);
  --border:   light-dark(#d6dae2, #384151);
  --hair:     light-dark(#e9ecf1, #232c3c);
  --white:    light-dark(#0d1118, #ffffff);
  --text:     light-dark(#1c212b, #e5e7eb);
  --text2:    light-dark(#414958, #d2d5db);
  --muted:    light-dark(#626b7a, #9ba1ad);
  --accent:   light-dark(#1d56c4, #65a0fd);
  --good:     light-dark(#1a7440, #63d072);
  --warn:     light-dark(#955000, #f5b13d);
  --danger:   light-dark(#b3261e, #ff9189);
  --purple:   light-dark(#5b45a8, #b9a5ee);
  --neutral:  var(--text);
  --accent-soft: light-dark(#e9f0fd, #1b2a47);
  --good-soft:   light-dark(#e5f4ea, #16312a);
  --warn-soft:   light-dark(#fff2da, #382420);
  --danger-soft: light-dark(#fdebe9, #3b2028);
  --warn-line:   light-dark(#e8c68a, #7e4115);
  --teal: var(--accent); --green: var(--good); --yellow: var(--warn); --red: var(--danger);
  --sidebar-w: 212px;
  --fs:   15px;
  --fs-s: 14px;
  color-scheme: light dark;
  font-size: 15px;
  line-height: 1.65;
  word-break: keep-all;
  overflow-wrap: break-word;
}
.report-root.brief.brief-dark  { color-scheme: dark; }
.report-root.brief.brief-light { color-scheme: light; }

/* ── section menu ── */
.report-root.brief aside { background: light-dark(#f3f5f8, #040711); }
.report-root.brief .sidebar-logo .logo-tag { font: 600 13px/1.4 var(--font); letter-spacing: 0; text-transform: none; color: var(--muted); margin-bottom: 2px; }
.report-root.brief .sidebar-logo h2 { font-size: 15px; }
.report-root.brief nav { padding: 10px 0; }
.report-root.brief nav a { font-size: 14px; padding: 8px 20px; color: var(--text2); border-left-width: 3px; }
.report-root.brief nav a .nav-num { flex: none; font: 400 13px var(--font); min-width: 14px; font-variant-numeric: tabular-nums; }
.report-root.brief nav a:hover, .report-root.brief nav a.active { color: var(--white); background: light-dark(#e6eaf1, #202937); border-left-color: transparent; }
.report-root.brief nav a.active { font-weight: 700; border-left-color: var(--accent); }
.report-root.brief .sidebar-footer { font-size: 13px; line-height: 1.6; }

/* ── head: the conclusion is the largest text. It is the bold first sentence of the subtitle (.has-lead);
      a report without one shows its title large instead. ── */
.report-root.brief .hero { background: none; padding: 36px 48px 0; border-bottom: 0; overflow: visible; }
.report-root.brief .hero::before, .report-root.brief .hero::after, .report-root.brief .hero-eyebrow::before { display: none; }
.report-root.brief .hero > * { max-width: 1040px; }
.report-root.brief .hero-eyebrow { display: block; font: 500 14px/1.5 var(--font); letter-spacing: 0; text-transform: none; color: var(--muted); padding-bottom: 10px; margin-bottom: 18px; border-bottom: 2px solid var(--white); }
.report-root.brief .hero h1 { font-size: 30px; font-weight: 700; line-height: 1.35; letter-spacing: -.02em; margin-bottom: 8px; text-wrap: balance; }
.report-root.brief .hero.has-lead h1 { font-size: 18px; line-height: 1.4; letter-spacing: 0; margin-bottom: 6px; color: var(--text2); }
.report-root.brief .hero h1 br { display: none; }
.report-root.brief .hero h1 em { background: none; -webkit-text-fill-color: currentColor; margin-left: 6px; }
.report-root.brief .hero-sub { max-width: 860px; font-size: 16px; line-height: 1.7; margin-bottom: 24px; }
.report-root.brief .has-lead .hero-sub > strong:first-child { display: block; font-size: 30px; line-height: 1.35; letter-spacing: -.02em; margin-bottom: 8px; text-wrap: balance; }
.report-root.brief .hero-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0; border-block: 1px solid var(--border); }
.report-root.brief .stat-item { padding: 14px 18px; border-left: 1px solid var(--border); }
.report-root.brief .stat-item:first-child { border-left: 0; padding-left: 0; }
.report-root.brief .stat-val { font: 700 28px/1.25 var(--font); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.report-root.brief .stat-val.teal { color: var(--white); }
.report-root.brief .stat-label { font-size: 14px; margin-top: 0; }

/* ── body: the place decides the space between blocks, not the block ── */
.report-root.brief .content { padding: 0 48px 64px; max-width: 1136px; }
.report-root.brief .section { opacity: 1; transform: none; transition: none; border-top: 0; padding-top: 0; margin-top: 44px; scroll-margin-top: 20px; }
.report-root.brief .section-header { gap: 8px; align-items: baseline; margin-bottom: 14px; }
.report-root.brief .section-num { background: none; border: 0; padding: 0; font: 700 20px/1.4 var(--font); color: var(--muted); font-variant-numeric: tabular-nums; }
.report-root.brief .section-title { font-size: 20px; line-height: 1.4; }
.report-root.brief .section-desc { font-size: 15px; margin-bottom: 12px; max-width: 860px; }
.report-root.brief .sub-title { font-size: 15px; letter-spacing: 0; text-transform: none; color: var(--white); margin: 0 0 8px; }
.report-root.brief .sub-title::after { display: none; }
.report-root.brief code { background: var(--surface2); color: var(--text2); font-size: 13px; overflow-wrap: anywhere; }
.report-root.brief code[data-short] { white-space: nowrap; }
.report-root.brief .lbl code { font-size: .88em; }
.report-root.brief main a:hover, .report-root.brief .sidebar-footer a:hover { color: var(--white); }
.report-root.brief :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.report-root.brief :is(.section, .content) > :is(.sub-section, .gfx, .spotlight, .conclusion, .five-pillars, .report-image, .info-box, .warn-box, .defer-box, .good-box, .acc-box) { margin: 0 0 20px; }
.report-root.brief .content > :not(.section):first-child { margin-top: 24px; }
.report-root.brief .section > :last-child { margin-bottom: 0; }
.report-root.brief .sub-section + .sub-section { margin-top: 28px; }
.report-root.brief .sub-section > :is(.card-grid, .pipeline, .rail-pipeline, .branch-compare, .def-grid, .progress-list, .disclosure-list, .code-wrap, .chart-block, .mermaid-svg) { margin: 0; }

/* ── table: lines instead of bands ── */
.report-root.brief .data-table { font-size: 15px; margin-bottom: 8px; border-top: 2px solid var(--white); border-bottom: 1px solid var(--border); }
.report-root.brief .data-table thead th { background: none; color: var(--muted); font-size: 14px; font-weight: 500; letter-spacing: 0; text-transform: none; padding: 8px 14px; }
.report-root.brief .data-table tbody td { padding: 11px 14px; border-bottom: 1px solid var(--border); }
.report-root.brief .data-table :is(th, td):first-child { padding-left: 0; }
.report-root.brief .data-table :is(th, td):last-child { padding-right: 0; }
.report-root.brief .data-table td:first-child { font-weight: 600; }
.report-root.brief .data-table tbody tr:not([class*=tone-]) td:first-child { color: var(--white); }
.report-root.brief .data-table tbody tr:hover td { background: none; }

/* ── badges and priority tags ── */
.report-root.brief :is(.card-badge, .pri-tag, .rail-badge) { font: 600 14px/1.5 var(--font); letter-spacing: 0; padding: 1px 9px; border: 0; border-radius: 4px; margin: 0; }
.report-root.brief .card > .card-badge { margin-top: 8px; }
.report-root.brief :is(.badge-done, .pri-mid) { background: var(--good-soft); color: var(--good); }
.report-root.brief :is(.badge-wip, .pri-short) { background: var(--warn-soft); color: var(--warn); }
.report-root.brief :is(.badge-block, .pri-now) { background: var(--danger-soft); color: var(--danger); }
.report-root.brief :is(.badge-defer, .pri-defer, .rail-badge.tone-muted, .rail-badge.tone-neutral) { background: var(--surface2); color: var(--text2); }
.report-root.brief .badge-next { background: var(--accent-soft); color: var(--accent); }

/* ── list ── */
.report-root.brief .bullet-list li { font-size: 15px; padding: 7px 0 7px 18px; border-bottom: 1px solid var(--border); }
.report-root.brief .bullet-list li::before { content: ''; left: 2px; top: 17px; width: 5px; height: 5px; border-radius: 50%; background: var(--muted); }
.report-root.brief .bullet-list li .sub-item { font-size: 14px; padding-left: 0; margin-top: 1px; }
.report-root.brief .bullet-list li .sub-item::before { content: none; }

/* ── cards and pillars: a line on top instead of a box ── */
.report-root.brief .card-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 20px 24px; }
.report-root.brief .card { background: none; border: 0; border-top: 2px solid var(--white); border-radius: 0; padding: 10px 0 0; }
.report-root.brief .card:hover { border-color: var(--white); transform: none; }
.report-root.brief :is(.card-icon, .pillar-icon) { display: none; }
.report-root.brief .card-title { font-size: 16px; margin-bottom: 2px; }
.report-root.brief .card-desc { font-size: 15px; }
.report-root.brief .five-pillars { grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 0; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
.report-root.brief .pillar { background: none; border: 0; border-left: 1px solid var(--border); border-radius: 0; padding: 14px 18px; text-align: left; margin-left: -1px; }
.report-root.brief .pillar-name { font-size: 16px; margin-bottom: 0; }
.report-root.brief .pillar-sub { font-size: 14px; }

/* ── definitions ── */
.report-root.brief .def-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 0 28px; border: 0; border-radius: 0; background: none; }
.report-root.brief .def-item { background: none; padding: 12px 0; border-top: 1px solid var(--border); }
.report-root.brief .def-term { font: 500 14px/1.5 var(--font); letter-spacing: 0; text-transform: none; margin-bottom: 0; }
.report-root.brief .def-value { line-height: 1.4; }
.report-root.brief .def-sub { font-size: 14px; margin-top: 0; }

/* ── steps, comparison, rail ── */
.report-root.brief .pipeline { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; padding: 0; }
.report-root.brief .pipe-step { min-width: 0; text-align: left; padding: 10px 12px; border-radius: 4px; }
.report-root.brief .pipe-step + .pipe-step { margin-left: 0; }
.report-root.brief .pipe-step + .pipe-step::before { display: none; }
.report-root.brief .pipe-label { font: 600 14px/1.5 var(--font); margin-bottom: 2px; }
.report-root.brief .pipe-name { font-size: 15px; line-height: 1.45; margin: 0; }
.report-root.brief .pipe-desc { font-size: 14px; }
.report-root.brief .branch-compare { grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 32px; }
.report-root.brief .branch-col { background: none; border: 0; border-top: 2px solid var(--white); border-radius: 0; padding: 10px 0 0; }
.report-root.brief .branch-header { font: 700 15px/1.5 var(--font); letter-spacing: 0; margin-bottom: 4px; }
.report-root.brief .branch-tag { font: 500 14px/1.5 var(--font); margin-bottom: 4px; }
.report-root.brief .branch-body { font-size: 15px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.report-root.brief .branch-body + .branch-body { margin-top: 0; }
.report-root.brief .rail-dot { margin-top: 7px; width: 12px; height: 12px; }
.report-root.brief .rail-body { padding: 0 0 16px; }
.report-root.brief .rail-name { font: 700 15px/1.7 var(--font); }
.report-root.brief .rail-desc { font-size: 15px; margin-top: 0; }

/* ── spotlight, closing box, the five notices (a colored mark instead of an emoji) ── */
.report-root.brief .spotlight { border: 0; border-radius: 6px; padding: 18px 20px; }
.report-root.brief .spotlight:is(.tone-neutral, .tone-muted) { background: var(--surface2); }
.report-root.brief .spotlight-title { font-size: 16px; margin-bottom: 4px; }
.report-root.brief .spotlight-body { font-size: 15px; }
.report-root.brief .spotlight-path { font: 14px/1.7 var(--font); border: 0; border-radius: 4px; }
.report-root.brief .conclusion { background: var(--surface2); border: 0; border-radius: 6px; padding: 18px 20px; }
.report-root.brief .section + .conclusion { margin-top: 44px; }
.report-root.brief .conclusion h3 { font-size: 16px; margin-bottom: 4px; }
.report-root.brief .conclusion p { font-size: 15px; line-height: 1.7; }
.report-root.brief .conclusion strong { color: var(--white); }
.report-root.brief :is(.info-box, .warn-box, .defer-box, .good-box, .acc-box) { gap: 10px; border: 1px solid transparent; border-radius: 6px; padding: 12px 16px; font-size: 15px; color: var(--text); background: var(--surface2); }
.report-root.brief :is(.info-box, .acc-box) { background: var(--accent-soft); }
.report-root.brief .good-box { background: var(--good-soft); }
.report-root.brief .warn-box { background: none; border-color: var(--warn); }
.report-root.brief :is(.info-box, .warn-box, .defer-box, .good-box, .acc-box) > .icon { width: 20px; height: 20px; margin-top: 2px; border-radius: 50%; display: grid; place-items: center; font-size: 0; color: var(--bg); background: var(--accent); }
.report-root.brief :is(.info-box, .warn-box, .defer-box, .good-box, .acc-box) > .icon::before { content: 'i'; font: 700 13px/1 var(--font); }
.report-root.brief .warn-box > .icon { background: var(--warn); }
.report-root.brief .warn-box > .icon::before { content: '!'; }
.report-root.brief .good-box > .icon { background: var(--good); }
.report-root.brief .good-box > .icon::before { content: '✓'; }
.report-root.brief .defer-box > .icon { background: var(--muted); }
.report-root.brief .defer-box > .icon::before { content: '–'; }
.report-root.brief .acc-box > .icon::before { content: '→'; }

/* ── folded details, progress ── */
.report-root.brief .disclosure-list { gap: 0; border-top: 2px solid var(--white); }
.report-root.brief details.disclosure { border: 0; border-bottom: 1px solid var(--border); border-radius: 0; background: none; }
.report-root.brief details.disclosure > summary.disclosure-summary { font-size: 15px; padding: 11px 0; min-height: 44px; }
.report-root.brief details.disclosure > summary.disclosure-summary:hover { background: none; }
.report-root.brief details.disclosure[open] > summary.disclosure-summary { border-bottom: 0; }
.report-root.brief .disclosure-detail { font-size: 15px; padding: 0 0 16px 21px; }
.report-root.brief .disclosure-detail p + p { margin-top: 6px; }
.report-root.brief .progress-label { font-size: 15px; }
.report-root.brief :is(.progress-val, .progress-sub) { font: 14px var(--font); }
.report-root.brief .progress-fill.teal { background: var(--good); }

/* ── code, picture, chart, diagram ──
   Code stays dark in both. A chart paints its series with fixed colors made for a dark ground, and a diagram is drawn dark once:
   on the light ground the series take the theme's colors, and the diagram is turned over (lightness inverted, hue kept). */
.report-root.brief pre.code-block { border: 0; border-radius: 6px; background: light-dark(#14181f, #0a0e19); }
.report-root.brief pre.code-block code { font-size: 13px; color: #dfe4ec; background: none; overflow-wrap: normal; }
.report-root.brief .code-lang { font-size: 13px; letter-spacing: 0; text-transform: none; color: #98a2b5; }
.report-root.brief .report-image-img { border-radius: 4px; }
.report-root.brief :is(.image-caption, .image-missing) { font-size: 14px; }
.report-root.brief .chart-tick { font: 11px var(--font); }
.report-root.brief .chart-reflabel { font: 600 11px var(--font); }
.report-root.brief .chart-svg [data-tone=teal]   { --c: var(--accent); }
.report-root.brief .chart-svg [data-tone=green]  { --c: var(--good); }
.report-root.brief .chart-svg [data-tone=yellow] { --c: var(--warn); }
.report-root.brief .chart-svg [data-tone=red]    { --c: var(--danger); }
.report-root.brief .chart-svg [data-tone=purple] { --c: var(--purple); }
.report-root.brief .chart-svg [data-tone=muted]  { --c: var(--muted); }
.report-root.brief .chart-svg :is(.chart-line, .chart-refline) { stroke: var(--c); }
.report-root.brief .chart-svg :is(.chart-dot, .chart-bar, .chart-legend-swatch, .chart-reflabel) { fill: var(--c); }
.report-root.brief.brief-light .mermaid-svg svg { filter: invert(1) hue-rotate(180deg); }
@media (prefers-color-scheme: light) {
  .report-root.brief:not(.brief-dark) .mermaid-svg svg { filter: invert(1) hue-rotate(180deg); }
}

/* ── plain layout (no section menu) ── */
.report-root.brief.plain .plain-head { padding: 36px 48px 0; }
.report-root.brief.plain .plain-head .logo-tag { font: 500 14px/1.5 var(--font); letter-spacing: 0; text-transform: none; color: var(--muted); }
.report-root.brief.plain .plain-title { font-size: 30px; font-weight: 700; line-height: 1.35; letter-spacing: -.02em; }
.report-root.brief.plain .content { padding: 0 48px 48px; }
.report-root.brief.plain .report-footer { margin: 0 48px; font-size: 14px; }

/* ── narrow window: the menu is one row on top, a table row stacks its cells with their column names ── */
@media (max-width: 900px) {
  .report-root.brief { display: block; }
  .report-root.brief aside { position: static; width: auto; height: auto; border-right: 0; border-bottom: 1px solid var(--border); }
  .report-root.brief :is(.sidebar-logo, .sidebar-footer) { display: none; }
  .report-root.brief nav { display: flex; overflow-x: auto; padding: 0 8px; }
  .report-root.brief nav a { flex: none; min-height: 44px; padding: 0 10px; gap: 5px; border-left: 0; border-bottom: 3px solid transparent; }
  .report-root.brief nav a.active { border-bottom-color: var(--accent); background: none; }
  .report-root.brief .hero, .report-root.brief.plain .plain-head { padding: 24px 20px 0; }
  .report-root.brief .content, .report-root.brief.plain .content { padding: 0 20px 48px; }
  .report-root.brief.plain .report-footer { margin: 0 20px; }
}
@media (max-width: 640px) {
  .report-root.brief .hero:not(.has-lead) h1, .report-root.brief .has-lead .hero-sub > strong:first-child, .report-root.brief.plain .plain-title { font-size: 24px; }
  .report-root.brief .hero-stats { grid-template-columns: 1fr 1fr; }
  .report-root.brief .stat-item { padding: 10px 14px; }
  .report-root.brief .stat-item:nth-child(odd) { border-left: 0; padding-left: 0; }
  .report-root.brief .stat-item:nth-child(n + 3) { border-top: 1px solid var(--border); }
  .report-root.brief .stat-item:last-child:nth-child(odd) { grid-column: 1 / -1; }
  .report-root.brief .stat-val { font-size: 24px; }
  .report-root.brief .section { margin-top: 36px; }
  .report-root.brief .chart-svg { min-width: 600px; }
  .report-root.brief .data-table thead { display: none; }
  .report-root.brief .data-table tr { display: block; padding: 10px 0; border-bottom: 1px solid var(--border); }
  .report-root.brief .data-table tr:last-child { border-bottom: 0; }
  .report-root.brief .data-table tbody td { display: flow-root; border: 0; padding: 2px 0 2px 5.5em; }
  .report-root.brief .data-table tbody td:first-child { padding-left: 0; }
  .report-root.brief .data-table tbody td:not(:first-child)::before { content: attr(data-col); float: left; width: 5em; margin-left: -5.5em; color: var(--muted); font-weight: 400; }
}

/* ── print: always the light one. A heading stays with what follows it, a block is not cut between two pages, and what is
      folded on the screen is printed too — paper has nothing to open. ── */
@media print {
  .report-root.brief, .report-root.brief:is(.brief-dark, .brief-light) { color-scheme: light; font-size: 10.5pt; }
  .report-root.brief :is(.hero, .content) { padding-inline: 0; }
  .report-root.brief :is(tr, .pipe-step, .rail-step, .card, .def-item, .bullet-list li, .branch-col, .five-pillars, .progress-list > *, .report-image, .chart-block, .mermaid-svg, .spotlight, .conclusion, .info-box, .warn-box, .defer-box, .good-box, .acc-box) { break-inside: avoid; }
  .report-root.brief :is(.section-header, .section-desc, .sub-title, .disclosure-summary) { break-after: avoid; }
  .report-root.brief details.disclosure::details-content { content-visibility: visible; block-size: auto; }
  .report-root.brief .mermaid-svg svg { filter: invert(1) hue-rotate(180deg); }
  .report-root.brief :is(.card-badge, .pri-tag, .rail-badge, .rail-dot, .bullet-list li, .code-wrap, .code-lang, .code-block, .progress-track, .progress-fill, .spotlight, .conclusion, .info-box, .good-box, .acc-box, .defer-box, .icon) { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`;
