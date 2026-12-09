// 옛 문서 분류표(CSV) 읽기 — 순수(DB 를 열지 않는다 · 파일도 읽지 않는다 — 글을 받는다). 넣기는 category-store.ts importReportCategories.
// 표의 꼴 = 11-21 어림 분류표(기획 리포트 #2785 01 절 · 소유자 로컬 검토 — ⛔ 다른 팀 문서 이름이 들어 저장소 · 허브에 두지 않는다):
//   머리 "대분류(어림)" · "고칠 대분류" · "워크스페이스" · "이름" (그 밖 칸은 읽지 않는다 — 종류 · 확신 · 제목 · 판 수 …)
//   대분류 = "고칠 대분류" 가 차 있으면 그것 · 아니면 "대분류(어림)". 영어 머리(workspace · name · category · fix_category)도 받는다.
// 대분류 글 = 한국어 이름(리포트 · 기획서 · 설계 · 운영/안내 · 일반) · 영어 이름 · id — 빈칸 · '·' · '/' 차이는 본다.
import type { ImportRow } from './category-store';
import { REPORT_CATEGORIES, type ReportCategory } from './templates';

/** RFC 4180 꼴 CSV — 큰따옴표 칸(안의 "" = ") · 쉼표 · CRLF/LF · 앞 BOM. 빈 줄은 뺀다. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[·・]/g, '/');

const NAMES: Record<string, ReportCategory> = {
  리포트: 'report',
  보고서: 'report',
  기획서: 'plan',
  기획: 'plan',
  설계: 'design',
  '운영/안내': 'ops',
  운영: 'ops',
  안내: 'ops',
  일반: 'general',
  report: 'report',
  plan: 'plan',
  design: 'design',
  ops: 'ops',
  'ops/guide': 'ops',
  guide: 'ops',
  general: 'general',
};

/** 대분류 글 → id · 못 읽으면 null */
export function categoryFromText(s: string): ReportCategory | null {
  const k = squash(s);
  if ((REPORT_CATEGORIES as readonly string[]).includes(k)) return k as ReportCategory;
  return NAMES[k] ?? null;
}

const HEAD = {
  workspace: ['워크스페이스', 'workspace'],
  name: ['이름', 'name'],
  guess: ['대분류(어림)', '대분류', 'category'],
  fix: ['고칠 대분류', 'fix_category', 'category_fix'],
} as const;

export type ParsedTable = { ok: true; rows: ImportRow[]; skippedNoName: number } | { ok: false; error: string };

/** 분류표 글 → 넣을 줄. 머리에 워크스페이스 · 이름 · 대분류 칸이 없으면 거절. 이름이 빈 줄(이름 없는 리포트)은 센다(대분류 줄을 못 가진다). */
export function readCategoryTable(text: string): ParsedTable {
  const all = parseCsv(text);
  if (all.length === 0) return { ok: false, error: '빈 표' };
  const head = all[0].map((h) => h.trim());
  const col = (names: readonly string[]) => head.findIndex((h) => names.includes(h) || names.includes(h.toLowerCase()));
  const ws = col(HEAD.workspace);
  const nm = col(HEAD.name);
  const guess = col(HEAD.guess);
  const fix = col(HEAD.fix);
  const lack = [ws < 0 && '워크스페이스', nm < 0 && '이름', guess < 0 && fix < 0 && '대분류'].filter(Boolean);
  if (lack.length) return { ok: false, error: `머리에 칸이 없다: ${lack.join(' · ')} (머리 = ${head.join(', ')})` };
  const rows: ImportRow[] = [];
  let skippedNoName = 0;
  all.slice(1).forEach((r, k) => {
    const name = (r[nm] ?? '').trim();
    const workspace = (r[ws] ?? '').trim();
    if (!name || !workspace) {
      skippedNoName++;
      return;
    }
    const fixed = fix >= 0 ? (r[fix] ?? '').trim() : '';
    const raw = fixed || (guess >= 0 ? (r[guess] ?? '').trim() : '');
    rows.push({ line: k + 1, workspace, name, category: categoryFromText(raw), raw });
  });
  return { ok: true, rows, skippedNoName };
}
