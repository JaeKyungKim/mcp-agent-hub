// 관리 탭 — D 저장 공간(기획 #2411 · 1단계 = 보이기만 · 11-18 · 백업 정리 단추는 3단계 src/admin/backups.ts — 여기는 세기만). 문서 = docs/claude/admin.md.
//
// 무엇: hub.db · WAL · 배포 전 백업(hub.db.pre-*) 수 · 크기 · 가장 옛 것 · 디스크 남은 양 · 파일 보관소(워크스페이스별 상한 대비 =
//   src/files/store.ts 의 storageOf 그대로) · 리포트 그림(상한 대비 = src/reports/image-stats.ts — 싼 합계는 imageTotals · 고아 셈은
//   imageStats 그대로) · 로그 폴더(pm2 가 허브 env 로 넘기는 로그 파일 자리의 폴더).
// ⛔ 경로 · 파일 이름을 응답에 싣지 않는다 — 수 · 바이트 · 시각만(기획 03 ④ · test/admin-page.test.ts).
// ⚠️ 고아 셈(imageStats)은 모든 판의 data 를 훑는다 — 라이브 1.3 ~ 3.2초(11-18 읽기 전용 실측 · 2,517 판 · 그동안 허브가 멈춘다) →
//   60초 갱신에는 싣지 않고 화면의 [세기] 단추(?images=scan)로만 · 결과는 (가장 새 리포트 번호 · 그림 수 · 상한)이 같으면 다시 쓴다
//   (리포트는 append-only · 그림은 지우는 길이 없다 — 그 둘이 그대로면 결과도 그대로).
// 디스크 · 시계 · env 를 읽는 칸이라 변경 토큰을 걸지 않는다(src/api/CLAUDE.md). DB 쓰기 0.
import { readdirSync, statSync, statfsSync } from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { hubDbPath } from '../util/data-dir';
import { filesConfig, storageOf, usedBytes, type FilesConfig } from '../files/store';
import { imageStats, imageTotals, reportImagesConfig, type ReportImagesConfig } from '../reports/image-stats';
import { worst, type Tone } from './ops';
import { BACKUP_SUBDIR } from './backups';

/** 상한의 이 비율을 넘으면 노랑 · 다 차면(더 못 넣음) 빨강 */
export const STORAGE_WARN_RATIO = 0.8;
/** 디스크 남은 양이 전체의 이 비율 아래면 노랑 · 그 절반 아래면 빨강 */
export const DISK_WARN_RATIO = 0.1;

export function usageTone(used: number, limit: number): Tone {
  if (!(limit > 0)) return 'unknown';
  if (used >= limit) return 'bad';
  return used >= limit * STORAGE_WARN_RATIO ? 'warn' : 'ok';
}
export function diskTone(free: number, total: number): Tone {
  if (!(total > 0)) return 'unknown';
  if (free < total * (DISK_WARN_RATIO / 2)) return 'bad';
  return free < total * DISK_WARN_RATIO ? 'warn' : 'ok';
}

const sizeOf = (f: string): number | null => {
  try {
    return statSync(f).size;
  } catch {
    return null;
  }
};

export interface FileGroup {
  count: number;
  bytes: number;
  oldestAt: string | null;
  newestAt: string | null;
}
/** Two groups as one (null = that folder is missing) · null only when both are missing */
export function mergeGroups(a: FileGroup | null, b: FileGroup | null): FileGroup | null {
  if (!a || !b) return a ?? b;
  const pick = (x: string | null, y: string | null, older: boolean) => (x === null ? y : y === null ? x : (x < y) === older ? x : y);
  return { count: a.count + b.count, bytes: a.bytes + b.bytes, oldestAt: pick(a.oldestAt, b.oldestAt, true), newestAt: pick(a.newestAt, b.newestAt, false) };
}
/** 폴더의 파일(하위 폴더 안 봄) 중 고른 것 — 수 · 합 · 가장 옛 · 새 수정 시각. 폴더가 없으면 null */
export function fileGroup(dir: string, pick: (name: string) => boolean): FileGroup | null {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const g: FileGroup = { count: 0, bytes: 0, oldestAt: null, newestAt: null };
  let lo = Infinity;
  let hi = -Infinity;
  for (const n of names) {
    if (!pick(n)) continue;
    let st;
    try {
      st = statSync(path.join(dir, n));
    } catch {
      continue; // 그사이 지워졌다
    }
    if (!st.isFile()) continue;
    g.count++;
    g.bytes += st.size;
    lo = Math.min(lo, st.mtimeMs);
    hi = Math.max(hi, st.mtimeMs);
  }
  if (g.count > 0) [g.oldestAt, g.newestAt] = [new Date(lo).toISOString(), new Date(hi).toISOString()];
  return g;
}

/**
 * 로그 폴더 — 허브는 로그 자리를 모른다(pm2 가 ecosystem 의 LOG_DIR 로 쓴다 · src/util/data-dir.ts 머리). pm2 는 앱 설정(pm2_env)을 통째로
 * 자식 env 로 준다(pm2 lib/God/ForkMode.js `env: pm2_env`) → 로그 파일 자리 칸의 폴더. pm2 밖(개발 · 시험)이면 빈 배열.
 */
export function pm2LogDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return [...new Set([env.pm_out_log_path, env.pm_err_log_path].filter((p): p is string => !!p).map((p) => path.dirname(p)))];
}

// ─── 그림 고아 셈 — 단추로만 · 결과 다시 쓰기 ─────────────────────────────────
export interface ImageScan {
  orphans: number;
  onlyOldVersions: number;
  brokenRefs: number;
  unparsedReports: number;
  reportsScanned: number;
  countedAt: string;
  tookMs: number;
  /** 센 뒤 리포트 · 그림이 그대로인가 — 아니면 화면이 "다시 세기"를 권한다 */
  upToDate: boolean;
}
let scanCache: { key: string; scan: Omit<ImageScan, 'upToDate'> } | null = null;
/** 시험만 */
export function resetImageScanForTest(): void {
  scanCache = null;
}
function scanKey(sqlite: Database.Database, cfg: ReportImagesConfig): string {
  const r = sqlite.prepare('SELECT (SELECT MAX(id) FROM reports) AS r, (SELECT COUNT(*) FROM report_images) AS n').get() as { r: number | null; n: number };
  return `${r.r ?? 0}|${r.n}|${cfg.maxTotalBytes}`;
}
/** scan = 지금 센다(같은 열쇠면 다시 쓴다) · 아니면 지난 결과만(없으면 null) */
export function imageScanOf(sqlite: Database.Database, scan: boolean, cfg: ReportImagesConfig = reportImagesConfig(), now: () => number = Date.now): ImageScan | null {
  const key = scanKey(sqlite, cfg);
  if (scan && scanCache?.key !== key) {
    const t = now();
    const s = imageStats(sqlite, cfg);
    scanCache = {
      key,
      scan: {
        orphans: s.orphans.length,
        onlyOldVersions: s.onlyOldVersions.length,
        brokenRefs: s.brokenRefs.length,
        unparsedReports: s.unparsedReports.length,
        reportsScanned: s.reportsScanned,
        countedAt: new Date(t).toISOString(),
        tookMs: Math.max(0, now() - t),
      },
    };
  }
  return scanCache ? { ...scanCache.scan, upToDate: scanCache.key === key } : null;
}

// ─── 묶기 ───────────────────────────────────────────────────────────────────
export interface StorageView {
  db: { bytes: number | null; walBytes: number | null; shmBytes: number | null };
  /** 배포 전 백업(DB 옆 `<DB 이름>.pre-*` · scripts/backup-db.ts) — 지우기 = 3단계 src/admin/backups.ts(판정 한 곳 · 단추 하나) */
  backups: FileGroup | null;
  disk: { freeBytes: number; totalBytes: number; tone: Tone } | null;
  files: {
    hubUsed: number;
    hubLimit: number;
    maxFile: number;
    workspaces: Array<{ workspace: string; used: number; limit: number; remaining: number; tone: Tone }>;
    tone: Tone;
  };
  images: { images: number; totalBytes: number; limitBytes: number; tone: Tone; scan: ImageScan | null };
  /** pm2 밖이면 null(로그 자리를 모른다) */
  logs: FileGroup | null;
  tone: Tone;
}

export interface StorageInput {
  sqlite: Database.Database;
  scanImages?: boolean;
  dbPath?: string;
  filesCfg?: FilesConfig;
  imagesCfg?: ReportImagesConfig;
  logDirs?: string[];
}

export function storageView(o: StorageInput): StorageView {
  const dbPath = o.dbPath ?? hubDbPath();
  const dbDir = path.dirname(dbPath);
  const dbName = path.basename(dbPath);

  let disk: StorageView['disk'] = null; // 못 읽는 파일 시스템이면 칸만 비운다
  try {
    const s = statfsSync(dbDir);
    const [free, total] = [s.bavail * s.bsize, s.blocks * s.bsize];
    disk = { freeBytes: free, totalBytes: total, tone: diskTone(free, total) };
  } catch {
    /* 위 null 그대로 */
  }

  const cfg = o.filesCfg ?? filesConfig();
  const wss = (o.sqlite.prepare('SELECT DISTINCT workspace_id AS ws FROM hub_files ORDER BY workspace_id').all() as Array<{ ws: string }>).map((r) => r.ws);
  const per = wss.map((ws) => ({ ws, s: storageOf(ws, cfg) }));
  const hubUsed = usedBytes(); // storageOf 의 hubUsed 와 같은 함수(워크스페이스가 0 이어도)
  const workspaces = per
    .map(({ ws, s }) => ({ workspace: ws, used: s.workspaceUsed, limit: s.workspaceLimit, remaining: s.remaining, tone: usageTone(s.workspaceUsed, s.workspaceLimit) }))
    .sort((a, b) => b.used - a.used || a.workspace.localeCompare(b.workspace));
  const filesTone = worst([usageTone(hubUsed, cfg.totalBytes), ...workspaces.map((w) => w.tone)]);

  const icfg = o.imagesCfg ?? reportImagesConfig();
  const t = imageTotals(o.sqlite, icfg);
  const images = { ...t, tone: usageTone(t.totalBytes, t.limitBytes), scan: imageScanOf(o.sqlite, o.scanImages === true, icfg) };

  const logDirs = o.logDirs ?? pm2LogDirs();
  let logs: FileGroup | null = null;
  for (const d of logDirs) {
    const g = fileGroup(d, () => true);
    if (!g) continue;
    logs = logs
      ? {
          count: logs.count + g.count,
          bytes: logs.bytes + g.bytes,
          oldestAt: [logs.oldestAt, g.oldestAt].filter((x): x is string => !!x).sort()[0] ?? null,
          newestAt: [logs.newestAt, g.newestAt].filter((x): x is string => !!x).sort().at(-1) ?? null,
        }
      : g;
  }

  return {
    db: { bytes: sizeOf(dbPath), walBytes: sizeOf(`${dbPath}-wal`), shmBytes: sizeOf(`${dbPath}-shm`) },
    // the DB folder + the install package's backups/ subfolder (same places as src/admin/backups.ts · audit #3780 M6)
    backups: mergeGroups(fileGroup(dbDir, (n) => n.startsWith(`${dbName}.pre-`)), fileGroup(path.join(dbDir, BACKUP_SUBDIR), (n) => n.startsWith(`${dbName}.pre-`))),
    disk,
    files: { hubUsed, hubLimit: cfg.totalBytes, maxFile: cfg.maxBytes, workspaces, tone: filesTone },
    images,
    logs,
    tone: worst([disk?.tone ?? 'unknown', filesTone, images.tone]),
  };
}
