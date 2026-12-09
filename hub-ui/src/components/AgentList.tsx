import { useMemo } from 'react';
import type { LiveStatus } from '../live/changes';
import { shortAgent, sortAgents, type AgentMarks, type AgentRow } from './main/mainView';
import { fmtTime } from '../i18n/format';
import { t } from '../i18n';

// 왼쪽 에이전트 목록 — 그대로 두고 작은 표시 셋만 더했다(11-07 · 기획 #2196 §02): 질문 대기(그 에이전트가 답할 질문 · 30분 뒤부터 —
// 가운데 "지금 기다리는 것"과 같은 판정) · 잠금(머신을 쥐고 있다) · 안 읽음 n(GET /agents 의 unreadCount).
// 꺼진 줄의 색 = index.css 토큰(11-14 결정 ② — 원본은 줄 전체 60% 흐림 · 제안은 흐리지 않고 이름 · 역할 · 안 읽음 칩의 색으로 · 구조는 그대로).
interface Props {
  agents: readonly AgentRow[];
  sseStatus: LiveStatus;
  marks: ReadonlyMap<string, AgentMarks>;
  workspace: string | null;
}

export default function AgentList({ agents, sseStatus, marks, workspace }: Props) {
  // 순서 = online 먼저 · 그 안에서 마지막 활동이 최근인 것부터(11-07 소유자 · mainView.ts sortAgents)
  const ordered = useMemo(() => sortAgents(agents), [agents]);
  const statusColor = {
    connected: 'bg-green-500',
    connecting: 'bg-yellow-400',
    disconnected: 'bg-gray-400',
  }[sseStatus];
  const L = t().main.agents;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700">
        <span className="text-xs font-semibold text-gray-300 uppercase tracking-wide">Agents</span>
        <span className={`ml-auto w-2 h-2 rounded-full ${statusColor}`} title={`SSE: ${sseStatus}`} />
      </div>
      <div className="flex-1 overflow-y-auto">
        {ordered.length === 0 ? (
          <div className="text-xs text-gray-500 p-3">{L.none}</div>
        ) : (
          ordered.map((agent) => {
            const isOnline = agent.status === 'online';
            const m = marks.get(agent.id);
            return (
              <div
                key={agent.id}
                className={`px-3 py-2 border-b border-gray-800 hover:bg-gray-800 ${isOnline ? '' : 'opacity-(--agent-dim-opacity)'}`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      isOnline
                        ? 'bg-green-400 shadow-[0_0_6px_rgba(74,222,128,0.8)] animate-pulse'
                        : 'bg-gray-600'
                    }`}
                    title={isOnline ? 'online (recent activity)' : 'offline (idle > 1h)'}
                  />
                  <span className={`text-xs font-medium truncate ${isOnline ? 'text-gray-200' : 'text-agent-dim'}`} title={agent.id}>{shortAgent(agent.id, workspace)}</span>
                </div>
                {agent.role && agent.role !== 'default' && (
                  <div className={`text-[10px] ml-3.5 mt-0.5 ${isOnline ? 'text-purple-400' : 'text-agent-role-dim'}`}>{agent.role}</div>
                )}
                <div className="text-[10px] ml-3.5">
                  <span className={isOnline ? 'text-green-400' : 'text-gray-500'}>{agent.status}</span>
                  <span className="text-gray-500"> · {agent.lastSeen ? fmtTime(agent.lastSeen) : '—'}</span>
                </div>
                {m && (m.question > 0 || m.lock || m.unread > 0) && (
                  <div className="flex flex-wrap gap-1 ml-3.5 mt-1" data-marks={agent.id}>
                    {m.question > 0 && (
                      <span className="text-[9px] px-1 rounded bg-amber-900/60 text-amber-200" title={L.questionTitle}>
                        {m.question > 1 ? L.questionN(m.question) : L.question}
                      </span>
                    )}
                    {m.lock && (
                      <span className="text-[9px] px-1 rounded bg-sky-900/60 text-sky-200" title={L.lockTitle}>
                        {L.lock}
                      </span>
                    )}
                    {m.unread > 0 && (
                      <span className={`text-[9px] px-1 rounded ${isOnline ? 'bg-gray-700 text-gray-200' : 'bg-chip-dim text-chip-dim-text'}`} title={L.unreadTitle}>
                        {L.unread(m.unread)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
