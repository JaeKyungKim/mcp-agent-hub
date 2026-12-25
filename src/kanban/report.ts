// Kanban report — the live status report of one board (dev plan hub-kanban-plan, section 09 · K1 ~ K4 · one per board: M6).
// Pure: the facts come from src/kanban/store.ts (boardFacts), the clock as `now`. No DB import here, so the dashboard
// tests can build a report and render it with the same blocks.
//
// ⛔ Never stored (K1): built each time it is read, so no report tool (register · update blocks · status) has anything to
//    reach — the report cannot be edited, and the cards change only on the Kanban tab.
// Only existing report blocks (src/reports/schema.ts) — the same renderer and the same HTML download as every report.
import { tr } from '../i18n';
import { HOUR_MS, DAY_MS } from '../util/time-units';
import { LANES, dayKey, type DayPoint, type Lane, type WipWarnings } from './rules';

/** The card fields the report reads — CardSummary (store.ts) has them all. */
export interface ReportCard {
  id: number;
  title: string;
  lane: Lane;
  holder: string | null;
  checklistDone: number;
  checklistTotal: number;
  laneAt: string;
  stalled: boolean;
  silentHours: number | null;
  /** set = a drop proposal */
  dropFrom: Lane | null;
}

export interface AgentLoad {
  agent: string;
  doing: number;
  review: number;
  done: number;
}

/** The board a report is about — the same fields as BoardInfo (store.ts). */
export interface ReportBoard {
  id: number;
  name: string;
  isDefault: boolean;
  archived: boolean;
}

/** What the report draws — boardFacts (store.ts) fills it from the same board load as the Kanban tab. */
export interface BoardFacts {
  workspace: string;
  board: ReportBoard;
  at: string;
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  wip: WipWarnings;
  stalledCount: number;
  /** Agents holding doing · review · done cards, most cards first */
  byAgent: AgentLoad[];
  /** Doing cards, oldest move first */
  doing: ReportCard[];
  /** Review cards, the longest wait first */
  review: ReportCard[];
  /** Stalled doing cards, the longest silence first */
  stalled: ReportCard[];
  /** The last REPORT_DAYS local days, oldest first (rules.dailyFlow) */
  days: DayPoint[];
}

type Block = Record<string, unknown>;

export interface KanbanReportData {
  workspace: string;
  board: ReportBoard;
  at: string;
  title: string;
  data: { meta: Record<string, string>; blocks: Block[] };
}

/** Rows the report lists at most — more are summed up in one line. */
export const REPORT_LIST_MAX = 10;
export const REPORT_AGENTS_MAX = 12;
export const REPORT_DOING_MAX = 20;

function laneName(l: Lane): string {
  if (l === 'todo') return tr`등록/대기`;
  if (l === 'doing') return tr`실행 중`;
  // The empty slot keeps this key apart from the report status 결정 대기 ("Awaiting decision", src/reports/status.ts):
  // the kanban lane reads "Review" in English, as on the Kanban tab.
  if (l === 'review') return tr`결정 대기${''}`;
  if (l === 'done') return tr`승인 완료`;
  return tr`드랍/폐기`;
}

function laneMeaning(l: Lane): string {
  if (l === 'todo') return tr`에이전트가 집기를 기다린다`;
  if (l === 'doing') return tr`맡은 에이전트가 일하는 중`;
  if (l === 'review') return tr`사람의 결정을 기다린다`;
  if (l === 'done') return tr`사람이 승인했다`;
  return tr`진행률에서 뺀다`;
}

const cardNo = (id: number) => `K-${id}`;

/** The name people read — the board 0051 made for the old cards is named 'default' in the data (as on the dashboard). */
const boardTitle = (b: ReportBoard): string => (b.isDefault && b.name === 'default' ? tr`기본 보드` : b.name);

/** "Kanban · live · <workspace>", with the archive mark on an archived board */
const tagOf = (f: BoardFacts): string =>
  [tr`칸반 · 실시간`, f.workspace, f.board.archived ? tr`보관한 보드` : ''].filter(Boolean).join(' · ');

/** A y-axis top for card counts — a multiple of 4: a pinned axis is drawn in 4 equal steps, so the ticks stay whole cards. */
export const countAxisMax = (values: readonly number[]): number => Math.max(4, Math.ceil(Math.max(0, ...values) / 4) * 4);

/** A wait or a silence in words — minutes, hours, or days and hours. */
function ageText(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (ms < HOUR_MS) return tr`${m}분`;
  if (ms < DAY_MS) return tr`${Math.floor(ms / HOUR_MS)}시간`;
  return tr`${Math.floor(ms / DAY_MS)}일 ${Math.floor((ms % DAY_MS) / HOUR_MS)}시간`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** Local time of a moment, YYYY-MM-DD HH:MM */
function localTime(ms: number): string {
  const d = new Date(ms);
  return `${dayKey(ms)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function heroBlock(f: BoardFacts): Block {
  const total = LANES.reduce((n, l) => n + f.counts[l], 0);
  return {
    type: 'hero',
    eyebrow: tagOf(f),
    title: tr`칸반 현황`,
    titleEm: boardTitle(f.board),
    subtitle: tr`열 때마다 칸반 보드에서 새로 그린 리포트입니다 — 저장하지 않으니 여기서는 고칠 수 없습니다. 카드는 칸반 탭에서만 바뀝니다.`,
    stats: [
      { value: String(total), label: tr`전체 카드` },
      { value: String(f.counts.doing), label: laneName('doing'), tone: 'teal' },
      { value: String(f.counts.review), label: laneName('review'), tone: f.counts.review > 0 ? 'yellow' : 'default' },
      { value: String(f.counts.done), label: laneName('done'), tone: 'teal' },
      { value: String(f.stalledCount), label: tr`멈춤`, tone: f.stalledCount > 0 ? 'red' : 'default' },
      {
        value: f.progress.percent === null ? '—' : `${f.progress.percent}%`,
        label: tr`진행률 — 승인 완료 ÷ (전체 − 폐기)`,
        tone: 'teal',
      },
    ],
  };
}

function progressSection(f: BoardFacts): Block {
  const blocks: Block[] = [
    {
      type: 'progress',
      subTitle: tr`보드 전체`,
      items: [
        {
          label: tr`승인 완료`,
          sub:
            f.progress.total > 0
              ? tr`${f.progress.done} / ${f.progress.total} — 폐기 ${f.counts.dropped}장은 뺀다`
              : tr`셀 카드가 없습니다`,
          value: f.progress.done,
          max: Math.max(f.progress.total, 1),
          tone: 'teal',
        },
      ],
    },
  ];
  if (f.doing.length) {
    const shown = f.doing.slice(0, REPORT_DOING_MAX);
    blocks.push({
      type: 'progress',
      subTitle: tr`실행 중 카드의 체크리스트`,
      items: shown.map((c) => ({
        label: `${cardNo(c.id)} ${c.title}`,
        sub: [c.holder ?? '', c.stalled ? tr`멈춤` : '', c.checklistTotal ? `${c.checklistDone} / ${c.checklistTotal}` : tr`체크리스트 없음`]
          .filter(Boolean)
          .join(' · '),
        value: c.checklistDone,
        max: Math.max(c.checklistTotal, 1),
        tone: c.stalled ? 'red' : c.checklistTotal ? 'teal' : 'muted',
      })),
    });
    if (f.doing.length > shown.length)
      blocks.push({ type: 'callout', kind: 'info', text: tr`실행 중 카드 ${f.doing.length}장 중 ${shown.length}장만 그렸습니다 — 나머지는 칸반 탭에서 봅니다.` });
  }
  // doing counts an agent's cards on every board of the workspace (rules.boardWip), so the line says so
  const over = f.wip.doingOver.map((w) => tr`${w.agent} 실행 중 ${w.count}장(모든 보드)`);
  if (f.wip.reviewOver !== null) over.push(tr`결정 대기 ${f.wip.reviewOver}장`);
  if (over.length)
    blocks.push({ type: 'callout', kind: 'warn', text: tr`WIP 경고(막지 않음) — ${over.join(' · ')}` });
  return { type: 'section', num: '01', title: tr`진행`, blocks };
}

function flowSection(f: BoardFacts): Block {
  return {
    type: 'section',
    num: '02',
    title: tr`흐름`,
    desc: tr`칸마다 지금 몇 장인지 — 위에서 아래로 일이 흐른다.`,
    blocks: [
      {
        type: 'railPipeline',
        steps: LANES.map((l) => ({
          name: laneName(l),
          desc: laneMeaning(l),
          tone:
            l === 'done'
              ? 'good'
              : l === 'dropped'
                ? 'muted'
                : l === 'review' && f.counts.review > 0
                  ? 'warn'
                  : l === 'doing'
                    ? 'accent'
                    : 'neutral',
          badge: { text: String(f.counts[l]) },
        })),
      },
    ],
  };
}

function agentSection(f: BoardFacts): Block {
  if (!f.byAgent.length)
    return {
      type: 'section',
      num: '03',
      title: tr`에이전트`,
      blocks: [{ type: 'callout', kind: 'info', text: tr`아직 카드를 맡은 에이전트가 없습니다 — 등록/대기 카드는 에이전트가 집으면 여기 나옵니다.` }],
    };
  const shown = f.byAgent.slice(0, REPORT_AGENTS_MAX);
  const blocks: Block[] = [
    {
      type: 'chart',
      kind: 'bar',
      subTitle: tr`에이전트마다 맡은 카드`,
      xLabels: shown.map((a) => a.agent),
      series: [
        { name: laneName('doing'), data: shown.map((a) => a.doing), tone: 'teal' },
        { name: laneName('review'), data: shown.map((a) => a.review), tone: 'yellow' },
        { name: laneName('done'), data: shown.map((a) => a.done), tone: 'green' },
      ],
      yAxis: { label: tr`카드`, min: 0, max: countAxisMax(shown.flatMap((a) => [a.doing, a.review, a.done])) },
      legend: true,
    },
  ];
  if (f.byAgent.length > shown.length)
    blocks.push({ type: 'callout', kind: 'info', text: tr`에이전트 ${f.byAgent.length}곳 중 카드가 많은 ${shown.length}곳만 그렸습니다.` });
  return { type: 'section', num: '03', title: tr`에이전트`, blocks };
}

function daysSection(f: BoardFacts): Block {
  const labels = f.days.map((d) => d.day.slice(5));
  return {
    type: 'section',
    num: '04',
    title: tr`최근 ${f.days.length}일`,
    desc: tr`카드 기록(고칠 수 없는 사건 표)에서 날마다 다시 센다 — 날짜는 허브 PC 의 시각.`,
    blocks: [
      {
        type: 'chart',
        kind: 'line',
        subTitle: tr`하루에 승인된 카드`,
        xLabels: labels,
        series: [{ name: laneName('done'), data: f.days.map((d) => d.approved), tone: 'green' }],
        yAxis: { label: tr`카드`, min: 0, max: countAxisMax(f.days.map((d) => d.approved)) },
      },
      {
        type: 'chart',
        kind: 'line',
        subTitle: tr`칸별 카드 수 — 그날이 끝날 때(오늘은 지금)`,
        xLabels: labels,
        series: [
          { name: laneName('todo'), data: f.days.map((d) => d.lanes.todo), tone: 'muted' },
          { name: laneName('doing'), data: f.days.map((d) => d.lanes.doing), tone: 'teal' },
          { name: laneName('review'), data: f.days.map((d) => d.lanes.review), tone: 'yellow' },
          { name: laneName('done'), data: f.days.map((d) => d.lanes.done), tone: 'green' },
        ],
        yAxis: { label: tr`카드`, min: 0, max: countAxisMax(f.days.flatMap((d) => [d.lanes.todo, d.lanes.doing, d.lanes.review, d.lanes.done])) },
        legend: true,
      },
    ],
  };
}

function waitingSection(f: BoardFacts, now: number): Block {
  const blocks: Block[] = [];
  if (f.review.length) {
    const shown = f.review.slice(0, REPORT_LIST_MAX);
    blocks.push({
      type: 'table',
      subTitle: tr`오래 기다린 결정 대기 카드`,
      columns: [tr`카드`, tr`제목`, tr`맡은 에이전트`, tr`기다린 시간`],
      rows: shown.map((c) => [
        { code: cardNo(c.id) },
        c.dropFrom ? tr`폐기 제안 — ${c.title}` : c.title,
        c.holder ?? '—',
        ageText(now - Date.parse(c.laneAt)),
      ]),
    });
    if (f.review.length > shown.length)
      blocks.push({ type: 'callout', kind: 'info', text: tr`결정 대기 ${f.review.length}장 중 오래된 ${shown.length}장만 적었습니다.` });
  } else {
    blocks.push({ type: 'callout', kind: 'good', text: tr`결정을 기다리는 카드가 없습니다.` });
  }
  if (f.stalled.length) {
    const shown = f.stalled.slice(0, REPORT_LIST_MAX);
    blocks.push({
      type: 'table',
      subTitle: tr`멈춘 카드 — 맡은 에이전트가 오래 소식이 없다(사람이 칸반 탭에서 푼다)`,
      columns: [tr`카드`, tr`제목`, tr`맡은 에이전트`, tr`소식 없음`],
      rows: shown.map((c) => [
        { code: cardNo(c.id) },
        c.title,
        c.holder ?? '—',
        ageText((c.silentHours ?? 0) * HOUR_MS),
      ]),
    });
    if (f.stalled.length > shown.length)
      blocks.push({ type: 'callout', kind: 'info', text: tr`멈춘 카드 ${f.stalled.length}장 중 ${shown.length}장만 적었습니다.` });
  } else {
    blocks.push({ type: 'callout', kind: 'good', text: tr`멈춘 카드가 없습니다.` });
  }
  return { type: 'section', num: '05', title: tr`기다리는 것`, blocks };
}

/** The report of one board — hero, then five sections (progress · flow · agents · 14 days · waiting). */
export function buildKanbanReport(f: BoardFacts, now: number): KanbanReportData {
  return {
    workspace: f.workspace,
    board: f.board,
    at: f.at,
    title: tr`칸반 현황 — ${boardTitle(f.board)}`,
    data: {
      meta: {
        tag: tagOf(f),
        date: dayKey(now),
        footer: tr`저장하지 않는 리포트 · 기준 시각 ${localTime(now)} · 카드는 칸반 탭에서만 바뀐다`,
        layout: 'full',
        theme: 'dark',
      },
      blocks: [heroBlock(f), progressSection(f), flowSection(f), agentSection(f), daysSection(f), waitingSection(f, now)],
    },
  };
}
