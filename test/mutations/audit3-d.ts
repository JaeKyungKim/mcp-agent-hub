// 3차 코드 점검 묶음 D "색인 drizzle 하나"(리포트 #2211 13 절 · 11-12) — drizzle/0043 색인 넷과 그것을 타는 질의를 하나씩 되돌린다.
//   S = 색인 빼기(SQL) · ended_at DESC → ASC(동률 순서가 옛 계획과 갈린다) / C = schema.ts 의 색인 이름 빼기(색인은 SQL 에만 — 관례 · 표 옆
//   주석이 유일한 안내) / T = 시험 DB 를 만드는 길에서 0043 빼기 / R = read_messages(last_n) 의 정렬을 옛 칸(messages.id)으로(before_id 만
//   옛 칸으로는 동치라 없다 — R1 아래) /
//   I = inbox 를 옛 한 집계로 · NULL 줄 세기 · IS NOT NULL 거르개(새 색인을 골라 받은 행을 다 걷는다) / M = 머신 상세(규칙 이력 IN 한 문장 ·
//   끝난 잠금 동률 정렬 빼기 · membersOf 두 번) · 잃음 알림의 뒤 잠금 순서 빼기.
//   시험 = test/targets-machine-indexes.test.ts(계획 · 옛 질의와 같은 답 · 동률을 계획을 바꿔 봄 · 0043 두 번 적용 · apply-sql 원장).
// 돌리기 = npm run mutate -- audit3-d
import type { MutationBundle } from './types';

const SQLF = 'drizzle/0043_message_targets_machine_indexes.sql';
const SCHEMA = 'src/db/schema.ts';
const SETUP = 'test/setup-testdb.ts';
const RM = 'src/tools/read-messages.ts';
const INBOX = 'src/messaging/inbox.ts';
const STORE = 'src/machines/store.ts';

const T_IDX = ['test/targets-machine-indexes.test.ts'];

const P_LASTN = /② 계획 — 색인 하나로 찾고 정렬하지 않는다/;
const P_INBOX = /② inbox — 한 문장/;
const P_MACHINE = /② 규칙 이력 · 끝난 잠금 · 구성원 · 오늘 수가 0043 색인으로/;

export default {
  about:
    '3차 점검 묶음 D — drizzle/0043 색인 넷(받은 쪽 최신 · 머신 상세) · read_messages(last_n) · inbox · 머신 상세 · 잃음 알림 뒤 잠금 질의',
  tests: T_IDX,
  mutations: [
    // ── S: 색인(SQL) ──
    {
      id: 'S1',
      name: '(to_agent_id, message_id) 빼기 — last_n 이 받은 메시지를 다 본문째 정렬 · inbox · 받은 쪽 MAX 가 행을 다 걷는다',
      edits: [
        {
          file: SQLF,
          from: 'CREATE INDEX IF NOT EXISTS `idx_message_targets_to_agent_message` ON `message_targets` (`to_agent_id`, `message_id`);',
          to: 'SELECT 1;',
        },
      ],
      expect: [P_LASTN, P_INBOX, /② \/agents 받은 쪽 MAX/],
    },
    {
      id: 'S2',
      name: '(machine_id, kind, id) 빼기 — 규칙 이력이 (machine_id, id) 를 끝까지',
      edits: [
        {
          file: SQLF,
          from: 'CREATE INDEX IF NOT EXISTS `idx_machine_events_machine_kind` ON `machine_events` (`machine_id`, `kind`, `id`);',
          to: 'SELECT 1;',
        },
      ],
      expect: [P_MACHINE],
    },
    {
      id: 'S3',
      name: '(machine_id, ended_at DESC, status) 빼기 — 끝난 잠금 전부를 임시 B-tree 로 정렬',
      edits: [
        {
          file: SQLF,
          from: 'CREATE INDEX IF NOT EXISTS `idx_machine_claims_machine_ended` ON `machine_claims` (`machine_id`, `ended_at` DESC, `status`);',
          to: 'SELECT 1;',
        },
      ],
      expect: [P_MACHINE],
    },
    {
      id: 'S4',
      name: 'ended_at DESC → ASC — 앞에서부터 걸어 옛 동률 순서(status · rowid 오름)를 못 낸다(정렬이 남는다)',
      edits: [{ file: SQLF, from: '`ended_at` DESC, `status`', to: '`ended_at`, `status`' }],
      expect: [P_MACHINE, /시험 DB 에 넷이 그 표 · 그 칸 · 그 방향/],
    },
    {
      id: 'S5',
      name: '(machine_id, agent_id, granted_at) 빼기 — 구성원 마지막 잡은 시각 · 오늘 수가 잠금 행을 다 읽는다',
      edits: [
        {
          file: SQLF,
          from: 'CREATE INDEX IF NOT EXISTS `idx_machine_claims_machine_agent_granted` ON `machine_claims` (`machine_id`, `agent_id`, `granted_at`);',
          to: 'SELECT 1;',
        },
      ],
      expect: [P_MACHINE],
    },
    // ── C: schema.ts 의 안내(색인은 SQL 에만) ──
    {
      id: 'C1',
      name: 'schema.ts message_targets 옆에서 0043 색인 이름 빼기',
      edits: [
        {
          file: SCHEMA,
          from: 'MAX = 0043 idx_message_targets_to_agent_message(to_agent_id, message_id)',
          to: 'MAX = 0043 (to_agent_id, message_id)',
        },
      ],
      expect: [/schema\.ts 가 0043 색인을 이름으로/],
    },
    {
      id: 'C2',
      name: 'schema.ts 머신 표 머리에서 0043 색인 이름 빼기',
      edits: [
        {
          file: SCHEMA,
          from:
            '// idx_machine_events_machine_kind(machine_id, kind, id) · idx_machine_claims_machine_ended(machine_id, ended_at DESC, status) ·\n' +
            '// idx_machine_claims_machine_agent_granted(machine_id, agent_id, granted_at).',
          to: '// machine_events(machine_id, kind, id) · machine_claims(machine_id, ended_at DESC, status) · machine_claims(machine_id, agent_id, granted_at).',
        },
      ],
      expect: [/schema\.ts 가 0043 색인을 이름으로/],
    },
    // ── T: 시험 DB 를 만드는 길 ──
    {
      id: 'T1',
      name: 'setup-testdb 의 MIGRATIONS 에서 0043 빼기 — 시험 DB 에 색인이 없다',
      edits: [{ file: SETUP, from: "  '0043_message_targets_machine_indexes',\n", to: '' }],
      expect: [/시험 DB 에 넷이 그 표 · 그 칸 · 그 방향/, P_LASTN],
    },
    // ── R: read_messages(last_n) ──
    {
      id: 'R1',
      name: 'last_n 정렬을 옛 칸 messages.id 로 — 색인으로 못 풀어 임시 B-tree',
      edits: [
        {
          file: RM,
          from: '.orderBy(desc(messageTargets.messageId))',
          to: '.orderBy(desc(messages.id))',
        },
      ],
      expect: [P_LASTN],
    },
    // R2(before_id 만 옛 칸 messages.id 로)는 뺐다 — 동치 돌연변이다: SQLite 가 조인 등식(message_id = messages.id)으로
    // messages.id < ? 를 message_id < ? 로 옮겨 같은 색인 범위를 쓴다(계획 · 행 · 시간 같음 — 11-12 사본 · 처음 돌린 판에서 놓침 1).
    // ── I: inbox ──
    {
      id: 'I1',
      name: 'inbox 를 옛 한 집계로(COUNT(CASE …) + MAX · IS NOT NULL) — 받은 행을 다 걷는다',
      edits: [
        {
          file: INBOX,
          from:
            '  const row = db\n' +
            '    .select({\n' +
            '      id: agents.id,\n' +
            '      status: agents.status,\n' +
            "      pending: sql<number>`(SELECT COUNT(${messageTargets.messageId}) FROM ${messageTargets} WHERE ${messageTargets.toAgentId} = ${agentId} AND ${messageTargets.status} = 'pending')`,\n" +
            '      latest: sql<\n' +
            '        number | null\n' +
            '      >`(SELECT MAX(${messageTargets.messageId}) FROM ${messageTargets} WHERE ${messageTargets.toAgentId} = ${agentId})`,\n' +
            '    })\n' +
            '    .from(agents)\n' +
            '    .where(eq(agents.id, agentId))\n' +
            '    .get();\n' +
            "  if (!row || row.status === 'deleted') return null;\n" +
            '  return { agentId: row.id, pending: row.pending ?? 0, latestMsgId: row.latest ?? null };\n',
          to:
            '  const agent = db.select({ id: agents.id, status: agents.status }).from(agents).where(eq(agents.id, agentId)).get();\n' +
            "  if (!agent || agent.status === 'deleted') return null;\n" +
            '  const row = db\n' +
            '    .select({\n' +
            "      pending: sql<number>`COUNT(CASE WHEN ${messageTargets.status} = 'pending' THEN 1 END)`,\n" +
            '      latest: sql<number | null>`MAX(${messageTargets.messageId})`,\n' +
            '    })\n' +
            '    .from(messageTargets)\n' +
            '    .where(sql`${messageTargets.toAgentId} = ${agentId} AND ${messageTargets.messageId} IS NOT NULL`)\n' +
            '    .get();\n' +
            '  return { agentId: agent.id, pending: row?.pending ?? 0, latestMsgId: row?.latest ?? null };\n',
        },
      ],
      expect: [P_INBOX],
    },
    {
      id: 'I2',
      name: 'pending 을 COUNT(*) 로 — message_id 없는 줄까지 센다(read_messages 가 못 받는 "1건")',
      edits: [
        { file: INBOX, from: 'COUNT(${messageTargets.messageId}) FROM', to: 'COUNT(*) FROM' },
      ],
      expect: [/③ inbox 값 = 옛 질의/],
    },
    {
      id: 'I3',
      name: 'pending 에 IS NOT NULL 거르개 — SQLite 가 (to_agent_id, message_id) 범위로 써서 받은 행을 다 걷는다(수는 같다)',
      edits: [
        {
          file: INBOX,
          from: "${messageTargets.status} = 'pending')`",
          to: "${messageTargets.status} = 'pending' AND ${messageTargets.messageId} IS NOT NULL)`",
        },
      ],
      expect: [P_INBOX],
    },
    // ── M: 머신 상세 · 잃음 알림 ──
    {
      id: 'M1',
      name: '규칙 이력을 옛 IN 한 문장으로 — (machine_id, id) 를 끝까지 걷는다',
      edits: [
        {
          file: STORE,
          from:
            '  const rulesHistory = RULE_EVENT_KINDS.flatMap((kind) =>\n' +
            '    db\n' +
            '      .select()\n' +
            '      .from(machineEvents)\n' +
            '      .where(and(eq(machineEvents.machineId, m.id), eq(machineEvents.kind, kind)))\n' +
            '      .orderBy(desc(machineEvents.id))\n' +
            '      .limit(20)\n' +
            '      .all(),\n' +
            '  )\n' +
            '    .sort((a, b) => b.id - a.id)\n' +
            '    .slice(0, 20)\n' +
            '    .map(eventView);\n',
          to:
            '  const rulesHistory = db\n' +
            '    .select()\n' +
            '    .from(machineEvents)\n' +
            '    .where(and(eq(machineEvents.machineId, m.id), inArray(machineEvents.kind, [...RULE_EVENT_KINDS])))\n' +
            '    .orderBy(desc(machineEvents.id))\n' +
            '    .limit(20)\n' +
            '    .all()\n' +
            '    .map(eventView);\n',
        },
      ],
      expect: [P_MACHINE],
    },
    {
      id: 'M2',
      name: '끝난 잠금 정렬에서 동률 칸(status · rowid) 빼기 — 순서가 계획에 달린다(NOT INDEXED 면 rowid 순)',
      edits: [
        {
          file: STORE,
          from: '.orderBy(desc(machineClaims.endedAt), asc(machineClaims.status), sql`${machineClaims}.rowid`)',
          to: '.orderBy(desc(machineClaims.endedAt))',
        },
      ],
      expect: [/③ 끝난 잠금\(동률 포함\)/],
    },
    {
      id: 'M3',
      name: 'membersOf 두 번 — 요약이 따로 다시 묻는다',
      edits: [
        { file: STORE, from: '...summaryOf(db, m, memberList),', to: '...summaryOf(db, m),' },
      ],
      expect: [P_MACHINE],
    },
    {
      id: 'M4',
      name: '잃음 알림 뒤 잠금의 순서 빼기 — 0043 의 다른 색인을 골라 순서가 바뀐다',
      edits: [
        {
          file: STORE,
          from: '      .orderBy(asc(machineClaims.status), sql`${machineClaims}.rowid`)\n      .all();',
          to: '      .all();',
        },
      ],
      expect: [/잃음 알림의 뒤 잠금/],
    },
  ],
} satisfies MutationBundle;
