// 워크스페이스 메시지 중 통지(기본 '규약 ①' — team_a 의 "맥 혼자 사용" 착수/END 통지 머리말) 비중을 허브 현지 시각
// 한 시간 단위로 센다 — 머신 잠금이 통지를 대신하는지 보는 집계(10-12·10-13 점검 · 세션 임시 폴더에서 옮겼다). 읽기 전용.
//
// 사용:
//   npx tsx scripts/notice-hourly.ts --workspace team_a                       # 오늘(허브 현지 자정)부터
//   npx tsx scripts/notice-hourly.ts --workspace team_a --since 2026-10-13 --mark 2026-10-13T12:40+09:00
//   npx tsx scripts/notice-hourly.ts --workspace team_a --pattern '규약 ①' --samples 8
//   DB_PATH=./hub.db.copy npx tsx scripts/notice-hourly.ts --workspace team_a
//   --mark = 그 시각 뒤만 따로 세고 표본(앞 100자)을 찍는다(예: 통지를 내리기로 한 시각).
// ⚠️ 보낸 쪽의 워크스페이스로 거른다(받는 쪽이 아니다). 머리말은 본문 앞 200자에서 찾는다.
import Database from 'better-sqlite3';
import path from 'node:path';
import { localIso } from '../src/util/local-time';
import { parseTimeArg } from '../src/machines/history';

function usage(msg: string): never {
  console.error(
    `${msg}\n사용: npx tsx scripts/notice-hourly.ts --workspace <ID> [--since YYYY-MM-DD|<ISO>] [--mark <ISO>] [--pattern <문자열>] [--samples N]`,
  );
  process.exit(1);
}
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) usage(`${name} 뒤에 값이 없다`);
  return v;
};
// 읽기 = 허브의 머신 기간 이력과 같은 함수(src/machines/history.ts parseTimeArg — YYYY-MM-DD = 허브 현지 자정 · 달력에 없는 날 ·
// 못 읽는 시각은 멈춘다 · 사본이 2026-13-01 을 2027-01-01 로 굴렸다 — 리포트 #2211 머신-7)
const timeArg = (name: string, v: string): string => {
  const ms = parseTimeArg(v);
  if (ms === null) usage(`${name} ${v} 를 읽지 못했다`);
  return new Date(ms).toISOString();
};

const WS = arg('--workspace') ?? usage('--workspace 가 필요하다(어느 워크스페이스의 통지를 셀지)');
const today = new Date();
today.setHours(0, 0, 0, 0);
const SINCE = timeArg('--since', arg('--since') ?? today.toISOString());
const MARK = arg('--mark');
const MARK_ISO = MARK ? timeArg('--mark', MARK) : null;
const PATTERN = arg('--pattern') ?? '규약 ①';
const SAMPLES = Number(arg('--samples') ?? 8);
if (!Number.isInteger(SAMPLES) || SAMPLES < 0) usage('--samples 는 0 이상의 정수');

const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), 'hub.db');
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
const rows = db
  .prepare(
    `SELECT m.id, m.created_at, m.from_agent_id, substr(m.content, 1, 200) AS head
       FROM messages m JOIN agents a ON a.id = m.from_agent_id
      WHERE a.workspace_id = ? AND m.created_at >= ? ORDER BY m.id`,
  )
  .all(WS, SINCE) as { id: number; created_at: string; from_agent_id: string; head: string }[];
db.close();

const local = (iso: string) => localIso(iso) ?? iso;
const isNotice = (head: string) => head.includes(PATTERN);
console.log(
  `== ${WS} · ${local(SINCE).slice(0, 16)} 부터 · 머리말 ${JSON.stringify(PATTERN)} · DB ${DB_PATH}`,
);
const by = new Map<string, { all: number; notice: number }>();
for (const r of rows) {
  const h = local(r.created_at).slice(0, 13).replace('T', ' ');
  const b = by.get(h) ?? { all: 0, notice: 0 };
  b.all++;
  if (isNotice(r.head)) b.notice++;
  by.set(h, b);
}
console.log('시(현지)          전체  통지');
for (const [h, v] of by)
  console.log(`  ${h}    ${String(v.all).padStart(4)}  ${String(v.notice).padStart(4)}`);
const total = rows.filter((r) => isNotice(r.head)).length;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
console.log(`합계 전체 ${rows.length} · 통지 ${total}(${pct(total, rows.length)})`);
if (MARK_ISO) {
  const after = rows.filter((r) => r.created_at >= MARK_ISO);
  const an = after.filter((r) => isNotice(r.head));
  console.log(
    `${local(MARK_ISO).slice(0, 16)} 뒤: 전체 ${after.length} · 통지 ${an.length}(${pct(an.length, after.length)})`,
  );
  const who = new Map<string, number>();
  for (const r of an) who.set(r.from_agent_id, (who.get(r.from_agent_id) ?? 0) + 1);
  console.log(
    `  보낸 쪽: ${[...who.entries()].map(([k, v]) => `${k}=${v}`).join(' · ') || '없음'}`,
  );
  for (const r of an.slice(-SAMPLES))
    console.log(
      `  #${r.id} ${local(r.created_at).slice(11, 16)} ${r.head.replace(/\s+/g, ' ').slice(0, 100)}`,
    );
}
