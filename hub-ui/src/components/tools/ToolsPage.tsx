import { useEffect, useState } from 'react';
import axios from 'axios';
import { t } from '../../i18n';

interface ToolParam {
  name: string;
  type: string;
  description: string | null;
  required: boolean;
  default: unknown | null;
}

interface ToolMeta {
  name: string;
  title: string | null;
  description: string | null;
  params: ToolParam[];
}

interface ToolsResponse {
  count: number;
  tools: ToolMeta[];
}

export default function ToolsPage() {
  const [data, setData] = useState<ToolsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    axios.get<ToolsResponse>('/api/tools')
      .then((r) => setData(r.data))
      .catch(() => setError(t().tools.page.loadFail));
  }, []);

  const L = t().tools.page;
  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!data) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;

  const filtered = query
    ? data.tools.filter((tool) =>
        tool.name.toLowerCase().includes(query.toLowerCase()) ||
        (tool.description ?? '').toLowerCase().includes(query.toLowerCase()),
      )
    : data.tools;

  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-700 flex-shrink-0">
        <span className="text-xs font-semibold text-gray-300 uppercase tracking-wide">MCP Tools</span>
        <span className="text-xs text-gray-500">{filtered.length} / {data.count}</span>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={L.searchPlaceholder}
          className="ml-auto text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 focus:outline-none focus:border-blue-500 w-72"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-w-6xl mx-auto">
          {filtered.map((tool) => (
            <ToolCard key={tool.name} tool={tool} />
          ))}
          {filtered.length === 0 && (
            <div className="col-span-full text-center text-xs text-gray-500 py-12">
              {L.noResults}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ToolCard({ tool }: { tool: ToolMeta }) {
  return (
    <div className="bg-gray-800 border border-gray-700 rounded-lg p-4 flex flex-col gap-3">
      <div className="flex items-baseline gap-2 border-b border-gray-700 pb-2">
        <span className="text-sm font-mono font-semibold text-blue-300">{tool.name}</span>
        {tool.title && (
          <span className="text-xs text-gray-400">{tool.title}</span>
        )}
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-gray-900 text-gray-500">
          {tool.params.length} params
        </span>
      </div>

      {tool.description && (
        <div className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">
          {tool.description}
        </div>
      )}

      {tool.params.length > 0 && (
        <div className="flex flex-col gap-1.5 mt-1">
          <div className="text-[10px] uppercase tracking-wide text-gray-500 font-semibold">Parameters</div>
          {tool.params.map((p) => (
            <div key={p.name} className="text-[11px] bg-gray-900 border border-gray-700 rounded px-2 py-1.5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-amber-300">{p.name}</span>
                <span className="text-[10px] text-purple-300 font-mono">{p.type}</span>
                {p.required ? (
                  <span className="text-[9px] px-1 rounded bg-red-900/40 text-red-300">required</span>
                ) : (
                  <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-400">optional</span>
                )}
                {p.default !== null && p.default !== undefined && (
                  <span className="text-[10px] text-gray-500 font-mono ml-auto">
                    default: {JSON.stringify(p.default)}
                  </span>
                )}
              </div>
              {p.description && (
                <div className="text-[11px] text-gray-400 mt-1 whitespace-pre-line">{p.description}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
