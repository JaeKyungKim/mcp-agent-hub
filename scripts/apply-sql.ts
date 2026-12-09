// Manual migration applier. The hub applies hand-written drizzle/*.sql out-of-band via
// better-sqlite3 exec (the drizzle journal only tracks 0000–0001; 0002+ are applied this
// way, same as test/setup-testdb.ts). This wraps the whole file in ONE transaction so a
// mid-file failure rolls back cleanly (SQLite has transactional DDL). foreign_keys is set
// OFF during apply (matches setup-testdb) so RENAME/CREATE/INSERT ordering is unconstrained;
// the runtime reopens the DB with FK ON. '--> statement-breakpoint' lines are SQL comments,
// so exec() ignores them and runs the ';'-separated statements.
//
// A `_migrations` ledger (name, applied_at) records what has been applied and makes
// re-running idempotent: an already-recorded migration is SKIPPED. The ledger row is
// inserted in the SAME transaction as the migration, so a failed apply records nothing.
// Historical migrations predate the ledger — their first run under this script relies on
// the `CREATE ... IF NOT EXISTS` convention every migration follows, then gets recorded.
//
// Several files in one call (init.sh — a fresh DB gets every drizzle/*.sql in order, one tsx start): each file is
// its own transaction + ledger row, in the order given; the first failure rolls that file back and stops (later
// files are not tried — they may depend on it). One file behaves exactly as before.
//
// ⛔ The DB file must already exist (2026-11-12 · 리포트 #2211 03 절) — `--create` is the only way to make a new one (init.sh ③
// passes it). Before, a missing/mistyped DB_PATH (or a run from a worktree without DB_PATH: cwd/hub.db) silently created an
// empty DB, "applied" every file there and reported success — then `deploy-live.sh --migrated` went ahead while the live DB
// had no new tables. deploy-live.sh --migrated now also checks the live DB's ledger (read-only).
//
// Usage:  DB_PATH=./hub.db  npx tsx scripts/apply-sql.ts drizzle/0011_perf_indexes.sql [more.sql …]
//         DB_PATH=./new.db  npx tsx scripts/apply-sql.ts --create drizzle/0*.sql      (new DB — init.sh)
import { openSqlite } from '../src/db/sqlite-open';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hubDbPath } from '../src/util/data-dir';

const args = process.argv.slice(2);
const create = args.includes('--create');
const sqlPaths = args.filter((a) => a !== '--create');
if (sqlPaths.length === 0 || sqlPaths.some((a) => a.startsWith('--'))) {
  console.error('usage: tsx scripts/apply-sql.ts [--create] <path-to.sql> [more.sql …]');
  process.exit(1);
}
const dbPath = hubDbPath(); // DB_PATH › HUB_DATA_DIR/hub.db › cwd/hub.db — 허브와 같은 규칙(src/util/data-dir.ts)
if (!create && !existsSync(dbPath)) {
  console.error(
    `[apply-sql] FAILED: DB file ${dbPath} does not exist — check DB_PATH / HUB_DATA_DIR (a new DB needs --create; nothing was created)`,
  );
  process.exit(1);
}

let failed = false;
const db = openSqlite(dbPath, { fileMustExist: !create }); // 꾸러미(tools/apply-sql.cjs)면 nativeBinding — src/db/sqlite-open.ts
try {
  db.exec('CREATE TABLE IF NOT EXISTS `_migrations` (`name` TEXT PRIMARY KEY, `applied_at` TEXT NOT NULL)');
  for (const sqlPath of sqlPaths) {
    const name = path.basename(sqlPath).replace(/\.sql$/i, ''); // ledger key, e.g. "0011_perf_indexes"
    const already = db.prepare('SELECT applied_at FROM `_migrations` WHERE name = ?').get(name) as
      | { applied_at: string }
      | undefined;

    if (already) {
      console.log(`[apply-sql] ${name} already applied at ${already.applied_at} → skipping (idempotent)`);
      continue;
    }
    const sql = readFileSync(sqlPath, 'utf8');
    try {
      db.pragma('foreign_keys = OFF'); // pragma must be outside a transaction
      db.exec('BEGIN');
      db.exec(sql);
      db.prepare('INSERT INTO `_migrations` (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
      db.exec('COMMIT');
      console.log(`[apply-sql] applied ${sqlPath} → ${dbPath} (recorded as ${name})`);
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore — nothing to roll back
      }
      console.error(`[apply-sql] FAILED (rolled back): ${sqlPath}: ${(e as Error).message}`);
      failed = true;
      break;
    }
  }
} catch (e) {
  console.error(`[apply-sql] FAILED: ${(e as Error).message}`);
  failed = true;
} finally {
  db.close();
}
if (failed) process.exit(1);
