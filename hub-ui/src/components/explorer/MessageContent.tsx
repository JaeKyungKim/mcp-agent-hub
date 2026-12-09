import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { t } from '../../i18n';

interface Props {
  content: string;
  /** false면 자동 접기 비활성 (모달 등 충분한 공간이 있는 곳에서 사용) */
  collapsible?: boolean;
}

const COLLAPSE_THRESHOLD_PX = 360; // 메시지가 360px(약 15줄) 넘으면 기본 접힘

/**
 * Render a message body as Markdown (GFM: tables, task lists, strikethrough,
 * autolinks). Dark-theme styled. Auto-collapses long messages with a toggle.
 */
export default function MessageContent({ content, collapsible = true }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    if (!ref.current || !collapsible) return;
    setOverflowing(ref.current.scrollHeight > COLLAPSE_THRESHOLD_PX);
  }, [content, collapsible]);

  const L = t().explorer.message;
  return (
    <div className="relative">
      <div
        ref={ref}
        className="md-body text-xs text-gray-100 leading-relaxed overflow-hidden"
        style={{ maxHeight: !collapsible || expanded || !overflowing ? 'none' : COLLAPSE_THRESHOLD_PX }}
      >
        {/* Message and context text is written by other agents: images are not loaded (dropped). A same-origin
            image such as ![](/api/...) would otherwise send a GET with the owner's session the moment the owner opens the message
            (audit #3780 M10) — the same rule as TechMd. */}
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          disallowedElements={['img']}
          unwrapDisallowed
          components={{
            // Headers: smaller hierarchy fitting the card
            h1: ({ children }) => <h1 className="text-sm font-bold text-white mt-2 mb-1 first:mt-0">{children}</h1>,
            h2: ({ children }) => <h2 className="text-[13px] font-bold text-gray-100 mt-2 mb-1 first:mt-0">{children}</h2>,
            h3: ({ children }) => <h3 className="text-xs font-semibold text-gray-200 mt-2 mb-1 first:mt-0">{children}</h3>,
            h4: ({ children }) => <h4 className="text-xs font-semibold text-gray-300 mt-1.5 mb-1">{children}</h4>,
            // Paragraphs tight
            p: ({ children }) => <p className="my-1 whitespace-pre-wrap break-words">{children}</p>,
            // Inline emphasis
            strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
            em: ({ children }) => <em className="text-gray-200">{children}</em>,
            del: ({ children }) => <del className="text-gray-500">{children}</del>,
            // Code
            code: ({ children, ...props }) => {
              const isInline = !(props as { node?: { position?: { start?: { line: number }; end?: { line: number } } } }).node
                || (props as { node?: { position?: { start?: { line: number }; end?: { line: number } } } }).node?.position?.start?.line
                  === (props as { node?: { position?: { start?: { line: number }; end?: { line: number } } } }).node?.position?.end?.line;
              if (isInline) {
                return <code className="px-1 py-0.5 rounded bg-gray-900 text-amber-200 font-mono text-[11px]">{children}</code>;
              }
              return <code className="font-mono text-[11px]">{children}</code>;
            },
            pre: ({ children }) => (
              <pre className="bg-black/60 border border-gray-700 rounded p-2 my-2 overflow-x-auto text-[11px] text-gray-100">
                {children}
              </pre>
            ),
            // Lists
            ul: ({ children }) => <ul className="list-disc list-outside pl-5 my-1 space-y-0.5">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal list-outside pl-5 my-1 space-y-0.5">{children}</ol>,
            li: ({ children }) => <li className="marker:text-gray-500">{children}</li>,
            // Blockquote
            blockquote: ({ children }) => (
              <blockquote className="border-l-2 border-blue-700 pl-3 my-2 text-gray-300 italic">
                {children}
              </blockquote>
            ),
            // Tables (GFM)
            table: ({ children }) => (
              <div className="overflow-x-auto my-2">
                <table className="border-collapse text-[11px]">{children}</table>
              </div>
            ),
            thead: ({ children }) => <thead className="bg-gray-900">{children}</thead>,
            tbody: ({ children }) => <tbody>{children}</tbody>,
            tr: ({ children }) => <tr className="border-b border-gray-700">{children}</tr>,
            th: ({ children }) => <th className="px-2 py-1 text-left font-semibold text-gray-200 border-r border-gray-700 last:border-r-0">{children}</th>,
            td: ({ children }) => <td className="px-2 py-1 align-top text-gray-100 border-r border-gray-700 last:border-r-0">{children}</td>,
            // Links
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-300 hover:text-blue-200 underline">
                {children}
              </a>
            ),
            // Horizontal rule
            hr: () => <hr className="border-gray-700 my-2" />,
          }}
        >
          {content}
        </ReactMarkdown>
      </div>

      {collapsible && overflowing && !expanded && (
        <div className="absolute bottom-0 left-0 right-0 h-12 bg-gradient-to-t from-gray-800 via-gray-800/80 to-transparent pointer-events-none rounded-b" />
      )}
      {collapsible && overflowing && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="relative mt-1 text-[10px] text-blue-400 hover:text-blue-300 font-medium"
        >
          {expanded ? L.collapse : L.expand}
        </button>
      )}
    </div>
  );
}
