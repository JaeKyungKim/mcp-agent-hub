import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { SAFE_HREF } from '../reports/Md';

// Rich, block-level Markdown for tech-node long-form fields (rationale, tradeoffs,
// usage notes). Unlike the shared inline <Md> — which unwraps everything down to
// **bold** / `code` / links — this renders the full durable-knowledge structure the
// authoring template calls for: ## headings, - / 1. lists, GFM tables, and ``` fenced
// code blocks. Kept SEPARATE from <Md> on purpose so widening the block set here never
// touches report or message rendering (both still use the tight inline <Md>).
//
// XSS-safety mirrors <Md>:
//  • skipHtml drops raw HTML nodes outright (no rehype-raw) → `<script>` arrives as text.
//  • JSX auto-escapes all text → author strings cannot inject markup.
//  • images are disallowed (unwrapped to alt text) → no remote fetch / tracking pixel.
//  • links are scheme-checked (http/https/mailto only); anything else falls back to
//    plain text, and safe links open in a new tab with rel="noopener".
//  • fenced code is rendered verbatim inside <pre><code> — no syntax-highlight injection.
export default function TechMd({ children }: { children: string }) {
  return (
    <div className="tech-md text-[13px] leading-relaxed text-gray-300 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          h1: ({ children }) => <h3 className="text-sm font-bold text-white mt-4 mb-1.5">{children}</h3>,
          h2: ({ children }) => (
            <h3 className="text-[13px] font-bold text-gray-100 mt-4 mb-1.5 pb-1 border-b border-gray-800">
              {children}
            </h3>
          ),
          h3: ({ children }) => (
            <h4 className="text-xs font-semibold text-gray-200 uppercase tracking-wide mt-3 mb-1">{children}</h4>
          ),
          h4: ({ children }) => <h5 className="text-xs font-semibold text-gray-300 mt-3 mb-1">{children}</h5>,
          p: ({ children }) => <p className="my-2">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 my-2 space-y-1 marker:text-gray-600">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 my-2 space-y-1 marker:text-gray-500">{children}</ol>
          ),
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-gray-100">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ href, children }) =>
            href && SAFE_HREF.test(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-blue-400 hover:underline break-words"
              >
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-gray-600 pl-3 my-2 text-gray-400 italic">{children}</blockquote>
          ),
          hr: () => <hr className="my-3 border-gray-800" />,
          // Inline code chip. When the same <code> is a fenced block, react-markdown
          // wraps it in <pre>; the [&_code] reset on <pre> below neutralizes this chip
          // styling so block code renders plain (no double background/padding).
          code: ({ children }) => (
            <code className="font-mono text-[0.85em] bg-gray-800 text-teal-200 rounded px-1 py-0.5 break-words">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="my-2.5 overflow-x-auto rounded-lg border border-gray-700 bg-gray-900/70 p-3 text-[12px] leading-relaxed [&_code]:bg-transparent [&_code]:text-gray-200 [&_code]:p-0 [&_code]:break-normal [&_code]:whitespace-pre">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="my-2.5 overflow-x-auto rounded-lg border border-gray-700">
              <table className="w-full border-collapse text-[12px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-gray-800/60">{children}</thead>,
          th: ({ children }) => (
            <th className="text-left font-semibold text-gray-200 px-2.5 py-1.5 border-b border-gray-700">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-2.5 py-1.5 border-b border-gray-800 align-top text-gray-300">{children}</td>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
