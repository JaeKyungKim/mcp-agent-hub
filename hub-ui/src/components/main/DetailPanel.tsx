import { useEffect, useState } from 'react';
import axios from 'axios';
import MessageContent from '../explorer/MessageContent';
import { EntryChanges, EntryItemList, type EntryItemView, type EntryNumbered } from '../entries/EntryItems';
import { clock, detailUrl, rescope, shortAgent, TYPE_LABEL, type MessageFull, type Scoped, type Target, type ThreadFull } from './mainView';
import { fmtDateTime } from '../../i18n/format';
import { t } from '../../i18n';

/** 이 파일의 글 — 지금 언어의 사전(i18n/ko/main.ts detail · 부를 때마다 · 인자 이름 t 와 겹치는 곳에서도 쓴다) */
const D = () => t().main.detail;

// 누른 항목 — 그 한 건의 **본문**(11-07 · 기획 #2196 §03). 목록(기다림 · 줄기 · 히스토리)엔 본문이 없고, 여기서만 그 한 건을 받는다:
// 메시지 = GET /messages/:id · 줄기 = GET /threads/:id(새 · MCP get_message 와 같은 조회 · 읽음 처리 없음) · 인계 = GET /entries/:id ·
// 컨텍스트 = GET /context/:key(지금 값). 모두 대시보드 로그인(세션)으로만 열리고 열람 기록이 남는다(src/auth/access.ts read).
// 항목마다 새로 뜬다(부르는 쪽 key) · 받은 것은 그 주소에 묶는다 — 워크스페이스나 항목이 바뀌어 같은 칸이 남아도 옛 본문 · 오류를
// 그리지 않는다(11-14 #2211 대시보드-2 · ReportView 의 loaded.id 와 같은 꼴 · effect 안 동기 setState 없음).
interface Props {
  workspace: string;
  target: Exclude<Target, null | { kind: 'tab' }>;
  onOpen: (t: Target) => void;
  onClose: () => void;
  className?: string;
  /** 시험용 — 주면 받은 것(본문 · 오류)으로 그린다(SSR 은 effect 를 안 돌린다) */
  initial?: Got;
}

interface EntryFull extends EntryNumbered {
  id: number;
  kind: string;
  fromAgentId: string | null;
  toRole: string;
  summary: string | null;
  decided: string | null;
  pending: string | null;
  nextActions: string | null;
  status: string;
  createdAt: string | null;
  ackedAt: string | null;
  ackedBy: string | null;
}
interface ContextRow {
  key: string;
  value: string | null;
  updatedAt: string | null;
  summary: string | null;
}

export type Loaded = { kind: 'message'; m: MessageFull } | { kind: 'thread'; t: ThreadFull } | { kind: 'entry'; e: EntryFull } | { kind: 'context'; c: ContextRow };
/** 한 주소에서 받은 것 — 본문이나 오류 글(둘 다 null = 받는 중) */
export interface Got {
  loaded: Loaded | null;
  failed: string | null;
}
const NOTHING: Got = { loaded: null, failed: null };

function titleOf(t: Props['target']): string {
  const L = D();
  switch (t.kind) {
    case 'message':
      return L.titleMessage(t.id);
    case 'thread':
      return L.titleThread(t.id);
    case 'entry':
      return L.titleEntry(t.id);
    case 'context':
      return L.titleContext(t.key);
  }
}

export default function DetailPanel({ workspace, target, onOpen, onClose, className = '', initial }: Props) {
  const url = detailUrl(workspace, target);
  const [got, setGot] = useState<Scoped<Got>>(() => ({ scope: initial ? url : '', value: initial ?? NOTHING }));
  useEffect(() => {
    let alive = true;
    const at = detailUrl(workspace, target);
    axios
      .get(at)
      .then((r) => {
        if (!alive) return;
        const d = r.data;
        const loaded: Loaded =
          target.kind === 'message'
            ? { kind: 'message', m: d as MessageFull }
            : target.kind === 'thread'
              ? { kind: 'thread', t: d as ThreadFull }
              : target.kind === 'entry'
                ? { kind: 'entry', e: d as EntryFull }
                : { kind: 'context', c: d as ContextRow };
        setGot({ scope: at, value: { loaded, failed: null } });
      })
      .catch((e: unknown) => {
        if (!alive) return;
        const status = (e as { response?: { status?: number } })?.response?.status;
        const L = D();
        setGot({ scope: at, value: { loaded: null, failed: status === 403 ? L.forbidden : status === 404 ? L.notFound : L.loadFailed } });
      });
    return () => {
      alive = false;
    };
  }, [workspace, target]);
  // 지금 주소에서 받은 것만 — 다른 주소(옛 워크스페이스 · 옛 항목)의 본문 · 오류는 "받는 중"으로 본다
  const { loaded, failed } = rescope(got, url, NOTHING).value;

  const L = D();
  return (
    <section className={`flex flex-col min-h-0 bg-gray-950 border-gray-700 ${className}`} aria-label={L.panel}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700 flex-shrink-0">
        <span className="text-xs font-semibold text-gray-200">{titleOf(target)}</span>
        <span className="text-[10px] text-gray-500">{L.bodyNote}</span>
        <button type="button" onClick={onClose} className="ml-auto text-gray-400 hover:text-white text-lg leading-none px-2" aria-label={L.close}>
          ×
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-3 space-y-3 text-xs text-gray-200">
        {!loaded && !failed && <div className="text-gray-500">{L.loading}</div>}
        {failed && <div className="text-red-400">{failed}</div>}
        {loaded?.kind === 'message' && <MessageBlock m={loaded.m} ws={workspace} onOpen={onOpen} showThread />}
        {loaded?.kind === 'thread' && (
          <>
            <div className="text-[11px] text-gray-500">
              {L.threadMeta(loaded.t.date, loaded.t.thread.count)}{loaded.t.thread.open ? L.openQuestion : ''}
              {loaded.t.truncated ? L.trimmed : ''}
            </div>
            {loaded.t.before.length > 0 && (
              <div className="space-y-2 opacity-70">
                <div className="text-[10px] uppercase tracking-wide text-gray-500">{L.fromPrevDay}</div>
                {loaded.t.before.map((m) => (
                  <MessageBlock key={m.id} m={m} ws={workspace} onOpen={onOpen} />
                ))}
              </div>
            )}
            {loaded.t.messages.map((m) => (
              <MessageBlock key={m.id} m={m} ws={workspace} onOpen={onOpen} />
            ))}
          </>
        )}
        {loaded?.kind === 'entry' && <EntryBlock e={loaded.e} ws={workspace} />}
        {loaded?.kind === 'context' && (
          <div className="space-y-2">
            <div className="text-[11px] text-gray-500">{L.contextNow(loaded.c.updatedAt ? fmtDateTime(loaded.c.updatedAt) : '—')}</div>
            {loaded.c.summary && <div className="whitespace-pre-wrap text-gray-300">{loaded.c.summary}</div>}
            <pre className="text-[11px] font-mono whitespace-pre-wrap break-words bg-black/40 rounded p-2">{loaded.c.value ?? L.noValue}</pre>
          </div>
        )}
      </div>
    </section>
  );
}

export function MessageBlock({ m, ws, onOpen, showThread = false }: { m: MessageFull; ws: string; onOpen: (t: Target) => void; showThread?: boolean }) {
  const to = m.targets.map((t) => shortAgent(t.agentId, ws)).join(', ');
  const L = D();
  return (
    <article className="rounded border border-gray-800 bg-gray-900 p-2 space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
        <span className="font-mono text-gray-500">#{m.id}</span>
        <span className="text-gray-200">{shortAgent(m.from, ws)}</span>
        <span>→ {to || '—'}</span>
        <span className="px-1 rounded bg-gray-800 text-gray-300">{TYPE_LABEL[m.type] ?? m.type}</span>
        {m.isDirect && !m.system && <span className="px-1 rounded bg-indigo-900/60 text-indigo-200">DM{m.fromWorkspace && m.fromWorkspace !== ws ? ` · ${m.fromWorkspace}` : ''}</span>}
        <span className="ml-auto">{clock(m.createdAt)}</span>
      </div>
      {m.refMsgId !== null && (
        <button type="button" className="text-[10px] text-blue-300 hover:text-blue-200" onClick={() => onOpen({ kind: 'message', id: m.refMsgId! })}>
          {L.replyTo(m.refMsgId)}
        </button>
      )}
      <MessageContent content={m.content} collapsible={false} />
      {showThread && m.threadId != null && (
        <button type="button" className="text-[10px] text-blue-300 hover:text-blue-200" onClick={() => onOpen({ kind: 'thread', id: m.threadId! })}>
          {L.openThread}
        </button>
      )}
    </article>
  );
}

function list(v: string | null): string[] {
  if (!v) return [];
  try {
    const p = JSON.parse(v);
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

function EntryBlock({ e, ws }: { e: EntryFull; ws: string }) {
  const sec = (title: string, items: string[], numbered?: EntryItemView[] | null) =>
    items.length > 0 && (
      <div>
        <div className="text-[10px] uppercase tracking-wide text-gray-500 font-semibold mb-1">{title}</div>
        {numbered ? (
          <EntryItemList items={numbered} />
        ) : (
          <ul className="list-disc list-outside pl-5 space-y-0.5">
            {items.map((it, i) => (
              <li key={i}>{it}</li>
            ))}
          </ul>
        )}
      </div>
    );
  const L = D();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-3 text-[11px] text-gray-500">
        <span>{e.kind === 'handoff' ? L.handoff : L.report}</span>
        <span>{shortAgent(e.fromAgentId, ws)} → {e.toRole}</span>
        <span>{e.status}</span>
        {e.createdAt && <span>{fmtDateTime(e.createdAt)}</span>}
        {e.ackedBy && <span>{L.ackedBy(shortAgent(e.ackedBy, ws))}</span>}
      </div>
      {e.summary && <div className="whitespace-pre-wrap">{e.summary}</div>}
      {e.changes && <EntryChanges changes={e.changes} />}
      {sec(L.decided, list(e.decided), e.items?.decided)}
      {sec(L.pending, list(e.pending), e.items?.pending)}
      {sec(L.next, list(e.nextActions), e.items?.nextActions)}
    </div>
  );
}
