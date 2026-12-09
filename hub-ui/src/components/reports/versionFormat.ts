// 판 이력 표시 포맷 — **컴포넌트가 아닌 것은 컴포넌트 파일 밖에 둔다**
// (`reportList.ts` 와 같은 자리. 섞어 두면 react-refresh 경고가 쌓여 lint 신호가 죽는다).

export interface ReportVersion {
  id: number;
  /** 판 번호 — 1 = 첫 판(10-28 · 서버 `ReportVersion.version` · get_report 의 version 이 받는 값) */
  version: number;
  title: string;
  createdAt: string | null;
  agentId: string | null;
  tag: string | null;
  /** 이 판에서 tag 가 앞 판과 달라졌나 = 저자가 선언한 마일스톤. 최초판은 항상 true. */
  tagChanged: boolean;
  blocks: number | null;
  size: number;
  /** 앞 판 대비 크기 변화율(%), **부호 있음**(음수=줄어듦). 최초판은 null. 0 은 유효값. */
  deltaPct: number | null;
}

export interface VersionsResponse {
  workspace: string;
  name: string;
  latestId: number;
  count: number;
  versions: ReportVersion[];
}

// ─── 판 이력 캐시 판정 (순수) ────────────────────────────────────────────────
// 판 목록은 **(workspace, name)** 에만 의존한다 — 같은 묶음의 다른 판으로 이동해도 목록은 같다.
// 그런데 처음엔 캐시를 `reportId` 로 키잉해서, 전환마다 (a) 동일한 목록을 다시 받고
// (b) 패널·배너가 **153ms 사라졌다 돌아왔다**(MutationObserver 실측 · 전환 8회에 동일 요청 9건).
// 두 판정을 컴포넌트 밖 순수 함수로 두어 테스트·고장 주입이 닿게 한다.

/**
 * 캐시가 **지금 보는 판에 유효한가**를 별도 키가 아니라 **소속**으로 판정한다.
 *  · 같은 묶음의 다른 판 → 새 id 가 목록 안에 있다 → 그대로 쓴다(깜빡임 없음)
 *  · 다른 문서 → id 가 목록에 없다 → 즉시 버린다(옛 묶음을 잠깐 보여주지 않는다)
 */
export function versionsValidFor(cached: VersionsResponse | null, reportId: number): VersionsResponse | null {
  if (!cached) return null;
  return cached.versions.some((v) => v.id === reportId) ? cached : null;
}

/** 이 묶음의 목록을 이미 갖고 있으면 다시 받지 않는다. */
export function needsVersionsFetch(
  cached: VersionsResponse | null,
  workspace: string | null,
  name: string | null,
): boolean {
  if (!workspace || !name) return false; // name 없는 리포트는 묶음이 아니다
  return !(cached && cached.workspace === workspace && cached.name === name);
}

/** `2026-07-30T09:52:40.387Z` → `07-30`. 포맷이 섞여 있어(ISO+Z / CURRENT_TIMESTAMP) 앞 10자만 쓴다. */
export function shortDate(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[2]}-${m[3]}` : iso.slice(0, 10);
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  return `${Math.round(bytes / 1024)}KB`;
}

/**
 * 변화율 표시. 방향은 **서버 값의 부호**가 담고 있다(음수=줄어듦) — 한때 절대값이라 여기서
 * 인접 판의 size 로 방향을 복구했는데, 그 복구를 못 하는 소비자(MCP 로 읽는 에이전트)가
 * 줄어든 판을 늘어난 것으로 읽었다. 그래서 부호를 값 자체로 옮겼고 이 함수는 표시만 한다.
 */
export function deltaLabel(v: ReportVersion): string {
  if (v.deltaPct == null) return '—';
  if (v.deltaPct === 0) return '0%';
  return `${v.deltaPct > 0 ? '▲' : '▼'}${Math.abs(v.deltaPct)}%`;
}
