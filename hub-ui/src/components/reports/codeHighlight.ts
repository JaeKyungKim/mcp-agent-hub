// 리포트 code 블록 구문 강조(2026-10-29 · 백로그 서랍 · 소유자 "진행 (lowlight 승인)") — **무엇을 강조하나**만 정한다(순수 · 가벼움).
// 강조기 자체(lowlight + highlight.js 문법)는 ./highlighter 에 있고 blocks.tsx 가 **필요할 때만** import() 한다 — 처음 화면 묶음은 그대로.
//   · 아는 언어(아래 표) · HIGHLIGHT_MAX_CHARS 이하만 — 모르는 언어 · 큰 블록 · 싣기 전 · 실패는 예전 마크업 그대로(바이트까지).
//   · 결과는 HTML 문자열이 아니라 React 노드다 — code 블록엔 에이전트 · 분석 대상의 글이 들어온다(dangerouslySetInnerHTML 금지).
//   · 색은 reportCss 의 `.hljs-*`(코드 블록 바탕은 dark · paper 모두 어둡다 — 한 벌) · 내려받은 .html 은 DOM 사본이라 강조가 끝난 뒤면 색째 실린다.

/** 이보다 긴 블록은 강조하지 않는다 — 10-29 실측: 최신본 code 608 중 2만 자 넘는 것 160(가장 큰 것 39.7만 자 · 모두 언어 없음). */
export const HIGHLIGHT_MAX_CHARS = 50_000;

/**
 * 리포트에 적힌 lang → highlight.js 문법 이름(./highlighter 가 싣는 것과 같아야 한다 — test/code-highlight.test.tsx).
 * 10-29 최신본 573 의 lang: bash 63 · rust 19 · typescript 11 + ts 4 · json 7 · markdown 7 · python 6 · sql 5 · powershell 3 · diff 3 ·
 * glsl 1 · jsonc 1(나머지 401 은 없음 · 76 은 text — 강조 안 함).
 */
export const HIGHLIGHT_LANGS: Readonly<Record<string, string>> = {
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'shell',
  powershell: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  rust: 'rust',
  rs: 'rust',
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'typescript',
  javascript: 'javascript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  markdown: 'markdown',
  md: 'markdown',
  python: 'python',
  py: 'python',
  sql: 'sql',
  diff: 'diff',
  patch: 'diff',
  yaml: 'yaml',
  yml: 'yaml',
  glsl: 'glsl',
  xml: 'xml',
  html: 'xml',
  css: 'css',
  go: 'go',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  hpp: 'cpp',
  ini: 'ini',
  toml: 'ini',
  dockerfile: 'dockerfile',
};

/** 강조할 문법 이름 — 아는 언어이고 크기 상한 안일 때만 · 아니면 null(예전 그대로). */
export function highlightLang(lang: string | undefined, content: string): string | null {
  if (!lang || typeof content !== 'string' || content.length > HIGHLIGHT_MAX_CHARS) return null;
  return HIGHLIGHT_LANGS[lang.trim().toLowerCase()] ?? null;
}
