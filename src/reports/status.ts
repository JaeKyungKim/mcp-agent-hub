// 리포트 상태 — 판정 규칙(순수 함수 · DB·시계·env 없음 · 2026-10-15 소유자 결정 "추천대로").
//
// 왜: 상태 칸이 "종료" 하나뿐이라 에이전트들이 제목·태그에 상태를 글로 적어 왔다(라이브 최신본 418 중 확정 11 · 초안 11 ·
//     보류 8 · 결정 대기 6 · 철회 4 · 폐기 2 · "→ /reports/155 통합, deprecated" 1). 글이라 거를 수 없고, 옛 주소로 들어온
//     사람은 그 문서가 폐기·철회됐는지 알 길이 없었다.
//
// 이 파일이 **유일한 정본**이다 — 상태 이름 · 한글 이름 · 기본 목록에서 숨기나 · 누가 정하나 · 필수 칸 · 열 때 띠 문구.
// 서비스(status-store.ts) · MCP 툴 · REST · 대시보드(GET /reports/status-states 로 받아 간다)가 전부 이 표를 쓴다.
// ⛔ 화면이나 다른 파일에서 이 규칙을 다시 짜지 마라(머신 잠금 rules.ts 와 같은 결).
//
// 규칙의 뼈대:
//  • 상태는 (워크스페이스, name) 에 붙고 **정할 때의 최신 판에 묶인다** — 새 판이 오면 풀린다(옛 종료 규칙 그대로).
//    풀린 것은 지우지 않고 "판 #N 기준이었다"(lapsed)로 보인다 — 확정 뒤 새 판 = 다시 확인할 것.
//  • 주소(/reports/:id)는 상태와 무관하게 늘 열린다. 상태는 숨기는 게 아니라 **알리는** 것이다(열면 머리에 띠).
//  • 에이전트는 확정·종료를 못 정하고, 사용자가 정한 확정·종료를 못 바꾼다 — 단 **철회는 언제나** 된다(틀린 내용을
//    알리는 길을 막으면 안 된다).

import { DAY_MS } from '../util/time-units';
import { isDay } from '../util/local-time';
import { tr } from '../i18n';

export const REPORT_STATES = [
  'draft',
  'awaiting_decision',
  'on_hold',
  'confirmed',
  'closed',
  'transferred',
  'superseded',
  'discarded',
  'retracted',
] as const;
export type ReportState = (typeof REPORT_STATES)[number];
/** 상태를 지울 때(= 진행으로 되돌릴 때) 쓰는 값. 저장되지 않는다. */
export const CLEAR_STATE = 'active' as const;

export type StatusField = 'reason' | 'target' | 'decider' | 'review_at';
export type Tone = 'info' | 'warn' | 'ok' | 'muted' | 'danger';

export interface StateSpec {
  state: ReportState;
  label: string;
  meaning: string;
  tone: Tone;
  /** 기본 목록(list_reports · 대시보드)에서 숨기나 — 주소로는 늘 열린다. */
  hidden: boolean;
  /** 에이전트가 MCP(set_report_status)로 정할 수 있나. false = 사용자만(대시보드). */
  agent: boolean;
  requires: StatusField[];
  /** requires 밖에서 받아 주는 칸. 여기 없는 칸을 주면 거절한다(조용히 버리지 않는다). */
  optional: StatusField[];
}

// 이름 · 뜻은 getter — 읽는 순간의 언어(tr · src/i18n): 툴 응답은 허브 언어 · REST 줄은 요청 언어 · 읽는 쪽 코드는 그대로 .label
export const STATE_SPECS: Record<ReportState, StateSpec> = {
  draft: {
    state: 'draft',
    get label() {
      return tr`초안`;
    },
    get meaning() {
      return tr`아직 고치는 중 — 인용하지 말 것`;
    },
    tone: 'info',
    hidden: false,
    agent: true,
    requires: [],
    optional: ['reason'],
  },
  awaiting_decision: {
    state: 'awaiting_decision',
    get label() {
      return tr`결정 대기`;
    },
    get meaning() {
      return tr`누군가 정해야 다음으로 간다`;
    },
    tone: 'warn',
    hidden: false,
    agent: true,
    requires: ['decider'],
    optional: ['reason'],
  },
  on_hold: {
    state: 'on_hold',
    get label() {
      return tr`보류`;
    },
    get meaning() {
      return tr`멈춤 — 다시 볼 조건·날`;
    },
    tone: 'warn',
    hidden: false,
    agent: true,
    requires: ['reason'],
    optional: ['review_at'],
  },
  confirmed: {
    state: 'confirmed',
    get label() {
      return tr`확정`;
    },
    get meaning() {
      return tr`이 판이 승인된 최종본`;
    },
    tone: 'ok',
    hidden: false,
    agent: false,
    requires: [],
    optional: ['reason'],
  },
  closed: {
    state: 'closed',
    get label() {
      return tr`종료`;
    },
    get meaning() {
      return tr`끝난 일 — 목록에서 접는다`;
    },
    tone: 'muted',
    hidden: true,
    agent: false,
    requires: [],
    optional: ['reason'],
  },
  transferred: {
    state: 'transferred',
    get label() {
      return tr`이관`;
    },
    get meaning() {
      return tr`다른 곳에서 이어 간다`;
    },
    tone: 'muted',
    hidden: true,
    agent: true,
    requires: ['target'],
    optional: ['reason'],
  },
  superseded: {
    state: 'superseded',
    get label() {
      return tr`대체`;
    },
    get meaning() {
      return tr`새 리포트가 이 내용을 이어받았다`;
    },
    tone: 'muted',
    hidden: true,
    agent: true,
    requires: ['target'],
    optional: ['reason'],
  },
  discarded: {
    state: 'discarded',
    get label() {
      return tr`폐기`;
    },
    get meaning() {
      return tr`하지 않기로 한 안·계획`;
    },
    tone: 'muted',
    hidden: true,
    agent: true,
    requires: ['reason'],
    optional: ['target'],
  },
  retracted: {
    state: 'retracted',
    get label() {
      return tr`철회`;
    },
    get meaning() {
      return tr`내용이 틀렸다 — 믿지 말 것`;
    },
    tone: 'danger',
    hidden: true,
    agent: true,
    requires: ['reason'],
    optional: ['target'],
  },
};

export const HIDDEN_STATES: ReportState[] = REPORT_STATES.filter((s) => STATE_SPECS[s].hidden);
/** 사용자(대시보드)만 정하는 상태. 에이전트는 이 상태를 바꾸지도 못한다 — 철회만 예외. */
export const USER_ONLY_STATES: ReportState[] = REPORT_STATES.filter((s) => !STATE_SPECS[s].agent);
/** 등록(register_report) 때 저자가 밝힐 수 있는 상태 — 판마다 다시 밝히는 것들. */
export const REGISTER_STATES = ['draft', 'awaiting_decision'] as const;
/** 새 판이 N일째 없으면 "멈춤?" 배지(초안·결정 대기·보류). 저장하지 않고 읽을 때 센다. */
export const STALL_DAYS = 14;
const STALLABLE: ReportState[] = ['draft', 'awaiting_decision', 'on_hold'];

export const FIELD_MAX: Record<StatusField, number> = {
  reason: 1000,
  target: 300,
  decider: 100,
  review_at: 10,
};

export const isReportState = (s: unknown): s is ReportState =>
  typeof s === 'string' && (REPORT_STATES as readonly string[]).includes(s);

export interface StatusInput {
  state: string;
  reason?: string | null;
  target?: string | null;
  decider?: string | null;
  review_at?: string | null;
}
export interface Normalized {
  /** null = 상태 지우기(진행으로) */
  state: ReportState | null;
  reason: string | null;
  target: string | null;
  decider: string | null;
  review_at: string | null;
}
export type Actor = 'agent' | 'user';
export type Judged = { ok: true; value: Normalized } | { ok: false; code: string; message: string };

const clean = (v: string | null | undefined) => {
  if (v == null) return null;
  const t = String(v).trim();
  return t ? t : null;
};
// 달력에 있는 날인가 — 정본 = src/util/local-time.ts(머신 기간 이력 · 기술 검토일과 같은 함수 · 리포트 #2211 리포트-7)

/**
 * 바꿔도 되나 · 칸이 맞나. `current` = 지금 **유효한** 상태(풀린 것은 null).
 * 통과하면 저장할 모양으로 다듬어 돌려준다(빈 문자열 → null).
 */
export function judgeStatusChange(
  input: StatusInput,
  actor: Actor,
  current: ReportState | null,
): Judged {
  const raw = String(input.state ?? '').trim();
  const fields: Normalized = {
    state: null,
    reason: clean(input.reason),
    target: clean(input.target),
    decider: clean(input.decider),
    review_at: clean(input.review_at),
  };
  if (raw !== CLEAR_STATE && !isReportState(raw)) {
    return {
      ok: false,
      code: 'invalid_state',
      message: tr`상태는 ${REPORT_STATES.join(' · ')} 또는 ${CLEAR_STATE}(상태 지우기) 중 하나입니다.`,
    };
  }
  const next: ReportState | null = raw === CLEAR_STATE ? null : (raw as ReportState);

  if (actor === 'agent') {
    if (next && !STATE_SPECS[next].agent) {
      return {
        ok: false,
        code: 'status_user_only',
        message: tr`'${STATE_SPECS[next].label}'은(는) 사용자만 정합니다(대시보드 Reports 탭). 에이전트는 결정 대기로 올려 사용자에게 넘기세요.`,
      };
    }
    if (current && USER_ONLY_STATES.includes(current) && next !== 'retracted') {
      return {
        ok: false,
        code: 'status_set_by_user',
        message: tr`지금 상태 '${STATE_SPECS[current].label}'은(는) 사용자가 정한 것이라 에이전트가 바꾸지 못합니다(철회만 예외). 새 작업이면 같은 name 으로 새 판을 등록하세요 — 그 상태는 새 판에서 풀립니다.`,
      };
    }
  }

  if (next === null) {
    const given = (Object.keys(fields) as (keyof Normalized)[]).filter(
      (k) => k !== 'state' && fields[k] !== null,
    );
    if (given.length) {
      return {
        ok: false,
        code: 'field_not_for_state',
        message: tr`상태를 지울 때는 ${given.join(' · ')} 를 주지 않습니다.`,
      };
    }
    return { ok: true, value: fields };
  }

  const spec = STATE_SPECS[next];
  for (const f of spec.requires) {
    if (fields[f] === null) {
      return {
        ok: false,
        code: `missing_${f}`,
        message: tr`'${spec.label}'에는 ${FIELD_HINT[f]} 이(가) 필요합니다.`,
      };
    }
  }
  const allowed = new Set<StatusField>([...spec.requires, ...spec.optional]);
  for (const f of ['reason', 'target', 'decider', 'review_at'] as StatusField[]) {
    if (fields[f] !== null && !allowed.has(f)) {
      return {
        ok: false,
        code: 'field_not_for_state',
        message: tr`'${spec.label}'에는 ${f} 를 받지 않습니다 — 받는 칸: ${[...allowed].join(' · ') || tr`없음`}.`,
      };
    }
    const v = fields[f];
    if (v !== null && v.length > FIELD_MAX[f]) {
      return {
        ok: false,
        code: 'field_too_long',
        message: tr`${f} 는 ${FIELD_MAX[f]}자까지입니다(${v.length}자).`,
      };
    }
  }
  if (fields.review_at !== null && !isDay(fields.review_at)) {
    return {
      ok: false,
      code: 'invalid_review_at',
      message: tr`review_at 은 YYYY-MM-DD 날짜입니다(예: 2026-10-30).`,
    };
  }
  return { ok: true, value: { ...fields, state: next } };
}

const FIELD_HINT: Record<StatusField, string> = {
  get reason() {
    return tr`reason(이유)`;
  },
  get target() {
    return tr`target(갈 곳 — 이관은 어디든 · 대체는 같은 워크스페이스의 리포트 name)`;
  },
  get decider() {
    return tr`decider(누가 정하나 — 'user' 또는 role·에이전트 ID)`;
  },
  get review_at() {
    return tr`review_at(다시 볼 날 YYYY-MM-DD)`;
  },
};

export interface StatusView {
  state: ReportState;
  reason: string | null;
  target: string | null;
  decider: string | null;
  review_at: string | null;
  at_report_id: number;
}

/** 열 때 머리에 실을 한 문장(get_report · 대시보드 띠 · 검색 결과). */
export function statusNotice(s: StatusView): string {
  const spec = STATE_SPECS[s.state];
  const why = s.reason ? tr` 이유: ${s.reason}.` : '';
  switch (s.state) {
    case 'draft':
      return tr`초안 — 아직 고치는 중이라 인용하지 마세요.${why}`;
    case 'awaiting_decision':
      return tr`결정 대기 — ${s.decider} 가 정해야 다음으로 갑니다.${why}`;
    case 'on_hold':
      return tr`보류 —${why}${s.review_at ? tr` 다시 볼 날: ${s.review_at}.` : ''}`;
    case 'confirmed':
      return tr`확정 — 판 #${s.at_report_id} 이 승인된 최종본입니다.${why}`;
    case 'closed':
      return tr`종료 — 끝난 일입니다.${why}`;
    case 'transferred':
      return tr`이관됨 — 이어 가는 곳: ${s.target}.${why}`;
    case 'superseded':
      return tr`대체됨 — 이 내용은 리포트 '${s.target}' 가 이어받았습니다(get_report(workspace, name="${s.target}")).${why}`;
    case 'discarded':
      return tr`폐기됨 — 하지 않기로 한 안입니다.${why}${s.target ? tr` 대신 볼 곳: ${s.target}.` : ''}`;
    case 'retracted':
      return tr`⚠️ 철회됨 — 이 내용을 믿지 마세요.${why}${s.target ? tr` 바른 곳: ${s.target}.` : ''}`;
    default:
      return spec.label;
  }
}

/** 새 판으로 풀린 상태 — 확정은 "다시 확인할 것", 나머지는 "새 판으로 풀렸다". */
export function lapsedNotice(state: ReportState, atReportId: number): string {
  const label = STATE_SPECS[state].label;
  return state === 'confirmed'
    ? tr`확정은 판 #${atReportId} 기준이었고 그 뒤 새 판이 올라왔습니다 — 다시 확인이 필요합니다.`
    : tr`판 #${atReportId} 기준 '${label}'였는데 그 뒤 새 판이 올라와 풀렸습니다.`;
}

/**
 * 읽을 때 세는 표시(저장하지 않는다 — tech 의 review_overdue 와 같은 결).
 * stalled = 초안·결정 대기·보류인데 마지막 판과 상태를 정한 때 중 늦은 쪽에서 STALL_DAYS 넘게 지났다.
 * reviewOverdue = 보류의 다시 볼 날이 오늘(허브 현지 날짜)보다 앞이다.
 */
export function statusFlags(
  s: { state: ReportState | null; review_at: string | null; set_at: string | null },
  latestCreatedAt: string | null,
  nowMs: number,
  todayLocal: string,
): { stalled: boolean; reviewOverdue: boolean } {
  if (!s.state) return { stalled: false, reviewOverdue: false };
  const ms = (v: string | null) => {
    if (!v) return NaN;
    const iso = /[zZ]$|[+-]\d\d:\d\d$/.test(v) ? v : `${v.replace(' ', 'T')}Z`;
    return Date.parse(iso);
  };
  const last = Math.max(...[ms(latestCreatedAt), ms(s.set_at)].filter((x) => Number.isFinite(x)));
  const stalled =
    STALLABLE.includes(s.state) && Number.isFinite(last) && nowMs - last > STALL_DAYS * DAY_MS;
  const reviewOverdue = s.state === 'on_hold' && !!s.review_at && s.review_at < todayLocal;
  return { stalled, reviewOverdue };
}

/** 대시보드·툴 설명이 받아 가는 표(REST GET /reports/status-states). */
export function stateCatalog() {
  return {
    // 사본(이름 · 뜻 getter 를 지금 언어의 글로 펼친다 — 표 객체를 응답으로 넘기면 직렬화 겹이 그 칸에 쓰려다 던진다)
    states: REPORT_STATES.map((s) => ({ ...STATE_SPECS[s] })),
    clear: CLEAR_STATE,
    hidden: HIDDEN_STATES,
    userOnly: USER_ONLY_STATES,
    registerStates: [...REGISTER_STATES],
    stallDays: STALL_DAYS,
    fieldMax: FIELD_MAX,
  };
}

/** 툴 설명에 넣을 한 줄 목록 — 설명과 규칙이 갈라지지 않게 표에서 만든다. */
export function statesForDescription(onlyAgent: boolean): string {
  return REPORT_STATES.filter((s) => !onlyAgent || STATE_SPECS[s].agent)
    .map((s) => {
      const sp = STATE_SPECS[s];
      const need = sp.requires.length ? tr` · 필수 ${sp.requires.join('·')}` : '';
      return `${s}(${sp.label} — ${sp.meaning}${need})`;
    })
    .join(' / ');
}
