import { useContext, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { hashForReport, reportIdFromHash } from '../../nav/menu';
import { remarkKeepMarkers } from './keepMarkers';
import { isShortCode } from './labelParts';
import { ReportLinksContext, rehypeReportRefs } from './reportRefs';

// Safe inline markdown — the tight subset agents use: **bold**, `code`, and
// [links](https://…). This replaces the server's mdInline().
//
// Why it is XSS-safe:
//  • react-markdown never renders raw HTML unless rehype-raw is added (it isn't),
//    and skipHtml drops any HTML nodes outright → `<script>` arrives as text.
//  • JSX auto-escapes all text → agent strings cannot inject markup.
//  • allowedElements + unwrapDisallowed strips every other element (images,
//    headings, lists…) down to its plain text — the "1." or "-" of a list stays with it (keepMarkers.ts).
//  • Links are restricted to http/https/mailto: react-markdown's default
//    urlTransform already drops javascript:/data:, and the `a` renderer below
//    double-checks the scheme (anything else falls back to plain text). Safe
//    links open in a new tab with rel="noopener" — same as the message renderer.
//  • One more link is allowed: a report of this hub, `[text](#/reports/<id>)`. Only the id is read from it and the address is
//    built again here, so nothing else can be reached through it. It opens in the same tab (data-hub-link — ReportView keeps the
//    way back · a downloaded file draws it as plain text).
// Rendered inline (no block <p> wrapper) so it composes inside <td>, <li>, etc.
const ALLOWED = ['p', 'br', 'strong', 'code', 'a'];
const REMARK_PLUGINS = [remarkKeepMarkers];
// Exported so the tech-detail block renderer (<TechMd>) reuses the exact same
// link-scheme allowlist without duplicating the regex.
export const SAFE_HREF = /^(https?:|mailto:)/i;

// One object for every render — a new one each time would make React replace the links whenever the report is drawn again
// (the section highlight redraws it while scrolling), and the link the reader has focused would be lost.
const COMPONENTS: Components = {
  p: ({ children }) => <>{children}</>,
  strong: ({ children }) => <strong>{children}</strong>,
  code: ({ children }) => <code data-short={isShortCode(children) ? '' : undefined}>{children}</code>,
  a: ({ href, title, children }) => {
    const reportId = href ? reportIdFromHash(href) : null;
    if (reportId !== null) {
      return (
        <a href={hashForReport(reportId)} title={title} data-hub-link="">
          {children}
        </a>
      );
    }
    return href && SAFE_HREF.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <>{children}</>
    );
  },
};

export default function Md({ children }: { children: string }) {
  const links = useContext(ReportLinksContext);
  const rehypePlugins = useMemo(() => (links.size > 0 ? [rehypeReportRefs(links)] : []), [links]);
  return (
    <ReactMarkdown
      skipHtml
      allowedElements={ALLOWED}
      unwrapDisallowed
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={rehypePlugins}
      components={COMPONENTS}
    >
      {children}
    </ReactMarkdown>
  );
}
