// 검색 색인 되채우기(서비스 · 멱등) — scripts/backfill-search-index.ts 가 부른다(시험은 이 함수를 직접).
//
// 색인은 파생 데이터라 언제든 원본에서 다시 만들 수 있다는 것이 이 기능의 안전판이다(기획서 #317 §06).
// ⭐ 모든 단계를 **짧은 immediate 트랜잭션 여러 개**로 한다(A3 · 10-19) — 옛 기본 모드는 컨텍스트 · 리포트를 한 트랜잭션에서
//    지우고 다시 넣은 뒤 FTS 전체 rebuild 까지 해서, 메시지 색인(④)이 들어간 뒤엔 한 트랜잭션이 12.9초(사본)였다 —
//    라이브 쓰기의 busy_timeout(5초)을 넘긴다. 이제는:
//   · 문서마다 교체(replaceChunks — 같은 ref 의 옛 청크를 지우고 다시) · BATCH 개씩 한 트랜잭션
//   · "전부 지우고 다시"의 효과 = **고아 청크 지우기**(원본에 없는 ref · 리포트는 name 별 최신본이 아닌 판을 가리키는 것)
//   · FTS 전체 rebuild 는 rebuildFts 일 때만(관리용 · 긴 락 — 평소엔 트리거가 FTS 를 맞춘다)
import { db, sqlite } from '../db';
import { indexContextKey, indexEntry, indexMessage, indexReport, messageWorkspaces, type SearchKind } from './store';

export const BACKFILL_KINDS = ['context', 'report', 'message', 'entry'] as const;
export interface BackfillOpts {
  kinds: ReadonlySet<SearchKind>;
  /** 한 트랜잭션에 넣을 문서 수(기본 100 · 리포트는 1/10) — 10-19 사본: 500 이면 메시지 · 엔트리 한 트랜잭션 1.8~1.9초, 100 이면 가장 긴 것 0.7초(전체 시간은 같음) */
  batch?: number;
  rebuildFts?: boolean;
}
export interface BackfillReport {
  ms: number;
  /** 종류별 다시 넣은 문서 수 */
  docs: Partial<Record<SearchKind, number>>;
  /** 종류별 지운 고아 ref 수 */
  orphans: Partial<Record<SearchKind, number>>;
  transactions: number;
  /** 가장 길었던 트랜잭션(ms) — 라이브 busy_timeout(5초)보다 한참 작아야 한다 */
  maxTxMs: number;
  /** 단계별 가장 긴 트랜잭션(ms) — 어디가 긴지 */
  maxTxMsBy: Record<string, number>;
  rebuiltFts: boolean;
}

export function backfillSearchIndex(opts: BackfillOpts): BackfillReport {
  const t0 = Date.now();
  const batch = opts.batch ?? 100;
  const rep: BackfillReport = { ms: 0, docs: {}, orphans: {}, transactions: 0, maxTxMs: 0, maxTxMsBy: {}, rebuiltFts: false };
  let stage = '';
  const tx = (fn: () => void) => {
    const s = Date.now();
    db.transaction(fn, { behavior: 'immediate' });
    const ms = Date.now() - s;
    rep.transactions++;
    rep.maxTxMs = Math.max(rep.maxTxMs, ms);
    rep.maxTxMsBy[stage] = Math.max(rep.maxTxMsBy[stage] ?? 0, ms);
  };
  const inBatches = <T>(rows: readonly T[], size: number, each: (r: T) => void) => {
    for (let i = 0; i < rows.length; i += size) tx(() => rows.slice(i, i + size).forEach(each));
  };
  /** 원본에 없는 (workspace, ref) 의 청크를 지운다 — keep = 있어야 할 `${ws}\u0000${ref}` */
  const dropOrphans = (kind: SearchKind, keep: ReadonlySet<string>, stale?: (ws: string, ref: string, doc: string | null) => boolean) => {
    const refs = sqlite.prepare('SELECT DISTINCT workspace_id AS ws, ref, doc_id AS doc FROM search_chunks WHERE kind = ?').all(kind) as Array<{ ws: string; ref: string; doc: string | null }>;
    stage = `${kind}:orphans`;
    const gone = refs.filter((r) => !keep.has(`${r.ws}\u0000${r.ref}`) || stale?.(r.ws, r.ref, r.doc));
    const del = sqlite.prepare('DELETE FROM search_chunks WHERE kind = ? AND workspace_id = ? AND ref = ?');
    inBatches(gone, batch, (r) => del.run(kind, r.ws, r.ref));
    rep.orphans[kind] = new Set(gone.map((r) => `${r.ws}\u0000${r.ref}`)).size;
  };

  if (opts.kinds.has('context')) {
    stage = 'context';
    const ctx = sqlite.prepare('SELECT workspace_id AS ws, key, value FROM shared_context').all() as Array<{ ws: string; key: string; value: string | null }>;
    inBatches(ctx, batch, (c) => indexContextKey(c.ws, c.key, c.value));
    dropOrphans('context', new Set(ctx.map((c) => `${c.ws}\u0000${c.key}`)));
    rep.docs.context = ctx.length;
  }

  if (opts.kinds.has('report')) {
    stage = 'report';
    // 리포트는 **name 별 최신본만**. name 이 없는 리포트는 버전 개념이 없으므로 각자 한 문서다(ref '#<id>').
    const reps = sqlite.prepare('SELECT id, workspace_id AS ws, name, title, data FROM reports ORDER BY id').all() as Array<{ id: number; ws: string; name: string | null; title: string; data: string }>;
    const latest = new Map<string, (typeof reps)[number]>();
    for (const r of reps) latest.set(r.name && r.name.trim() ? `${r.ws}\u0000${r.name}` : `${r.ws}\u0000#${r.id}`, r);
    const targets = [...latest.values()];
    inBatches(targets, Math.max(1, Math.floor(batch / 10)), (r) => indexReport(r.ws, r.name, r.id, r.title ?? '', r.data ?? ''));
    const docOf = new Map([...latest.entries()].map(([k, r]) => [k, String(r.id)]));
    dropOrphans('report', new Set(latest.keys()), (ws, ref, doc) => docOf.get(`${ws}\u0000${ref}`) !== doc);
    rep.docs.report = targets.length;
  }

  if (opts.kinds.has('message')) {
    stage = 'message';
    let after = 0;
    let n = 0;
    const page = sqlite.prepare('SELECT id, workspace_id AS workspaceId, content, is_direct AS isDirect, from_system AS fromSystem FROM messages WHERE id > ? ORDER BY id LIMIT ?');
    for (;;) {
      const rows = page.all(after, batch) as Array<{ id: number; workspaceId: string | null; content: string; isDirect: number | null; fromSystem: string | null }>;
      if (!rows.length) break;
      tx(() => rows.forEach((m) => indexMessage(m, m.fromSystem ? [] : messageWorkspaces(m))));
      n += rows.length;
      after = rows[rows.length - 1].id;
    }
    rep.docs.message = n; // 메시지는 지워지지 않는다(지우는 길이 없다) — 고아 정리 없음
  }

  if (opts.kinds.has('entry')) {
    stage = 'entry';
    const rows = sqlite.prepare('SELECT id, workspace_id AS workspace, summary, decided, pending, next_actions, pointers FROM entries ORDER BY id').all() as Array<{ id: number; workspace: string; summary: string | null; decided: string | null; pending: string | null; next_actions: string | null; pointers: string | null }>;
    inBatches(rows, batch, (e) => indexEntry(e));
    rep.docs.entry = rows.length; // 엔트리도 지우는 길이 없다(DB 트리거)
  }

  if (opts.rebuildFts) {
    stage = 'rebuild';
    // 트리거가 FTS 를 맞춰 두지만, 갈라짐이 의심될 때 원본에서 통째로 다시 세운다 — 한 트랜잭션이라 길다(관리용).
    tx(() => sqlite.prepare("INSERT INTO search_fts(search_fts) VALUES('rebuild')").run());
    rep.rebuiltFts = true;
  }
  rep.ms = Date.now() - t0;
  return rep;
}
