// Which other reports a report points to — the dashboard turns those numbers into links (GET /reports/:id → reportLinks).
//
// A bare "#3611" is ambiguous: agents write message, handoff, pull request and report numbers the same way, and most of them are not
// reports. So a number counts only when the text names it as a report somewhere ("리포트 #3611", "기획서 #12 · #14", "report #7",
// "/reports/7") AND that report exists in the same workspace. The dashboard then links every mention of the numbers returned here.
import type { SqliteLike } from './store';

export interface ReportLink {
  id: number;
  title: string;
}

/** Words that name a report. A string, not a regex literal: the bundler escapes Korean in strings only, and one raw character above
 *  0xFF makes V8 keep the whole bundle as two-byte text (test/live-bundle.test.ts). */
const REPORT_WORDS = '리포트|보고서|기획서|\\breports?';
const NUMBER = '#\\d{1,7}(?!\\d)';
/** One report word, then its number and any numbers that continue the list ("리포트 #12 · #14 ~ #16") — or a /reports/<id> path */
const NAMED = new RegExp(`(?:${REPORT_WORDS})\\s?${NUMBER}(?:\\s?[\\u00b7,~]\\s?${NUMBER})*|/reports/\\d{1,7}(?!\\d)`, 'gi');
/** More than any real report has; keeps the lookup bounded */
const MAX_IDS = 500;

/** Numbers the text names as reports — without duplicates, in order of appearance */
export function namedReportIds(text: string): number[] {
  const ids = new Set<number>();
  for (const m of text.matchAll(NAMED)) {
    for (const n of m[0].match(/\d+/g) ?? []) {
      const id = Number(n);
      if (id > 0) ids.add(id);
      if (ids.size >= MAX_IDS) return [...ids];
    }
  }
  return [...ids];
}

/** The named reports that exist in this workspace, without the report itself. `data` = the stored JSON text of the report. */
export function reportLinksOf(sqlite: SqliteLike, row: { id: number; workspaceId: string; data: string }): ReportLink[] {
  const ids = namedReportIds(row.data).filter((id) => id !== row.id);
  if (ids.length === 0) return [];
  return sqlite
    .prepare(`SELECT id, title FROM reports WHERE workspace_id = ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`)
    .all(row.workspaceId, ...ids) as ReportLink[];
}
