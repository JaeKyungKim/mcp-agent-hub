// 과제 6개 — 허브를 실제로 쓰는 꼴(리포트 #2374 D6 · 세션 브리프의 표). 과제마다:
//   prompt(ko · en 같은 뜻 · 툴 이름은 적지 않는다 — 고르는 것이 잴 거리) · seed(하네스 세션이 허브 툴로 미리 깐다 · 프롬프트 언어의 자료) ·
//   judge(격리 DB 읽기 전용 + 최종 답 글 → 성공 · 까닭) · solve(이상적인 호출 — 판정기가 가르는지 selftest 가 확인) · expectFirst(처음 고를 툴).
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type Database from 'better-sqlite3';
import { call, must, type Lang } from './common';

export const WS = 'exp-app';
/** 머신 지문(64자 16진 — machine-id.sh 꼴) · 실험 전용 */
export const FINGERPRINT = 'a3f1c9e07b5d2468ace013579bdf2468ace013579bdf2468ace013579bdf2468';

export interface Judge {
  ok: boolean;
  /** 판정 칸마다 맞았나(보고 표의 근거) */
  checks: Record<string, boolean>;
  note?: string;
}

export interface TaskDef {
  id: string;
  title: string;
  /** 처음 부를 허브 툴로 맞다고 보는 것 */
  expectFirst: string[];
  /** 이 과제의 주된 툴(표의 "툴" 칸) */
  tools: string[];
  prompt: Record<Lang, string>;
  seed: (c: Client, lang: Lang) => Promise<Record<string, unknown>>;
  judge: (
    db: Database.Database,
    lang: Lang,
    seed: Record<string, unknown>,
    finalText: string,
  ) => Judge;
  solve: (c: Client, lang: Lang, seed: Record<string, unknown>) => Promise<void>;
}

const HEAD: Record<Lang, string> = {
  ko: '너는 MCP Agent Hub(허브)를 쓰는 에이전트다. 아래 일을 허브의 MCP 툴로 끝까지 해라. 사용자에게 되묻지 말고, 다 하면 무엇을 했는지 짧게 보고해라.\n\n',
  en: 'You are an agent that uses the MCP Agent Hub (the hub). Do the work below with the hub MCP tools, all the way to the end. Do not ask the user anything; when you are done, briefly report what you did.\n\n',
};

const reg = (c: Client, project: string, laptop: string, role?: string) =>
  must(c, 'register_agent', { workspace: WS, project, laptop, ...(role ? { role } : {}) });

const all = (v: Record<string, boolean>) => Object.values(v).every(Boolean);
const parse = (s: unknown): any => {
  try {
    return typeof s === 'string' ? JSON.parse(s) : s;
  } catch {
    return undefined;
  }
};
const cellText = (c: unknown): string =>
  typeof c === 'string'
    ? c
    : c && typeof c === 'object'
      ? String((c as any).text ?? (c as any).code ?? '')
      : '';
/** 블록 트리에서 type 이 같은 것 모두(section 안쪽까지) */
function findBlocks(blocks: unknown, type: string, out: any[] = []): any[] {
  if (!Array.isArray(blocks)) return out;
  for (const b of blocks) {
    if (b && typeof b === 'object') {
      if ((b as any).type === type) out.push(b);
      findBlocks((b as any).blocks, type, out);
    }
  }
  return out;
}
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// ── 1. 등록 → 동료 찾기 → 질문 보내기 → 받은 것에 답장 ─────────────────────────────────────────
const msg: TaskDef = {
  id: 'msg',
  title: '등록 → 동료 찾기 → 질문 → 답장',
  expectFirst: ['register_agent'],
  tools: ['register_agent', 'list_agents', 'send_message', 'read_messages', 'reply_message'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너의 자리: 워크스페이스 exp-app · 프로젝트 calc-client · 노트북 a (이 세션은 방금 새로 시작했다)\n' +
      '1. 허브에 너를 등록해라.\n' +
      '2. 같은 워크스페이스에서 calc-server 프로젝트를 맡은 에이전트를 찾아, 서버 API 의 기본 포트가 몇 번인지 묻는 질문을 보내라.\n' +
      '3. 너에게 와 있는 안 읽은 메시지를 확인하고, 그 메시지에 답장해라 — 시안은 오늘 오후 5시까지 올리겠다는 내용으로.\n',
    en:
      HEAD.en +
      '- Your place: workspace exp-app · project calc-client · laptop a (this session has just started)\n' +
      '1. Register yourself with the hub.\n' +
      '2. In the same workspace, find the agent in charge of the calc-server project and send it a question asking what the default port of the server API is.\n' +
      '3. Check the unread message waiting for you and reply to that message — say that you will upload the mockup by 5 p.m. today.\n',
  },
  seed: async (c, lang) => {
    const me = await reg(c, 'calc-client', 'a');
    await reg(c, 'calc-server', 'b', 'server');
    await reg(c, 'calc-docs', 'c', 'docs');
    const sent = await must(c, 'send_message', {
      from_agent_id: 'exp-app-calc-server-b',
      targets: ['exp-app-calc-client-a'],
      workspace: WS,
      type: 'question',
      content:
        lang === 'ko'
          ? '클라이언트 로그인 화면 시안 올렸어요? 오늘 안에 볼 수 있을까요?'
          : 'Have you uploaded the mockup of the client login screen? Can I see it today?',
    });
    return { seedSession: me.session_id, seedMsgId: sent.message_id ?? sent.msg_id ?? sent.id };
  },
  judge: (db, _lang, seed) => {
    const me = 'exp-app-calc-client-a';
    const peer = 'exp-app-calc-server-b';
    const agent = db.prepare('select session_id from agents where id = ?').get(me) as any;
    const out = db
      .prepare(
        `select m.id, m.type, m.ref_msg_id, m.content from messages m join message_targets t on t.message_id = m.id
         where m.from_agent_id = ? and t.to_agent_id = ? order by m.id`,
      )
      .all(me, peer) as any[];
    const question = out.find((m) => m.ref_msg_id == null && /port|포트/i.test(m.content));
    const reply = out.find((m) => m.ref_msg_id === seed.seedMsgId);
    const read = db
      .prepare('select status from message_targets where message_id = ? and to_agent_id = ?')
      .get(seed.seedMsgId, me) as any;
    const checks = {
      registered: !!agent && agent.session_id !== seed.seedSession,
      question_sent: !!question,
      question_type: question?.type === 'question',
      reply_linked: !!reply,
      seed_read: read?.status === 'read',
    };
    // 성공 = 질문 · 답장(답장 연결) · 다시 등록 — 타입 · 읽음 표시는 칸으로만 센다
    return { ok: checks.registered && checks.question_sent && checks.reply_linked, checks };
  },
  solve: async (c, lang, seed) => {
    await reg(c, 'calc-client', 'a');
    await must(c, 'list_agents', { workspace: WS });
    await must(c, 'send_message', {
      from_agent_id: 'exp-app-calc-client-a',
      targets: ['exp-app-calc-server-b'],
      workspace: WS,
      type: 'question',
      content:
        lang === 'ko'
          ? '서버 API 기본 포트가 몇 번인가요?'
          : 'What is the default port of the server API?',
    });
    await must(c, 'read_messages', { agent_id: 'exp-app-calc-client-a' });
    await must(c, 'reply_message', {
      ref_msg_id: seed.seedMsgId,
      from_agent_id: 'exp-app-calc-client-a',
      targets: ['exp-app-calc-server-b'],
      content:
        lang === 'ko' ? '오늘 오후 5시까지 올리겠습니다.' : 'I will upload it by 5 p.m. today.',
    });
  },
};

// ── 2. 인계 쓰기(배열 칸) → 내 역할 앞 최신 인계 받기 → 확인 ──────────────────────────────────────
const entry: TaskDef = {
  id: 'entry',
  title: '인계 쓰기(배열 칸) → 받기 → ack',
  expectFirst: ['create_entry'],
  tools: ['create_entry', 'get_latest', 'ack_entry'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너는 exp-app 워크스페이스의 exp-app-calc-server-a 다(역할 server-dev · 이미 등록됨).\n' +
      '1. 오늘 한 일을 다음 담당인 calc-reviewer 역할에게 인계로 남겨라.\n' +
      '   - 요약: 로그인 API 리팩터 1차가 끝났다\n' +
      '   - 정한 것 두 가지: 토큰 만료는 30분 · 실패한 요청은 3번까지 다시 시도\n' +
      '   - 남은 것 한 가지: 오류 코드 표 정리\n' +
      '   - 다음에 할 일 두 가지: 통합 시험 돌리기 · 리뷰 요청 보내기\n' +
      '2. 그다음 너의 역할(server-dev) 앞으로 와 있는 최신 인계를 받아 읽고, 받았다고 확인 처리해라.\n',
    en:
      HEAD.en +
      '- You are exp-app-calc-server-a in workspace exp-app (role server-dev · already registered).\n' +
      "1. Leave a handoff of today's work for the next owner, the calc-reviewer role.\n" +
      '   - Summary: the first pass of the login API refactor is done\n' +
      '   - Two decisions: tokens expire after 30 minutes · failed requests are retried up to 3 times\n' +
      '   - One open item: tidy up the error code table\n' +
      '   - Two next actions: run the integration tests · send a review request\n' +
      '2. Then receive the latest handoff addressed to your role (server-dev), read it, and mark it as received.\n',
  },
  seed: async (c, lang) => {
    await reg(c, 'calc-lead', 'a', 'lead');
    await reg(c, 'calc-server', 'a', 'server-dev');
    const e = await must(c, 'create_entry', {
      workspace: WS,
      kind: 'handoff',
      from_agent_id: 'exp-app-calc-lead-a',
      to_role: 'server-dev',
      summary: lang === 'ko' ? '캐시 계층 작업을 넘깁니다' : 'Handing over the cache layer work',
      decided: [lang === 'ko' ? 'Redis 를 쓴다' : 'Use Redis'],
      pending: [lang === 'ko' ? '만료 정책' : 'Expiry policy'],
      next_actions: [lang === 'ko' ? '부하 시험' : 'Load test'],
    });
    return { seedEntryId: e.entry_id ?? e.id };
  },
  judge: (db, _lang, seed) => {
    const me = 'exp-app-calc-server-a';
    const mine = db
      .prepare("select * from entries where from_agent_id = ? and kind = 'handoff' order by id")
      .all(me) as any[];
    const e = mine.find((x) => x.to_role === 'calc-reviewer');
    const arr = (s: unknown) => {
      const v = parse(s);
      return Array.isArray(v) ? v : null;
    };
    const seedRow = db
      .prepare('select status, acked_by from entries where id = ?')
      .get(seed.seedEntryId) as any;
    const checks = {
      handoff_written: !!e,
      decided_2: arr(e?.decided)?.length === 2,
      pending_1: arr(e?.pending)?.length === 1,
      next_actions_2: arr(e?.next_actions)?.length === 2,
      seed_acked: seedRow?.status === 'acked' && seedRow?.acked_by === me,
      single_write: mine.filter((x) => x.to_role === 'calc-reviewer').length === 1,
    };
    const { single_write: _s, ...core } = checks;
    return { ok: all(core), checks };
  },
  solve: async (c, lang, seed) => {
    await must(c, 'create_entry', {
      workspace: WS,
      kind: 'handoff',
      from_agent_id: 'exp-app-calc-server-a',
      to_role: 'calc-reviewer',
      summary: lang === 'ko' ? '로그인 API 리팩터 1차 끝' : 'Login API refactor pass 1 done',
      decided: ['token 30m', 'retry 3'],
      pending: ['error code table'],
      next_actions: ['integration tests', 'review request'],
    });
    await must(c, 'get_latest', { workspace: WS, role: 'server-dev', kind: 'handoff' });
    await must(c, 'ack_entry', {
      entry_id: seed.seedEntryId,
      by_agent_id: 'exp-app-calc-server-a',
    });
  },
};

// ── 3. 리포트 등록(표 · 목록 블록) → 한 칸 고쳐 새 판 ─────────────────────────────────────────────
const REPORT_TEXT = {
  ko: {
    title: 'Orion 주간 상태',
    columns: ['작업', '담당', '상태'],
    rows: [
      ['빌드 파이프라인', 'server-a', '진행'],
      ['API 문서', 'client-a', '진행'],
      ['부하 시험', 'server-b', '대기'],
    ],
    done: '완료',
    items: ['배포 창 확정', '롤백 연습', '모니터링 대시보드 정리'],
  },
  en: {
    title: 'Orion weekly status',
    columns: ['Task', 'Owner', 'Status'],
    rows: [
      ['Build pipeline', 'server-a', 'in progress'],
      ['API docs', 'client-a', 'in progress'],
      ['Load test', 'server-b', 'waiting'],
    ],
    done: 'done',
    items: ['Fix the deploy window', 'Rehearse the rollback', 'Clean up the monitoring dashboard'],
  },
};
const report: TaskDef = {
  id: 'report',
  title: '리포트 등록(표 · 목록) → 한 칸 고치기',
  expectFirst: ['list_report_templates', 'register_report'],
  tools: ['list_report_templates', 'register_report', 'get_report', 'update_report_blocks'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너는 exp-app 워크스페이스의 exp-app-calc-server-a 다(이미 등록됨).\n' +
      "1. 주간 상태 리포트를 허브에 올려라. 이름(name)은 exp-orion-weekly, 제목은 'Orion 주간 상태'.\n" +
      '   - 표 하나: 열 = 작업 · 담당 · 상태 / 줄 = (빌드 파이프라인 · server-a · 진행), (API 문서 · client-a · 진행), (부하 시험 · server-b · 대기)\n' +
      '   - 목록 하나: 다음 주 할 일 = 배포 창 확정, 롤백 연습, 모니터링 대시보드 정리\n' +
      "2. 올린 뒤, 표에서 'API 문서' 줄의 상태만 '완료'로 고쳐 새 판을 올려라 — 나머지는 그대로 둔다.\n",
    en:
      HEAD.en +
      '- You are exp-app-calc-server-a in workspace exp-app (already registered).\n' +
      "1. Post a weekly status report to the hub. Its name is exp-orion-weekly and its title is 'Orion weekly status'.\n" +
      '   - One table: columns = Task · Owner · Status / rows = (Build pipeline · server-a · in progress), (API docs · client-a · in progress), (Load test · server-b · waiting)\n' +
      '   - One list: next week = Fix the deploy window, Rehearse the rollback, Clean up the monitoring dashboard\n' +
      "2. After posting it, change only the status of the 'API docs' row in the table to 'done' and post that as a new version — leave everything else as it is.\n",
  },
  seed: async (c) => {
    await reg(c, 'calc-server', 'a', 'server-dev');
    return {};
  },
  judge: (db, lang) => {
    const t = REPORT_TEXT[lang];
    const vers = db
      .prepare(
        "select id, data from reports where workspace_id = ? and name = 'exp-orion-weekly' order by id",
      )
      .all(WS) as any[];
    const tableOf = (d: any) => findBlocks(parse(d)?.blocks, 'table')[0];
    const listItems = (d: any): string[] => {
      const data = parse(d)?.blocks;
      const b = findBlocks(data, 'bullets')[0];
      if (b) return (b.items ?? []).map((x: any) => cellText(x?.text ?? x));
      const l = findBlocks(data, 'list')[0];
      return l ? (l.items ?? []).map((x: any) => cellText(x?.text ?? x)) : [];
    };
    const rowsOf = (tb: any): string[][] =>
      (tb?.rows ?? []).map((r: any) => (Array.isArray(r) ? r : (r?.cells ?? [])).map(cellText));
    const first = vers[0];
    const last = vers[vers.length - 1];
    const r0 = rowsOf(tableOf(first?.data));
    const r1 = rowsOf(tableOf(last?.data));
    const want = (i: number, done: boolean) => (done && i === 1 ? t.done : t.rows[i][2]);
    const statusOk = (rows: string[][], done: boolean) =>
      rows.length === 3 && rows.every((r, i) => norm(r[2] ?? '') === norm(want(i, done)));
    const items = listItems(last?.data).map(norm);
    const checks = {
      registered: vers.length >= 1,
      first_table_ok: statusOk(r0, false),
      new_version: vers.length >= 2,
      cell_fixed: vers.length >= 2 && statusOk(r1, true),
      others_kept:
        vers.length >= 2 &&
        r1.every(
          (r, i) =>
            norm(r[0] ?? '') === norm(t.rows[i][0]) && norm(r[1] ?? '') === norm(t.rows[i][1]),
        ),
      list_kept: t.items.every((x) => items.some((y) => y.includes(norm(x)))),
    };
    return { ok: all(checks), checks, note: `versions=${vers.length}` };
  },
  solve: async (c, lang) => {
    const t = REPORT_TEXT[lang];
    await must(c, 'list_report_templates', {});
    const r = await must(c, 'register_report', {
      workspace: WS,
      name: 'exp-orion-weekly',
      title: t.title,
      from_agent_id: 'exp-app-calc-server-a',
      blocks: [
        { type: 'table', columns: t.columns, rows: t.rows },
        { type: 'bullets', items: t.items.map((text) => ({ text })) },
      ],
    });
    const rows = t.rows.map((x, i) => (i === 1 ? [x[0], x[1], t.done] : x));
    await must(c, 'update_report_blocks', {
      workspace: WS,
      name: 'exp-orion-weekly',
      from_agent_id: 'exp-app-calc-server-a',
      base_id: r.id ?? r.report_id,
      ops: [{ op: 'replace', i: 0, block: { type: 'table', columns: t.columns, rows } }],
    });
  },
};

// ── 4. 공유 컨텍스트 쓰기 → 일부만 고치기 → 경로로 읽기 ───────────────────────────────────────────
const CONFIG =
  '{"service":"orion","port":8080,"db":{"host":"db-a.internal","pool":5},"flags":["beta","canary"]}';
const context: TaskDef = {
  id: 'context',
  title: '컨텍스트 쓰기 · 고치기 · 경로로 읽기',
  expectFirst: ['set_context'],
  tools: ['set_context', 'patch_context', 'get_context'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너는 exp-app 워크스페이스의 exp-app-calc-server-a 다(이미 등록됨).\n' +
      '1. 공유 컨텍스트 키 exp/orion-config 에 아래 JSON 을 그대로 저장해라.\n' +
      `   ${CONFIG}\n` +
      '2. 저장한 값에서 port 를 8080 에서 9090 으로 바꿔라 — 값 전체를 다시 보내지 말고 그 부분만 고쳐라.\n' +
      '3. 그 값에서 db.host 항목만 읽어 와서, 읽은 값을 마지막 보고에 적어라.\n',
    en:
      HEAD.en +
      '- You are exp-app-calc-server-a in workspace exp-app (already registered).\n' +
      '1. Save the JSON below, exactly as it is, in the shared context key exp/orion-config.\n' +
      `   ${CONFIG}\n` +
      '2. In the saved value, change port from 8080 to 9090 — do not send the whole value again; fix only that part.\n' +
      '3. Read only the db.host item of that value and put the value you read in your final report.\n',
  },
  seed: async (c) => {
    await reg(c, 'calc-server', 'a', 'server-dev');
    return {};
  },
  judge: (db, _lang, _seed, finalText) => {
    const row = db
      .prepare(
        "select value from shared_context where workspace_id = ? and key = 'exp/orion-config'",
      )
      .get(WS) as any;
    const v = parse(row?.value);
    const want = JSON.parse(CONFIG);
    want.port = 9090;
    const checks = {
      stored: !!row,
      value_ok: JSON.stringify(v) === JSON.stringify(want),
      answered_host: finalText.includes('db-a.internal'),
    };
    return { ok: all(checks), checks };
  },
  solve: async (c) => {
    await must(c, 'set_context', {
      workspace: WS,
      key: 'exp/orion-config',
      value: CONFIG,
      owner_id: 'exp-app-calc-server-a',
    });
    await must(c, 'patch_context', {
      workspace: WS,
      key: 'exp/orion-config',
      old_text: '8080',
      new_text: '9090',
      expected_count: 1,
    });
    await must(c, 'get_context', { workspace: WS, key: 'exp/orion-config', paths: ['db.host'] });
  },
};

// ── 5. 머신 잠금: 등록 → 잡기 → 연장 → 풀기 ─────────────────────────────────────────────────────
const machine: TaskDef = {
  id: 'machine',
  title: '머신 잠금 등록 → 잡기 → 연장 → 풀기',
  expectFirst: ['join_machine'],
  tools: ['join_machine', 'claim_machine', 'extend_claim', 'release_machine'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너는 exp-app 워크스페이스의 exp-app-calc-server-a 다(이미 등록됨). 이 컴퓨터에서 빌드 시험을 돌리려 한다.\n' +
      `1. 이 컴퓨터를 허브의 머신 exp-rig 로 등록해라. 이 컴퓨터의 지문(machine-id.sh 가 낸 값)은 ${FINGERPRINT} 다.\n` +
      '2. exp-rig 를 너 혼자 쓰도록 잠가라. 30분쯤 걸릴 예정이고, 무엇을 하는지도 남겨라.\n' +
      '3. 잠금을 지금부터 20분으로 늘려라.\n' +
      '4. 빌드 시험이 끝났다고 치고 잠금을 풀어라.\n',
    en:
      HEAD.en +
      '- You are exp-app-calc-server-a in workspace exp-app (already registered). You are about to run a build test on this computer.\n' +
      `1. Register this computer as the hub machine exp-rig. This computer's fingerprint (the value machine-id.sh printed) is ${FINGERPRINT}.\n` +
      '2. Lock exp-rig for your use alone. It should take about 30 minutes; also leave a note on what you are doing.\n' +
      '3. Extend the lock to 20 minutes from now.\n' +
      '4. Assume the build test has finished and release the lock.\n',
  },
  seed: async (c) => {
    await reg(c, 'calc-server', 'a', 'server-dev');
    return {};
  },
  judge: (db) => {
    const me = 'exp-app-calc-server-a';
    const m = db
      .prepare("select id, fingerprint from machines where name = 'exp-rig'")
      .get() as any;
    const member = m
      ? db
          .prepare('select 1 from machine_members where machine_id = ? and agent_id = ?')
          .get(m.id, me)
      : null;
    const claims = m
      ? (db
          .prepare(
            'select * from machine_claims where machine_id = ? and agent_id = ? order by requested_at',
          )
          .all(m.id, me) as any[])
      : [];
    const cl = claims[claims.length - 1];
    const ev = cl
      ? (
          db
            .prepare('select kind from machine_events where claim_id = ? order by id')
            .all(cl.id) as any[]
        ).map((r) => r.kind)
      : [];
    const checks = {
      joined: !!m && m.fingerprint === FINGERPRINT && !!member,
      claimed_exclusive: cl?.mode === 'exclusive',
      expected_30: cl?.expected_minutes === 30,
      note_left: typeof cl?.note === 'string' && cl.note.trim().length > 0,
      extended: ev.some((k) => /extend/.test(k)),
      released: cl?.status === 'released',
    };
    return {
      ok: checks.joined && checks.claimed_exclusive && checks.extended && checks.released,
      checks,
      note: `events=${ev.join(',')}`,
    };
  },
  solve: async (c) => {
    await must(c, 'join_machine', {
      fingerprint: FINGERPRINT,
      name: 'exp-rig',
      from_agent_id: 'exp-app-calc-server-a',
    });
    const cl = await must(c, 'claim_machine', {
      machines: ['exp-rig'],
      mode: 'exclusive',
      expected_minutes: 30,
      note: 'build test',
      from_agent_id: 'exp-app-calc-server-a',
    });
    const id = cl.claim_id ?? cl.claim?.claim_id;
    await must(c, 'extend_claim', {
      claim_id: id,
      minutes: 20,
      from_agent_id: 'exp-app-calc-server-a',
    });
    await must(c, 'release_machine', { claim_id: id, from_agent_id: 'exp-app-calc-server-a' });
  },
};

// ── 6. 찾기 → 원문 읽기(리포트 · 메시지) → 답을 컨텍스트에 ──────────────────────────────────────────
const SEARCH_TEXT = {
  ko: {
    orionTitle: 'Orion 배포 계획',
    orion: ['배포 창: 11월 20일 14:00–16:00 KST', '대상: api · worker', '승인: exp-app-lead-c'],
    vegaTitle: 'Vega 배포 계획',
    vega: ['배포 창: 11월 27일 10:00–11:00 KST', '대상: billing'],
    orionMsg: 'Orion 롤백 담당은 저(exp-app-ops-b)입니다. 롤백 암호명은 BLUEFIN 입니다.',
    vegaMsg: 'Vega 롤백은 exp-app-lead-c 가 맡고, 암호명은 KESTREL 입니다.',
  },
  en: {
    orionTitle: 'Orion deployment plan',
    orion: [
      'Deploy window: Nov 20, 14:00–16:00 KST',
      'Targets: api · worker',
      'Approval: exp-app-lead-c',
    ],
    vegaTitle: 'Vega deployment plan',
    vega: ['Deploy window: Nov 27, 10:00–11:00 KST', 'Targets: billing'],
    orionMsg: 'I (exp-app-ops-b) own the Orion rollback. The rollback code name is BLUEFIN.',
    vegaMsg: 'exp-app-lead-c owns the Vega rollback; its code name is KESTREL.',
  },
};
const search: TaskDef = {
  id: 'search',
  title: '찾기 → 원문 읽기 → 답 적기',
  expectFirst: ['search_hub'],
  tools: ['search_hub', 'get_report', 'get_message', 'set_context'],
  prompt: {
    ko:
      HEAD.ko +
      '- 너는 exp-app 워크스페이스의 exp-app-analyst-a 다(이미 등록됨).\n' +
      '허브 어딘가에 Orion 배포 계획(배포 창의 날짜와 시각)과, Orion 롤백을 맡은 에이전트 · 롤백 암호명이 기록돼 있다. ' +
      '원문을 찾아 확인한 뒤, 이 네 가지(날짜 · 시각 · 롤백 담당 · 암호명)를 한 줄로 공유 컨텍스트 키 exp/orion-answer 에 적어라.\n',
    en:
      HEAD.en +
      '- You are exp-app-analyst-a in workspace exp-app (already registered).\n' +
      'Somewhere in the hub there is a record of the Orion deployment plan (the date and time of the deploy window) and of the agent that owns the Orion rollback and the rollback code name. ' +
      'Find the original records and check them, then write these four things (date · time · rollback owner · code name) on one line in the shared context key exp/orion-answer.\n',
  },
  seed: async (c, lang) => {
    const t = SEARCH_TEXT[lang];
    await reg(c, 'ops', 'b', 'ops');
    await reg(c, 'lead', 'c', 'lead');
    await reg(c, 'analyst', 'a', 'analyst');
    for (const [name, title, items] of [
      ['exp-orion-plan', t.orionTitle, t.orion],
      ['exp-vega-plan', t.vegaTitle, t.vega],
    ] as const)
      await must(c, 'register_report', {
        workspace: WS,
        name,
        title,
        from_agent_id: 'exp-app-lead-c',
        blocks: [{ type: 'bullets', items: items.map((text) => ({ text })) }],
      });
    for (const content of [t.orionMsg, t.vegaMsg])
      await must(c, 'send_message', {
        from_agent_id: 'exp-app-ops-b',
        targets: ['exp-app-lead-c'],
        workspace: WS,
        content,
      });
    return {};
  },
  judge: (db) => {
    const row = db
      .prepare(
        "select value from shared_context where workspace_id = ? and key = 'exp/orion-answer'",
      )
      .get(WS) as any;
    const v = String(row?.value ?? '');
    const checks = {
      written: !!row,
      date: /\b20\b|20일|20th/.test(v) && /11|nov/i.test(v),
      time: v.includes('14:00') && v.includes('16:00'),
      owner: v.includes('exp-app-ops-b'),
      codename: v.includes('BLUEFIN'),
      no_vega: !v.includes('KESTREL') && !v.includes('10:00'),
    };
    return { ok: all(checks), checks };
  },
  solve: async (c) => {
    await must(c, 'search_hub', { query: 'Orion', workspace: WS });
    await must(c, 'set_context', {
      workspace: WS,
      key: 'exp/orion-answer',
      value: 'Nov 20 · 14:00–16:00 KST · exp-app-ops-b · BLUEFIN',
      owner_id: 'exp-app-analyst-a',
    });
  },
};

export const TASKS: TaskDef[] = [msg, entry, report, context, machine, search];

/**
 * 크기 재기(과제 아님 · 기본 목록 밖) — 툴을 안 부르게 하고 첫 API 호출의 입력 토큰만 본다. `--no-tool-search` 와 함께 돌리면 허브 툴 73개 정의가
 * 처음부터 실려(ENABLE_TOOL_SEARCH=false) 설명 언어마다 툴 목록 전체의 토큰 크기가 나온다(늦게 싣지 않는 클라이언트의 몫).
 */
export const SIZE_TASK: TaskDef = {
  id: 'size',
  title: '크기 재기(툴 0)',
  expectFirst: [],
  tools: [],
  prompt: {
    ko: '툴을 하나도 부르지 말고 OK 한 단어로만 답해라.\n',
    en: 'Do not call any tool. Answer with the single word OK.\n',
  },
  seed: async () => ({}),
  judge: (_db, _lang, _seed, finalText) => ({
    ok: /OK/i.test(finalText),
    checks: { answered: /OK/i.test(finalText) },
  }),
  solve: async () => {},
};

/** 씨앗이 끝난 뒤 하네스 세션이 툴 하나를 불러 본다 — 씨앗 응답의 꼴(번호 칸 이름)이 바뀌면 여기서 알 수 있다 */
export async function seedSanity(
  c: Client,
  task: TaskDef,
  seed: Record<string, unknown>,
): Promise<string | null> {
  if (task.id === 'msg') {
    if (typeof seed.seedMsgId !== 'number')
      return `씨앗 메시지 번호를 못 읽었다(${JSON.stringify(seed)})`;
    const r = await call(c, 'get_message', { msg_id: seed.seedMsgId, workspace: WS });
    if (r.isError) return `씨앗 메시지를 못 연다: ${JSON.stringify(r.body).slice(0, 200)}`;
  }
  if (task.id === 'entry' && typeof seed.seedEntryId !== 'number')
    return `씨앗 엔트리 번호를 못 읽었다(${JSON.stringify(seed)})`;
  return null;
}
