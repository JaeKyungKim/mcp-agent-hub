// 배포 전 백업 — VACUUM INTO + 검증(scripts/backup-db.ts 가 부른다 · 시험은 이 함수를 직접).
// cp 금지: pm2 stop 이 WAL 체크포인트를 안 해 사본이 조용히 낡는다(루트 규칙).
//
// ⭐ 행 수 검증은 원본을 **사본 만들기 앞뒤로** 센다(10-19 · 라이브가 돌 때 거짓 실패) — 옛 판은 VACUUM INTO 뒤에만 세서,
//    그 사이 라이브에 메시지가 들어오면 백업이 멀쩡해도 "행 수 불일치"로 멈췄다(deploy-live.sh 도 이 백업이 실패하면 배포를 멈춘다).
//    VACUUM INTO 는 한 읽기 트랜잭션 안에서 찍히므로 사본의 수는 앞뒤 사이 어느 시점의 값이다:
//    · 앞 = 뒤 → 그 사이 쓰기가 없었다 → 사본은 **정확히 같아야** 한다(옛 판정)
//    · 앞 ≠ 뒤 → 백업 중 쓰기가 있었다 → 사본이 **두 값 사이**면 통과(moved 표시) · 벗어나면 실패
//    integrity_check 가 'ok' 가 아니면 실패(옛 판은 찍기만 했다).
import type Database from 'better-sqlite3';
import { openSqlite } from './sqlite-open';
import { statSync } from 'node:fs';

export const BACKUP_TABLES = ['shared_context', 'messages', 'entries', 'reports', 'context_snapshots', 'agents', 'report_favorites'] as const;

export interface CountCheck {
  table: string;
  before: number;
  after: number;
  copy: number;
  /** 백업 중 원본이 바뀌었다(앞 ≠ 뒤) */
  moved: boolean;
  ok: boolean;
}

/** 행 수 판정(순수) — 앞 = 뒤면 사본도 같아야 · 다르면 사이에 있어야 */
export function judgeCount(table: string, before: number, after: number, copy: number): CountCheck {
  const moved = before !== after;
  const ok = moved ? copy >= Math.min(before, after) && copy <= Math.max(before, after) : copy === before;
  return { table, before, after, copy, moved, ok };
}

export interface BackupResult {
  ok: boolean;
  checks: CountCheck[];
  integrity: string;
  sizes: { src: number; copy: number };
}

export function backupDb(srcPath: string, outPath: string, opts: { tables?: readonly string[]; afterVacuum?: () => void } = {}): BackupResult {
  const tables = opts.tables ?? BACKUP_TABLES;
  const src = openSqlite(srcPath, { readonly: true });
  const count = (db: Database.Database, t: string) => (db.prepare(`select count(*) c from "${t}"`).get() as { c: number }).c;
  let before: Record<string, number>;
  let after: Record<string, number>;
  try {
    before = Object.fromEntries(tables.map((t) => [t, count(src, t)]));
    src.prepare('VACUUM INTO ?').run(outPath);
    opts.afterVacuum?.(); // 시험용 — 사본을 만든 직후의 동시 쓰기를 흉내 낸다
    after = Object.fromEntries(tables.map((t) => [t, count(src, t)]));
  } finally {
    src.close();
  }
  const cp = openSqlite(outPath, { readonly: true });
  try {
    const checks = tables.map((t) => judgeCount(t, before[t], after[t], count(cp, t)));
    const row = cp.prepare('pragma integrity_check').get() as Record<string, unknown>;
    const integrity = String(Object.values(row)[0]);
    return {
      ok: checks.every((c) => c.ok) && integrity === 'ok',
      checks,
      integrity,
      sizes: { src: statSync(srcPath).size, copy: statSync(outPath).size },
    };
  } finally {
    cp.close();
  }
}
