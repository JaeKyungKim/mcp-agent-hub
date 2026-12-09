// 리포트 목록의 필터/검색 선택 — 컴포넌트 밖에 두어 react-refresh 경고를 피한다
// (tech 탭의 techScope.ts와 같은 관례: 타입·상수는 컴포넌트 파일에서 분리).
//
// 이 상태를 **부모(ReportsPage)가 소유**하는 것이 핵심이다: 리포트를 열면 목록 컴포넌트가
// 언마운트되므로, 목록 안에 두면 돌아올 때마다 프로젝트·검색·즐겨찾기 선택이 초기화된다.
import type { StatusViewKey } from './statusView';
import { fmtNum } from '../../i18n/format';
import { t } from '../../i18n';

export interface ListState {
  project: string | null; // null = 전체
  /** 대분류(서버 행의 category) · null = 전체 — 기획 #2785 */
  category: string | null;
  favOnly: boolean;
  /**
   * 상태로 보기(2026-10-15 · 옛 closedOnly 를 넓혔다): open = 기본(종료·이관·대체·폐기·철회 빼고) ·
   * hidden = 그 숨김 상태만 · stalled = 멈춤?·다시 볼 날 지남 · 그 밖 = 그 상태만(결정 대기 등).
   */
  statusView: StatusViewKey;
  query: string;
}

export const EMPTY_LIST_STATE: ListState = {
  project: null,
  category: null,
  favOnly: false,
  statusView: 'open',
  query: '',
};

// "출처 미상"(등록 agent가 없는 리포트) 버킷 키 — 실제 project id와 충돌하지 않는 sentinel
export const NO_PROJECT = '__none__';

/** 목록 응답의 머리 칸 — 서버(`GET /workspaces/:ws/reports`)가 늘 싣는다(M6 · 11-12). 옛 서버엔 없다. */
export interface ReportListHead {
  data?: unknown[];
  /** 같은 거르개의 자르기 전 수 */
  total?: number;
  /** 서버가 적용한 상한 */
  limit?: number;
  truncated?: boolean;
}

/**
 * 목록이 서버 상한에서 잘렸을 때 보일 한 줄 — 안 잘렸거나 칸이 없으면(배포 창의 옛 서버) null.
 * 그동안 목록은 500 줄에서 **조용히** 잘렸다: 오래된 줄(★ 포함)이 빠진 것도, 칩 · 즐겨찾기 수가 잘린 목록의 수라는 것도
 * 보이지 않았다(M6 · 리포트 #2211 "3차 코드 점검").
 */
export function truncationNote(res: ReportListHead | null | undefined): string | null {
  if (!res?.truncated || typeof res.total !== 'number') return null;
  const shown = res.data?.length ?? 0;
  return t().reports.list.truncated(fmtNum(shown), fmtNum(res.total), fmtNum(res.total - shown));
}
