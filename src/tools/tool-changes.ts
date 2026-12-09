// 배포 때 새 · 바뀐 도구 알림 — 허브가 뜰 때 지난 기동의 도구 목록과 견줘 `hub:tools` 알림을 보낸다(2026-10-19 · anchor #7610 ②).
//
// ■ 왜: 배포로 도구가 더해져도 붙어 있던 세션은 다음 호출 때 MCP 가 다시 붙기 전까지 옛 도구 목록을 본다(10-19 anchor: 11:11 재기동 뒤
//   11:21 · 11:24 도구 검색에 update_report_blocks 가 없었고 11:34 첫 호출 뒤에 보였다 — 그 사이 HTTP 로 직접 불렀다).
// ■ 규칙:
//   · 지문 = 툴마다 d(제목 · 설명) · p(인자 — REST manifest 의 params)의 sha256 앞 16자. 정본 목록 = TOOL_MANIFEST(TOOL_REGISTRARS 에서 파생).
//   · 첫 기동(기억 없음)은 기억만 한다 · 알릴 것 = 새 도구 · 없어진 도구 · 인자가 바뀐 도구가 있을 때만 — 설명만 바뀐 것은 그때 함께 적는다
//     (문구 손질 배포마다 알림이 가지 않게). 바뀐 것이 없으면 쓰지도 않는다(재기동만 한 08:11 같은 날은 아무 일 없음).
//   · 받는 쪽 = 지워지지 않았고 NOTIFY_ACTIVE_DAYS 안에 활동한(last_seen) 에이전트 — 오래 안 온 에이전트 앞에 알림이 쌓이지 않게.
//   · 알림 쓰기와 지문 저장은 **한 immediate 트랜잭션**(src/messaging/system.ts 규약 — 알림만 가고 기억이 안 바뀌면 다음 기동이 또 알린다).
//   · 표(hub_state · drizzle/0032)가 없으면 허브는 그대로 뜨고 한 줄 남긴다(부르는 쪽 try/catch · 배포 창).
import { createHash } from 'node:crypto';
import { and, eq, gte, ne } from 'drizzle-orm';
import { db } from '../db';
import { agents, hubState } from '../db/schema';
import { TOOLS_SENDER, deliverSystem } from '../messaging/system';
import type { ToolMeta } from './manifest';
import { DAY_MS } from '../util/time-units';
import { tr } from '../i18n';

export const TOOL_STATE_KEY = 'tool_manifest';
export const NOTIFY_ACTIVE_DAYS = 7;

export type ToolPrints = Record<string, { d: string; p: string }>;
export interface ToolDiff {
  added: string[];
  removed: string[];
  params: string[];
  described: string[];
}

const h = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

export function toolPrints(manifest: readonly ToolMeta[]): ToolPrints {
  return Object.fromEntries(manifest.map((t) => [t.name, { d: h([t.title, t.description]), p: h(t.params) }]));
}

export function diffTools(prev: ToolPrints, cur: ToolPrints): ToolDiff {
  const names = (o: ToolPrints) => Object.keys(o).sort();
  return {
    added: names(cur).filter((n) => !prev[n]),
    removed: names(prev).filter((n) => !cur[n]),
    params: names(cur).filter((n) => prev[n] && prev[n].p !== cur[n].p),
    described: names(cur).filter((n) => prev[n] && prev[n].p === cur[n].p && prev[n].d !== cur[n].d),
  };
}

/** 알릴 만한가 — 새 · 없어짐 · 인자 바뀜(설명만 바뀐 것은 혼자서는 알리지 않는다) */
export const worthNotice = (d: ToolDiff) => d.added.length + d.removed.length + d.params.length > 0;

export function toolNoticeText(d: ToolDiff, commit: string | null): { title: string; body: string; todo: string } {
  const lines: string[] = [];
  if (d.added.length) lines.push(tr`새 도구: ${d.added.join(' · ')}`);
  if (d.params.length) lines.push(tr`인자가 바뀐 도구: ${d.params.join(' · ')}`);
  if (d.removed.length) lines.push(tr`없어진 도구: ${d.removed.join(' · ')}`);
  if (d.described.length) lines.push(tr`설명만 바뀐 도구: ${d.described.join(' · ')}`);
  return {
    title: tr`허브 도구가 바뀌었습니다${commit ? `(${commit})` : ''}`,
    body: lines.join('\n'),
    todo:
      tr`지금 세션의 도구 목록이 옛것일 수 있습니다 — 새 도구가 안 보이면 다음 허브 호출 때 MCP 가 다시 붙으며 새 목록을 받습니다` +
      tr`(그래도 없으면 MCP 를 다시 연결). 인자 · 설명은 도구 목록(tools/list)이나 대시보드 Tools 탭에서 보세요.`,
  };
}

export interface AnnounceResult {
  first: boolean;
  diff: ToolDiff | null;
  notified: number;
}

export function announceToolChanges(opts: { manifest: readonly ToolMeta[]; commit: string | null; now?: Date }): AnnounceResult {
  const now = opts.now ?? new Date();
  const at = now.toISOString();
  const cur = toolPrints(opts.manifest);
  const value = JSON.stringify({ commit: opts.commit, tools: cur });
  // ⚠️ behavior: 'immediate' — 기억 읽기로 시작해 알림 · 기억 쓰기로 끝난다(test/tx-immediate-gate.test.ts)
  return db.transaction((tx): AnnounceResult => {
    const row = tx.select({ value: hubState.value }).from(hubState).where(eq(hubState.key, TOOL_STATE_KEY)).get();
    const save = () =>
      tx.insert(hubState).values({ key: TOOL_STATE_KEY, value, updatedAt: at })
        .onConflictDoUpdate({ target: hubState.key, set: { value, updatedAt: at } }).run();
    if (!row) {
      save();
      return { first: true, diff: null, notified: 0 };
    }
    const prev = (JSON.parse(row.value) as { tools?: ToolPrints }).tools ?? {};
    const diff = diffTools(prev, cur);
    if (!diff.added.length && !diff.removed.length && !diff.params.length && !diff.described.length) {
      return { first: false, diff, notified: 0 };
    }
    let notified = 0;
    if (worthNotice(diff)) {
      const since = new Date(now.getTime() - NOTIFY_ACTIVE_DAYS * DAY_MS).toISOString();
      const to = tx.select({ id: agents.id }).from(agents)
        .where(and(ne(agents.status, 'deleted'), gte(agents.lastSeen, since))).all();
      const text = toolNoticeText(diff, opts.commit);
      for (const a of to) {
        if (deliverSystem(tx, { sender: TOOLS_SENDER, to: a.id, title: text.title, body: text.body, todo: text.todo }, at) !== null) notified++;
      }
    }
    save();
    return { first: false, diff, notified };
  }, { behavior: 'immediate' });
}
