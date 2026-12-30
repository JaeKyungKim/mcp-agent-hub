// Test DB bootstrap — MUST be imported before any module that pulls in `../src/db`.
//
// src/db/index.ts creates a better-sqlite3 singleton from process.env.DB_PATH at
// import time. This side-effect module sets DB_PATH to a throwaway file and applies
// the drizzle migrations BEFORE that singleton is constructed, so the real tool
// handlers run against a fresh, isolated schema (never the production hub.db).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { beforeCleanup, tempDir } from './temp-dir';

const tmpDir = tempDir('mcphub-test-');
const dbPath = join(tmpDir, 'test.db');
process.env.DB_PATH = dbPath;

// Applied in order. `--> statement-breakpoint` lines are SQL comments (`--`),
// so exec() ignores them and runs the `;`-separated statements.
export const MIGRATIONS = [
  '0000_loud_echo',
  '0001_mixed_puck',
  '0002_message_targets_index',
  '0003_messages_is_direct',
  '0004_entries',
  '0005_hub_projects',
  '0006_reports',
  '0007_report_images',
  '0008_feature_guides',
  '0009_feature_guides_nodes',
  '0010_feature_guide_repos',
  '0011_perf_indexes',
  '0012_tech_registry',
  '0013_feature_guide_repos_project',
  '0014_feature_guide_repos_branch',
  '0015_tech_related',
  '0016_feature_guide_verification',
  '0017_tech_categories',
  '0018_report_favorites',
  '0019_report_closed',
  '0020_context_snapshots',
  '0021_search_index',
  '0022_report_update',
  '0023_reports_append_only',
  '0024_context_summary_updated_at',
  '0025_write_gen',
  '0026_hub_files',
  '0027_entries_guard',
  '0028_machines',
  '0029_machine_lock_stage2',
  '0030_report_status',
  '0032_hub_state',
  '0034_messages_workspace_index',
  '0035_write_gen_dashboard_lists',
  '0036_drop_rea_checks',
  '0037_reports_ws_name_id_created',
  '0038_auth_stage1',
  '0039_auth_2a1',
  '0040_auth_2a2',
  '0041_main_page',
  '0042_auth_f2_idle',
  '0043_message_targets_machine_indexes',
  '0044_drop_dead_columns',
  '0045_read_auth_daily',
  '0046_agent_reads',
  '0047_admin_stats',
  '0048_file_tags',
  '0049_report_categories',
  '0050_kanban',
  '0051_kanban_boards',
  '0052_kanban_drop_proposals',
  '0053_kanban_card_images',
  '0054_kanban_card_transfers',
  '0055_scenarios',
];

const mig = new Database(dbPath);
for (const name of MIGRATIONS) {
  mig.exec(readFileSync(join(process.cwd(), 'drizzle', `${name}.sql`), 'utf8'));
}
mig.close();

// The folder goes when the test's process ends (./temp-dir.ts). Until then src/db keeps the database open, unless the test closed it —
// src/db is not imported here, because it opens DB_PATH when it is loaded.
beforeCleanup(() => {
  const db = require.cache[require.resolve('../src/db')] as { exports: { sqlite?: Database.Database } } | undefined;
  db?.exports.sqlite?.close();
});

export const TEST_TMP_DIR = tmpDir;
/** 두 번째 연결로 락 경합을 재현하는 테스트가 쓴다(test/*-write-busy.test.ts). */
export const TEST_DB_PATH = dbPath;
