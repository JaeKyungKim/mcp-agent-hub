import { useMemo } from 'react';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import { fmtDateTime } from '../../i18n/format';
import { liveTable, t } from '../../i18n';

interface AgentRow {
  id: string;
  projectId: string;
  workspaceId: string;
  laptop: string | null;
  status: string | null;
  lastSeen: string | null;
  sessionId: string | null;
  role: string | null;
  roleDesc: string | null;
  parentAgentId: string | null;
  lastMessageAt: string | null;
  lastMessageDirection: 'in' | 'out' | null;
  lastMessageType: string | null;
  lastMessageStatus: string | null;
  handoffActive: number;
  handoffAcked: number;
  unreadCount: number;
}

interface Props {
  workspaceId: string;
  onSelect: (agentId: string) => void;
}

export default function AgentCardList({ workspaceId, onSelect }: Props) {
  const L = t().explorer.agents;
  // live: 에이전트·메시지·타깃·인계 표가 바뀔 때만 다시 가져온다(5초 폴링이었다). 60초 백스톱.
  const { data: raw, error } = usePolledResource<AgentRow[]>(
    `/api/agents?workspace=${encodeURIComponent(workspaceId)}`,
    { errorMessage: L.loadFail, live: { workspace: workspaceId, tables: LIVE_DEPS.agents } },
  );
  // newest-message-first; ties broken by id (stable order across polls).
  const items = useMemo(
    () =>
      raw
        ? [...raw].sort((a, b) => {
            const av = a.lastMessageAt ?? '';
            const bv = b.lastMessageAt ?? '';
            if (av === bv) return a.id.localeCompare(b.id);
            return bv.localeCompare(av);
          })
        : null,
    [raw],
  );

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!items) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;
  if (items.length === 0) return <div className="p-6 text-xs text-gray-500">{L.empty}</div>;

  return (
    <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {items.map((a) => {
        const online = a.status === 'online';
        return (
          <button
            key={a.id}
            onClick={() => onSelect(a.id)}
            className="text-left bg-gray-800 hover:bg-gray-700/60 hover:border-blue-500 border border-gray-700 rounded-lg p-4 transition flex flex-col gap-2"
          >
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                online ? 'bg-green-400 shadow-[0_0_6px_rgba(74,222,128,0.8)]' : 'bg-gray-600'
              }`} />
              <span className="text-sm font-semibold text-white truncate">{a.id}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] flex-wrap">
              {a.role && a.role !== 'default' && (
                <span
                  className="px-1.5 py-0.5 rounded bg-purple-900/40 text-purple-300"
                  title={L.roleTitle(a.role)}
                >
                  {a.role}
                </span>
              )}
              {a.unreadCount > 0 && (
                <span
                  className="px-1.5 py-0.5 rounded bg-amber-900/50 text-amber-200 font-medium"
                  title={L.unreadTitle(a.unreadCount)}
                >
                  {L.unread(a.unreadCount)}
                </span>
              )}
              {a.handoffActive > 0 && (
                <span
                  className="px-1.5 py-0.5 rounded bg-fuchsia-900/50 text-fuchsia-200 font-medium"
                  title={L.activeTitle(String(a.role), a.handoffActive)}
                >
                  {L.active(a.handoffActive)}
                </span>
              )}
              {a.handoffAcked > 0 && (
                <span
                  className="px-1.5 py-0.5 rounded bg-green-900/40 text-green-300"
                  title={L.ackedTitle(String(a.role), a.handoffAcked)}
                >
                  {L.acked(a.handoffAcked)}
                </span>
              )}
              <span className="text-gray-500">project: {a.projectId}</span>
            </div>
            {a.roleDesc && (
              <div className="text-[11px] text-gray-400 line-clamp-2">{a.roleDesc}</div>
            )}
            <div className="flex items-center gap-2 text-[11px] pt-2 border-t border-gray-700">
              <LastMsgBadge
                direction={a.lastMessageDirection}
                type={a.lastMessageType}
                status={a.lastMessageStatus}
              />
              <span className="ml-auto text-gray-500" title={a.lastMessageAt ? `last message: ${fmtDateTime(a.lastMessageAt)}` : 'no messages'}>
                {a.lastMessageAt ? fmtDateTime(a.lastMessageAt) : '—'}
              </span>
            </div>
            <div className="text-[10px] text-gray-500">
              <span
                className={online ? 'text-green-400' : 'text-gray-500'}
                title={online ? L.onlineTitle : L.offlineTitle}
              >
                {a.status ?? '—'}
              </span>
            </div>
            {a.laptop && (
              <div className="text-[10px] text-gray-600">laptop: {a.laptop}</div>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface BadgeProps {
  direction: 'in' | 'out' | null;
  type: string | null;
  status: string | null;
}

const TYPE_DESC: Record<string, string> = liveTable((d) => d.explorer.agents.typeDesc);

function LastMsgBadge({ direction, type, status }: BadgeProps) {
  const L = t().explorer.agents;
  if (!direction) {
    return (
      <span className="text-[10px] text-gray-600 italic" title={L.noMessagesTitle}>
        no messages
      </span>
    );
  }

  const isOut = direction === 'out';
  const arrow = isOut ? '↗' : '↙';
  const dirLabel = isOut ? 'sent' : 'recv';
  const dirCls = isOut
    ? 'bg-blue-900/40 text-blue-300 border border-blue-800/60'
    : 'bg-emerald-900/40 text-emerald-300 border border-emerald-800/60';

  // Color by message type
  const typeCls = type === 'question'
    ? 'bg-amber-900/40 text-amber-300 border border-amber-800/60'
    : type === 'answer'
    ? 'bg-purple-900/40 text-purple-300 border border-purple-800/60'
    : type === 'context'
    ? 'bg-slate-800 text-slate-300 border border-slate-700'
    : 'bg-gray-800 text-gray-300 border border-gray-700'; // notify (default)

  // Status only meaningful for outgoing
  const statusCls = status === 'pending'
    ? 'bg-red-900/40 text-red-300 border border-red-800/60'
    : status === 'replied'
    ? 'bg-green-900/40 text-green-300 border border-green-800/60'
    : status === 'read'
    ? 'bg-blue-900/40 text-blue-300 border border-blue-800/60'
    : '';

  return (
    <div className="flex items-center gap-1 flex-wrap">
      <span
        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${dirCls}`}
        title={isOut ? L.sentTitle : L.recvTitle}
      >
        {arrow} {dirLabel}
      </span>
      {type && (
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${typeCls}`}
          title={L.typeTitle(TYPE_DESC[type] ?? type)}
        >
          {type}
        </span>
      )}
      {isOut && status && (
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${statusCls}`}
          title={
            status === 'pending' ? L.pendingTitle
            : status === 'read' ? L.readTitle
            : status === 'replied' ? L.repliedTitle
            : L.statusTitle(status)
          }
        >
          {status}
        </span>
      )}
    </div>
  );
}
