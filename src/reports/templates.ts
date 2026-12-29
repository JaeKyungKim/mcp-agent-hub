// 리포트 템플릿 · 대분류 — 규칙(순수 · DB 를 열지 않는다). 글(이름 · 한 줄 · 절 이름)은 함수 안의 tr(모듈 맨 위에서 tr 금지 · src/i18n).
// 기획 = 허브 리포트 #2785(hub-report-templates-plan 3판 · 11-22) — P1 대분류 다섯 · P2 카테고리는 문서 단위(이 파일은 템플릿 → 기본값만) ·
// P4 권장 뼈대 + 경고(막지 않는다) · P6 · P7 첫 템플릿 넷과 권장 절(순서대로 · 자유 절은 어디든 · 블록 더 넣기 자유).
//   · 템플릿 하나 = ① 권장 절(순서) ② 겉모양 기본값 ③ 빠진 절 경고. 템플릿을 고르면 대분류가 따라온다(에이전트는 하나만 고른다).
//   · ⛔ 새 블록 종류는 만들지 않는다 — 견본 넷(#2768 · #2770 · #2771 · #2772)이 지금 블록으로 그려졌다.
//   · design-report = 일반(지금 그대로 · 옛 문서의 시작점) · 목록 밖 템플릿 값은 받고(지금처럼) 경고 + 일반(거절하면 다른 팀 등록이 깨진다).
//   · 12-03: 절은 **절 사전**(SECTION_DEFS) 한 곳 — 템플릿 = 큰 뼈대(절 key 순서 · 대분류 · 겉모양)만 · 다섯째 템플릿 change-preview(변경 미리보기).
//
// ── 절 맞추기(sectionPresent) — "제목에 그 절의 낱말이 들어 있으면 있다" ─────────────────────────────────────────────
// 오탐(절이 있는데 "빠졌다"고 경고)이 적은 쪽으로 골랐다. 11-21 라이브 읽기 전용 실측(어림 분류 '높음' 문서의 최신 판 · 절 제목 +
// subTitle + conclusion 제목) — 권장 절 이름 그대로(정확) · 앞 낱말(앞) · 들어 있음(포함)을 견줬다:
//   데일리 리포트 148 — 남은 것 2 → 앞 57 → 포함 66 · 오늘 한 일 29 → 66 → 70 · 사용자 결정 23 → 93 → 93
//   스크럼 문서 62 — 지난 작업일 0 → 56 → 56 · 막힌 것 16 → 21 → 43("기다리는 것 · 막힌 것" 한 절 22) · 순서 · 메모 0 → 0 → 39
//   개발 기획서 97 — 정할 것 1 → 28 → 55 · 단계 12 → 44 → 63 · 범위 3 → 11 → 20("목표와 범위")
// 포함으로만 걸린 제목을 눈으로 본 결과 대부분 그 절이 맞았다(한 절이 둘을 덮는 꼴 · "다음 단계" · "메시지 흐름"). 그래서:
//   · 한국어 = 제목의 빈칸 · 기호 · 굵게 · 코드 표시를 뺀 글에 낱말(2자 이상)이 **들어 있으면** · 영어 = 낱말 머리에서 시작하면(복수 · -ing 허용 ·
//     "until" 이 "til" 로 걸리지 않게)
//   · 한 제목이 여러 절을 채울 수 있다(빼앗지 않는다 — 합친 절이 경고를 부르지 않게) · 순서는 경고하지 않는다(권장일 뿐)
//   · 대가 = 놓침(절이 없는데 다른 절 제목의 낱말에 걸려 경고가 안 나감 — 예: "사용자 결정 대기" 가 기다리는 것을 채움). 경고는 권장이라
//     놓침이 오탐보다 싸다(P4 — 막지 않는다).
//   · 블록이 곧 절인 것: 한눈에 = hero · 맺음 = conclusion · 구성도 = mermaid · 절차 = code(어디에 있든).
// 다시 재는 법: 라이브 DB 사본 + 어림 분류표로 이 파일의 `sectionPresent` 를 돌린다(분류표는 다른 팀 문서 이름이 들어 저장소 밖 · 소유자 로컬).
import { tr } from '../i18n';
import { BRIEF_LIMITS, type ReportTheme } from './schema';

export const REPORT_CATEGORIES = ['report', 'plan', 'design', 'ops', 'general'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const GENERAL_CATEGORY: ReportCategory = 'general';
/**
 * 고른 대분류 지우기(줄을 지워 템플릿 기본값을 따라가게) — 대시보드 PUT 의 category 값 하나(상태의 `active` 와 같은 꼴 · 11-23 소유자 A안).
 * 대분류 이름이 아니다(REPORT_CATEGORIES 에 넣지 않는다 · 분류표 글로도 읽지 않는다).
 */
export const CATEGORY_DEFAULT = 'default';
export const DEFAULT_TEMPLATE = 'design-report';

export interface SectionRule {
  key: string;
  /** 이 블록 종류가 (어디에든) 있으면 이 절이 있다고 본다 */
  blocks?: readonly string[];
  /** 한국어 낱말 — 빈칸 · 기호를 뺀 꼴(koForm) · 2자 이상 */
  ko: readonly string[];
  /** 영어 낱말 · 구 — 소문자 · 낱말 머리에서 맞춘다(enForm) */
  en: readonly string[];
  /** Only on a day that has it (nothing to ask, nothing went wrong): named in the skeleton, never reported as missing. */
  optional?: boolean;
}

export interface TemplateRule {
  id: string;
  category: ReportCategory;
  /** 권장 절 — 이 순서로 */
  sections: readonly SectionRule[];
  /** 주로 쓰는 블록(뼈대 응답에 싣는다 · 강제 아님) */
  blocks: readonly string[];
  /** 겉모양 기본값 — dark · full 은 화면 기본값이라 meta 를 채우지 않는다 · 다른 테마면 register_report 가 채운다(metaWithLook) */
  look: { theme: ReportTheme; layout: 'full' | 'plain' };
  /** 고를 수 있는 테마 */
  themes: readonly ReportTheme[];
}

// ── 절 사전(12-03 소유자 "큰 뼈대인 템플릿만 독립 · 안의 요소는 공유") ─────────────────────────────────────────────────
// 절 하나 = key · 맞추는 낱말 · 블록을 **여기 한 곳**에 적는다(기본 이름 = sectionTitles). 템플릿은 key 를 골라 순서만 정하고,
// 템플릿마다 다른 것은 이름 · 안내 글뿐(templateText — 예: 스크럼의 정할 것 = "사용자가 정할 것").
//   · 같은 뜻이면 한 절 — 뜻이 다르면 낱말이 겹쳐도 다른 절(정한 것 decided ↔ 정할 것 decisions · 한계 limits ↔ 위험 risks).
//   · 합칠 때 낱말은 합집합 — 옛 문서의 경고는 줄기만 하고 늘지 않는다(12-03 합침: 스크럼 to_decide → decisions · 변경 미리보기의 주의 ·
//     순서 · 하지 않는 것 → risks · phases · scope. 라이브 사본 대조 = 템플릿 쓰는 최신 판 43 의 경고 0 → 0).
//   · ⛔ 템플릿 안에서 절을 따로 적지 마라(같은 뜻이 두 벌이 되면 낱말이 갈라진다) — 시험이 "모든 절 = 사전의 그 객체"를 본다.
const SECTION_DEFS = {
  overview: { blocks: ['hero'], ko: ['한눈에', '요약', '개요'], en: ['at a glance', 'overview', 'summary', 'tldr', 'tl dr'] },
  // 데일리 리포트 — 옛 절 이름(정한 것 · 사용자 결정 · 다음)도 같은 절을 채운다 · 옛 "새로 안 것" · "남은 것" 은 자유 절
  asks: { blocks: ['asks'], optional: true, ko: ['확인할일', '확인이필요', '확인필요'], en: ['needs an answer', 'to confirm', 'open question'] },
  done: { ko: ['오늘한일', '한일', '오늘작업', '오늘의작업', '작업내역', '진행한일', '한작업'], en: ['done', 'did', 'completed', 'what we did', 'work done'] },
  problems: { optional: true, ko: ['문제와조치', '문제', '장애'], en: ['problem', 'issue', 'incident'] },
  checks: { blocks: ['tally'], optional: true, ko: ['검증', '시험', '확인한것'], en: ['verification', 'checks', 'tests'] },
  decided: {
    ko: ['결정기록', '정한것', '결정한것', '정함', '결정사항', '사용자결정', '사용자가정한', '사용자의결정', '소유자결정', '소유자가정한', '소유자의결정'],
    en: ['decision log', 'decided', 'decisions made', 'user decision', 'owner decision'],
  },
  next: { ko: ['다음', '내일'], en: ['next', 'tomorrow'] },
  appendix: { optional: true, ko: ['부록', '첨부'], en: ['appendix', 'attachment'] },
  // 스크럼 문서
  last_day: { ko: ['지난작업일', '직전결과', '지난작업', '지난근무일', '어제', '전날', '지난번'], en: ['yesterday', 'last workday', 'last work day', 'last day', 'previous'] },
  // 맨 '오늘' 은 넣지 않는다 — "오늘 밖 사용자 몫"(오늘 할 일이 아님)이 채운다 · 대신 "오늘 (11-17) 예상 작업" 꼴(날짜가 끼는)을 예상작업으로
  today: { ko: ['오늘할', '할일', '오늘계획', '오늘의계획', '오늘의일', '예상작업', '오늘예정'], en: ['today', 'todo', 'to do', 'plan for today'] },
  waiting: { ko: ['기다리는', '기다림', '대기'], en: ['waiting', 'pending', 'awaiting'] },
  blocked: { ko: ['막힌', '막힘', '블로커', '차단', '장애물'], en: ['blocked', 'blocker', 'impediment'] },
  order_notes: { ko: ['순서', '메모', '노트', '비고'], en: ['order', 'notes', 'note', 'sequence'] },
  // 정할 것 — 개발 기획서 · 스크럼(옛 to_decide) · 변경 미리보기. 스크럼의 옛 낱말(사용자가 정할 · 사용자 결정 · 결정 대기 …)은 정할것 · 결정이 덮는다
  decisions: { ko: ['정할것', '정한것', '결정', '선택지', '질문'], en: ['decision', 'decide', 'to decide', 'options', 'open question', 'for the user'] },
  // 개발 기획서
  background: { ko: ['배경', '목표', '비목표', '동기', '문제정의'], en: ['background', 'goal', 'non goal', 'motivation', 'why', 'problem'] },
  scope: { ko: ['범위', '스코프', '하지않는', '안하는', '범위밖', '제외'], en: ['scope', 'in scope', 'out of scope', 'not doing', 'excluded'] },
  phases: { ko: ['단계', '일정', '순서', '로드맵', '마일스톤', '차례'], en: ['phase', 'plan', 'steps', 'milestone', 'roadmap', 'rollout', 'timeline', 'schedule', 'order', 'sequence'] },
  risks: { ko: ['위험', '리스크', '주의', '조심'], en: ['risk', 'caution', 'warning'] },
  impact: { ko: ['영향', '배포'], en: ['impact', 'deploy', 'rollout'] },
  closing: { blocks: ['conclusion'], ko: ['맺음', '결론', '한줄로', '마무리'], en: ['conclusion', 'closing', 'wrap up', 'in short'] },
  // 아키텍처 구성도
  diagram: { blocks: ['mermaid'], ko: ['구성도', '전체구성', '아키텍처', '구조도', '다이어그램'], en: ['diagram', 'architecture'] },
  components: { ko: ['구성요소', '컴포넌트', '모듈', '요소'], en: ['component', 'module', 'building block'] },
  flow: { ko: ['흐름', '시퀀스', '동작순서'], en: ['flow', 'sequence', 'data flow', 'how it works'] },
  rationale: { ko: ['설계의도', '의도', '트레이드오프', '설계결정', '설계판단'], en: ['rationale', 'trade off', 'tradeoff', 'design intent', 'design decision', 'why'] },
  limits: { ko: ['한계', '제약', '제한'], en: ['limit', 'constraint', 'caveat'] },
  evidence: { ko: ['근거', '열린질문', '출처', '참고'], en: ['evidence', 'open question', 'reference', 'source'] },
  // 변경 미리보기(12-03) — 바꾸기 전에 보여 주는 실행안
  current: { ko: ['안되는', '지금상태', '현재상태', '이유', '원인', '문제', '배경'], en: ['why', 'current state', 'problem', 'cause', 'background'] },
  after: { ko: ['바꾼뒤', '바뀐뒤', '변경후', '적용후', '전후', '닿나', '닿는'], en: ['after', 'effect', 'outcome'] },
  // 바꾸는 자리마다 절 이름이 자리 이름("③ 대상 PC")이라 낱말로는 못 잡는다 → 명령(code 블록)이 있으면 있다
  steps: { blocks: ['code'], ko: ['절차', '방법', '설치', '명령', '따라하기'], en: ['step', 'procedure', 'how to', 'install', 'command'] },
} as const satisfies Record<string, Omit<SectionRule, 'key'>>;

export type SectionKey = keyof typeof SECTION_DEFS;
/** 절 사전 — key → 규칙(템플릿은 이 객체를 그대로 가리킨다) */
export const SECTION_RULES: Readonly<Record<SectionKey, SectionRule>> = (() => {
  const out = {} as Record<SectionKey, SectionRule>;
  for (const key of Object.keys(SECTION_DEFS) as SectionKey[]) out[key] = { key, ...SECTION_DEFS[key] };
  return out;
})();
/** 템플릿의 권장 절 — 사전에서 key 로 골라 순서대로 */
const pick = (...keys: SectionKey[]): readonly SectionRule[] => keys.map((k) => SECTION_RULES[k]);

export const TEMPLATE_RULES: readonly TemplateRule[] = [
  {
    id: 'daily-report',
    category: 'report',
    sections: pick('overview', 'asks', 'done', 'problems', 'checks', 'decided', 'next', 'appendix'),
    blocks: ['hero', 'track', 'asks', 'dayline', 'table', 'tally', 'disclosure'],
    look: { theme: 'brief', layout: 'full' },
    themes: ['brief', 'dark'],
  },
  {
    id: 'daily-scrum',
    category: 'report',
    sections: pick('overview', 'last_day', 'today', 'waiting', 'blocked', 'decisions', 'order_notes'),
    blocks: ['hero', 'bullets', 'table', 'callout', 'railPipeline', 'conclusion'],
    look: { theme: 'dark', layout: 'full' },
    themes: ['dark', 'brief'],
  },
  {
    id: 'dev-plan',
    category: 'plan',
    sections: pick('overview', 'background', 'scope', 'decisions', 'phases', 'risks', 'impact', 'closing'),
    blocks: ['hero', 'table', 'railPipeline', 'callout', 'conclusion'],
    look: { theme: 'dark', layout: 'full' },
    themes: ['dark', 'paper', 'brief'],
  },
  {
    id: 'architecture',
    category: 'design',
    sections: pick('overview', 'diagram', 'components', 'flow', 'rationale', 'limits', 'evidence'),
    blocks: ['defGrid', 'mermaid', 'table', 'disclosure', 'conclusion'],
    look: { theme: 'dark', layout: 'full' },
    themes: ['dark', 'brief'],
  },
  // 변경 미리보기(12-03 소유자 견본 HTML) — 아직 아무것도 바꾸지 않은 때 · 사람이 명령을 따라 하는 안내라 운영/안내
  {
    id: 'change-preview',
    category: 'ops',
    sections: pick('overview', 'current', 'decisions', 'after', 'steps', 'risks', 'phases', 'scope'),
    blocks: ['hero', 'railPipeline', 'table', 'code', 'bullets', 'callout', 'image'],
    look: { theme: 'dark', layout: 'full' },
    themes: ['dark', 'paper', 'brief'],
  },
  // 일반 — 지금 그대로(자유 조합 · 권장 절 없음 · 옛 문서의 시작점)
  { id: DEFAULT_TEMPLATE, category: GENERAL_CATEGORY, sections: [], blocks: [], look: { theme: 'dark', layout: 'full' }, themes: ['dark', 'paper', 'brief'] },
];

const RULES = new Map(TEMPLATE_RULES.map((t) => [t.id, t]));
export const TEMPLATE_IDS: readonly string[] = TEMPLATE_RULES.map((t) => t.id);

export function templateRuleOf(id: string | null | undefined): TemplateRule | null {
  return (id != null && RULES.get(id)) || null;
}
export function isKnownTemplate(id: string | null | undefined): boolean {
  return templateRuleOf(id) !== null;
}
/** 템플릿 → 대분류 기본값 · 목록 밖 값 = 일반 */
export function categoryOfTemplate(id: string | null | undefined): ReportCategory {
  return templateRuleOf(id)?.category ?? GENERAL_CATEGORY;
}
/**
 * The meta a new report is stored with: a template whose look is not the plain default ('dark') passes its theme on when the caller
 * names none. The theme is kept with the version, so old versions and other templates look as they did.
 */
export function metaWithLook<M extends { theme?: ReportTheme }>(template: string, meta: M | undefined): M | { theme: ReportTheme } | undefined {
  const theme = templateRuleOf(template)?.look.theme ?? 'dark';
  if (theme === 'dark' || meta?.theme) return meta;
  return { ...meta, theme };
}
export function isCategory(c: unknown): c is ReportCategory {
  return typeof c === 'string' && (REPORT_CATEGORIES as readonly string[]).includes(c);
}

// ── 절 맞추기 ──────────────────────────────────────────────────────────────────────────────────────────────────
/** 한국어 낱말용 꼴 — NFKC · 소문자 · 글자 · 숫자 말고 모두 뺀다(빈칸 · 기호 · 굵게 ** · 코드 ` · 괄호 · 이모지) */
export function koForm(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}
/** 영어 낱말용 꼴 — 글자 · 숫자 말고는 빈칸 하나 · 앞에 빈칸 하나(낱말 머리 경계) */
export function enForm(s: string): string {
  return ` ${s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
}

/** 리포트의 제목 모음 — section 의 title · 모든 블록의 subTitle · conclusion 의 title(깊이 무관) + 블록 종류 */
export function headingsOf(blocks: readonly unknown[]): { ko: string[]; en: string[]; types: Set<string> } {
  const titles: string[] = [];
  const types = new Set<string>();
  // 스택으로 돈다(되부름 없이 — 깊은 중첩에서도 스택이 넘치지 않게)
  const stack: unknown[] = [...blocks];
  while (stack.length) {
    const b = stack.pop();
    if (!b || typeof b !== 'object' || Array.isArray(b)) continue;
    const o = b as Record<string, unknown>;
    if (typeof o.type === 'string') types.add(o.type);
    if ((o.type === 'section' || o.type === 'conclusion') && typeof o.title === 'string') titles.push(o.title);
    if (typeof o.subTitle === 'string') titles.push(o.subTitle);
    if (o.type === 'section' && Array.isArray(o.blocks)) stack.push(...o.blocks);
  }
  return { ko: titles.map(koForm), en: titles.map(enForm), types };
}

export function sectionPresent(rule: SectionRule, h: ReturnType<typeof headingsOf>): boolean {
  if (rule.blocks?.some((t) => h.types.has(t))) return true;
  if (rule.ko.some((w) => h.ko.some((t) => t.includes(w)))) return true;
  const en = rule.en.map(enForm);
  return en.some((w) => h.en.some((t) => t.includes(w)));
}

/** 빠진 권장 절(순서대로 · optional 은 빼고) — 목록 밖 템플릿 · 권장 절 없는 템플릿(일반)은 빈 배열 */
export function missingSections(template: string | null | undefined, blocks: readonly unknown[]): SectionRule[] {
  const rule = templateRuleOf(template);
  if (!rule || rule.sections.length === 0) return [];
  const h = headingsOf(blocks);
  return rule.sections.filter((s) => !s.optional && !sectionPresent(s, h));
}

// ── 글(부를 때마다 — 그때 언어) ───────────────────────────────────────────────────────────────────────────────
export function categoryLabel(c: ReportCategory): string {
  switch (c) {
    case 'report':
      return tr`리포트`;
    case 'plan':
      return tr`기획서`;
    case 'design':
      return tr`설계`;
    case 'ops':
      return tr`운영/안내`;
    case 'general':
      return tr`일반`;
  }
}

export interface TemplateText {
  title: string;
  description: string;
  /** 절 key → 이름 · 무엇을(선택) */
  sections: Record<string, { title: string; hint?: string }>;
  /** 자유 절의 예(권장 절 사이 어디든 · 빠져도 경고 없음) */
  free: string | null;
  /** How to write this kind of report, line by line */
  guide?: string[];
}

/** 절의 기본 이름(그때 언어) — 사전의 key 마다 하나 · 템플릿이 덮어쓰지 않으면 이 이름 */
function sectionTitles(): Record<SectionKey, string> {
  return {
    overview: tr`한눈에`,
    done: tr`오늘 한 일`,
    asks: tr`확인할 일`,
    problems: tr`문제와 조치`,
    checks: tr`검증`,
    decided: tr`결정 기록`,
    next: tr`다음 할 일`,
    appendix: tr`부록`,
    last_day: tr`지난 작업일`,
    today: tr`오늘 할 일`,
    waiting: tr`기다리는 것`,
    blocked: tr`막힌 것`,
    order_notes: tr`순서 · 메모`,
    decisions: tr`정할 것`,
    background: tr`배경과 목표 / 비목표`,
    scope: tr`범위`,
    phases: tr`단계`,
    risks: tr`위험`,
    impact: tr`영향`,
    closing: tr`맺음`,
    diagram: tr`구성도`,
    components: tr`구성 요소`,
    flow: tr`흐름`,
    rationale: tr`설계 의도와 트레이드오프`,
    limits: tr`한계`,
    evidence: tr`근거와 열린 질문`,
    current: tr`지금 상태 · 안 되는 이유`,
    after: tr`바꾼 뒤`,
    steps: tr`절차`,
  };
}

/** 템플릿의 절 글 — 권장 절(순서)마다 사전의 기본 이름 · 템플릿이 준 이름 · 안내만 덮어쓴다 */
function sectionsText(id: string, own: Partial<Record<SectionKey, { title?: string; hint?: string }>> = {}): TemplateText['sections'] {
  const base = sectionTitles();
  const out: TemplateText['sections'] = {};
  for (const s of templateRuleOf(id)?.sections ?? []) {
    const o = own[s.key as SectionKey];
    out[s.key] = { title: o?.title ?? base[s.key as SectionKey] ?? s.key, ...(o?.hint ? { hint: o.hint } : {}) };
  }
  return out;
}

export function templateText(id: string): TemplateText | null {
  const overview = { hint: tr`hero 블록 — 통계(stats)로 한 줄 요약` };
  switch (id) {
    case 'daily-report':
      return {
        title: tr`데일리 리포트`,
        description: tr`하루를 마치며 쓰는 보고 — 결론 → 확인할 일 → 한 일 · 문제 · 검증 · 결정 · 다음(저녁 · 스크럼 문서와 짝).`,
        sections: sectionsText(id, {
          overview: { hint: tr`hero 블록 — title 은 어느 팀의 며칠 보고인지(절 이름이 아니라) · subtitle 은 두세 문장, 그중 첫 문장만 **굵게** = 오늘의 결론 · stats 는 넷까지 · 단계가 넷에서 일곱인 일이면 바로 뒤에 track` },
          asks: { hint: tr`asks 블록 — 사람이 정하거나 할 일 · 누가 · 언제까지(모르면 뺌) · 답이 없으면 무엇이 멈추는지` },
          done: { hint: tr`table — 한 일 · 무엇이 달라졌나 · 번호 · 상태, 중요한 차례로 · 시각이 적힌 일이 여섯 건 이상이면 위에 dayline` },
          problems: { hint: tr`무엇이 잘못됐고 · 어떻게 했고 · 무엇이 남았나` },
          checks: { hint: tr`table — 본 것 · 결과 · 판정(안 본 것도 적는다) · 줄이 다섯 이상이면 위에 tally, 표와 같은 수로` },
          decided: { hint: tr`무엇을 · 누가 · 까닭 · 사용자가 정한 것은 말 그대로` },
          next: { hint: tr`무엇을 · 누가 · 언제` },
          appendix: { hint: tr`disclosure — 커밋 · 명령 · 긴 목록처럼 찾아볼 것` },
        }),
        free: tr`팀 고유 절(트랙 · 값 · 새로 안 것 · 다시 재는 법 · 배포 대기열 등)`,
        guide: [
          tr`읽는 사람은 앞 문서를 보지 않았다 — 결론과 확인할 일은 줄임말 · 번호 없이도 뜻이 통하는 문장으로.`,
          tr`길이 — 문서 제목 ${BRIEF_LIMITS.title}자 · 머리 부제목 ${BRIEF_LIMITS.subtitle}자 · 절 제목 ${BRIEF_LIMITS.section}자 · 숫자 이름표 ${BRIEF_LIMITS.stat}자 · 표 한 칸 ${BRIEF_LIMITS.cell}자까지. 등록하기 전에 세어 보고 줄인다.`,
          tr`기록에 없는 담당 · 날짜 · 까닭은 지어내지 않고 모른다고 적는다 — 확인할 일에는 사람의 답을 정말로 기다리는 것만, 없으면 그 절을 뺀다.`,
          tr`그래픽(track · dayline · tally · chart · progress)은 한 리포트에 넷까지, 실제 값이 있을 때만 — 모르는 시각 · 수는 지어내지 않고 그 그림을 뺀다.`,
          tr`그래픽의 title 은 이름표가 아니라 그림이 말하는 한 문장("검증 결과"가 아니라 "다섯 중 둘은 아직 안 봤습니다").`,
        ],
      };
    case 'daily-scrum':
      return {
        title: tr`스크럼 문서`,
        description: tr`아침 데일리 스크럼 — 지난 작업일 결과 → 오늘 할 일 → 기다리는 것 · 막힌 것 → 사용자가 정할 것(데일리 리포트와 짝).`,
        sections: sectionsText(id, {
          overview,
          last_day: { hint: tr`직전 결과` },
          decisions: { title: tr`사용자가 정할 것` },
        }),
        free: tr`밤사이 · 주말 사이 바뀐 것 · 지난 인계 뒤 바뀐 것`,
      };
    case 'dev-plan':
      return {
        title: tr`개발 기획서`,
        description: tr`만들기 전에 쓰는 기획 — 배경과 목표 · 범위 · 정할 것 · 단계 · 위험 · 영향을 한 뼈대로.`,
        sections: sectionsText(id, {
          decisions: { hint: tr`안 · 권고 · 고르지 않은 안` },
          impact: { hint: tr`툴 · 알림 · 배포` },
          closing: { hint: tr`conclusion 블록` },
        }),
        free: tr`실측 · 코드 근거 · 판 차이`,
      };
    case 'architecture':
      return {
        title: tr`아키텍처 구성도`,
        description: tr`시스템이 어떻게 짜였나 — 구성도(mermaid) · 구성 요소 · 흐름 · 설계 의도와 트레이드오프 · 한계 · 근거.`,
        sections: sectionsText(id, {
          diagram: { hint: tr`mermaid 블록` },
          components: { hint: tr`역할 · 위치 · 의존` },
          flow: { hint: tr`시퀀스` },
        }),
        free: tr`실행 확인 · 증거 색인 · 사용할 때 주의할 점`,
      };
    case 'change-preview':
      return {
        title: tr`변경 미리보기`,
        description: tr`바꾸기 전에 보여 주는 실행안 — 지금 상태 · 정할 것 · 바꾼 뒤 모습 · 자리별 절차(명령) · 주의 · 누가 · 순서 · 하지 않는 것(아직 아무것도 바꾸지 않은 때 쓴다).`,
        sections: sectionsText(id, {
          overview: { hint: tr`hero — 날짜 · 아직 바꾸지 않았다는 한 줄 · 바꾸는 곳 수` },
          current: { hint: tr`어디서 막히나 — 경로 그림(railPipeline 또는 mermaid)` },
          decisions: { hint: tr`권장 · 사용자가 확인할 것(줄 색)` },
          after: { hint: tr`누가 어디에 닿나 — 전후 표(새 줄 · 됨 / 안 됨)` },
          steps: { hint: tr`바꾸는 자리마다 section · 단계마다 code 블록(code 블록이 있으면 있다고 본다)` },
          risks: { title: tr`주의`, hint: tr`되돌리기 · 그만 쓸 때도 여기` },
          phases: { title: tr`누가 · 순서`, hint: tr`작업 · 내용 · 누가(에이전트 / 사용자)` },
          scope: { title: tr`이번에 하지 않는 것` },
        }),
        free: tr`화면 미리보기(image) · 확인 방법(점검 명령 · 지문 대조) · 실측`,
      };
    case DEFAULT_TEMPLATE:
      return {
        title: tr`다크테마 블록 리포트`,
        description: tr`블록을 조합해 만드는 리포트(진행현황/테스트결과/설계 등 범용). 사이드바 nav는 section 블록에서 자동 생성됩니다.`,
        sections: {},
        free: null,
      };
    default:
      return null;
  }
}
