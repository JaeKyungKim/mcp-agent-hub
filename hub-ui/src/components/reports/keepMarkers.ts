// Keeps what stands at the start of a line — "1. ", "- ", ">" — as text. Pure · used by Md.tsx.
//
// Md draws inline text only: markdown reads those characters as a list or a quotation, and taking the list away took them along.
// The reader then saw "Start the server" for "1. Start the server", "12월" for "2026. 12월", "2 cores" for "> 2 cores", and an
// empty table cell for "-". The characters come back exactly as written, and each item of a list starts a line of its own.
// Code is never touched: this works on the parsed text, not on the source.

interface MdNode {
  type: string;
  value?: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: MdNode[];
}

const isMarked = (n: MdNode): boolean => n.type === 'listItem' || n.type === 'blockquote';

export function remarkKeepMarkers() {
  return (tree: MdNode, file: { value: unknown }): void => {
    const source = String(file.value);
    const visit = (node: MdNode, opensText: boolean): void => {
      node.children?.forEach((child, i) => visit(child, opensText && i === 0));
      if (!isMarked(node)) return;
      const children = (node.children ??= []);
      const from = node.position?.start.offset;
      const to = children[0]?.position?.start.offset ?? node.position?.end.offset;
      if (from === undefined || to === undefined) return;
      const marker: MdNode[] = [{ type: 'text', value: source.slice(from, to) }];
      if (node.type === 'listItem' && !opensText) marker.unshift({ type: 'break' });
      if (children[0]?.type === 'paragraph') children[0].children?.unshift(...marker);
      else children.unshift({ type: 'paragraph', children: marker });
    };
    visit(tree, true);
  };
}
