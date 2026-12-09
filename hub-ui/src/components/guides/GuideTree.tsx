import { useMemo, useState } from 'react';
import { t } from '../../i18n';

// Flat guide metadata (as returned by GET /workspaces/:ws/feature-guides). The
// hierarchy is DERIVED from the `/`-delimited featureKey — no server tree, no new
// table. Shared with GuidesPage + GuideView.
export interface GuideMeta {
  featureKey: string;
  project: string | null;
  summary: string;
  verified: boolean;
  keyFilesCount: number;
  anchorCommit: string;
  authorAgentId: string | null;
  updatedAt: string | null;
  freshness: string;
  changedCount?: number;
  missingCount?: number;
  commitsSinceAnchor: number | null;
}

interface TreeNode {
  segment: string;
  path: string; // full featureKey up to here
  guide?: GuideMeta;
  children: TreeNode[];
  rollupSev: number;
}

// freshness → severity. Tree DOT = rollup (worst descendant); a node's OWN freshness
// is shown separately in the detail (per the approved rule). unknown(판정 불가 · #2211 M4) = no_repo 와 같이 "재지 못함" — 초록이 아니다.
const SEV: Record<string, number> = { fresh: 0, drift: 1, moved: 2, diverged: 2, bad_anchor: 2, no_repo: 2, unknown: 2 };
const sev = (s?: string) => (s ? (SEV[s] ?? 2) : 0);
const DOT = ['bg-green-400', 'bg-yellow-400', 'bg-red-400']; // sev 0/1/2

function buildTree(guides: GuideMeta[]): TreeNode[] {
  const root: TreeNode = { segment: '', path: '', children: [], rollupSev: 0 };
  for (const g of guides) {
    const segs = g.featureKey.split('/').filter(Boolean);
    let cur = root;
    let path = '';
    for (const seg of segs) {
      path = path ? `${path}/${seg}` : seg;
      let child = cur.children.find((c) => c.segment === seg);
      if (!child) {
        child = { segment: seg, path, children: [], rollupSev: 0 };
        cur.children.push(child);
      }
      cur = child;
    }
    cur.guide = g;
  }
  const walk = (node: TreeNode): number => {
    node.children.sort((a, b) => a.segment.localeCompare(b.segment));
    if (node.children.length === 0) {
      node.rollupSev = node.guide ? sev(node.guide.freshness) : 0;
      return node.rollupSev;
    }
    let worst = 0;
    for (const c of node.children) worst = Math.max(worst, walk(c));
    node.rollupSev = worst; // descendants-only rollup
    return worst;
  };
  root.children.forEach(walk);
  root.children.sort((a, b) => a.segment.localeCompare(b.segment));
  return root.children;
}

export default function GuideTree({
  guides,
  selected,
  onSelect,
}: {
  guides: GuideMeta[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const L = t().guides.tree;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return guides;
    return guides.filter(
      (g) => g.featureKey.toLowerCase().includes(q) || g.summary.toLowerCase().includes(q),
    );
  }, [guides, query]);

  const tree = useMemo(() => buildTree(filtered), [filtered]);

  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className="flex flex-col h-full">
      <div className="p-2 border-b border-gray-800 flex-shrink-0">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={L.searchPh}
          className="w-full text-xs bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500"
        />
      </div>
      <div className="flex-1 min-h-0 overflow-auto py-1">
        {tree.length === 0 ? (
          <div className="p-3 text-[11px] text-gray-600">{L.empty}</div>
        ) : (
          tree.map((n) => (
            <TreeRow key={n.path} node={n} depth={0} selected={selected} onSelect={onSelect} collapsed={collapsed} toggle={toggle} />
          ))
        )}
      </div>
      <div className="px-3 py-1.5 border-t border-gray-800 text-[10px] text-gray-600 font-mono flex-shrink-0">
        {L.footer}
      </div>
    </div>
  );
}

function TreeRow({
  node,
  depth,
  selected,
  onSelect,
  collapsed,
  toggle,
}: {
  node: TreeNode;
  depth: number;
  selected: string | null;
  onSelect: (k: string) => void;
  collapsed: Set<string>;
  toggle: (p: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = !collapsed.has(node.path);
  const isOverview = !!node.guide && hasChildren;
  const isSelected = selected === node.path && !!node.guide;
  const L = t().guides.tree;

  return (
    <>
      <div
        className={`flex items-center gap-1.5 pr-2 py-1 text-xs cursor-pointer select-none ${
          isSelected ? 'bg-blue-600/25' : 'hover:bg-gray-800/60'
        }`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => (node.guide ? onSelect(node.path) : hasChildren ? toggle(node.path) : undefined)}
      >
        <span
          className="w-3 flex-shrink-0 text-gray-500 text-[10px]"
          onClick={(e) => {
            if (hasChildren) {
              e.stopPropagation();
              toggle(node.path);
            }
          }}
        >
          {hasChildren ? (isOpen ? '▾' : '▸') : ''}
        </span>
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${DOT[node.rollupSev]}`} />
        <span
          className={`font-mono truncate ${node.guide ? 'text-gray-200' : 'text-gray-500'} ${
            isSelected ? 'text-white font-medium' : ''
          }`}
        >
          {node.segment}
        </span>
        {isOverview && (
          <span className="text-[9px] text-gray-500 bg-gray-800 rounded px-1 flex-shrink-0">{L.overview}</span>
        )}
      </div>
      {hasChildren &&
        isOpen &&
        node.children.map((c) => (
          <TreeRow key={c.path} node={c} depth={depth + 1} selected={selected} onSelect={onSelect} collapsed={collapsed} toggle={toggle} />
        ))}
    </>
  );
}
