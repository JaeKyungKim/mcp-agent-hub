import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { fmtDateTime } from '../../i18n/format';
import { t } from '../../i18n';

interface WorkspaceSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: string | null;
  agentCount: number;
  onlineCount: number;
  lastSeen: string | null;
  lastMessageAt: string | null;
}

interface Props {
  onSelect: (workspaceId: string) => void;
}

export default function WorkspaceCardList({ onSelect }: Props) {
  const L = t().explorer.workspaces;
  // live: 전체 워크스페이스를 보는 화면이라 라벨 없이(`*`) 듣는다. 60초 백스톱.
  const { data: items, error } = usePolledResource<WorkspaceSummary[]>(
    '/api/workspaces/summary',
    { errorMessage: L.loadFail, live: { workspace: null, tables: LIVE_DEPS['workspaces/summary'] } },
  );

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!items) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;
  if (items.length === 0) return <div className="p-6 text-xs text-gray-500">{L.empty}</div>;

  return (
    <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {items.map((ws) => (
        <button
          key={ws.id}
          onClick={() => onSelect(ws.id)}
          className="text-left bg-gray-800 hover:bg-gray-700/60 hover:border-blue-500 border border-gray-700 rounded-lg p-4 transition flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white truncate">{ws.name}</span>
            {ws.onlineCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-green-400 shadow-[0_0_6px_rgba(74,222,128,0.8)]" />
            )}
          </div>
          <div className="text-[11px] text-gray-400 line-clamp-2 min-h-[2.5em]">
            {ws.description || <span className="italic text-gray-600">{L.noDescription}</span>}
          </div>
          <div className="flex items-center justify-between text-[11px] text-gray-500 pt-2 border-t border-gray-700">
            <span>
              <span className="text-gray-300 font-medium">{ws.agentCount}</span> agents
              {ws.onlineCount > 0 && (
                <span className="text-green-400"> · {ws.onlineCount} online</span>
              )}
            </span>
            <span title={ws.lastMessageAt ? `last message: ${fmtDateTime(ws.lastMessageAt)}` : 'no messages'}>
              {ws.lastMessageAt ? fmtDateTime(ws.lastMessageAt) : '—'}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
