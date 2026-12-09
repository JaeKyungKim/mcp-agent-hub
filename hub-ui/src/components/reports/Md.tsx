import ReactMarkdown from 'react-markdown';

// Safe inline markdown — the tight subset agents use: **bold**, `code`, and
// [links](https://…). This replaces the server's mdInline().
//
// Why it is XSS-safe:
//  • react-markdown never renders raw HTML unless rehype-raw is added (it isn't),
//    and skipHtml drops any HTML nodes outright → `<script>` arrives as text.
//  • JSX auto-escapes all text → agent strings cannot inject markup.
//  • allowedElements + unwrapDisallowed strips every other element (images,
//    headings, lists…) down to its plain text.
//  • Links are restricted to http/https/mailto: react-markdown's default
//    urlTransform already drops javascript:/data:, and the `a` renderer below
//    double-checks the scheme (anything else falls back to plain text). Safe
//    links open in a new tab with rel="noopener" — same as the message renderer.
// Rendered inline (no block <p> wrapper) so it composes inside <td>, <li>, etc.
const ALLOWED = ['p', 'br', 'strong', 'code', 'a'];
// Exported so the tech-detail block renderer (<TechMd>) reuses the exact same
// link-scheme allowlist without duplicating the regex.
export const SAFE_HREF = /^(https?:|mailto:)/i;

export default function Md({ children }: { children: string }) {
  return (
    <ReactMarkdown
      skipHtml
      allowedElements={ALLOWED}
      unwrapDisallowed
      components={{
        p: ({ children }) => <>{children}</>,
        strong: ({ children }) => <strong>{children}</strong>,
        code: ({ children }) => <code>{children}</code>,
        a: ({ href, children }) =>
          href && SAFE_HREF.test(href) ? (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children}
            </a>
          ) : (
            <>{children}</>
          ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
