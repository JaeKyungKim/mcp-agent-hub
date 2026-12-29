// Report design system — ported from the (removed) server layout.mustache, the
// vocabulary of the ROS2 simulation report (a local HTML file) it was modeled on.
//
// EVERY rule is scoped under `.report-root` so it cannot leak into the dashboard
// chrome (the original `*`, `html`, `body`, fixed `aside`, `main` rules are now
// confined). This single string is the source of truth for BOTH:
//   1. live render — injected once via <style> next to the report, and
//   2. download    — inlined into the self-contained .html export.
// The original fixed sidebar becomes a sticky flex column so the report embeds
// cleanly inside a scroll container (and still works standalone).
// The "brief" theme and the four blocks that came with it are in ./briefCss, appended at the end.
import { BRIEF_BLOCKS_CSS, BRIEF_THEME_CSS } from './briefCss';

export const REPORT_CSS = `
.report-root {
  --bg:        #0b0f1a;
  --surface:   #111827;
  --surface2:  #1a2235;
  --border:    #1e293b;
  --teal:      #00c9e0;
  --green:     #06d6a0;
  --yellow:    #ffd166;
  --red:       #ff6b8a;
  --purple:    #a78bfa;
  --muted:     #64748b;
  --text:      #e2e8f0;
  --text2:     #94a3b8;
  --white:     #ffffff;
  /* semantic tone layer — the editorial blocks (rail/branch/spotlight/table-row +
     good/acc callouts) map onto these; the paper theme overrides them. Dark values
     alias the existing palette. Agents pick a tone enum, never a raw color. */
  --accent:      #00c9e0;
  --good:        #06d6a0;
  --warn:        #ffd166;
  --danger:      #ff6b8a;
  --neutral:     #e2e8f0;
  --accent-soft: rgba(0,201,224,0.12);
  --good-soft:   rgba(6,214,160,0.14);
  --warn-soft:   rgba(255,209,102,0.14);
  --danger-soft: rgba(255,107,138,0.14);
  --sidebar-w: 240px;
  --font:      'Noto Sans KR', sans-serif;
  --mono:      'JetBrains Mono', monospace;

  background: var(--bg);
  color: var(--text);
  font-family: var(--font);
  font-size: 14px;
  line-height: 1.7;
  display: flex;
  position: relative;
  min-height: 100%;
  scroll-behavior: smooth;
}
.report-root *, .report-root *::before, .report-root *::after {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

/* ── 사이드바 ── */
.report-root aside {
  width: var(--sidebar-w);
  flex-shrink: 0;
  background: var(--surface);
  border-right: 1px solid var(--border);
  position: sticky;
  top: 0;
  align-self: flex-start;
  height: 100vh;
  overflow-y: auto;
  z-index: 5;
  display: flex;
  flex-direction: column;
}
.report-root .sidebar-logo {
  padding: 24px 20px 16px;
  border-bottom: 1px solid var(--border);
}
.report-root .sidebar-logo .logo-tag {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--teal);
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 6px;
}
.report-root .sidebar-logo h2 {
  font-size: 14px;
  font-weight: 700;
  color: var(--white);
  line-height: 1.4;
}
.report-root nav { padding: 16px 0; flex: 1; }
.report-root nav a {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 20px;
  color: var(--text2);
  text-decoration: none;
  font-size: 12.5px;
  font-weight: 400;
  transition: all 0.15s;
  border-left: 2px solid transparent;
  cursor: pointer;
}
.report-root nav a:hover, .report-root nav a.active {
  color: var(--teal);
  background: rgba(0,201,224,0.06);
  border-left-color: var(--teal);
}
.report-root nav a .nav-num {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--muted);
  min-width: 18px;
}
.report-root .sidebar-footer {
  padding: 16px 20px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--muted);
}
.report-root .sidebar-footer span { color: var(--teal); }

/* ── 메인 ── */
.report-root main {
  margin-left: 0;
  flex: 1;
  min-width: 0;
  max-width: 100%;
}

/* ── 히어로 ── */
.report-root .hero {
  background: linear-gradient(135deg, #0b0f1a 0%, #0f2040 50%, #001a2c 100%);
  padding: 64px 60px 52px;
  border-bottom: 1px solid var(--border);
  position: relative;
  overflow: hidden;
}
.report-root .hero::before {
  content: '';
  position: absolute;
  top: -80px; right: -80px;
  width: 400px; height: 400px;
  background: radial-gradient(circle, rgba(0,201,224,0.08) 0%, transparent 70%);
  pointer-events: none;
}
.report-root .hero::after {
  content: '';
  position: absolute;
  bottom: -60px; left: 30%;
  width: 300px; height: 300px;
  background: radial-gradient(circle, rgba(6,214,160,0.05) 0%, transparent 70%);
  pointer-events: none;
}
.report-root .hero-eyebrow {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--teal);
  letter-spacing: 3px;
  text-transform: uppercase;
  margin-bottom: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.report-root .hero-eyebrow::before {
  content: '';
  display: inline-block;
  width: 24px; height: 1px;
  background: var(--teal);
}
.report-root .hero h1 {
  font-size: 42px;
  font-weight: 900;
  color: var(--white);
  line-height: 1.15;
  margin-bottom: 12px;
  letter-spacing: -1px;
}
.report-root .hero h1 em {
  font-style: normal;
  background: linear-gradient(90deg, var(--teal), var(--green));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.report-root .hero-sub {
  font-size: 15px;
  color: var(--text2);
  margin-bottom: 32px;
  max-width: 520px;
}
.report-root .hero-stats {
  display: flex;
  gap: 32px;
  flex-wrap: wrap;
}
.report-root .stat-item { display: flex; flex-direction: column; }
.report-root .stat-val {
  font-family: var(--mono);
  font-size: 22px;
  font-weight: 600;
  color: var(--white);
}
.report-root .stat-val.teal { color: var(--teal); }
.report-root .stat-val.yellow { color: var(--yellow); }
.report-root .stat-val.red { color: var(--red); }
.report-root .stat-label { font-size: 11px; color: var(--muted); margin-top: 2px; }

/* ── 컨텐츠 영역 ── */
.report-root .content { padding: 0 60px 80px; }

/* ── 섹션 ── */
.report-root .section {
  padding-top: 56px;
  border-top: 1px solid var(--border);
  margin-top: 8px;
  opacity: 0;
  transform: translateY(20px);
  transition: opacity 0.5s, transform 0.5s;
}
.report-root .section.visible { opacity: 1; transform: translateY(0); }
.report-root .section-header {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 28px;
}
.report-root .section-num {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--teal);
  background: rgba(0,201,224,0.1);
  border: 1px solid rgba(0,201,224,0.25);
  padding: 3px 8px;
  border-radius: 4px;
  white-space: nowrap;
}
.report-root .section-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--white);
}
.report-root .section-desc {
  color: var(--text2);
  font-size: 13.5px;
  margin-bottom: 24px;
  max-width: 680px;
  line-height: 1.75;
}

/* ── 서브 섹션 ── */
.report-root .sub-section { margin-bottom: 28px; }
.report-root .sub-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--teal);
  text-transform: uppercase;
  letter-spacing: 1.5px;
  margin-bottom: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.report-root .sub-title::after {
  content: '';
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, var(--border), transparent);
}

/* ── 불릿 리스트 ── */
.report-root .bullet-list { list-style: none; }
.report-root .bullet-list li {
  padding: 6px 0 6px 20px;
  color: var(--text);
  font-size: 13.5px;
  position: relative;
  border-bottom: 1px solid rgba(255,255,255,0.03);
}
.report-root .bullet-list li::before {
  content: '▸';
  position: absolute;
  left: 0;
  color: var(--teal);
  font-size: 11px;
  top: 8px;
}
.report-root .bullet-list li strong { color: var(--white); }
.report-root .bullet-list li .sub-item {
  display: block;
  color: var(--muted);
  font-size: 12px;
  padding-left: 14px;
  margin-top: 3px;
}
.report-root .bullet-list li .sub-item::before { content: '└─ '; font-family: var(--mono); }

/* ── 카드 그리드 ── */
.report-root .card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}
.report-root .card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 20px;
  transition: border-color 0.2s, transform 0.2s;
}
.report-root .card:hover {
  border-color: var(--teal);
  transform: translateY(-2px);
}
.report-root .card-icon { font-size: 22px; margin-bottom: 10px; }
.report-root .card-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--white);
  margin-bottom: 6px;
}
.report-root .card-desc {
  font-size: 12.5px;
  color: var(--text2);
  line-height: 1.65;
}
.report-root .card-badge {
  display: inline-block;
  font-family: var(--mono);
  font-size: 10px;
  padding: 2px 8px;
  border-radius: 3px;
  margin-top: 10px;
  white-space: nowrap; /* 좁은 표 칸에서 "해당 낮음" 이 글자마다 줄을 바꿨다(2026-10-15 시범 리포트) */
}
.report-root .badge-done  { background: rgba(6,214,160,0.15); color: var(--green); }
.report-root .badge-wip   { background: rgba(255,209,102,0.15); color: var(--yellow); }
.report-root .badge-block { background: rgba(255,107,138,0.15); color: var(--red); }
.report-root .badge-defer { background: rgba(100,116,139,0.15); color: var(--muted); }
.report-root .badge-next  { background: rgba(167,139,250,0.15); color: var(--purple); }

/* ── 테이블 ── */
.report-root .data-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 24px;
  font-size: 13px;
}
.report-root .data-table thead th {
  background: var(--surface2);
  color: var(--teal);
  font-weight: 700;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 1px;
  padding: 10px 14px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}
/* 한글은 단어(어절) 단위로만 줄을 바꾼다 — 기본값이면 좁은 칸에서 "바이너/리" · "실/증" 처럼
   글자 사이가 끊겼다(2026-10-15·16 시범 리포트). 띄어쓰기 없는 긴 값(해시·경로)은 넘칠 때만
   끊는다(break-word 는 칸의 최소 폭 계산을 바꾸지 않는다 — anywhere 는 바꿔서 칸이 다시 좁아진다). */
.report-root .data-table thead th,
.report-root .data-table tbody td {
  word-break: keep-all;
  overflow-wrap: break-word;
}
.report-root .data-table tbody td {
  padding: 10px 14px;
  color: var(--text);
  border-bottom: 1px solid rgba(255,255,255,0.04);
  vertical-align: top;
}
.report-root .data-table tbody tr:hover td { background: rgba(255,255,255,0.02); }
.report-root .data-table tbody tr:last-child td { border-bottom: none; }

/* ── 인라인 코드 / 강조 (안전 마크다운: \`코드\`, **굵게**) ── */
.report-root code {
  font-family: var(--mono);
  font-size: 11.5px;
  background: rgba(0,201,224,0.08);
  color: var(--teal);
  padding: 1px 6px;
  border-radius: 3px;
}
.report-root strong { color: var(--white); font-weight: 700; }
/* 라벨 칸(절 제목 · subTitle · 표 머리 …)의 코드 조각 — Label.tsx(B14). 크기는 그 칸을 따르고, subTitle 의 대문자 변환 · 자간은 코드에 걸지 않는다 */
.report-root .lbl code { font-size: 0.88em; padding: 0 5px; text-transform: none; letter-spacing: normal; }

/* ── 코드 블록 (멀티라인, verbatim) ── */
.report-root .code-wrap { position: relative; margin: 16px 0; }
.report-root .code-lang {
  position: absolute;
  top: 8px;
  right: 12px;
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--muted);
  pointer-events: none;
}
.report-root pre.code-block {
  background: #0d1322;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px 16px;
  overflow-x: auto;
}
.report-root pre.code-block code {
  display: block;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text);
  background: none;
  padding: 0;
  border-radius: 0;
  white-space: pre;
}
/* 구문 강조(10-29 · lowlight = highlight.js 의 class · codeHighlight.ts) — 코드 블록 바탕은 dark(#0d1322) · paper(#14181f) 모두 어두워
   한 벌로 둘 다 맞는다 · 색은 리포트 팔레트(차트와 같은 값) · 강조가 없으면(모르는 언어 · 큰 블록 · 싣기 전) 이 줄들은 아무것도 안 건다 */
.report-root .hljs-comment, .report-root .hljs-quote, .report-root .hljs-meta { color: #7f8a9e; }
.report-root .hljs-comment, .report-root .hljs-quote { font-style: italic; }
.report-root .hljs-keyword, .report-root .hljs-selector-tag, .report-root .hljs-literal, .report-root .hljs-doctag,
.report-root .hljs-meta .hljs-keyword { color: #a78bfa; }
.report-root .hljs-string, .report-root .hljs-regexp, .report-root .hljs-addition, .report-root .hljs-meta .hljs-string { color: #06d6a0; }
.report-root .hljs-number, .report-root .hljs-built_in, .report-root .hljs-type, .report-root .hljs-symbol, .report-root .hljs-bullet { color: #ffd166; }
.report-root .hljs-title, .report-root .hljs-section, .report-root .hljs-name, .report-root .hljs-selector-id,
.report-root .hljs-selector-class { color: #00c9e0; }
.report-root .hljs-attr, .report-root .hljs-attribute, .report-root .hljs-variable, .report-root .hljs-template-variable,
.report-root .hljs-property, .report-root .hljs-params { color: #9cdcfe; }
.report-root .hljs-deletion { color: #ff6b8a; }
.report-root .hljs-emphasis { font-style: italic; }
.report-root .hljs-strong { font-weight: 700; }

/* ── 본문 링크 (안전 스킴만; 사이드바 nav는 제외) ── */
.report-root main a,
.report-root .sidebar-footer a {
  color: var(--teal);
  text-decoration: underline;
  text-underline-offset: 2px;
  transition: color 0.15s;
}
.report-root main a:hover,
.report-root .sidebar-footer a:hover {
  color: var(--green);
}

/* ── mermaid 다이어그램 (DSL → SVG) ── */
.report-root .mermaid-svg {
  margin: 18px 0;
  overflow-x: auto;
  text-align: center;
}
.report-root .mermaid-svg svg {
  max-width: 100%;
  height: auto;
}
/* 머메이드를 못 그렸을 때(blocks.tsx MermaidFallback · 11-14) — 조각을 못 불러옴(대시보드 새 판) 안내 · [새로 고침] · 접어 둔 원문 */
.report-root .mermaid-reload { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 0; }
.report-root .reload-btn {
  align-self: flex-start;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  color: var(--teal);
  background: none;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 3px 12px;
  cursor: pointer;
}
.report-root .reload-btn:hover { border-color: var(--teal); }
.report-root .mermaid-source summary { cursor: pointer; font-size: 12px; color: var(--muted); }
.report-root .mermaid-source pre.code-block { margin-top: 8px; }

/* ── 네이티브 차트 (line/bar, 인라인 SVG) ── */
/* 시리즈/기준선 색은 컴포넌트가 인라인 stroke/fill(고정 hex)로 칠함 — 다운로드 .html에서도
   생존(var() 프레젠테이션 속성 비의존). 격자·축·텍스트는 아래 스코프 클래스로 테마화. */
.report-root .chart-block { margin: 16px 0; overflow-x: auto; }
.report-root .chart-svg { display: block; width: 100%; height: auto; font-family: var(--font); }
.report-root .chart-grid { stroke: var(--border); stroke-width: 1; }
.report-root .chart-axis-line { stroke: var(--muted); stroke-width: 1; opacity: 0.55; }
.report-root .chart-tick { fill: var(--muted); font-family: var(--mono); font-size: 10px; }
.report-root .chart-axis-title { fill: var(--text2); font-size: 11px; font-weight: 600; }
.report-root .chart-line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.report-root .chart-refline { stroke-width: 1.3; stroke-dasharray: 5 4; opacity: 0.9; }
.report-root .chart-reflabel { font-family: var(--mono); font-size: 10px; font-weight: 600; }
.report-root .chart-legend-text { fill: var(--text2); font-size: 11px; }

/* ── 이미지 (래스터, base64 data URI 인라인) ── */
/* img src는 항상 우리가 만든 data: URI(다운로드 .html에서도 자기완결). 캡션/대체텍스트는
   안전 텍스트. 실패/누락 시 네트워크 src 대신 플레이스홀더 박스. */
.report-root .report-image { margin: 18px 0; }
.report-root .report-image.img-center { text-align: center; }
.report-root .report-image.img-left { text-align: left; }
.report-root .report-image.img-right { text-align: right; }
.report-root .report-image-img {
  max-width: 100%;
  height: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.report-root .image-caption {
  margin-top: 8px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}
.report-root .image-missing {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 28px 18px;
  background: var(--surface);
  border: 1px dashed var(--border);
  border-radius: 8px;
  color: var(--muted);
  font-size: 12.5px;
  justify-content: center;
}
.report-root .image-missing-icon { font-size: 18px; opacity: 0.7; }

/* ── 진행률 막대 (progress) ── */
.report-root .progress-list { display: flex; flex-direction: column; gap: 14px; margin: 16px 0; }
.report-root .progress-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 6px;
}
.report-root .progress-label { font-size: 13px; color: var(--text); }
.report-root .progress-sub { display: block; font-size: 11px; color: var(--muted); margin-top: 1px; }
.report-root .progress-val { font-family: var(--mono); font-size: 12px; color: var(--text2); }
.report-root .progress-track {
  height: 8px;
  background: var(--surface2);
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.report-root .progress-fill {
  height: 100%;
  background: var(--teal);
  border-radius: 6px;
  transition: width 0.3s;
}
.report-root .progress-fill.yellow { background: var(--yellow); }
.report-root .progress-fill.red { background: var(--red); }
.report-root .progress-fill.muted { background: var(--muted); }

/* ── 디스클로저 (접이식 상세, 네이티브 details) ── */
.report-root .disclosure-list { display: flex; flex-direction: column; gap: 8px; margin: 16px 0; }
.report-root details.disclosure {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.report-root details.disclosure > summary.disclosure-summary {
  list-style: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text);
  user-select: none;
}
.report-root details.disclosure > summary.disclosure-summary::-webkit-details-marker { display: none; }
.report-root details.disclosure > summary.disclosure-summary::before {
  content: '▸';
  flex-shrink: 0;
  color: var(--teal);
  font-size: 11px;
  transition: transform 0.15s;
}
.report-root details.disclosure[open] > summary.disclosure-summary::before { transform: rotate(90deg); }
.report-root details.disclosure > summary.disclosure-summary:hover { background: rgba(255,255,255,0.02); color: var(--white); }
.report-root details.disclosure[open] > summary.disclosure-summary { border-bottom: 1px solid var(--border); }
.report-root .disclosure-detail {
  padding: 12px 16px 14px 38px;
  font-size: 13px;
  color: var(--text2);
  line-height: 1.75;
}
.report-root .disclosure-detail p + p { margin-top: 10px; }

/* ── 우선순위 태그 ── */
.report-root .pri-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 20px;
  white-space: nowrap;
  font-family: var(--mono);
}
.report-root .pri-now   { background: rgba(255,107,138,0.15); color: var(--red);    border: 1px solid rgba(255,107,138,0.3); }
.report-root .pri-short { background: rgba(255,209,102,0.15); color: var(--yellow); border: 1px solid rgba(255,209,102,0.3); }
.report-root .pri-mid   { background: rgba(6,214,160,0.15);  color: var(--green);  border: 1px solid rgba(6,214,160,0.3); }
.report-root .pri-defer { background: rgba(100,116,139,0.1); color: var(--muted);  border: 1px solid rgba(100,116,139,0.3); }

/* ── 경고/정보/보류 박스 ── */
.report-root .warn-box {
  display: flex;
  gap: 12px;
  background: rgba(255,107,138,0.07);
  border: 1px solid rgba(255,107,138,0.25);
  border-radius: 8px;
  padding: 14px 16px;
  margin: 16px 0;
  font-size: 13px;
  color: var(--text2);
}
.report-root .warn-box .icon { color: var(--red); font-size: 16px; flex-shrink: 0; margin-top: 1px; }
.report-root .info-box {
  display: flex;
  gap: 12px;
  background: rgba(0,201,224,0.06);
  border: 1px solid rgba(0,201,224,0.2);
  border-radius: 8px;
  padding: 14px 16px;
  margin: 16px 0;
  font-size: 13px;
  color: var(--text2);
}
.report-root .info-box .icon { color: var(--teal); font-size: 16px; flex-shrink: 0; margin-top: 1px; }
.report-root .defer-box {
  display: flex;
  gap: 12px;
  background: rgba(100,116,139,0.07);
  border: 1px solid rgba(100,116,139,0.2);
  border-left: 3px solid var(--muted);
  border-radius: 8px;
  padding: 12px 16px;
  margin: 12px 0;
  font-size: 13px;
  color: var(--muted);
}
.report-root .defer-box .icon { color: var(--muted); font-size: 16px; flex-shrink: 0; margin-top: 1px; }

/* ── 파이프라인 ── */
.report-root .pipeline {
  display: flex;
  align-items: stretch;
  gap: 0;
  margin: 20px 0;
  overflow-x: auto;
  padding-bottom: 4px;
}
.report-root .pipe-step {
  flex: 1;
  min-width: 120px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px 16px;
  position: relative;
  text-align: center;
}
.report-root .pipe-step + .pipe-step { margin-left: 10px; }
.report-root .pipe-step + .pipe-step::before {
  content: '→';
  position: absolute;
  left: -12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--muted);
  font-size: 14px;
}
.report-root .pipe-label { font-size: 11px; color: var(--muted); margin-bottom: 6px; font-family: var(--mono); }
.report-root .pipe-name { font-size: 13px; font-weight: 700; color: var(--white); margin-bottom: 6px; }
.report-root .pipe-desc { font-size: 11.5px; color: var(--text2); }

/* ── 결론 박스 ── */
.report-root .conclusion {
  background: linear-gradient(135deg, rgba(0,201,224,0.08), rgba(6,214,160,0.05));
  border: 1px solid rgba(0,201,224,0.25);
  border-radius: 12px;
  padding: 28px 32px;
  margin-top: 40px;
}
.report-root .conclusion h3 {
  font-size: 16px;
  font-weight: 700;
  color: var(--white);
  margin-bottom: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.report-root .conclusion p { color: var(--text2); font-size: 13.5px; line-height: 1.8; }
.report-root .conclusion strong { color: var(--teal); }

/* ── 핵심 축(pillars) ── */
.report-root .five-pillars {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin: 20px 0;
}
.report-root .pillar {
  background: var(--surface);
  border: 1px solid var(--border);
  border-top: 3px solid var(--teal);
  border-radius: 8px;
  padding: 16px 14px;
  text-align: center;
}
.report-root .pillar-icon { font-size: 24px; margin-bottom: 8px; }
.report-root .pillar-name { font-size: 13px; font-weight: 700; color: var(--white); margin-bottom: 4px; }
.report-root .pillar-sub  { font-size: 11px; color: var(--muted); }

/* ── plain 레이아웃 (사이드바 없는 중앙정렬 문서형, meta.layout:'plain') ── */
.report-root.plain {
  display: block;
  max-width: 1040px;
  margin: 0 auto;
}
.report-root.plain > main { max-width: 100%; }
.report-root.plain .plain-head { padding: 44px 40px 4px; }
.report-root.plain .plain-head .logo-tag {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--teal);
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 8px;
}
.report-root.plain .plain-title {
  font-size: 28px;
  font-weight: 900;
  color: var(--white);
  letter-spacing: -0.5px;
  line-height: 1.2;
}
.report-root.plain .content { padding: 24px 40px 56px; }
.report-root.plain .report-footer {
  margin: 0 40px;
  padding: 16px 0 48px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--muted);
  line-height: 1.7;
}
.report-root.plain .report-footer a { color: var(--teal); }

/* ── 스크롤바 ── */
.report-root ::-webkit-scrollbar { width: 6px; height: 6px; }
.report-root ::-webkit-scrollbar-track { background: var(--bg); }
.report-root ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
.report-root ::-webkit-scrollbar-thumb:hover { background: var(--muted); }

@media print {
  .report-root aside { display: none; }
  .report-root main { margin-left: 0; }
  .report-root .section { opacity: 1; transform: none; }
  .report-root .hero { padding: 40px; }
  .report-root .content { padding: 0 40px 40px; }
}

/* ═══════════════════════════════════════════════════════════
   Editorial structural blocks — railPipeline · branchCompare ·
   defGrid · spotlight + callout good/acc + table row tone.
   Colors come only from the semantic vars (--accent/--good/--warn/
   --danger/--neutral + *-soft) each theme supplies, so every rule
   below renders correctly under BOTH the dark and paper skins.
   ═══════════════════════════════════════════════════════════ */

/* ── railPipeline (vertical rail of tone-colored dots) ── */
.report-root .rail-pipeline { display: flex; flex-direction: column; margin: 18px 0; }
.report-root .rail-step { display: flex; align-items: stretch; gap: 14px; }
.report-root .rail-gutter { display: flex; flex-direction: column; align-items: center; width: 16px; flex: none; }
.report-root .rail-dot { width: 13px; height: 13px; border-radius: 50%; margin-top: 15px; flex: none; background: var(--accent); }
.report-root .rail-dot.tone-good    { background: var(--good); }
.report-root .rail-dot.tone-warn    { background: var(--warn); }
.report-root .rail-dot.tone-danger  { background: var(--danger); }
.report-root .rail-dot.tone-muted   { background: var(--muted); }
.report-root .rail-dot.tone-neutral { background: var(--neutral); }
.report-root .rail-line { width: 2px; flex: 1; background: var(--border); margin-top: 4px; }
.report-root .rail-step:last-child .rail-line { background: transparent; }
.report-root .rail-body { padding: 10px 0 16px; min-width: 0; }
.report-root .rail-name { font-family: var(--mono); font-size: 13px; font-weight: 700; color: var(--white); display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.report-root .rail-desc { font-size: 12.5px; color: var(--text2); margin-top: 3px; line-height: 1.6; }
.report-root .rail-badge { display: inline-block; white-space: nowrap; font-family: var(--mono); font-size: 10px; letter-spacing: 0.04em; padding: 1px 8px; border-radius: 10px; background: var(--accent-soft); color: var(--accent); }
.report-root .rail-badge.tone-good    { background: var(--good-soft); color: var(--good); }
.report-root .rail-badge.tone-warn    { background: var(--warn-soft); color: var(--warn); }
.report-root .rail-badge.tone-danger  { background: var(--danger-soft); color: var(--danger); }
.report-root .rail-badge.tone-muted   { background: var(--surface2); color: var(--muted); }
.report-root .rail-badge.tone-neutral { background: var(--surface2); color: var(--text2); }

/* ── branchCompare (2–N typed columns side by side) ── */
.report-root .branch-compare { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin: 16px 0; }
.report-root .branch-col { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 15px 17px; }
.report-root .branch-header { font-family: var(--mono); font-size: 12px; font-weight: 700; letter-spacing: 0.03em; margin-bottom: 8px; color: var(--accent); }
.report-root .branch-col.tone-good    .branch-header { color: var(--good); }
.report-root .branch-col.tone-warn    .branch-header { color: var(--warn); }
.report-root .branch-col.tone-danger  .branch-header { color: var(--danger); }
.report-root .branch-col.tone-muted   .branch-header { color: var(--muted); }
.report-root .branch-col.tone-neutral .branch-header { color: var(--white); }
.report-root .branch-tag { display: inline-block; font-family: var(--mono); font-size: 11px; color: var(--text2); background: var(--surface2); padding: 2px 7px; border-radius: 4px; margin-bottom: 8px; }
.report-root .branch-body { font-size: 13px; color: var(--text2); line-height: 1.65; }
.report-root .branch-body + .branch-body { margin-top: 8px; }

/* ── defGrid (definition / summary grid — hairline cells) ── */
.report-root .def-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1px; background: var(--border); border: 1px solid var(--border); border-radius: 6px; overflow: hidden; margin: 16px 0; }
.report-root .def-item { background: var(--surface); padding: 14px 16px; }
.report-root .def-term { font-family: var(--mono); font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
.report-root .def-value { font-size: 17px; font-weight: 600; color: var(--white); line-height: 1.2; }
.report-root .def-sub { display: block; font-family: var(--font); font-size: 12px; font-weight: 400; color: var(--text2); margin-top: 4px; }

/* ── spotlight (emphasized insight / trap box + causal chain) ── */
.report-root .spotlight { background: var(--accent-soft); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 10px; padding: 18px 20px; margin: 18px 0; }
.report-root .spotlight.tone-good    { background: var(--good-soft);   border-left-color: var(--good); }
.report-root .spotlight.tone-warn    { background: var(--warn-soft);   border-left-color: var(--warn); }
.report-root .spotlight.tone-danger  { background: var(--danger-soft); border-left-color: var(--danger); }
.report-root .spotlight.tone-muted   { background: var(--surface);     border-left-color: var(--muted); }
.report-root .spotlight.tone-neutral { background: var(--surface);     border-left-color: var(--neutral); }
.report-root .spotlight-title { font-size: 15px; font-weight: 700; color: var(--white); margin-bottom: 8px; }
.report-root .spotlight-body { font-size: 13.5px; color: var(--text); line-height: 1.7; }
.report-root .spotlight-body + .spotlight-body { margin-top: 8px; }
.report-root .spotlight-path { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; margin-top: 12px; font-family: var(--mono); font-size: 12px; line-height: 1.75; color: var(--text2); overflow-x: auto; }
.report-root .spotlight-path-step { padding: 1px 0; white-space: pre-wrap; }
.report-root .spotlight-path-step:not(:first-child)::before { content: '→ '; color: var(--muted); }

/* ── callout: good / acc (extend info/warn/defer) ── */
.report-root .good-box { display: flex; gap: 12px; background: var(--good-soft); border: 1px solid var(--good); border-radius: 8px; padding: 14px 16px; margin: 16px 0; font-size: 13px; color: var(--text2); }
.report-root .good-box .icon { color: var(--good); font-size: 16px; flex-shrink: 0; margin-top: 1px; }
.report-root .acc-box { display: flex; gap: 12px; background: var(--accent-soft); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 8px; padding: 14px 16px; margin: 16px 0; font-size: 13px; color: var(--text2); }
.report-root .acc-box .icon { color: var(--accent); font-size: 15px; flex-shrink: 0; margin-top: 1px; }

/* ── table row tone (semantic tint of a whole row) ── */
.report-root .data-table tbody tr.tone-danger td { color: var(--danger); }
.report-root .data-table tbody tr.tone-good   td { color: var(--good); }
.report-root .data-table tbody tr.tone-warn   td { color: var(--warn); }
.report-root .data-table tbody tr.tone-accent td { color: var(--accent); }
.report-root .data-table tbody tr.tone-muted  td { color: var(--muted); }

/* ═══════════════════════════════════════════════════════════
   PAPER THEME — light editorial (graph-paper ground, serif heads).
   Remaps every var, then fixes the few rules that hardcode dark
   colors (hero gradient, section chip, callouts, hover states).
   ═══════════════════════════════════════════════════════════ */
.report-root.paper {
  --bg: #e7e9ee; --surface: #ffffff; --surface2: #eef0f5; --border: #d2d6dd;
  --teal: #33406b; --green: #1c7a4d; --yellow: #b06a17; --red: #a3282f; --purple: #6b4d9e; --muted: #878d99;
  --text: #15181e; --text2: #565b66; --white: #15181e;
  --accent: #33406b; --good: #1c7a4d; --warn: #b06a17; --danger: #a3282f; --neutral: #15181e;
  --accent-soft: #eef0f6; --good-soft: #e7f2eb; --warn-soft: #f6eede; --danger-soft: #f6e6e6;
  --font: system-ui, 'Segoe UI', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
  --mono: 'Cascadia Mono', Consolas, 'SFMono-Regular', ui-monospace, monospace;
  background-color: var(--bg);
  background-image: linear-gradient(#dee1e8 1px, transparent 1px), linear-gradient(90deg, #dee1e8 1px, transparent 1px);
  background-size: 30px 30px;
  background-position: -1px -1px;
}
/* serif headings (body stays sans for readability) */
.report-root.paper .hero h1,
.report-root.paper .sidebar-logo h2,
.report-root.paper .section-title,
.report-root.paper .plain-title,
.report-root.paper .conclusion h3,
.report-root.paper .pillar-name,
.report-root.paper .spotlight-title,
.report-root.paper .def-value {
  font-family: Georgia, 'Nanum Myeongjo', 'Malgun Gothic', serif;
  font-weight: 600;
  letter-spacing: -0.01em;
}
/* hero → sits directly on the graph-paper ground (drop the dark gradient + glows) */
.report-root.paper .hero { background: transparent; }
.report-root.paper .hero::before, .report-root.paper .hero::after { display: none; }
.report-root.paper .hero h1 em { background: none; -webkit-text-fill-color: var(--accent); color: var(--accent); font-style: italic; }
.report-root.paper .hero-eyebrow { color: var(--accent); }
.report-root.paper .hero-eyebrow::before { background: var(--accent); }
/* nav active/hover (dark used a teal wash) */
.report-root.paper nav a:hover, .report-root.paper nav a.active { color: var(--accent); background: var(--accent-soft); border-left-color: var(--accent); }
/* section number chip (hardcoded teal rgba) */
.report-root.paper .section-num { background: var(--accent-soft); border-color: var(--accent); }
/* inline code → light chip; the multi-line code block stays dark (intentional contrast) */
.report-root.paper code { background: var(--surface2); color: var(--accent); }
.report-root.paper pre.code-block { background: #14181f; border-color: #232934; }
.report-root.paper pre.code-block code { color: #dfe4ec; }
.report-root.paper .code-lang { color: #7f8a9e; }
/* callouts → solid soft bg + readable ink (dark used low-alpha tints) */
.report-root.paper .info-box { background: var(--accent-soft); border-color: #d3d9ea; color: #26304f; }
.report-root.paper .warn-box { background: var(--warn-soft); border-color: #ecd8b3; color: #6d4310; }
.report-root.paper .warn-box .icon { color: var(--warn); }
.report-root.paper .defer-box { background: #eceef2; border-color: var(--border); border-left-color: var(--muted); color: var(--text2); }
/* conclusion → light accent box (dark used a teal/green gradient) */
.report-root.paper .conclusion { background: var(--accent-soft); border-color: #d3d9ea; }
.report-root.paper .conclusion strong { color: var(--accent); }
/* hover / hairline fixes — dark used white-alpha, invisible on a light ground */
.report-root.paper .bullet-list li { border-bottom-color: #e6e8ee; }
.report-root.paper .data-table tbody td { border-bottom-color: #e6e8ee; }
.report-root.paper .data-table tbody tr:hover td { background: rgba(0,0,0,0.025); }
.report-root.paper details.disclosure > summary.disclosure-summary:hover { background: rgba(0,0,0,0.02); color: var(--accent); }
.report-root.paper .card:hover { border-color: var(--accent); }
${BRIEF_BLOCKS_CSS}${BRIEF_THEME_CSS}`;
