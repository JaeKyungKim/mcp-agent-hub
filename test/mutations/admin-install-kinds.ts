// Admin tab for public installs (audit #3780): ops card rules per install kind (M5) · package backups/ subfolder shown and pruned (M6).
// Run: npm run mutate -- admin-install-kinds
import type { MutationBundle } from './types';

const OPS = 'src/admin/ops.ts';
const BAK = 'src/admin/backups.ts';

export default {
  about: 'Ops card: run / source / package rules · backups: the install package subfolder is read, pruned and counted',
  tests: ['test/admin-page.test.ts', 'test/admin-backups.test.ts'],
  mutations: [
    {
      id: 'AK1',
      name: 'a checked-out tag counts as a run folder (bundle folder ignored)',
      edits: [{ file: OPS, from: "  return kit.detachedHead(root) !== null && existsSync(kit.bundlePaths(root).dir) ? 'run' : 'source';", to: "  return kit.detachedHead(root) !== null ? 'run' : 'source';" }],
      tests: ['test/admin-page.test.ts'],
      expect: [/^⭐ which rules/],
    },
    {
      id: 'AK2',
      name: 'every non-package install gets the run-folder rules again (the old red card)',
      edits: [{ file: OPS, from: '  const mode = o.mode ?? opsModeOf(runDir);', to: "  const mode = o.mode ?? (opsModeOf(runDir) === 'package' ? 'package' : 'run');" }],
      tests: ['test/admin-page.test.ts'],
      expect: [/^⭐ source — no \.env is fine/, /^실행 폴더 갈래는 그대로/],
    },
    {
      id: 'AK3',
      name: 'a source install without .env is red',
      edits: [{ file: OPS, from: "source ? envView(envKeysOf(path.join(runDir, '.env')), [], null, false)", to: "source ? envView(envKeysOf(path.join(runDir, '.env')), [], null, true)" }],
      tests: ['test/admin-page.test.ts'],
      expect: [/^⭐ source — no \.env is fine/],
    },
    {
      id: 'AK4',
      name: 'a dirty or tsx source checkout is red',
      edits: [{ file: OPS, from: "source ? (h.commit === null ? 'unknown' : 'ok') : buildTone(h.commit, h.dirty, h.boot)", to: 'buildTone(h.commit, h.dirty, h.boot)' }],
      tests: ['test/admin-page.test.ts'],
      expect: [/^⭐ source — no \.env is fine/],
    },
    {
      id: 'AK5',
      name: 'the backups/ subfolder is not read',
      edits: [{ file: BAK, from: '  scan(path.join(dir, BACKUP_SUBDIR), `${BACKUP_SUBDIR}/`);', to: '' }],
      tests: ['test/admin-backups.test.ts'],
      expect: [/^⭐ both places are read/, /^⭐ prune — subfolder candidates/],
    },
    {
      id: 'AK6',
      name: 'prune looks for subfolder backups in the DB folder',
      edits: [{ file: BAK, from: '  return label.startsWith(sub) ? path.join(dir, BACKUP_SUBDIR, prefix + label.slice(sub.length)) : path.join(dir, prefix + label);', to: '  return path.join(dir, prefix + label);' }],
      tests: ['test/admin-backups.test.ts'],
      expect: [/^⭐ prune — subfolder candidates/],
    },
    {
      id: 'AK7',
      name: 'the storage card counts the DB folder only',
      edits: [
        {
          file: 'src/admin/storage.ts',
          from: ', fileGroup(path.join(dbDir, BACKUP_SUBDIR), (n) => n.startsWith(`${dbName}.pre-`))),',
          to: ', null),',
        },
      ],
      tests: ['test/admin-page.test.ts'],
      expect: [/^⭐ backups = DB folder/],
    },
  ],
} satisfies MutationBundle;
