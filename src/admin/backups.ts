// 관리 탭 3단계 — 백업 정리 = 규칙 + 단추(기획 3판 #2721 09 절 D5 · 11-21 소유자 "권고대로"). 문서 = docs/claude/admin.md "3단계".
//
// 무엇: DB 옆 배포 전 백업(`<DB 이름>.pre-*` — scripts/backup-db.ts · scripts/deploy-live.sh 의 이름 규칙 그대로 · 여기서 바꾸지 않는다) 중
//   ⓐ 최근 10개(BACKUP_KEEP_RECENT) ⓑ 마이그레이션 앞 백업(`<DB 이름>.pre-00NN-*` — 4자리 번호 + '-' · 모두)를 남기고 나머지만 지울 후보.
//   ⭐ 판정은 이 파일 한 곳(backupPlan) — 화면은 서버가 준 목록만 그린다 · 미리 보기(GET)와 지우기(POST)가 같은 함수를 부른다.
// "최근"의 기준 = 파일 시각 둘 중 **늦은 쪽**(mtime · birthtime 의 max) — 이름 속 시각은 쓰지 않는다:
//   · 이름엔 시각이 없는 꼴이 대부분이다(`hub.db.pre-<커밋>` · 시각은 `-r<날짜>` 다시 띄우기 꼴에만).
//   · 둘 중 늦은 쪽 = 어느 한 시계라도 "새것"이라 하면 남긴다(안전한 쪽) — 옛 사본을 시각째 옮겨 와도(cp -p · mtime 옛 값) 만든 시각이 새것이면 남는다.
//   · 같은 시각이면 이름 큰 쪽이 먼저(차례가 실행마다 바뀌지 않게).
// 지우기(pruneBackups): **누르는 순간 서버가 다시 판정**하고 (요청한 이름 ∩ 지금의 지울 후보)만 지운다 —
//   · 미리 보기 뒤 새 백업이 생기면 옛 10번째가 후보로 밀려나지만 요청에 없으니 남는다(미리 보기 목록 밖은 지우지 않는다).
//   · 그사이 남길 것이 된 이름(마이그레이션 · 최근)은 건너뛴다(kept) · 없어진 이름은 gone · 지우다 실패 = failed(던지지 않는다).
//   · 경로는 요청 글로 만들지 않는다 — 지금 폴더를 읽어 찾은 이름만 지운다(`..` · 경로 구분자 · 다른 파일 이름은 후보에 없어 닿지 않는다).
//   · 오래된 것부터 지운다(중간에 멈춰도 남는 쪽이 새것 — Files 탭 옛 판 정리와 같은 결).
// ⛔ 자동 지우기 없음(타이머 · 기동 · 배포가 부르지 않는다 — 대시보드 단추 = POST /admin/backups/prune 하나 · 접근 표 step_up).
// ⛔ 응답에 DB 이름 · 경로를 싣지 않는다 — `<DB 이름>.pre-` 뒤 꼬리(label)만(1단계 응답 규칙 · test/admin-page.test.ts ④ · test/admin-backups.test.ts).
// 곁 파일(`-wal` · `-shm` · `-journal` 로 끝나는 이름 — 그 백업을 sqlite 로 연 흔적)은 판정 밖 · 지우지 않는다(kept · companion).
// 디스크를 읽는 응답이라 변경 토큰을 걸지 않는다(src/api/CLAUDE.md) · DB 쓰기 0.
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { hubDbPath } from '../util/data-dir';
import { log } from '../util/log';
import { EV } from '../util/log-events';

/** 남길 최근 백업 수(기획 #2721 09 절 — 소유자 "최근 10개") */
export const BACKUP_KEEP_RECENT = 10;
/** 마이그레이션 앞 백업의 꼬리 — `0046-424939f` · `0040-rehearsal-1107`(4자리 번호 + '-') · 커밋 꼬리(`c82538f` · `1234567-r…`)는 '-' 앞이 4자리가 아니다 */
export const MIGRATION_LABEL = /^\d{4}-/;
/** 그 백업을 sqlite 로 열어 생긴 곁 파일 — 판정 밖(지우지 않는다) */
export const COMPANION_LABEL = /-(wal|shm|journal)$/;
/**
 * The install package writes its upgrade backups one level down — `<data>/backups/hub.db.pre-<version>-<commit>`
 * (scripts/package/install.cjs) — so they were neither shown nor pruned and piled up silently (audit #3780 M6).
 * Both places are read; a backup from the subfolder carries this folder name in its label (`backups/1.0.0-abc1234`).
 * The file to delete is still built only from a scanned label, never from request text.
 */
export const BACKUP_SUBDIR = 'backups';
/** 한 번에 받는 이름 수 상한(요청 본문이 끝없이 크지 않게) */
export const PRUNE_MAX_LABELS = 1000;

/** 폴더에서 읽은 백업 하나(판정 재료 — 순수 함수 시험이 이 꼴을 직접 만든다) */
export interface BackupEntry {
  /** `<DB 이름>.pre-` 뒤 꼬리 */
  label: string;
  bytes: number;
  mtimeMs: number;
  /** 만든 시각(파일 시스템이 모르면 0) */
  birthtimeMs: number;
}

export type BackupKind = 'migration' | 'regular' | 'companion';
export interface BackupItem {
  label: string;
  bytes: number;
  /** 판정에 쓴 시각(mtime · birthtime 중 늦은 쪽) ISO */
  at: string;
  kind: BackupKind;
}
/** 남기는 까닭 — recent = 최근 10 안 · migration = 마이그레이션 앞(10 밖) · companion = 곁 파일 */
export type KeepWhy = 'recent' | 'migration' | 'companion';
export interface BackupPlan {
  keepRecent: number;
  /** 남길 것 — 새것부터 */
  kept: Array<BackupItem & { why: KeepWhy }>;
  /** 지울 후보 — 오래된 것부터(지우는 차례) */
  targets: BackupItem[];
  count: number;
  bytes: number;
  keptBytes: number;
  targetBytes: number;
}

/** 판정에 쓰는 시각 — 둘 중 늦은 쪽(어느 시계든 새것이라 하면 새것) */
export const recencyOf = (e: Pick<BackupEntry, 'mtimeMs' | 'birthtimeMs'>): number => Math.max(e.mtimeMs, e.birthtimeMs || 0);

const kindOf = (label: string): BackupKind => (COMPANION_LABEL.test(label) ? 'companion' : MIGRATION_LABEL.test(label) ? 'migration' : 'regular');

/** 판정 — 순수(폴더를 읽지 않는다). 미리 보기와 지우기가 같이 쓴다. */
export function backupPlan(entries: readonly BackupEntry[], keepRecent = BACKUP_KEEP_RECENT): BackupPlan {
  const items = entries
    .map((e) => ({ e, r: recencyOf(e) }))
    .sort((a, b) => b.r - a.r || (a.e.label < b.e.label ? 1 : a.e.label > b.e.label ? -1 : 0))
    .map(({ e, r }) => ({ label: e.label, bytes: e.bytes, at: new Date(r).toISOString(), kind: kindOf(e.label) }));
  const kept: BackupPlan['kept'] = [];
  const targets: BackupItem[] = [];
  let recent = 0;
  for (const it of items) {
    if (it.kind === 'companion') {
      kept.push({ ...it, why: 'companion' });
      continue;
    }
    if (recent < keepRecent) {
      recent++;
      kept.push({ ...it, why: 'recent' });
    } else if (it.kind === 'migration') kept.push({ ...it, why: 'migration' });
    else targets.push(it);
  }
  targets.reverse(); // 오래된 것부터
  const sum = (xs: readonly { bytes: number }[]) => xs.reduce((s, x) => s + x.bytes, 0);
  return {
    keepRecent,
    kept,
    targets,
    count: items.length,
    bytes: sum(items),
    keptBytes: sum(kept),
    targetBytes: sum(targets),
  };
}

/** The file behind a scanned label — DB folder, or BACKUP_SUBDIR for `backups/<tail>` labels */
function backupFile(dbPath: string, label: string): string {
  const dir = path.dirname(dbPath);
  const prefix = `${path.basename(dbPath)}.pre-`;
  const sub = `${BACKUP_SUBDIR}/`;
  return label.startsWith(sub) ? path.join(dir, BACKUP_SUBDIR, prefix + label.slice(sub.length)) : path.join(dir, prefix + label);
}

/** `<DB 이름>.pre-*` 파일 — DB 옆 + 그 아래 backups/(설치 꾸러미 · 없으면 건너뜀) · 폴더 이름은 안 본다. DB 폴더를 못 읽으면 null */
export function readBackups(dbPath: string = hubDbPath()): BackupEntry[] | null {
  const dir = path.dirname(dbPath);
  const prefix = `${path.basename(dbPath)}.pre-`;
  const out: BackupEntry[] = [];
  const scan = (folder: string, labelHead: string): boolean => {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      return false;
    }
    for (const n of names) {
      if (!n.startsWith(prefix) || n.length === prefix.length) continue;
      let st;
      try {
        st = statSync(path.join(folder, n));
      } catch {
        continue; // 그사이 지워졌다
      }
      if (!st.isFile()) continue;
      out.push({ label: labelHead + n.slice(prefix.length), bytes: st.size, mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs });
    }
    return true;
  };
  if (!scan(dir, '')) return null;
  scan(path.join(dir, BACKUP_SUBDIR), `${BACKUP_SUBDIR}/`);
  return out;
}

export interface BackupsView extends BackupPlan {
  /** 폴더를 못 읽었다(칸만 비운다) */
  unreadable: boolean;
}
/** GET /admin/backups — 미리 보기(지울 목록 · 하나하나 크기 · 합 · 남길 것과 까닭) */
export function backupsView(o: { dbPath?: string; keepRecent?: number } = {}): BackupsView {
  const entries = readBackups(o.dbPath);
  return { ...backupPlan(entries ?? [], o.keepRecent), unreadable: entries === null };
}

export interface PruneResult {
  deleted: Array<{ label: string; bytes: number }>;
  /** 요청엔 있었지만 지우지 않은 것 — kept = 지금 남길 것 · gone = 이미 없음 */
  skipped: Array<{ label: string; why: 'kept' | 'gone' }>;
  failed: Array<{ label: string; code: string }>;
  deletedBytes: number;
  /** 지운 뒤 다시 읽은 판정(화면이 그대로 그린다) */
  after: BackupsView;
}

/**
 * POST /admin/backups/prune — 요청한 꼬리 중 **지금 다시 판정한** 지울 후보만 지운다(오래된 것부터).
 * `unlink` 는 시험이 바꿔 끼운다(실패 흉내) — 기본은 node:fs.
 */
export function pruneBackups(
  labels: readonly string[],
  o: { dbPath?: string; keepRecent?: number; unlink?: (file: string) => void } = {},
): PruneResult {
  const dbPath = o.dbPath ?? hubDbPath();
  const unlink = o.unlink ?? unlinkSync;
  const want = new Set(labels);
  const now = backupPlan(readBackups(dbPath) ?? [], o.keepRecent);
  const keptNow = new Set(now.kept.map((k) => k.label));
  const deleted: PruneResult['deleted'] = [];
  const failed: PruneResult['failed'] = [];
  for (const t of now.targets) {
    if (!want.has(t.label)) continue; // 미리 보기 목록 밖 — 손대지 않는다
    want.delete(t.label);
    try {
      unlink(backupFile(dbPath, t.label));
      deleted.push({ label: t.label, bytes: t.bytes });
    } catch (e) {
      failed.push({ label: t.label, code: (e as NodeJS.ErrnoException)?.code ?? 'error' });
    }
  }
  const skipped: PruneResult['skipped'] = [...want].map((label) => ({ label, why: keptNow.has(label) ? 'kept' : 'gone' }));
  return {
    deleted,
    skipped,
    failed,
    deletedBytes: deleted.reduce((s, d) => s + d.bytes, 0),
    after: backupsView({ dbPath, keepRecent: o.keepRecent }),
  };
}

/** 지운 기록 — 정보 한 줄(지운 수 · 크기 · 건너뜀 · 실패 · 누가) + 실패가 있으면 경고 한 줄(코드) · 라우트가 부른다 */
export function logPruneResult(r: PruneResult, who: string): void {
  log(EV.admin.backupsPruned, { n: r.deleted.length, bytes: r.deletedBytes, skipped: r.skipped.length, failed: r.failed.length, who });
  if (r.failed.length) log(EV.admin.backupPruneFailed, { n: r.failed.length, codes: [...new Set(r.failed.map((f) => f.code))].join(' · ') });
}

/** 요청 본문 검사 — 글 배열(빈 것 · 상한 넘음 · 글 아님 = null). 경로 꼴은 여기서 거르지 않아도 후보에 없어 닿지 않는다(위 머리). */
export function pruneLabelsOf(body: unknown): string[] | null {
  const v = (body as { labels?: unknown } | null | undefined)?.labels;
  if (!Array.isArray(v) || v.length === 0 || v.length > PRUNE_MAX_LABELS) return null;
  if (!v.every((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 300)) return null;
  return v;
}
