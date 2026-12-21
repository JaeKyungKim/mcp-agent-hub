// 한국어 사전 — Flow 탭 메인 화면(components/main/* · AgentList)
export const main = {
  /** mainView.ts — 시간 글 · 지금 기다리는 것 · 히스토리 한 줄 · 줄기 줄(순수 함수) */
  view: {
    // ── 그 시각부터 지금까지(ageText) ──
    justNow: '방금',
    ageMin: (m: number) => `${m}분째`,
    ageHour: (h: number) => `${h}시간째`,
    ageDay: (d: number) => `${d}일째`,
    // ── 두 시각 사이(spanText) ──
    spanUnderMin: '1분 미만',
    spanMin: (m: number) => `${m}분`,
    spanHourMin: (h: number, m: number) => `${h}시간 ${m}분`,
    spanHour: (h: number) => `${h}시간`,
    spanDayHour: (d: number, h: number) => `${d}일 ${h}시간`,
    spanDay: (d: number) => `${d}일`,
    // ── 지금 기다리는 것(waitingItems) ──
    question: (id: number) => `질문 #${id}`,
    /** 다른 워크스페이스에서 온 DM — 기다림 줄 · 히스토리 한 줄 */
    dmFrom: (ws: string) => `${ws} 에서 온 DM`,
    handoff: (id: number, role: string) => `인계 #${id} → ${role}`,
    /** 인계 줄 — 보낸 쪽 · 안 받은 지 얼마(age = "N분째") */
    handoffWaiting: (who: string, age: string) => `${who} · 안 받음 ${age}`,
    offline: (agents: number, messages: number) =>
      `꺼진 에이전트 ${agents}곳에 쌓인 메시지 ${messages}통`,
    machine: (name: string) => `머신 ${name}`,
    /** 머신 줄 — 쥔 쪽 하나(held = 쥔 시간) */
    holder: (who: string, mode: string, held: string) => `${who}(${mode}) 쥔 ${held}`,
    queue: (n: number) => `줄 ${n}`,
    /** 결정 대기 리포트 — ⚠️ 이름 = 서버 상태 표의 awaiting_decision 이름(시험 main-view 가 대조 · 표를 받기 전에도 뜬다) */
    awaiting: (title: string) => `결정 대기 「${title}」`,
    /** 결정 대기 줄 끝 — 앞 " · " 포함 */
    decider: (who: string) => ` · 정할 쪽 ${who}`,
    /** 정할 쪽 · 상태를 바꾼 쪽이 사용자(user)일 때 */
    user: '사용자',
    // ── 히스토리 한 줄(lineText) ──
    /** 메시지가 워크스페이스를 넘었다(다른 워크스페이스에서 온 DM 이 아닌 넘음) — 앞 " · " 포함 */
    crossWs: ' · 워크스페이스 넘음',
    notice: (sender: string, to: string) => `허브 알림(${sender}) → ${to}`,
    /** 허브 알림을 받은 에이전트 수(하나가 아닐 때) */
    agentsN: (n: number) => `${n} 에이전트`,
    report: (who: string, title: string) => `${who} 리포트 「${title}」`,
    reportVersion: (who: string, title: string, v: number) => `${who} 리포트 「${title}」 ${v}판`,
    reportStatus: (name: string, before: string, after: string) =>
      `리포트 ${name} 상태 ${before} → ${after}`,
    /** 상태 없음(= 진행 · 서버 CLEAR_STATE 'active') */
    noState: '진행',
    viaDashboard: '(대시보드)',
    /** 엔트리 종류 — 한 줄 안의 낱말 */
    handoffWord: '인계',
    reportWord: '보고',
    entry: (who: string, kind: string, id: number, role: string) =>
      `${who} ${kind} #${id} → ${role}`,
    entryAck: (who: string, kind: string, id: number, role: string) =>
      `${who} ${kind} #${id} 받음(${role})`,
    machineLine: (who: string, machine: string, mode: string) => `${who} 머신 ${machine}(${mode})`,
    // 잠금 줄의 덧붙임 셋 — 앞 " · " 포함
    /** 앞 날에 잡혀 그날까지 이어진 잠금 */
    carried: ' · 앞 날부터',
    extended: (n: number) => ` · 연장 ${n}`,
    held: (span: string) => ` · 쥔 ${span}`,
    file: (who: string, name: string, v: number) => `${who} 파일 「${name}」 ${v}판`,
    /** 범위 = 자신만(agent) 인 파일 */
    filePrivate: (who: string, name: string, v: number) => `${who} 파일 「${name}」 ${v}판(자신만)`,
    agentJoined: (who: string) => `${who} 등록`,
    /** what = 바뀜 · 덮어씀 …(contextWhat) */
    context: (key: string, what: string) => `컨텍스트 「${key}」 ${what}(누가 = 기록 없음)`,
    /** commit = 커밋(모르면 commitUnknown) */
    hubStart: (commit: string) => `허브 시작 · ${commit}`,
    commitUnknown: '커밋 모름',
    /** 커밋 바로 뒤에 붙는다 */
    dirty: '(커밋 안 된 변경)',
    /** 기동 방식 bundle(묶은 판 · src/boot/live-bundle.cjs) */
    bundle: '묶은 판',
    /** 지난 살아 있음부터 기동까지 — 앞 " · " 포함 */
    downFor: (span: string) => ` · 약 ${span} 꺼져 있었음(5분 단위)`,
    migration: (name: string) => `DB 이동 적용 · ${name}`,
    // ── 이름표(키 = 서버 값) ──
    /** 메시지 종류(send_message 의 type) — DetailPanel 도 같은 표 */
    typeLabel: { notify: '알림', question: '질문', answer: '답', context: '맥락' },
    /** 허브 알림 발신 — ⚠️ 서버 src/messaging/system.ts 의 이름과 같은 글(시험 main-view 가 대조) */
    senderLabel: { 'hub:tools': '도구 바뀜', 'hub:machines': '머신 잠금', 'hub:kanban': '칸반' },
    contextWhat: { changed: '바뀜', overwritten: '덮어씀', patched: '고침', deleted: '지움' },
    /** 히스토리 종류(서버 HistoryLine 의 kind 전부) */
    kindLabel: {
      message: '메시지',
      notice: '허브 알림',
      report: '리포트',
      report_status: '리포트 상태',
      entry: '인계',
      entry_ack: '인계 받음',
      machine: '머신 잠금',
      file: '파일',
      agent: '등록',
      context: '컨텍스트',
      hub_boot: '허브 기동',
      migration: 'DB 이동',
    },
    // ── 줄기 줄(threadSummary) ──
    /** 사람 셋 넘으면 — names = 앞 셋 · more = 나머지 수 */
    peopleMore: (names: string, more: number) => `${names} 외 ${more}`,
    firstReply: (span: string) => `첫 답까지 ${span}`,
    /** 앞 날의 메시지 #id 에 단 답들의 줄기 */
    continues: (id: number) => `#${id} 에 이어짐`,
    noReplyYet: '아직 답 없음',
    msgCount: (n: number) => `${n}통`,
    /** reply = 첫 답까지 · 이어짐 · 아직 답 없음 */
    msgCountReply: (n: number, reply: string) => `${n}통 · ${reply}`,
  },
  /** MainPage.tsx — 세 칸(지금 기다리는 것 · 대화 줄기 · 실행 히스토리) */
  page: {
    /** 폰 — 맨 아래 접은 에이전트 목록 */
    agents: (n: number) => `에이전트 ${n}`,
    /** 기다리는 것 한 줄의 종류 배지(KIND_WORD) */
    kindWord: { question: '질문', handoff: '인계', offline: '꺼짐', lock: '잠금', report: '결정' },
    /** 맨 위 — 모든 워크스페이스에서 사용자가 정할 것(UserWaitingPanel.tsx) */
    waitingTitle: '내가 정할 것',
    waitingHint: (workspaces: number) => `결정 대기 리포트 · 칸반 카드 · 워크스페이스 ${workspaces}곳 · 오래된 순서`,
    /** 내가 정할 것 — 칸반 카드 줄의 배지 */
    waitingCard: '칸반',
    nowTitle: '지금 기다리는 것',
    /** min = 서버가 준 질문 기준(questionAfterMinutes) */
    nowHint: (min: number) => `오래 기다린 순서 · 질문은 ${min}분 뒤부터 · 7일`,
    loading: '불러오는 중…',
    nothingWaiting: '기다리는 것 없음',
    folded: (n: number) => `7일 넘은 안 받은 인계 ${n} — 접음(Explorer 의 Handoffs 에서)`,
    threadsTitle: '대화 줄기',
    /** 날짜 뒤 — 그날이 오늘이면(앞 공백 포함) */
    todayMark: ' 오늘',
    /** 히스토리 — 오늘로 돌아가는 단추 */
    today: '오늘',
    /** date = 날짜(+ todayMark) */
    threadsMeta: (date: string, threads: number, messages: number) =>
      `${date} · ${threads}줄기 · ${messages}통`,
    openCount: (n: number) => `열림 ${n}`,
    noMessages: '그날 메시지 없음',
    /** 줄기 배지 — 답 없는 질문이 있다 / 없다 */
    open: '열림',
    closed: '닫힘',
    historyTitle: '실행 히스토리',
    prevDay: '앞 날',
    nextDay: '다음 날',
    narrow: '좁게',
    wide: '크게 보기',
    kind: '종류',
    kindAll: '종류 전부',
    actor: '누가',
    actorAll: '누가 전부',
    lineCount: (n: number) => `${n}줄`,
    noEvents: '그날 일어난 일 없음',
    /** 뒤에 읽지 못한 재료가 이어질 수 있다(끝 " · " 포함) */
    truncated: '줄이 많아 앞쪽(새것) 줄만 실었다 · ',
    skipped: (names: string) => `읽지 못한 재료: ${names}`,
  },
  /** DetailPanel.tsx — 누른 항목의 본문 */
  detail: {
    titleMessage: (id: number) => `메시지 #${id}`,
    titleThread: (id: number) => `대화 줄기 #${id}`,
    titleEntry: (id: number) => `인계 #${id}`,
    titleContext: (key: string) => `컨텍스트 「${key}」`,
    forbidden: '다른 워크스페이스의 것입니다.',
    notFound: '없습니다(지워졌거나 줄기에 들지 않는 허브 알림).',
    loadFailed: '본문을 못 불러왔습니다 — 닫고 다시 열어 보세요.',
    panel: '누른 항목',
    bodyNote: '본문 · 읽음 처리 없음',
    close: '닫기',
    loading: '불러오는 중…',
    threadMeta: (date: string, n: number) => `${date} · ${n}통`,
    // threadMeta 뒤 — 앞 " · " 포함
    openQuestion: ' · 답 없는 질문 있음',
    trimmed: ' · 오래된 것은 줄였다',
    fromPrevDay: '앞 날에서 이어짐',
    /** at = 바뀐 시각(없으면 —) */
    contextNow: (at: string) => `지금 값 · ${at} · 그때 값(스냅샷)은 여기 없다`,
    noValue: '(값 없음)',
    replyTo: (id: number) => `↳ 답 대상 #${id}`,
    openThread: '대화 줄기 보기 →',
    /** 엔트리 종류 배지 */
    handoff: '인계',
    report: '보고',
    ackedBy: (who: string) => `받음 ${who}`,
    decided: '정한 것',
    pending: '남은 것',
    next: '다음',
  },
  /** AgentList.tsx — 왼쪽 에이전트 목록 · 표시 셋 */
  agents: {
    none: '에이전트 없음',
    questionTitle: '이 에이전트가 답할 질문이 30분 넘게 답 없이 있다',
    question: '질문 대기',
    /** 둘 이상이면 수 */
    questionN: (n: number) => `질문 대기 ${n}`,
    lockTitle: '머신 잠금을 쥐고 있다',
    lock: '잠금',
    unreadTitle: '받고 아직 안 읽은 메시지',
    unread: (n: number) => `안 읽음 ${n}`,
  },
};
