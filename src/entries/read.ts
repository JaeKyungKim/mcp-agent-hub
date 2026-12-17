// 엔트리 한 건 읽기 — MCP `get_entry` 와 REST `GET /entries/:id` 가 같이 쓴다(같은 조회 · 같은 격리 판정 · 로직 복제 금지).
// 다른 워크스페이스의 엔트리는 entry_workspace_mismatch — 번호만으로 남의 인계를 열 수 없다.
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import { db } from '../db';
import { entries } from '../db/schema';
import { tr } from '../i18n';
import type { ItemEntry, ItemStore } from './items';

export type EntryLookup =
  | { ok: true; row: typeof entries.$inferSelect }
  | { ok: false; code: 'entry_not_found' | 'entry_workspace_mismatch'; message: string };

export function readEntry(id: number, workspace: string): EntryLookup {
  const row = db.select().from(entries).where(eq(entries.id, id)).get();
  if (!row) return { ok: false, code: 'entry_not_found', message: tr`entry ${id}가 존재하지 않습니다.` };
  if (row.workspaceId !== workspace) {
    return {
      ok: false,
      code: 'entry_workspace_mismatch',
      // Does not name the owner workspace — a mistaken number must not hand over the value that opens it (audit #3780 C1-6)
      message: tr`entry ${id}는 워크스페이스 ${workspace} 의 것이 아닙니다(다른 워크스페이스의 엔트리는 열 수 없습니다).`,
    };
  }
  return { ok: true, row };
}

const ITEM_COLS = {
  id: entries.id,
  workspaceId: entries.workspaceId,
  kind: entries.kind,
  toRole: entries.toRole,
  decided: entries.decided,
  pending: entries.pending,
  nextActions: entries.nextActions,
};
const NEWER_PAGE = 50;
/** How far back the newest state of an item is looked for — beyond it the state at its number is used */
const NEWER_MAX = 1_000;

/** Entries as src/entries/items.ts reads them. One per call: what it loads it keeps (entry bodies never change). */
export function itemStore(): ItemStore {
  const seen = new Map<number, ItemEntry | undefined>();
  return {
    load(id) {
      if (!seen.has(id)) seen.set(id, db.select(ITEM_COLS).from(entries).where(eq(entries.id, id)).get());
      return seen.get(id);
    },
    previousOf(e) {
      return db
        .select(ITEM_COLS)
        .from(entries)
        .where(and(eq(entries.workspaceId, e.workspaceId), eq(entries.kind, e.kind), eq(entries.toRole, e.toRole), lt(entries.id, e.id)))
        .orderBy(desc(entries.id))
        .limit(1)
        .get();
    },
    *newerThan(workspace, afterId) {
      let before = Number.MAX_SAFE_INTEGER;
      for (let n = 0; n < NEWER_MAX; n += NEWER_PAGE) {
        const page = db
          .select(ITEM_COLS)
          .from(entries)
          .where(and(eq(entries.workspaceId, workspace), gt(entries.id, afterId), lt(entries.id, before)))
          .orderBy(desc(entries.id))
          .limit(NEWER_PAGE)
          .all();
        yield* page;
        if (page.length < NEWER_PAGE) return;
        before = page[page.length - 1].id;
      }
    },
  };
}
