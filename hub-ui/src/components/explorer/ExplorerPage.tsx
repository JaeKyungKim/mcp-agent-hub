import { useState } from 'react';
import WorkspaceCardList from './WorkspaceCardList';
import AgentCardList from './AgentCardList';
import AgentDetail from './AgentDetail';

type View =
  | { kind: 'workspaces' }
  | { kind: 'agents'; workspaceId: string }
  | { kind: 'agent'; workspaceId: string; agentId: string };

export default function ExplorerPage() {
  const [view, setView] = useState<View>({ kind: 'workspaces' });

  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-700 text-xs flex-shrink-0">
        <button
          className="text-gray-400 hover:text-white"
          onClick={() => setView({ kind: 'workspaces' })}
        >
          Workspaces
        </button>
        {view.kind !== 'workspaces' && (
          <>
            <span className="text-gray-600">/</span>
            <button
              className="text-gray-400 hover:text-white"
              onClick={() => setView({ kind: 'agents', workspaceId: view.workspaceId })}
            >
              {view.workspaceId}
            </button>
          </>
        )}
        {view.kind === 'agent' && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium">{view.agentId}</span>
          </>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {view.kind === 'workspaces' && (
          <WorkspaceCardList
            onSelect={(workspaceId) => setView({ kind: 'agents', workspaceId })}
          />
        )}
        {view.kind === 'agents' && (
          <AgentCardList
            workspaceId={view.workspaceId}
            onSelect={(agentId) => setView({ kind: 'agent', workspaceId: view.workspaceId, agentId })}
          />
        )}
        {view.kind === 'agent' && (
          <AgentDetail workspaceId={view.workspaceId} agentId={view.agentId} />
        )}
      </div>
    </div>
  );
}
