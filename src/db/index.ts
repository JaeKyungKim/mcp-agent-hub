import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { hubDbPath } from '../util/data-dir';
import { openSqlite } from './sqlite-open';

const DB_PATH = hubDbPath(); // DB_PATH › HUB_DATA_DIR/hub.db › cwd/hub.db (src/util/data-dir.ts)

const sqlite: Database.Database = openSqlite(DB_PATH); // 꾸러미면 nativeBinding(src/db/sqlite-open.ts)

// SQLite 필수 PRAGMA 설정
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });
export { sqlite };
