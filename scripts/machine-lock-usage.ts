// 머신 잠금 사용 현황 — hub.db 를 **읽기 전용**으로 열어 집계한다(쓰기 0 · 라이브 DB 에 대고 돌려도 된다).
// 10-12 잠금 첫날 점검 · 10-13 2단계 배포 뒤 점검에 쓴 집계를 저장소로 옮겼다(그 전엔 세션 임시 폴더에만 있었다).
//
// 사용:
//   npx tsx scripts/machine-lock-usage.ts                               # 전체 기간
//   npx tsx scripts/machine-lock-usage.ts --since 2026-10-13            # 그날 허브 현지 자정부터 — 잠금마다 한 줄도 찍는다
//   npx tsx scripts/machine-lock-usage.ts --since 2026-10-12T22:51:05Z  # 배포 시각부터 등
//   DB_PATH=./hub.db.copy npx tsx scripts/machine-lock-usage.ts
//
// 보는 것: 머신·등록 · 잠금 수(상태·모드·잡은 길·누가·임대·예상) · 쥔 시간 · 예상 넘김 · 연장(직접·자동) · 줄 대기 · 못 잡음 ·
//          만료·강제 · 같이 쥔 구간 · 허브 알림(hub:machines · 읽혔나) · 잃음 알림 사건.
// 잡은 길(mcp·rest) = requested 사건의 after.via(2단계부터) — 없으면 주소 유무(src/machines/store.ts 의 claimMeta 와 같은 규칙).
// 시각은 허브 현지 시각(src/util/local-time.ts) — 시간대를 소스에 얼리지 않는다.
import Database from 'better-sqlite3';
import path from 'node:path';
import { localIso } from '../src/util/local-time';
import { parseTimeArg } from '../src/machines/history';

interface Claim {
  id: string;
  machine_id: string;
  agent_id: string;
  mode: string;
  note: string | null;
  status: string;
  lease_minutes: number;
  expected_minutes: number | null;
  requested_at: string;
  granted_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
}
interface Ev {
  claim_id: string | null;
  kind: string;
  reason: string | null;
  after: string | null;
  ip: string | null;
}

function usage(msg: string): never {
  console.error(
    `${msg}\n사용: npx tsx scripts/machine-lock-usage.ts [--since YYYY-MM-DD | <ISO 시각>]`,
  );
  process.exit(1);
}
/**
 * `YYYY-MM-DD` 는 허브 현지 자정 · 그 밖은 ISO 시각 — 못 읽으면(달력에 없는 날 포함) 멈춘다(조용히 전체 기간으로 · 다른 날로 바꾸지 않는다).
 * 읽기 = 허브의 기간 이력과 같은 함수(src/machines/history.ts parseTimeArg · 사본이 2026-13-01 을 2027-01-01 로 굴렸다 — 리포트 #2211 머신-7).
 */
function sinceArg(): string | null {
  const i = process.argv.indexOf('--since');
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v) usage('--since 뒤에 날짜나 시각이 없다');
  const ms = parseTimeArg(v);
  if (ms === null) usage(`--since ${v} 를 읽지 못했다`);
  return new Date(ms).toISOString();
}

const SINCE = sinceArg();
const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), 'hub.db');
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
const ms = (iso: string | null) => (iso ? Date.parse(iso) : NaN);
const min = (x: number) => (Number.isFinite(x) ? Math.round((x / 60000) * 10) / 10 : null);
const at = (iso: string | null) =>
  iso ? (localIso(iso) ?? iso).slice(5, 16).replace('T', ' ') : '—';
// 에이전트 ID 그대로(옛 판은 한 팀의 워크스페이스 머리만 뗐다 — 그 팀 이름을 소스에 적지 않는다 · #3466 1a)
const short = (a: string) => a;
function tally<T>(rows: readonly T[], key: (r: T) => string): string {
  const t = new Map<string, number>();
  for (const r of rows) t.set(key(r), (t.get(key(r)) ?? 0) + 1);
  return (
    [...t.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`)
      .join(' · ') || '없음'
  );
}

const machines = db.prepare('SELECT id, name, rules_version FROM machines ORDER BY name').all() as {
  id: string;
  name: string;
  rules_version: number;
}[];
const nameOf = new Map(machines.map((m) => [m.id, m.name]));
console.log(`== DB ${DB_PATH}${SINCE ? ` · ${at(SINCE)} 부터` : ' · 전체 기간'}`);
console.log(
  '== 머신',
  machines.map((m) => `${m.name}(규칙 v${m.rules_version})`).join(' · ') || '없음',
);
const members = db
  .prepare(
    `SELECT mm.machine_id, mm.agent_id, a.status FROM machine_members mm JOIN agents a ON a.id = mm.agent_id ORDER BY mm.joined_at`,
  )
  .all() as { machine_id: string; agent_id: string; status: string }[];
console.log(`== 등록 ${members.length}`);
for (const m of members)
  console.log(`   ${nameOf.get(m.machine_id)} · ${short(m.agent_id)} [${m.status}]`);

const claims = (
  SINCE
    ? db
        .prepare('SELECT * FROM machine_claims WHERE requested_at >= ? ORDER BY requested_at')
        .all(SINCE)
    : db.prepare('SELECT * FROM machine_claims ORDER BY requested_at').all()
) as Claim[];
const evBy = new Map<string, Ev[]>();
for (const e of db
  .prepare(
    `SELECT claim_id, kind, reason, after, ip FROM machine_events WHERE claim_id IS NOT NULL ORDER BY id`,
  )
  .all() as Ev[]) {
  const list = evBy.get(e.claim_id!) ?? [];
  list.push(e);
  evBy.set(e.claim_id!, list);
}
const viaOf = (c: Claim): string => {
  const r = (evBy.get(c.id) ?? []).find((e) => e.kind === 'requested');
  const via = r?.after ? (JSON.parse(r.after) as { via?: string }).via : undefined;
  return via === 'mcp' || via === 'rest' ? via : r?.ip ? 'rest' : 'mcp';
};
const count = (c: Claim, kind: string, reason?: string | null) =>
  (evBy.get(c.id) ?? []).filter(
    (e) => e.kind === kind && (reason === undefined || (e.reason ?? null) === reason),
  ).length;
const stateOf = (c: Claim) =>
  `${c.status}${c.end_reason && c.end_reason !== c.status ? '/' + c.end_reason : ''}`;

console.log(`\n== 잠금 요청 ${claims.length}건`);
if (claims.length) {
  console.log(
    `   첫 ${at(claims[0].requested_at)} · 끝 ${at(claims[claims.length - 1].requested_at)}`,
  );
  console.log('상태  ', tally(claims, stateOf));
  console.log(
    '모드  ',
    tally(claims, (c) => c.mode),
  );
  console.log('잡은 길', tally(claims, viaOf));
  console.log(
    '누가  ',
    tally(claims, (c) => `${short(c.agent_id)}:${viaOf(c)}`),
  );
  console.log(
    '임대  ',
    tally(claims, (c) => `${viaOf(c)} ${c.lease_minutes}분`),
  );
  console.log(
    '예상  ',
    tally(claims, (c) => `${viaOf(c)} ${c.expected_minutes === null ? '없음' : '밝힘'}`),
  );
}

if (SINCE) {
  console.log('\n== 잠금마다');
  for (const c of claims) {
    const held = c.granted_at
      ? min((c.ended_at ? ms(c.ended_at) : Date.now()) - ms(c.granted_at))
      : null;
    const waited = c.granted_at ? min(ms(c.granted_at) - ms(c.requested_at)) : null;
    console.log(
      `   ${at(c.requested_at)} ${nameOf.get(c.machine_id)} ${short(c.agent_id).slice(0, 28).padEnd(28)} ${c.mode.padEnd(9)} ${viaOf(c).padEnd(4)}` +
        ` 임대 ${String(c.lease_minutes).padStart(3)} · 예상 ${String(c.expected_minutes ?? '-').padStart(4)} · 쥔 ${held ?? '-'}분` +
        `${waited ? ` · 줄 ${waited}분` : ''} · 연장 직접 ${count(c, 'extended', null)} 자동 ${count(c, 'extended', 'auto')}` +
        `${count(c, 'auto_extend_stopped') ? ' · 상한 알림' : ''} · ${stateOf(c)}`,
    );
  }
}

const ended = claims.filter((c) => c.granted_at && c.ended_at);
const heldMin = ended.map((c) => min(ms(c.ended_at) - ms(c.granted_at)) ?? 0).sort((a, b) => a - b);
const q = (p: number) => heldMin[Math.min(heldMin.length - 1, Math.floor(p * heldMin.length))];
if (heldMin.length)
  console.log(
    `\n== 쥔 시간(끝난 ${heldMin.length}건) 중앙 ${q(0.5)}분 · 90% ${q(0.9)}분 · 최대 ${heldMin[heldMin.length - 1]}분`,
  );
const withExp = ended.filter((c) => c.expected_minutes !== null);
const over = withExp.filter((c) => ms(c.ended_at) - ms(c.granted_at) > c.expected_minutes! * 60000);
console.log(`예상 밝힘 ${withExp.length}/${ended.length} · 예상보다 오래 쥠 ${over.length}건`);
for (const c of over)
  console.log(
    `   ${at(c.granted_at)} ${short(c.agent_id).slice(0, 30)} ${c.mode} 예상 ${c.expected_minutes}분 → ${min(ms(c.ended_at) - ms(c.granted_at))}분`,
  );
const direct = claims.reduce((n, c) => n + count(c, 'extended', null), 0);
const auto = claims.reduce((n, c) => n + count(c, 'extended', 'auto'), 0);
console.log(
  `연장   직접 ${direct}회 · 허브 자동 ${auto}회 · 상한 알림 ${claims.filter((c) => count(c, 'auto_extend_stopped')).length}건`,
);

const waitedList = claims.filter(
  (c) => c.granted_at && ms(c.granted_at) - ms(c.requested_at) > 1000,
);
console.log(`\n== 줄에서 기다렸다 잡힌 것 ${waitedList.length}건`);
for (const c of waitedList)
  console.log(
    `   ${at(c.requested_at)} ${short(c.agent_id).slice(0, 30)} ${c.mode} ${viaOf(c)} · ${min(ms(c.granted_at) - ms(c.requested_at))}분 대기`,
  );
const never = claims.filter((c) => !c.granted_at);
console.log(`못 잡고 끝남 / 아직 줄 ${never.length}건`);
for (const c of never)
  console.log(
    `   ${at(c.requested_at)} ${short(c.agent_id).slice(0, 30)} ${c.mode} ${viaOf(c)} · ${stateOf(c)}`,
  );

const bad = claims.filter((c) => c.status === 'expired' || c.status === 'forced');
console.log(`\n== 만료·강제 해제 ${bad.length}건`);
for (const c of bad)
  console.log(
    `   ${at(c.granted_at)}→${at(c.ended_at)} ${short(c.agent_id).slice(0, 30)} ${c.mode} ${viaOf(c)} · ${c.status} · 임대 ${c.lease_minutes}분 · ${(c.note ?? '').slice(0, 50)}`,
  );

const iv = claims
  .filter((c) => c.granted_at)
  .map((c) => ({ c, a: ms(c.granted_at), b: c.ended_at ? ms(c.ended_at) : Date.now() }));
const pairs: string[] = [];
for (let i = 0; i < iv.length; i++)
  for (let j = i + 1; j < iv.length; j++) {
    const x = iv[i];
    const y = iv[j];
    if (x.c.machine_id !== y.c.machine_id) continue;
    const o = Math.min(x.b, y.b) - Math.max(x.a, y.a);
    if (o > 0)
      pairs.push(
        `${x.c.mode}(${short(x.c.agent_id).slice(0, 18)}) + ${y.c.mode}(${short(y.c.agent_id).slice(0, 18)}) ${min(o)}분 @${at(new Date(Math.max(x.a, y.a)).toISOString())}`,
      );
  }
console.log(`\n== 같이 쥔 구간 ${pairs.length}개`);
for (const p of pairs) console.log('   ' + p);

// 허브 알림(2단계 · drizzle/0029) — 칸이 없는 옛 DB 면 그렇다고 말한다(0건으로 위장하지 않는다)
const hasSystem = (
  db
    .prepare("SELECT count(*) AS n FROM pragma_table_info('messages') WHERE name = 'from_system'")
    .get() as {
    n: number;
  }
).n;
if (!hasSystem) {
  console.log('\n== 허브 알림 — messages.from_system 칸이 없다(drizzle/0029 전 DB)');
} else {
  const notices = (
    SINCE
      ? db
          .prepare(
            `SELECT m.id, m.created_at, m.content, t.to_agent_id AS to_id, t.status FROM messages m
               JOIN message_targets t ON t.message_id = m.id WHERE m.from_system IS NOT NULL AND m.created_at >= ? ORDER BY m.id`,
          )
          .all(SINCE)
      : db
          .prepare(
            `SELECT m.id, m.created_at, m.content, t.to_agent_id AS to_id, t.status FROM messages m
               JOIN message_targets t ON t.message_id = m.id WHERE m.from_system IS NOT NULL ORDER BY m.id`,
          )
          .all()
  ) as { id: number; created_at: string; content: string; to_id: string; status: string }[];
  console.log(
    `\n== 허브 알림(hub:…) ${notices.length}건 · 읽힘 ${notices.filter((n) => n.status !== 'pending').length}`,
  );
  for (const n of notices)
    console.log(
      `   #${n.id} ${at(n.created_at)} → ${short(n.to_id).slice(0, 28)} [${n.status}] ${n.content.split('\n')[0].slice(0, 70)}`,
    );
}
const lost = (
  SINCE
    ? db
        .prepare("SELECT count(*) AS n FROM machine_events WHERE kind = 'lost_notice' AND at >= ?")
        .get(SINCE)
    : db.prepare("SELECT count(*) AS n FROM machine_events WHERE kind = 'lost_notice'").get()
) as { n: number };
console.log(`잃음 알림 사건 ${lost.n}건`);
db.close();
