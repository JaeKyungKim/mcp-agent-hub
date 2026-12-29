// 리포트 경고(순수) — 검증(reportDataSchema)은 지나가지만 **화면에서 깨지거나 읽기 어려운** 것을 알린다. 막지 않는다.
// 왜(2026-10-19 · 라이브 최신본 463 읽기 전용 실측 · 리포트 지원 방안 ② 리뷰): register_report 호출 553 중 판이 안 생긴 것은
// 약 9 — 검증 실패는 드물다. 대신 지나가는 것이 깨진다: 글 칸 속 마크다운 표 20 곳(리포트 18 — 대시보드 Md 는 굵게 · 코드 ·
// 링크만 그려 `|` · `---` 가 글자 그대로) · `#` 제목 줄 · HTML 태그 · 칸 수가 어긋난 표 줄 · 300 자 넘는 제목 · 하나만 받아도
// get_report 한도를 넘는 블록(통째로 못 읽는 116 중 82). 그래서 따로 부르는 검사 툴(dry-run) 대신 **등록 응답에 싣는다** —
// 에이전트는 카탈로그(list_report_templates — 같은 기간 20 번)보다 툴 응답을 읽는다.
//   · 경고는 판을 막지 않는다(판은 그대로 들어간다) · 없으면 칸도 없다(응답이 예전과 바이트까지 같게 — 부르는 쪽이 정한다)
//   · code · mermaid 블록의 본문은 보지 않는다(글자 그대로 그리는 블록이다)
//   · 글 칸 검사 전에 `인라인 코드`를 뺀다 — 코드 안의 `| --- |` · `Vec<b>` 는 의도한 글자다

//   · 템플릿(2026-11-23 · 기획 리포트 #2785 P4 "권장 뼈대 + 경고"): 목록 밖 템플릿 값(준 것만) · 빠진 권장 절(templates.ts 의 맞추기 규칙) —
//     문서 단위라 맨 앞에 싣는다. update_report_blocks 는 바탕 판에 있던 권장 절이 **이번 고침으로** 빠졌을 때만(옛 문서의 빠짐을 고칠 때마다
//     되풀이하지 않는다 — 옮긴 블록 규칙과 같은 결).

import type { SecretWarning } from '../util/secret-shapes';
import type { ReportTheme } from './schema';
import { TEMPLATE_IDS, isKnownTemplate, missingSections, templateText } from './templates';
import { tr } from '../i18n';

export const LONG_TITLE_CHARS = 300;
export const MAX_WARNINGS = 20;
/**
 * How long a text may get in the "brief" look before it stops being read at a glance (characters of Korean; text without Hangul or
 * Han may be twice as long). Told, never refused: most reports went over at least one of these when the look was planned.
 */
export const BRIEF_LIMITS = { title: 40, subtitle: 130, section: 20, stat: 30, cell: 110 } as const;
type BriefText = keyof typeof BRIEF_LIMITS;

export interface ReportWarning {
  code:
    | 'markdown_table_in_text'
    | 'markdown_heading_in_text'
    | 'html_in_text'
    | 'table_row_width'
    | 'long_title'
    | 'block_too_large_to_read'
    | 'unknown_template'
    | 'missing_sections'
    | 'long_text'
    | 'tally_differs';
  /** 맨 위 블록 번호(update_report_blocks 의 i) · 제목이면 없음 */
  i?: number;
  /** 어디인지 — 예: blocks[3].blocks[0].text · title · template · blocks(문서 전체) */
  path: string;
  message: string;
  /** missing_sections — 빠진 권장 절 key(순서대로 · 뼈대 응답의 sections[].key) */
  missing?: string[];
  /** long_text — how many texts of this kind are over the limit; path is the longest of them */
  count?: number;
}

const VERBATIM = new Set(['code', 'mermaid']);
/** 글 칸이 아닌 칸 — 식별자 · 주소 · 열거값 · 그대로 그리는 칸(표 칸의 code 는 <code> 로 글자 그대로 — 제네릭 `<A>` 같은 것이 든다) */
const NOT_TEXT = new Set(['type', 'ref', 'kind', 'tone', 'lang', 'icon', 'code']);

const MD_TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/m;
const MD_HEADING = /(^|\n)#{1,4} \S/;
// 소문자만 — 제네릭 타입 인자(`StandardActionServer<A>` · `Vec<T>`)를 태그로 보지 않게(라이브 #1017 오탐)
const HTML_TAG = /<\/?(br|b|i|u|p|div|span|table|tr|td|th|ul|ol|li|strong|em|h[1-6]|pre|img|a)\b[^>]*>/;

const stripInlineCode = (s: string) => s.replace(/`[^`\n]*`/g, '');

export interface LintInput {
  title?: string;
  blocks: readonly unknown[];
  /** 이 맨 위 블록 번호들만 본다(update_report_blocks — 넣은 · 바꾼 블록) · 없으면 전부 */
  only?: ReadonlySet<number>;
  /** 블록 하나의 get_report(blocks=[i]) 응답 크기 한도 — REPORT_SAFE_CHARS(부르는 쪽이 준다 · 이 파일은 env 를 읽지 않는다) */
  readLimit: number;
  /**
   * 템플릿 검사 — id = 이 판의 템플릿 · given = 부른 쪽이 준 값인가(목록 밖 경고는 준 값만 · 이어받은 옛 값은 조용히) ·
   * base = update_report_blocks 의 바탕 판 블록(있으면 바탕 판에 있던 권장 절이 이번에 빠진 것만 알린다)
   */
  template?: { id: string; given: boolean; base?: readonly unknown[] };
  /** The theme this version is stored with — the length of texts is looked at only in 'brief' */
  theme?: ReportTheme;
}

/** 템플릿 경고 — 목록 밖 값 · 빠진 권장 절(문서 단위 · 맨 앞) */
export function templateWarnings(t: NonNullable<LintInput['template']>, blocks: readonly unknown[]): ReportWarning[] {
  const out: ReportWarning[] = [];
  if (t.given && !isKnownTemplate(t.id)) {
    out.push({
      code: 'unknown_template',
      path: 'template',
      message: tr`템플릿 "${t.id}" 은 목록에 없습니다 — 그대로 저장하고 대분류는 일반으로 봅니다. 이름은 list_report_templates 의 templates(${TEMPLATE_IDS.join(' · ')}).`,
    });
  }
  let missing = missingSections(t.id, blocks);
  if (t.base) {
    const before = new Set(missingSections(t.id, t.base).map((m) => m.key));
    missing = missing.filter((m) => !before.has(m.key));
  }
  if (missing.length) {
    const text = templateText(t.id);
    const names = missing.map((m) => text?.sections[m.key]?.title ?? m.key).join(' · ');
    out.push({
      code: 'missing_sections',
      path: 'blocks',
      missing: missing.map((m) => m.key),
      message: t.base
        ? tr`이번 고침으로 ${text?.title ?? t.id} 의 권장 절이 빠졌습니다: ${names} — 판은 그대로 들어갔습니다(막지 않음). 뼈대 = list_report_templates(template="${t.id}").`
        : tr`${text?.title ?? t.id} 의 권장 절 중 빠진 것: ${names} — 판은 그대로 들어갔습니다(막지 않음). 절 제목에 그 이름(낱말)을 쓰면 됩니다 · 뼈대 = list_report_templates(template="${t.id}").`,
    });
  }
  return out;
}

export function lintReport(input: LintInput): { warnings: ReportWarning[]; total: number } {
  const out: ReportWarning[] = [];
  const add = (w: ReportWarning) => out.push(w);

  if (input.template) templateWarnings(input.template, input.blocks).forEach(add);

  if (typeof input.title === 'string' && input.title.length > LONG_TITLE_CHARS) {
    add({
      code: 'long_title',
      path: 'title',
      message: tr`제목이 ${input.title.length}자입니다 — 목록 · 검색 · 알림에 통째로 실립니다. 상태는 status(초안 · 결정 대기)로, 요약은 hero · callout 블록으로 옮기세요.`,
    });
  }

  input.blocks.forEach((block, i) => {
    if (input.only && !input.only.has(i)) return;
    // 블록 하나만 받아도 get_report 한도를 넘으면 그 블록은 에이전트가 읽을 길이 없다(가드가 response_too_large 로 막는다)
    const one = JSON.stringify({ i, block }, null, 2).length;
    if (one > input.readLimit) {
      add({
        code: 'block_too_large_to_read',
        i,
        path: `blocks[${i}]`,
        message: tr`이 블록 하나가 ${one.toLocaleString()}자라 get_report(blocks=[${i}])로도 못 읽습니다(한도 ${input.readLimit.toLocaleString()}자) — 읽기는 창(get_report block · field) · 고치기는 update_report_blocks 의 edit_text 로 되지만, 되도록 여러 블록으로 나누거나 원문은 파일 보관소에 두고 블록에는 요약과 파일 id 를 적으세요.`,
      });
    }
    walkBlock(block, `blocks[${i}]`, i, add);
  });
  tallyWarnings(input.blocks, input.only).forEach(add);
  if (input.theme === 'brief') longTexts(input).forEach(add);
  return { warnings: out.slice(0, MAX_WARNINGS), total: out.length };
}

// ─── What the "brief" look adds ───────────

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** The characters a reader sees — without the marks of bold, code and links */
const seen = (s: string): number => [...s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim()].length;
const limitOf = (kind: BriefText, s: string): number => BRIEF_LIMITS[kind] * (/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 1 : 2);
const rowsOf = (table: Record<string, unknown>) => list(table.rows).map((r) => (Array.isArray(r) ? r : list(obj(r).cells)));

/** One line for each kind of text that is too long, with the longest of them — not one for each place. */
function longTexts(input: LintInput): ReportWarning[] {
  const over = new Map<BriefText, { count: number; path: string; size: number; i?: number }>();
  const look = (kind: BriefText, v: unknown, path: string, i?: number) => {
    if (typeof v !== 'string' || seen(v) <= limitOf(kind, v)) return;
    const o = over.get(kind);
    const size = seen(v);
    over.set(kind, { count: (o?.count ?? 0) + 1, ...(o && o.size >= size ? { path: o.path, size: o.size, i: o.i } : { path, size, i }) });
  };
  const walk = (block: unknown, path: string, i: number) => {
    const b = obj(block);
    if (b.type === 'hero') {
      look('subtitle', b.subtitle, `${path}.subtitle`, i);
      list(b.stats).forEach((s, k) => look('stat', obj(s).label, `${path}.stats[${k}].label`, i));
    } else if (b.type === 'table') {
      rowsOf(b).forEach((row, r) => row.forEach((c, k) => look('cell', typeof c === 'string' ? c : obj(c).text, `${path}.rows[${r}] · ${k}`, i)));
    } else if (b.type === 'section') {
      look('section', b.title, `${path}.title`, i);
      list(b.blocks).forEach((c, k) => walk(c, `${path}.blocks[${k}]`, i));
    }
  };
  look('title', input.title, 'title');
  input.blocks.forEach((b, i) => (!input.only || input.only.has(i)) && walk(b, `blocks[${i}]`, i));
  return [...over].map(([kind, o]) => ({
    code: 'long_text' as const,
    ...(o.i === undefined ? {} : { i: o.i }),
    path: o.path,
    count: o.count,
    message: longTextMessage(kind, o.count, o.size),
  }));
}

function longTextMessage(kind: BriefText, count: number, size: number): string {
  const max = BRIEF_LIMITS[kind];
  switch (kind) {
    case 'title':
      return tr`제목이 ${size}자입니다(권장 ${max}자) — 날짜 · 상태 · 요약은 hero 와 status 로 옮기면 한 줄에 들어갑니다.`;
    case 'subtitle':
      return tr`머리의 부제목이 ${size}자입니다(권장 ${max}자) — 첫 문장에 결론만 두고 나머지는 아래 절로 내립니다.`;
    case 'section':
      return tr`절 제목 ${count}곳이 깁니다(가장 긴 것 ${size}자 · 권장 ${max}자) — 덧붙인 말은 desc 로.`;
    case 'stat':
      return tr`숫자의 이름표 ${count}곳이 깁니다(가장 긴 것 ${size}자 · 권장 ${max}자).`;
    case 'cell':
      return tr`표의 ${count}칸이 깁니다(가장 긴 것 ${size}자 · 권장 ${max}자) — 한 칸에 한 가지만, 자세한 것은 disclosure 로.`;
  }
}

/** A tally stands above the table it counts: other numbers than the rows of the next table beside it mean one of them is wrong. */
function tallyWarnings(blocks: readonly unknown[], only?: ReadonlySet<number>): ReportWarning[] {
  const out: ReportWarning[] = [];
  const look = (siblings: readonly unknown[], at: (k: number) => string, top?: number) =>
    siblings.forEach((block, k) => {
      const i = top ?? k;
      const b = obj(block);
      if (b.type === 'section') return look(list(b.blocks), (c) => `${at(k)}.blocks[${c}]`, i);
      if (b.type !== 'tally') return;
      const t = siblings.findIndex((x, n) => n > k && obj(x).type === 'table');
      if (t < 0 || (only && !only.has(i) && !only.has(top ?? t))) return;
      const total = list(b.items).reduce<number>((n, x) => n + (Number(obj(x).count) || 0), 0);
      const rows = rowsOf(obj(siblings[t])).length;
      if (total === rows) return;
      out.push({ code: 'tally_differs', i, path: at(k), message: tr`판정 묶음의 수는 모두 ${total}건인데 아래 표는 ${rows}줄입니다(${at(t)}) — 한쪽이 틀렸습니다. 표와 같은 수로 맞추세요.` });
    });
  look(blocks, (k) => `blocks[${k}]`);
  return out;
}

/**
 * 응답에 싣는 칸 — 경고가 없으면 **빈 객체**(칸 자체가 없다 · 예전 응답과 바이트까지 같게) · 상한을 넘었으면 warnings_total.
 * register_report · update_report_blocks 가 같은 함수로 싣는다(따로 짜면 모양이 갈라진다).
 * `lead` = 비밀 모양 경고(src/util/secret-shapes.ts · 2026-10-23) — 한 칸에 **앞에** 싣는다(lint 경고가 많아도 상한에 밀리지 않게) ·
 * 없으면 예전과 같다.
 */
export function warningsField(
  r: { warnings: ReportWarning[]; total: number },
  lead: readonly SecretWarning[] = [],
): { warnings?: (SecretWarning | ReportWarning)[]; warnings_total?: number } {
  const total = lead.length + r.total;
  if (!total) return {};
  const list = [...lead, ...r.warnings].slice(0, MAX_WARNINGS);
  return { warnings: list, ...(total > list.length ? { warnings_total: total } : {}) };
}

function walkBlock(block: unknown, path: string, i: number, add: (w: ReportWarning) => void) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return;
  const b = block as Record<string, unknown>;
  const type = typeof b.type === 'string' ? b.type : '';
  if (type === 'table' && Array.isArray(b.columns) && Array.isArray(b.rows)) {
    const width = b.columns.length;
    b.rows.forEach((row, r) => {
      const cells = Array.isArray(row) ? row : row && typeof row === 'object' ? (row as { cells?: unknown }).cells : null;
      if (Array.isArray(cells) && cells.length !== width) {
        add({
          code: 'table_row_width',
          i,
          path: `${path}.rows[${r}]`,
          message: tr`표의 ${r}번 줄이 ${cells.length}칸입니다(열 ${width}개) — 빈 칸은 "" 로 채워 열 수를 맞추세요.`,
        });
      }
    });
  }
  for (const [k, v] of Object.entries(b)) {
    if (k === 'blocks' && type === 'section' && Array.isArray(v)) {
      v.forEach((child, c) => walkBlock(child, `${path}.blocks[${c}]`, i, add));
      continue;
    }
    if (NOT_TEXT.has(k) || (VERBATIM.has(type) && k === 'content')) continue;
    walkText(v, `${path}.${k}`, i, add);
  }
}

function walkText(v: unknown, path: string, i: number, add: (w: ReportWarning) => void) {
  if (typeof v === 'string') {
    const s = stripInlineCode(v);
    if (MD_TABLE_SEP.test(s)) {
      add({ code: 'markdown_table_in_text', i, path, message: tr`글 칸에 마크다운 표가 있습니다 — 대시보드는 글 칸에서 굵게 · 코드 · 링크만 그려 | 와 --- 가 글자 그대로 보입니다. table 블록(columns · rows)으로 옮기세요.` });
    }
    if (MD_HEADING.test(s)) {
      add({ code: 'markdown_heading_in_text', i, path, message: tr`글 칸에 # 제목 줄이 있습니다 — 대시보드는 글 칸에서 제목을 그리지 않아 # 가 빠진 평문이 됩니다. 제목은 section 블록(num · title)으로 나누세요.` });
    }
    if (HTML_TAG.test(s)) {
      add({ code: 'html_in_text', i, path, message: tr`글 칸에 HTML 태그가 있습니다 — 대시보드는 HTML 을 지워 버립니다(<br> 의 줄 나눔 · <b> 의 굵게가 사라짐). 굵게는 **굵게**, 줄 나눔은 블록이나 배열 칸으로.` });
    }
    return;
  }
  if (Array.isArray(v)) {
    v.forEach((x, k) => walkText(x, `${path}[${k}]`, i, add));
    return;
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) if (!NOT_TEXT.has(k)) walkText(x, `${path}.${k}`, i, add);
  }
}
