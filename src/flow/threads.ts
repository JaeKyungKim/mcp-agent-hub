// 대화 줄기 — 하루의 메시지를 줄기로 묶는다(기획 #2196 D4 · 소유자 11-07 "추천대로"). 본문은 읽지 않는다(scope.ts).
//
// 규칙(D4 — 기획의 실측 "team_a 오늘 38통 → 10줄기 · 열림 1" 을 그대로 낸다):
//   ① 답 대상(ref_msg_id)이 있는 메시지 = 그 대상의 줄기. 대상이 그날 밖이면 그 대상 번호로 묶는다(같은 옛 메시지에 단 답들은 한 줄기 · before).
//   ② 답 대상이 없는 메시지(이어지지 않은 것) = 같은 사람들(보낸 쪽 ∪ 받는 쪽) 사이 바로 앞 메시지가 30분 안이면 그 줄기 · 아니면 새 줄기.
//   ③ 열림 = 답 없는 질문(종류 question 이고 그 번호를 답 대상으로 단 메시지가 없다)이 있다 — 그날 뒤의 답까지 본다.
//   허브 알림(hub:…)은 줄기에 넣지 않는다(대화가 아니다 — 히스토리에는 묶어서 보인다).
import { firstMessageIdAtOrAfter } from '../messaging/session-counts';
import { dayRange, type DayRange } from './day';
import { localDate } from '../util/local-time';
import { answeredFrom, messageHead, scopeMessages, type MsgHead, type WsAgent } from './scope';

export const THREAD_GAP_MS = 30 * 60 * 1000;

export interface ThreadView {
  /** 이 줄기의 그날 첫 메시지 번호 — GET /threads/:id 의 :id */
  id: number;
  messageIds: number[];
  /** 보낸 쪽 · 받는 쪽(처음 나온 순) */
  people: string[];
  count: number;
  /** 답 없는 질문이 있다 */
  open: boolean;
  openQuestions: number[];
  firstAt: string | null;
  lastAt: string | null;
  /** 첫 답 — 줄기 안의 앞 메시지를 답 대상으로 단 첫 메시지의 시각("첫 답까지"는 화면이 뺀다) */
  firstReplyAt: string | null;
  /** 그날 밖(앞 날)의 메시지에 답한다 — 그 번호(가장 작은 것) */
  before: number | null;
  /** 워크스페이스를 넘는 메시지(DM)가 있다 */
  cross: boolean;
  /** 종류별 수(notify · question · answer · context) */
  types: Record<string, number>;
}

const peopleKey = (m: MsgHead) => [...new Set([m.from ?? '', ...m.to.map((t) => t.agent)])].sort().join('\u0001');

/**
 * 순수 — 메시지(id 순 · 허브 알림은 건너뛴다) → 줄기(마지막 메시지가 새로운 것부터).
 * answered = 답이 달린 메시지 번호(그날 뒤의 답까지 — 부르는 쪽이 모은다).
 */
export function groupThreads(msgs: readonly MsgHead[], answered: ReadonlySet<number>, gapMs: number = THREAD_GAP_MS): ThreadView[] {
  const conv = msgs.filter((m) => !m.system);
  const inDay = new Map(conv.map((m) => [m.id, m]));
  // 그날 밖의 답 대상은 음수 번호로 같은 나무에 넣는다(그 번호로 묶인다)
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    if (!parent.has(r)) parent.set(r, r);
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(ra, rb);
  };
  const lastByPeople = new Map<string, MsgHead>();
  for (const m of conv) {
    find(m.id);
    const key = peopleKey(m);
    if (m.ref !== null) union(m.id, inDay.has(m.ref) ? m.ref : -m.ref);
    else {
      const p = lastByPeople.get(key);
      const [t, pt] = [Date.parse(m.at ?? ''), Date.parse(p?.at ?? '')];
      if (p && Number.isFinite(t) && Number.isFinite(pt) && t - pt <= gapMs) union(m.id, p.id);
    }
    lastByPeople.set(key, m);
  }
  const groups = new Map<number, MsgHead[]>();
  for (const m of conv) {
    const r = find(m.id);
    const g = groups.get(r) ?? [];
    g.push(m);
    groups.set(r, g);
  }
  const out: ThreadView[] = [];
  for (const g of groups.values()) {
    const ids = new Set(g.map((m) => m.id));
    const people: string[] = [];
    const types: Record<string, number> = {};
    let before: number | null = null;
    let firstReplyAt: string | null = null;
    const openQuestions: number[] = [];
    for (const m of g) {
      for (const p of [m.from, ...m.to.map((t) => t.agent)]) if (p && !people.includes(p)) people.push(p);
      types[m.type] = (types[m.type] ?? 0) + 1;
      if (m.ref !== null && !inDay.has(m.ref)) before = before === null ? m.ref : Math.min(before, m.ref);
      if (firstReplyAt === null && m.ref !== null && ids.has(m.ref)) firstReplyAt = m.at;
      if (m.type === 'question' && !answered.has(m.id)) openQuestions.push(m.id);
    }
    out.push({
      id: g[0].id,
      messageIds: g.map((m) => m.id),
      people,
      count: g.length,
      open: openQuestions.length > 0,
      openQuestions,
      firstAt: g[0].at,
      lastAt: g[g.length - 1].at,
      firstReplyAt,
      before,
      cross: g.some((m) => m.cross),
      types,
    });
  }
  return out.sort((a, b) => b.messageIds[b.messageIds.length - 1] - a.messageIds[a.messageIds.length - 1]);
}

export interface DayThreads {
  /** 그날 이 워크스페이스에 닿은 메시지(허브 알림 포함 · id 순) */
  messages: MsgHead[];
  threads: ThreadView[];
  agents: Map<string, WsAgent>;
}

/**
 * 하루의 줄기 — 메시지 id 경계는 이분 탐색(session-counts.ts) · 답 있음은 그날 뒤 메시지까지 본다.
 * 그날 뒤는 **그날 아직 답 없는 질문**(③ 열림을 가르는 것은 그것뿐)의 번호에 단 답만 찾는다(scope.ts answeredFrom · 11-14 #2211 파일-4 —
 * 옛 판은 그날 뒤 전부를 읽었다) · 볼 질문이 없으면(빈 날 · 질문 없는 날 · 그날 다 답한 날 · 오늘) 그날 뒤를 안 본다.
 */
export function dayThreads(ws: string, day: DayRange): DayThreads {
  const lo = firstMessageIdAtOrAfter(day.startMs).id;
  if (lo === null) return { messages: [], threads: [], agents: new Map() };
  const hi = firstMessageIdAtOrAfter(day.endMs).id; // null = 그날 뒤 메시지가 없다(오늘)
  const scope = scopeMessages(ws, lo, hi);
  const answered = new Set<number>();
  for (const m of scope.messages) if (m.ref !== null) answered.add(m.ref);
  const unanswered = hi === null ? [] : scope.messages.filter((m) => !m.system && m.type === 'question' && !answered.has(m.id)).map((m) => m.id);
  if (hi !== null) for (const id of answeredFrom(ws, hi, unanswered, scope.agents)) answered.add(id);
  return { messages: scope.messages, threads: groupThreads(scope.messages, answered), agents: scope.agents };
}

/** 메시지 번호 → 그 줄기 번호(허브 알림은 없다) */
export function threadIndex(threads: readonly ThreadView[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const t of threads) for (const id of t.messageIds) out.set(id, t.id);
  return out;
}

/** 메시지 번호 → 워크스페이스 ws 에서 본 그날의 줄기(허브 알림 · 없는 번호 · 시각 없음 = null) — 목록과 같은 묶기 */
export function threadOf(ws: string, id: number): { date: string; thread: ThreadView } | null {
  const head = messageHead(id);
  const t = Date.parse(head?.at ?? '');
  if (!head || !Number.isFinite(t)) return null;
  const day = dayRange(localDate(t));
  if (!day) return null;
  const threads = dayThreads(ws, day).threads;
  const tid = threadIndex(threads).get(id);
  const thread = tid === undefined ? undefined : threads.find((x) => x.id === tid);
  return thread ? { date: day.date, thread } : null;
}
