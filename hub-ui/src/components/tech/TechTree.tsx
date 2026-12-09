import { useMemo, useState } from 'react';
import type { TechSummary } from './techScope';
import { t } from '../../i18n';

// 택소노미 트리는 서버가 아니라 클라이언트에서 category 경로('/'-구분)로 파생한다(GuideTree 관례).
// 6 고정 루트는 항상 존재하고, tech의 category 경로가 하위 브랜치를 만든다. 노드 count = 그 경로
// (정확 또는 하위)에 속하는 tech 수. 선택 = category 경로(또는 null=전체)로 우측 카드를 필터.
interface CatNode {
  segment: string;
  path: string;
  children: CatNode[];
  count: number;
}

function buildCatTree(items: TechSummary[], roots: readonly string[]): CatNode[] {
  const root: CatNode = { segment: '', path: '', children: [], count: 0 };
  const ensure = (segs: string[]) => {
    let cur = root;
    let path = '';
    for (const seg of segs) {
      path = path ? `${path}/${seg}` : seg;
      let child = cur.children.find((c) => c.segment === seg);
      if (!child) {
        child = { segment: seg, path, children: [], count: 0 };
        cur.children.push(child);
      }
      cur = child;
    }
  };
  for (const r of roots) ensure([r]);
  for (const t of items) for (const c of t.categories) if (c) ensure(c.split('/').filter(Boolean));

  const countFor = (path: string) =>
    items.filter((t) => t.categories.some((c) => c === path || c.startsWith(`${path}/`))).length;
  const walk = (n: CatNode) => {
    n.count = countFor(n.path);
    n.children.sort((a, b) => a.segment.localeCompare(b.segment));
    n.children.forEach(walk);
  };
  root.children.forEach(walk);
  root.children.sort((a, b) => a.segment.localeCompare(b.segment));
  return root.children;
}

export default function TechTree({
  items,
  roots,
  titles,
  selected,
  onSelect,
}: {
  items: TechSummary[];
  roots: readonly string[];
  titles?: Record<string, string>;
  selected: string | null;
  onSelect: (category: string | null) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildCatTree(items, roots), [items, roots]);
  const L = t().tech.tree;

  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 min-h-0 overflow-auto py-1">
        <button
          className={`w-full text-left flex items-center gap-1.5 pr-2 py-1 text-xs cursor-pointer select-none ${
            selected === null ? 'bg-blue-600/25 text-white font-medium' : 'text-gray-300 hover:bg-gray-800/60'
          }`}
          style={{ paddingLeft: '8px' }}
          onClick={() => onSelect(null)}
        >
          <span className="w-3 flex-shrink-0" />
          <span className="font-mono">{L.all}</span>
          <span className="ml-auto text-[10px] text-gray-500">{items.length}</span>
        </button>
        {tree.map((n) => (
          <TreeRow key={n.path} node={n} depth={0} titles={titles} selected={selected} onSelect={onSelect} collapsed={collapsed} toggle={toggle} />
        ))}
      </div>
      <div className="px-3 py-1.5 border-t border-gray-800 text-[10px] text-gray-600 font-mono flex-shrink-0">
        {L.footer(roots.length)}
      </div>
    </div>
  );
}

function TreeRow({
  node,
  depth,
  titles,
  selected,
  onSelect,
  collapsed,
  toggle,
}: {
  node: CatNode;
  depth: number;
  titles?: Record<string, string>;
  selected: string | null;
  onSelect: (c: string) => void;
  collapsed: Set<string>;
  toggle: (p: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = !collapsed.has(node.path);
  const isSelected = selected === node.path;

  return (
    <>
      <div
        className={`flex items-center gap-1.5 pr-2 py-1 text-xs cursor-pointer select-none ${
          isSelected ? 'bg-blue-600/25' : 'hover:bg-gray-800/60'
        }`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => onSelect(node.path)}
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
        <span className={`font-mono truncate ${isSelected ? 'text-white font-medium' : 'text-gray-200'}`}>
          {node.segment}
        </span>
        {titles?.[node.path] && (
          <span className="text-[11px] text-gray-500 font-normal truncate" title={titles[node.path]}>
            · {titles[node.path]}
          </span>
        )}
        <span className="ml-auto text-[10px] text-gray-500">{node.count}</span>
      </div>
      {hasChildren &&
        isOpen &&
        node.children.map((c) => (
          <TreeRow key={c.path} node={c} depth={depth + 1} titles={titles} selected={selected} onSelect={onSelect} collapsed={collapsed} toggle={toggle} />
        ))}
    </>
  );
}
