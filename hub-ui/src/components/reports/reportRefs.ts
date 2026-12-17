// Report numbers in the text of a report → links to that report's screen (#/reports/<id>). Pure · drawn by Md.tsx.
//
// Which numbers are reports is the hub's decision (GET /reports/:id → reportLinks — src/reports/report-links.ts): "#3611" alone could be a
// message, a handoff or a pull request. Here every mention of those numbers becomes a link, except inside code, inside another link and
// right after a word that names something else ("메시지 #3611").
import { createContext } from 'react';
import { hashForReport } from '../../nav/menu';

/** id → title of the reports this report points to. Empty outside a report and with a hub that does not send them. */
export type ReportLinkMap = ReadonlyMap<number, string>;
export const NO_REPORT_LINKS: ReportLinkMap = new Map();
export const ReportLinksContext = createContext<ReportLinkMap>(NO_REPORT_LINKS);

export type RefPart = { text: string; id?: number };

const OTHER_THING = /(?:메시지|메세지|엔트리|인계|커밋|이슈|\b(?:DM|PR|MR|msg|message|entry|handoff|issue|pull request))\s?$/i;

/** Splits text at the numbers that are links — one part without an id when there are none */
export function splitReportRefs(text: string, links: ReportLinkMap): RefPart[] {
  const parts: RefPart[] = [];
  let at = 0;
  for (const m of text.matchAll(/#(\d{1,7})(?![\w-])/g)) {
    const id = Number(m[1]);
    const before = text.slice(Math.max(0, m.index - 16), m.index);
    if (!links.has(id) || /[\w/#&]$/.test(before) || OTHER_THING.test(before)) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ text: m[0], id });
    at = m.index + m[0].length;
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at) });
  return parts;
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** rehype plugin for react-markdown — works on the parsed tree, so the text is never read as markup */
export function rehypeReportRefs(links: ReportLinkMap) {
  const visit = (node: HastNode): void => {
    if (!node.children) return;
    node.children = node.children.flatMap((child): HastNode[] => {
      if (child.type === 'element' && (child.tagName === 'a' || child.tagName === 'code')) return [child];
      if (child.type !== 'text') {
        visit(child);
        return [child];
      }
      return splitReportRefs(child.value ?? '', links).map((p) =>
        p.id === undefined
          ? { type: 'text', value: p.text }
          : {
              type: 'element',
              tagName: 'a',
              properties: { href: hashForReport(p.id), title: `${p.text} — ${links.get(p.id)}` },
              children: [{ type: 'text', value: p.text }],
            },
      );
    });
  };
  return () => visit;
}
