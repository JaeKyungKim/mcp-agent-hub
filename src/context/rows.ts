// The context list without the values — MCP list_context and REST GET /context read the same rows (audit #3780 C1-8: the REST route
// loaded every value, up to 1,000,000 characters each, only to report its length).
import { sqlite } from '../db';

/** BMP 밖 글자가 하나라도 있으면 맞는 GLOB(SQLite GLOB 의 [a-b] 는 코드포인트로 견준다) — 소스에 그 글자를 직접 쓰지 않는다 */
const ASTRAL_GLOB = `*[${String.fromCodePoint(0x10000)}-${String.fromCodePoint(0x10ffff)}]*`;

export interface CtxRow {
  rid: number;
  key: string;
  summary: string | null;
  summaryUpdatedAt: string | null;
  ownerId: string | null;
  updatedAt: string | null;
  /** 값 길이(JS) — -1 = BMP 밖 글자가 있어 따로 잰다 */
  size: number;
}

/** 그 워크스페이스의 행(값 없이) — **key 순**(after_key 뒤만) · rid = rowid(예전 순서로 되돌릴 때) */
export function contextRows(workspace: string, prefix?: string, afterKey?: string): CtxRow[] {
  const where = ['workspace_id = ?'];
  const args: unknown[] = [ASTRAL_GLOB, workspace];
  if (prefix !== undefined) {
    where.push('substr(key, 1, length(?)) = ?');
    args.push(prefix, prefix);
  }
  if (afterKey !== undefined) {
    where.push('key > ?');
    args.push(afterKey);
  }
  const rows = sqlite
    .prepare(
      `SELECT rowid AS rid, key, summary, summary_updated_at AS summaryUpdatedAt, owner_id AS ownerId, updated_at AS updatedAt,
              CASE WHEN value IS NULL THEN 0 WHEN value GLOB ? THEN -1 ELSE length(value) END AS size
         FROM shared_context WHERE ${where.join(' AND ')} ORDER BY key`,
    )
    .all(...args) as CtxRow[];
  const one = sqlite.prepare('SELECT value FROM shared_context WHERE workspace_id = ? AND key = ?');
  for (const r of rows) {
    if (r.size >= 0) continue;
    const v = (one.get(workspace, r.key) as { value: string | null } | undefined)?.value;
    r.size = v?.length ?? 0;
  }
  return rows;
}
