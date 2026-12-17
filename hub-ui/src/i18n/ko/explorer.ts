// 한국어 사전 — Explorer 탭(components/explorer/*)
// 이미 영어인 이름표(Conversation · Context · Handoffs · no messages · created: …)는 화면에 그대로 둔다.
import { fmtNum } from '../format';

export const explorer = {
  /** 워크스페이스 카드(WorkspaceCardList.tsx — Reports · Files · Guides 탭도 쓴다) */
  workspaces: {
    loadFail: '워크스페이스 조회 실패',
    loading: '로딩 중…',
    empty: '등록된 워크스페이스가 없습니다.',
    noDescription: '설명 없음',
  },
  /** 에이전트 카드(AgentCardList.tsx) */
  agents: {
    loadFail: '에이전트 조회 실패',
    loading: '로딩 중…',
    empty: '등록된 에이전트가 없습니다.',
    roleTitle: (role: string) => `역할(role): ${role} — 인계/보고는 이 role 앞으로 전달·수령됩니다`,
    unreadTitle: (n: number) => `수신했지만 안 읽은(pending) 메시지 ${n}건`,
    unread: (n: number) => `✉️ 안읽음 ${n}`,
    /** 미확인(active) 인계 배지 설명 — role = 그 에이전트의 role */
    activeTitle: (role: string, n: number) =>
      `role '${role}' 앞으로 온 미확인(active) 인계 ${n}건 — ack 필요`,
    active: (n: number) => `📥 미확인 ${n}`,
    ackedTitle: (role: string, n: number) => `role '${role}'가 확인(ack)한 인계 ${n}건`,
    acked: (n: number) => `✓ 확인 ${n}`,
    onlineTitle: 'online — 최근 1시간 내 활동 있음',
    offlineTitle: 'offline — 1시간 이상 활동 없음 (자동 전환)',
    /** 마지막 메시지 종류(코드 이름) → 설명 */
    typeDesc: {
      notify: 'notify — 단순 알림 (응답 의무 없음)',
      question: 'question — 질문 (상대의 답변을 기대)',
      answer: 'answer — 답변 (질문에 대한 회신)',
      context: 'context — 자료/컨텍스트 공유',
    },
    noMessagesTitle: '이 에이전트가 주고받은 메시지가 아직 없습니다',
    sentTitle: '마지막 메시지를 이 에이전트가 발신함 (↗ sent)',
    recvTitle: '마지막 메시지를 이 에이전트가 수신함 (↙ recv)',
    /** desc = typeDesc 의 설명(모르는 종류면 코드 이름) */
    typeTitle: (desc: string) => `마지막 메시지 종류 — ${desc}`,
    pendingTitle: '수신측이 아직 안 읽음 (pending)',
    readTitle: '수신측이 읽음 (read)',
    repliedTitle: '수신측이 답장함 (replied)',
    /** 그 밖의 받는 쪽 상태(코드 이름) */
    statusTitle: (status: string) => `수신측 상태: ${status}`,
  },
  /** 에이전트 상세 — 대화 · Context · Handoffs · 팝업(AgentDetail.tsx) */
  detail: {
    convFail: '대화 조회 실패',
    /** 대화가 서버 상한에서 잘렸을 때 머리 — 뒤에 굵은 수 */
    recent: '· 최근',
    capTitle: (limit: number) => `서버 상한 ${limit}건`,
    cut: '(잘림)',
    liveTitle: '허브의 변경 이벤트로 바로 갱신 · 이벤트가 끊겨도 60초마다',
    loading: '로딩 중…',
    noMessages: '주고받은 메시지가 없습니다.',
    noContext: '공유 컨텍스트가 없습니다.',
    noRole: '이 에이전트는 role이 없어 인계 대상이 아닙니다.',
    /** {role} = role 이름(강조) */
    noEntries: 'role {role} 앞으로 온 인계/보고가 없습니다.',
    /** 접힌 지난 기록 — 위에 펼쳐 두는 기준 */
    foldTitle: (days: number, minRecent: number) =>
      `진행 중 · 최근 ${days}일 · 최근 ${minRecent}건은 위에 펼쳐 둡니다`,
    /** since = 날짜(YYYY-MM-DD) */
    foldHead: (since: string, n: number) =>
      `지난 기록 · ${since} 이전에 끝난 것 ${fmtNum(n)}건 · 월별`,
    /** 달 서랍의 건수 */
    monthCount: (n: number) => `${n}건`,
    monthLoading: '불러오는 중…',
    monthFail: '이 달을 불러오지 못했습니다',
    rawToggleTitle: '렌더링 / 원본 전환',
    bodyLoading: '본문을 불러오는 중…',
    bodyFail: '본문을 못 불러왔습니다 — 닫고 다시 열어 보세요.',
  },
  /** 항목 번호를 쓴 인계의 항목(components/entries/EntryItems.tsx — Flow 의 본문 칸도 쓴다) */
  items: {
    /** 앞 인계에서 이어 온 항목 — 글이 있는 인계 번호 */
    carried: (entry: number) => `← #${entry} 에서 이어 옴`,
    turnTitle: '누구 차례인가 — 인계를 쓴 쪽이 적은 값(사용자의 승인이 아니다)',
    turnUser: '사용자 차례',
    turnReceiver: '이어받는 쪽 차례',
    turnOther: (who: string) => `${who} 차례`,
    now: (line: string) => `지금 — ${line}`,
    ask: (line: string) => `물음 — ${line}`,
    closes: (ids: string) => `끝냄 — ${ids}`,
    /** 앞 인계와 견준 한 줄(열린 항목만 · previous = 앞 인계 번호 · 없으면 null) */
    changes: (previous: number | null, fresh: number, updated: number, same: number, closed: number) =>
      `${previous === null ? '첫 인계' : `앞 인계 #${previous} 와 견주면`} — 새 ${fresh} · 바뀜 ${updated} · 그대로 ${same} · 닫힘 ${closed}`,
    /** 잇지도 닫지도 않은 항목 */
    missing: (n: number, ids: string) => ` · 이어지지 않음 ${n} (${ids})`,
  },
  /** 메시지 본문 접기(MessageContent.tsx — 메인 화면 본문 칸도 쓴다) */
  message: {
    collapse: '▲ 접기',
    expand: '▼ 더 보기',
  },
};
