// 하단 상태 바 — 항목 · 숫자 출처 · 허브 연결 판정(순수 · React 없음 · 시험 frame-status.test.ts · 돌연변이 dashboard-frame · 그리기 = StatusBar.tsx).
// 기획(11-14 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md): 읽기 전용 한 줄 · 왼쪽 = 연결(점 + 글) · 대기 건수 · 꺼진 에이전트 · 허브 공지 ·
//   오른쪽 = 워크스페이스(위 막대의 선택값) · 기준 날짜(실행 히스토리의 날) · 항목 4개 이내(넘치면 오른쪽부터 줄인다).
// 숫자는 이미 받는 자료에서만 — 새 요청 0:
//   Flow 자료(App 이 Flow 탭에서만 받는다 · pollPolicy.ts)가 없으면(다른 탭 · 아직 못 받음) 그 항목을 뺀다 ·
//   허브 공지 수는 로그인했을 때만(useAuthWaiting — 로그인 안 하면 셀 수 없다 · 0 이 아니라 뺀다).
import type { LiveStatus } from '../live/changes';
import type { MainData } from '../components/main/mainData';
import { lockRows, waitingItems, type AgentRow } from '../components/main/mainView';
import { t } from '../i18n';

/** 워크스페이스 목록(REST)이 닿았나 — 아직 모름 · 닿음 · 못 닿음(live/workspaceList.ts 의 onList · onDown · onBack) */
export type RestReach = 'unknown' | 'ok' | 'down';
export type HubLink = 'online' | 'connecting' | 'offline';

/**
 * 결정 ③(소유자 11-14 · 구현대로) — 허브 연결(새 요청 없이 대시보드가 이미 가진 신호 둘).
 *   끊김 = REST 가 못 닿았다(워크스페이스 목록 — 60초 안전망 + 바뀜마다 · 실패면 2 ~ 30초로 다시) ·
 *          또는 변경 스트림(/sse/monitor)이 오류로 닫혔다(REST 가 한 번 닿은 뒤 — 허브가 죽었거나 프록시 502)
 *   연결됨 = 스트림이 열려 있다 · 또는 다시 여는 중인데 REST 는 닿는다(워크스페이스를 바꿀 때마다 잠깐 다시 연다 — 깜빡이지 않게)
 *   연결 중 = 그 밖(처음 열 때 — 아직 아무것도 모른다 · "끊김"으로 번쩍이지 않게)
 * 스트림이 조용히 죽은 경우(프록시가 쥔 채 — hub-ui/CLAUDE.md "허브 부재")는 REST 안전망(60초) · 감시(75초 + 15초)가 먼저 잡는다.
 */
export function hubLink(sse: LiveStatus, rest: RestReach): HubLink {
  if (rest === 'down') return 'offline';
  if (sse === 'connected') return 'online';
  if (sse === 'connecting') return rest === 'ok' ? 'online' : 'connecting';
  return rest === 'ok' ? 'offline' : 'connecting';
}

export type StatusKey = 'link' | 'waiting' | 'offline' | 'notices' | 'workspace' | 'date';
export interface StatusItem {
  key: StatusKey;
  text: string;
}

/** 왼쪽 항목 상한(기획 "4개 이내") — 연결 + 셋 */
export const LEFT_MAX = 4;

export interface StatusInput {
  link: HubLink;
  /** Flow 탭의 자료 — 다른 탭이면 null */
  flow: Pick<MainData, 'agents' | 'now' | 'machines' | 'history'> | null;
  /** 위 막대의 선택값(Flow 의 워크스페이스 고르기) */
  workspace: string | null;
  /** 허브 공지 = 승인을 기다리는 요청 + 열린 허브 알림(접속 기기 배지와 같은 수) · 로그인 안 했으면 null */
  notices: number | null;
  nowMs: number;
}

/** 대기 건수 = Flow "지금 기다리는 것" 목록의 줄 수(같은 함수 — 질문 30분 · 머신 잠금 포함 · 7일 넘어 접은 인계는 뺀다) */
export function waitingCount(
  f: Pick<MainData, 'now' | 'machines'>,
  ws: string | null,
  nowMs: number,
): number {
  return waitingItems(f.now, lockRows(f.machines, ws), ws, nowMs).items.length;
}

/** 꺼진 에이전트 = 왼쪽 에이전트 목록에서 online 이 아닌 것(목록이 흐리게 그리는 것과 같은 기준) */
export function offlineAgentCount(agents: readonly Pick<AgentRow, 'status'>[]): number {
  return agents.filter((a) => a.status !== 'online').length;
}

export function statusItems(i: StatusInput): { left: StatusItem[]; right: StatusItem[] } {
  const L = t().frame.status;
  const f = i.flow;
  const left: StatusItem[] = [{ key: 'link', text: L.link[i.link] }];
  if (f?.now) left.push({ key: 'waiting', text: L.waiting(waitingCount(f, i.workspace, i.nowMs)) });
  if (f?.agents) left.push({ key: 'offline', text: L.offlineAgents(offlineAgentCount(f.agents)) });
  if (i.notices !== null) left.push({ key: 'notices', text: L.notices(i.notices) });
  const right: StatusItem[] = [];
  if (f && i.workspace) right.push({ key: 'workspace', text: i.workspace });
  if (f?.history)
    right.push({
      key: 'date',
      text: `${f.history.date}${f.history.today ? t().main.page.todayMark : ''}`,
    });
  return { left, right };
}
