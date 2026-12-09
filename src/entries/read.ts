// 엔트리 한 건 읽기 — MCP `get_entry` 와 REST `GET /entries/:id` 가 같이 쓴다(같은 조회 · 같은 격리 판정 · 로직 복제 금지).
// 다른 워크스페이스의 엔트리는 entry_workspace_mismatch — 번호만으로 남의 인계를 열 수 없다.
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { entries } from '../db/schema';
import { tr } from '../i18n';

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
      message: tr`entry ${id}는 워크스페이스 ${row.workspaceId}에 속합니다 (요청: ${workspace}).`,
    };
  }
  return { ok: true, row };
}
