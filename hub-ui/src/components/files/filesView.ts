// Files 탭의 **순수 로직** — 서버 응답(GET /files · /files/:id/versions)의 모양과 표시 규칙.
// 서버 정본은 src/api/routes/files.ts 의 fileJson · src/files/store.ts 의 versionView 다(키가 갈라지면 hub-ui/test/files-view.test.tsx 가 잡는다).
//
// 소유자 결정(2026-10-01): 삭제·소유자 변경은 **사용자만** — 이 탭이 그 유일한 입구다(에이전트 툴엔 없다).
// 서버가 사람 로그인(대시보드 세션 · 지우기는 TOTP 다시 묻기)으로 막고, 바꾸는 동작을 ip·ua 와 함께 로그에 남긴다.
// 화면 글 = 사전(i18n/ko/files.ts view) — 함수 안에서 t() 로 읽는다.
import { t } from '../../i18n';

export type FileScope = 'workspace' | 'agent';

export interface FileItem {
  fileId: string;
  name: string;
  scope: FileScope;
  owner: string;
  createdBy: string;
  createdAt: string;
  latestVersion: number | null;
  size: number | null;
  sha256: string | null;
  uploadedBy: string | null;
  updatedAt: string | null;
  note: string | null;
  versions: number;
  pendingUploads: number;
  /** 꼬리표(관리 탭 3단계 D4 · 사람만 이 탭에서 단다 · 글자 차례) */
  tags: string[];
}

/** 워크스페이스의 꼬리표 하나(살아 있는 파일에 달린 수) */
export interface TagCount {
  tag: string;
  count: number;
}

export interface FilesResponse {
  workspace: string;
  count: number;
  /** 서버가 적용한 거르기(정리된 꼬리표 · 없으면 null) */
  tag: string | null;
  /** 워크스페이스의 꼬리표 전부(거른 뒤에도 — 거르개 단추) */
  tags: TagCount[];
  files: FileItem[];
  storage: {
    workspaceUsedBytes: number;
    workspaceLimitBytes: number;
    hubUsedBytes: number;
    hubLimitBytes: number;
    maxFileBytes: number;
  };
}

export interface VersionItem {
  version: number;
  status: 'ready' | 'deleted' | string;
  size: number | null;
  sha256: string | null;
  uploadedBy: string;
  baseVersion: number | null;
  note: string | null;
  completedAt: string | null;
  deletedAt: string | null;
}

export interface VersionsResponse {
  fileId: string;
  name: string;
  scope: FileScope;
  owner: string;
  status: string;
  latestVersion: number | null;
  versions: VersionItem[];
  pendingUploads: number;
}

/** 바이트를 사람이 읽는 크기로 — 1024 단위. null 은 '—'. */
export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

/** 범위 배지 — 공용은 파랑, 자신만은 호박색(수정되면 안 되는 파일). 모르는 값은 그대로 보인다(조용히 공용으로 그리지 않는다). */
export function scopeBadge(scope: string): { label: string; title: string; cls: string } {
  const L = t().files.view;
  if (scope === 'workspace')
    return {
      label: L.scopeWorkspace,
      title: L.scopeWorkspaceTitle,
      cls: 'bg-blue-900/60 text-blue-200 border-blue-700',
    };
  if (scope === 'agent')
    return {
      label: L.scopeAgent,
      title: L.scopeAgentTitle,
      cls: 'bg-amber-900/60 text-amber-200 border-amber-700',
    };
  return { label: scope, title: L.scopeUnknownTitle, cls: 'bg-red-900/60 text-red-200 border-red-700' };
}

/** 사용량 비율(0~1). 한도가 0 이하면 1(찼다로 본다 — 0 으로 나누어 "여유"로 그리지 않는다). */
export function usageRatio(used: number, limit: number): number {
  if (!(limit > 0)) return 1;
  return Math.min(1, Math.max(0, used / limit));
}

/** ISO 시각을 짧게(로컬) — 없으면 '—'. */
export function shortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ─── 옛 판 정리 (소유자 결정 2026-10-10) ────────────────────────────────────────────
// 판마다 전체를 묶어 올리는 파일(rig 스냅샷 — 9일에 판 37개 · 2GB)은 하나씩 지우면 36번을 눌러야 했다. 그래서 **사용자가
// 누르는** 일괄 정리를 둔다 — 자동 만료가 아니다(자동 만료 없음 결정은 그대로). 서버는 바꾸지 않고 기존 판 삭제 주소를
// 차례로 부른다 → 판마다 `[Files] admin …` 로그(ip·ua)가 그대로 남는다.
//   · 최신 `keep` 개의 ready 판은 남긴다 · **최소 1개** — 마지막 판까지 지우면 파일이 사라지는데 그건 이 버튼의 일이 아니다.
//   · **오래된 것부터** 지운다 — 중간에 멈춰도(오류·창 닫기) 남는 쪽이 최신이 되게.
//   · 이미 지운 판·ready 가 아닌 판은 손대지 않는다.

export const PRUNE_KEEP_DEFAULT = 5;

export interface PrunePlan {
  /** 실제로 적용한 남길 개수(1 이상) */
  keep: number;
  /** 남길 판 번호 — 최신순 */
  kept: number[];
  /** 지울 판 — 오래된 것부터 */
  targets: VersionItem[];
  freedBytes: number;
}

export function prunePlan(versions: readonly VersionItem[], keep: number): PrunePlan {
  const k = Math.max(1, Math.trunc(Number(keep)) || 1);
  const ready = versions.filter((v) => v.status === 'ready').sort((a, b) => b.version - a.version);
  const targets = ready.slice(k).sort((a, b) => a.version - b.version);
  return {
    keep: k,
    kept: ready.slice(0, k).map((v) => v.version),
    targets,
    freedBytes: targets.reduce((s, v) => s + (v.size ?? 0), 0),
  };
}

/** 일괄 정리 확인 문구 — 몇 개·어느 범위·얼마를 지우고 무엇을 남기는지. */
export function pruneWarning(p: PrunePlan): string {
  const L = t().files.view;
  if (p.targets.length === 0) return L.nothingToPrune(p.kept.length, p.keep);
  const lo = p.targets[0].version;
  const hi = p.targets[p.targets.length - 1].version;
  return L.pruneWarn(
    p.targets.length,
    lo,
    hi,
    formatBytes(p.freedBytes),
    p.kept.length,
    Math.min(...p.kept),
    Math.max(...p.kept),
  );
}

/** 판 하나를 지울 때 사용자에게 보일 경고 — 마지막 판이면 파일까지 사라진다고 말한다. */
export function deleteVersionWarning(v: VersionItem, readyCount: number): string {
  const L = t().files.view;
  const last = readyCount <= 1;
  return last ? L.lastVersionWarn(v.version) : L.versionWarn(v.version);
}

// ─── 꼬리표(관리 탭 3단계 D4 · 2026-11-21) ──────────────────────────────────────────────
// 사람만 이 탭에서 달고 떼고 거른다(에이전트 툴엔 없다). 글자 정리 · 길이 · 수 규칙은 서버 한 곳(src/files/tags.ts) — 화면은 다시 짜지 않고
// 서버 거절 글을 그대로 보인다. 거르기도 서버가 한다(GET /files?tag= — 목록 상한을 자르기 전에 거른다).

/** 목록 주소 — 고른 꼬리표가 있으면 tag= (글자 그대로 · 주소 글자로 감싼다) */
export function filesUrl(api: string, workspace: string, tag: string | null): string {
  const base = `${api}/files?workspace=${encodeURIComponent(workspace)}`;
  return tag ? `${base}&tag=${encodeURIComponent(tag)}` : base;
}

export interface TagChip {
  /** null = 전부 */
  tag: string | null;
  count: number | null;
  on: boolean;
}
/**
 * 거르개 단추 — "전부" + 워크스페이스 꼬리표(서버 차례 그대로). 고른 꼬리표가 목록에 없으면(마지막 파일에서 뗐다) 0 으로 그대로 둔다 —
 * 조용히 "전부"로 돌아가지 않게(빈 목록의 까닭이 보이게 · 사람이 [전부]를 누른다).
 */
export function tagChips(tags: readonly TagCount[], selected: string | null): TagChip[] {
  const out: TagChip[] = [{ tag: null, count: null, on: selected === null }];
  for (const t of tags) out.push({ tag: t.tag, count: t.count, on: t.tag === selected });
  if (selected !== null && !tags.some((t) => t.tag === selected)) out.push({ tag: selected, count: 0, on: true });
  return out;
}

/** 꼬리표 달기 칸의 추천 — 워크스페이스 꼬리표 중 이 파일에 아직 없는 것 */
export function tagSuggestions(tags: readonly TagCount[], have: readonly string[]): string[] {
  return tags.map((t) => t.tag).filter((t) => !have.includes(t));
}
