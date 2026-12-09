// Escape the HTML metacharacters & < > for safe insertion into HTML TEXT content.
// Intentionally does NOT escape quotes: the current call sites are element content
// (a report <title>, JSON highlighting) — not attributes — and AgentDetail's JSON
// highlighter regex-matches on literal `"` after escaping, so quotes must stay literal.
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
