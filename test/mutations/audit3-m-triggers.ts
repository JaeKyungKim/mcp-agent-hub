// 3차 점검 묶음 M — 판별력(리포트 #2211 · 11-14): append-only 트리거(drizzle SQL 에만 있다 · schema.ts 에 없음)에 돌연변이 근거가 0 이었다.
// 지키는 것: 표마다 UPDATE · DELETE 를 트리거 **오류**로 거부한다(끄기 · 조용히 무시 · 칸 좁히기 모두 빨강) · 엔트리의 열린 칸 셋.
// 시험 = test/append-only-triggers.test.ts(11-14 새로 — 표마다의 시험은 칸 하나 · 둘만 바꿔 봐서 좁히기(T4 · T11 · T14 · T17)가 초록이었다).
// ⚠️ reports_no_delete 의 실제 정의는 0022 다 — 0023 의 같은 이름은 `IF NOT EXISTS` 라 새 DB · 라이브 DB 모두에서 아무것도 안 한다
//   (0023 쪽을 끄는 돌연변이는 같은 뜻이라 목록에 없다 · 0022 를 끈다).
// 돌리기 = npm run mutate -- audit3-m-triggers
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const R22 = 'drizzle/0022_report_update.sql';
const R23 = 'drizzle/0023_reports_append_only.sql';
const E27 = 'drizzle/0027_entries_guard.sql';
const M28 = 'drizzle/0028_machines.sql';
const S30 = 'drizzle/0030_report_status.sql';
const A38 = 'drizzle/0038_auth_stage1.sql';
const O39 = 'drizzle/0039_auth_2a1.sql';
/** 그 트리거를 끈다(WHEN 0 — 늘 거짓) */
const off = (file: string, op: 'UPDATE' | 'DELETE', table: string) => ({
  file,
  from: `BEFORE ${op} ON \`${table}\`` + NL + 'FOR EACH ROW',
  to: `BEFORE ${op} ON \`${table}\`` + NL + 'FOR EACH ROW WHEN 0',
});
/** UPDATE 트리거를 칸 몇 개에만 건다(그 표의 기능 시험이 바꿔 보는 칸) */
const narrow = (file: string, table: string, cols: string[]) => ({
  file,
  from: `BEFORE UPDATE ON \`${table}\``,
  to: `BEFORE UPDATE OF ${cols.map((c) => `\`${c}\``).join(', ')} ON \`${table}\``,
});

export default {
  about: '3차 점검 묶음 M 판별력 — append-only 트리거(reports · entries · machine_events · report_status_events · auth_events · oauth_clients)를 끄기 · 조용히 무시 · 칸 좁히기(리포트 #2211)',
  tests: ['test/append-only-triggers.test.ts'],
  mutations: [
    { id: 'T1', name: 'reports UPDATE 트리거를 끈다(0023)', edits: [off(R23, 'UPDATE', 'reports')], expect: [/^① reports —/] },
    { id: 'T2', name: 'reports DELETE 트리거를 끈다(실제 정의 0022)', edits: [off(R22, 'DELETE', 'reports')], expect: [/^② reports —/] },
    {
      id: 'T3',
      name: 'reports UPDATE 를 오류 대신 조용히 무시한다(RAISE(IGNORE) — 부른 쪽은 바뀌었다고 믿는다)',
      edits: [{ file: R23, from: new RegExp(TAB + "SELECT RAISE\\(ABORT, 'report_immutable:[^\\n]*\\n"), to: TAB + 'SELECT RAISE(IGNORE);' + NL }],
      expect: [/^① reports —/],
    },
    {
      id: 'T4',
      name: 'reports UPDATE 트리거를 title · data · template · name 에만(그 밖 칸은 바뀐다 · 옛 시험 초록)',
      edits: [narrow(R23, 'reports', ['title', 'data', 'template', 'name'])],
      expect: [/^① reports —/],
    },
    { id: 'T5', name: 'entries DELETE 트리거를 끈다(0027)', edits: [off(E27, 'DELETE', 'entries')], expect: [/^② entries —/] },
    {
      id: 'T6',
      name: 'entries 본문 불변에서 pointers 칸을 뺀다',
      edits: [{ file: E27, from: NL + TAB + 'OR NEW.`pointers` IS NOT OLD.`pointers`', to: '' }],
      expect: [/^① entries —/],
    },
    {
      id: 'T7',
      name: 'entries 본문 불변의 비교를 <> 로(NULL → 값 바뀜을 놓친다)',
      edits: [{ file: E27, from: 'OR NEW.`decided` IS NOT OLD.`decided`', to: 'OR NEW.`decided` <> OLD.`decided`' }],
      expect: [/^① entries —/],
    },
    {
      id: 'T8',
      name: 'entries 의 열린 칸(status)까지 막는다(ack · supersede 가 깨진다)',
      edits: [{ file: E27, from: 'WHEN NEW.`id` IS NOT OLD.`id`', to: 'WHEN NEW.`status` IS NOT OLD.`status`' + NL + TAB + 'OR NEW.`id` IS NOT OLD.`id`' }],
      expect: [/^① entries —/],
    },
    { id: 'T9', name: 'machine_events UPDATE 트리거를 끈다(0028)', edits: [off(M28, 'UPDATE', 'machine_events')], expect: [/^① machine_events —/] },
    { id: 'T10', name: 'machine_events DELETE 트리거를 끈다', edits: [off(M28, 'DELETE', 'machine_events')], expect: [/^② machine_events —/] },
    {
      id: 'T11',
      name: 'machine_events UPDATE 트리거를 kind 에만(옛 시험 초록)',
      edits: [narrow(M28, 'machine_events', ['kind'])],
      expect: [/^① machine_events —/],
    },
    {
      id: 'T12',
      name: 'report_status_events UPDATE 트리거를 끈다(0030)',
      edits: [off(S30, 'UPDATE', 'report_status_events')],
      expect: [/^① report_status_events —/],
    },
    {
      id: 'T13',
      name: 'report_status_events DELETE 트리거를 끈다',
      edits: [off(S30, 'DELETE', 'report_status_events')],
      expect: [/^② report_status_events —/],
    },
    {
      id: 'T14',
      name: 'report_status_events UPDATE 트리거를 actor 에만(옛 시험 초록)',
      edits: [narrow(S30, 'report_status_events', ['actor'])],
      expect: [/^① report_status_events —/],
    },
    { id: 'T15', name: 'auth_events UPDATE 트리거를 끈다(0038)', edits: [off(A38, 'UPDATE', 'auth_events')], expect: [/^① auth_events —/] },
    { id: 'T16', name: 'auth_events DELETE 트리거를 끈다', edits: [off(A38, 'DELETE', 'auth_events')], expect: [/^② auth_events —/] },
    {
      id: 'T17',
      name: 'auth_events UPDATE 트리거를 kind 에만(옛 시험 초록)',
      edits: [narrow(A38, 'auth_events', ['kind'])],
      expect: [/^① auth_events —/],
    },
    { id: 'T18', name: 'oauth_clients DELETE 트리거를 끈다(0039)', edits: [off(O39, 'DELETE', 'oauth_clients')], expect: [/^② oauth_clients —/] },
  ],
} satisfies MutationBundle;
