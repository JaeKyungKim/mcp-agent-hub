// 리포트 한 판 넣기 — register_report · update_report_blocks 가 같은 함수를 부른다(로직 복제 금지 · 루트 CLAUDE.md).
// 등록 + 검색 색인 + 상태(풀림·밝힌 상태 묶기)를 **한 트랜잭션**으로. 원래 register_report 핸들러 안에 있던 것을
// 그대로 옮겼다(2026-10-16) — 응답 모양은 각 툴이 만든다.
import { db, sqlite } from '../db';
import { reports } from '../db/schema';
import { eq, and, count } from 'drizzle-orm';
import { onReportRegistered } from './status-store';
import { indexReport } from '../search/store';

export interface DeclaredStatus {
  state: 'draft' | 'awaiting_decision';
  reason: string | null;
  decider: string | null;
}

export interface InsertReportInput {
  workspace: string;
  agentId: string | null;
  template: string;
  name: string | null;
  title: string;
  /** JSON.stringify({meta, blocks}) — 검증은 부르는 쪽이 끝냈다 */
  data: string;
  declared: DeclaredStatus | null;
}

export function insertReportVersion(input: InsertReportInput) {
  // ⚠️ behavior: 'immediate' — 이 트랜잭션은 읽기 없이 쓰기로 시작해 지금은 deferred 라도
  // 안 물리지만, 규칙을 자리마다 다르게 적용하면 나중에 맨 앞에 조회 한 줄이 들어가는 순간
  // 조용히 깨진다(test/tx-immediate-gate.test.ts 가 이 모양을 강제한다).
  return db.transaction(() => insertReportVersionInTx(input), { behavior: 'immediate' });
}

/**
 * 이미 열린 쓰기 트랜잭션 안에서 넣기 — update_report_blocks 가 "바탕 판이 지금 최신본인가" 확인과 넣기를 **한
 * immediate 트랜잭션**으로 묶을 때 쓴다(확인 뒤 남이 넣는 틈이 없게 · 설계 docs/DESIGN-report-block-update.md 3 절).
 * 트랜잭션 밖에서 부르면 던진다 — 넣기 · 색인 · 상태가 갈라지는 길을 조용히 열지 않는다.
 */
export function insertReportVersionInTx(input: InsertReportInput) {
  if (!sqlite.inTransaction) throw new Error('insertReportVersionInTx: 쓰기 트랜잭션 안에서만 부른다 — 밖에서는 insertReportVersion');
  const { workspace, agentId, template, name, title, data, declared } = input;
  const inserted = db
    .insert(reports)
    .values({
      workspaceId: workspace,
      agentId,
      template,
      name,
      title,
      data,
      createdAt: new Date().toISOString(),
    })
    .returning({ id: reports.id })
    .get();

  // 같은 name 의 옛 판은 여기서 색인 밖으로 밀려난다(색인 주소가 id 가 아니라 name 이라
  // 교체가 곧 퇴출이다) — 별도 정리 작업 없이 "최신본만 색인"이 성립한다.
  indexReport(workspace, name, inserted.id, title, data);

  // Count versions sharing this name (the just-inserted one included).
  let v: number | undefined;
  if (name) {
    v = db
      .select({ c: count() })
      .from(reports)
      .where(and(eq(reports.workspaceId, workspace), eq(reports.name, name)))
      .get()?.c;
  }
  // 새 판 때문에 풀리는 상태는 기록하고 응답에 싣는다(조용히 사라지지 않게) · 밝힌 상태는 새 판에 묶는다.
  const s = name ? onReportRegistered(workspace, name, inserted.id, declared, agentId ?? 'unknown') : null;
  return { row: inserted, version: v, st: s };
}
