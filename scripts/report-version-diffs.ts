// 리포트 판 갈이에서 실제로 바뀐 부분 — docs/DESIGN-report-block-update.md 0 절의 숫자를 다시 잰다(hub.db 읽기 전용).
// 사용: npx tsx scripts/report-version-diffs.ts [since(YYYY-MM-DD) · 기본 30일 전]   (DB = DB_PATH 또는 ./hub.db)
// 재는 것:
//   · 판 수 · 이름 수 · 읽기 한도(get_report 의 pretty-print 글자 수 > REPORT_SAFE_CHARS)를 넘는 판
//   · 이웃한 두 판(같은 workspace · name)마다 보낸 바이트: 판 통째 vs 맨 위 블록 단위(바뀐 · 새 블록만) vs 섹션 안쪽 경로까지
//     블록 맞추기 = LCS(같은 JSON = 같은 블록 — 끼워 넣기로 번호가 밀려도 바뀐 것으로 안 센다) · 섹션은 머리(type · num · title)가
//     같으면 같은 자리로 보고 안으로 내려간다 · 바이트는 모두 UTF-8(글자 수와 섞지 않는다 — 한글은 3 바이트)
//   · meta · 제목이 바뀐 판 갈이 · 블록 수가 줄어든 판 갈이 · 여러 에이전트가 판을 올린 이름
// 판 갈이가 0 이면 잰 것이 없으므로 종료 1(검증기는 돌았음부터).
import Database from 'better-sqlite3';
import path from 'node:path';

const since = process.argv[2] ?? new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'hub.db');
const SAFE = Number(process.env.REPORT_SAFE_CHARS) || 40_000;
const db = new Database(dbPath, { readonly: true, fileMustExist: true });

type Block = Record<string, unknown> & { type?: string; blocks?: Block[] };
const S = (x: unknown) => JSON.stringify(x);
const bytes = (x: unknown) => Buffer.byteLength(S(x));

function lcsPairs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (eq(a[i], b[j])) { out.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}
const head = (x: Block) => (x && x.type === 'section' ? S([x.type, x.num, x.title]) : null);

/** 맨 위 단위 — 새 판에서 옛 판과 같은 JSON 으로 맞춰지지 않은 블록의 바이트 · 개수 */
function topLevel(a: Block[], b: Block[]) {
  const kept = new Set(lcsPairs(a, b, (x, y) => S(x) === S(y)).map((p) => p[1]));
  let sent = 0;
  let changed = 0;
  b.forEach((blk, j) => { if (!kept.has(j)) { sent += bytes(blk); changed++; } });
  return { sent, changed };
}
/** 경로 단위 — 같은 JSON 은 그대로 · 같은 머리의 섹션은 안으로 · 나머지 새 블록은 통째로 */
function nested(a: Block[], b: Block[]): number {
  const same = lcsPairs(a, b, (x, y) => S(x) === S(y));
  const keptA = new Set(same.map((p) => p[0]));
  const keptB = new Set(same.map((p) => p[1]));
  const restA = a.map((x, k) => ({ x, k })).filter((r) => !keptA.has(r.k));
  const restB = b.map((x, k) => ({ x, k })).filter((r) => !keptB.has(r.k));
  const sec = lcsPairs(restA, restB, (p, q) => head(p.x) !== null && head(p.x) === head(q.x));
  const secB = new Set(sec.map((p) => restB[p[1]].k));
  let sent = 0;
  for (const [ia, ib] of sec) {
    const { blocks: xb = [], ...xh } = restA[ia].x;
    const { blocks: yb = [], ...yh } = restB[ib].x;
    if (S(xh) !== S(yh)) sent += bytes(yh);
    sent += nested(xb, yb);
  }
  for (const r of restB) if (!secB.has(r.k)) sent += bytes(r.x);
  return sent;
}

const rows = db
  .prepare(`SELECT id, workspace_id AS ws, name, title, agent_id AS agent, data FROM reports WHERE created_at >= ? ORDER BY workspace_id, name, id`)
  .all(since) as { id: number; ws: string; name: string | null; title: string; agent: string | null; data: string }[];

const overRead = rows.filter((r) => JSON.stringify(JSON.parse(r.data), null, 2).length > SAFE);
const named = rows.filter((r) => r.name);
const key = (r: { ws: string; name: string | null }) => `${r.ws}/${r.name}`;
const agentsBy = new Map<string, Set<string | null>>();
for (const r of named) agentsBy.set(key(r), (agentsBy.get(key(r)) ?? new Set()).add(r.agent));

interface Step { key: string; full: number; top: number; topChanged: number; nested: number; meta: boolean; title: boolean; shrank: boolean }
const steps: Step[] = [];
for (let k = 1; k < named.length; k++) {
  const p = named[k - 1];
  const r = named[k];
  if (key(p) !== key(r)) continue;
  const a = JSON.parse(p.data) as { meta?: unknown; blocks?: Block[] };
  const b = JSON.parse(r.data) as { meta?: unknown; blocks?: Block[] };
  const ab = a.blocks ?? [];
  const bb = b.blocks ?? [];
  const t = topLevel(ab, bb);
  steps.push({ key: key(r), full: Buffer.byteLength(r.data), top: t.sent, topChanged: t.changed, nested: nested(ab, bb), meta: S(a.meta) !== S(b.meta), title: p.title !== r.title, shrank: bb.length < ab.length });
}
if (!steps.length) {
  console.error(`판 갈이가 없다(since=${since}) — 잰 것이 없다`);
  process.exit(1);
}
const sum = (f: (s: Step) => number, xs: Step[] = steps) => xs.reduce((s, x) => s + f(x), 0);
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
const q = (xs: number[], p: number) => [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const mb = (n: number) => `${(n / 1048576).toFixed(1)}MB`;

console.log(`DB ${dbPath} · 기간 ${since}~ · 판 ${rows.length} · 이름 ${agentsBy.size}`);
console.log(`읽기 한도(${SAFE}자)를 넘는 판 ${overRead.length} (${pct(overRead.length, rows.length)}) · 이름 ${new Set(overRead.filter((r) => r.name).map(key)).size}`);
console.log(`판 갈이 ${steps.length} · 보낸 바이트 판 통째 ${mb(sum((s) => s.full))} → 맨 위 블록 단위 ${pct(sum((s) => s.top), sum((s) => s.full))} · 섹션 안쪽 경로까지 ${pct(sum((s) => s.nested), sum((s) => s.full))}`);
console.log(`판 갈이 하나당 보낼 몫(맨 위 · 중앙값 / 90%) ${(q(steps.map((s) => s.top / s.full), 0.5) * 100).toFixed(1)}% / ${(q(steps.map((s) => s.top / s.full), 0.9) * 100).toFixed(1)}%`);
console.log(`바뀐 맨 위 블록 수(중앙값 / 90%) ${q(steps.map((s) => s.topChanged), 0.5)} / ${q(steps.map((s) => s.topChanged), 0.9)} · 블록 수가 줄어든 판 갈이 ${steps.filter((s) => s.shrank).length}`);
console.log(`meta 가 바뀐 판 갈이 ${steps.filter((s) => s.meta).length} · 제목이 바뀐 판 갈이 ${steps.filter((s) => s.title).length}`);
const multi = [...agentsBy].filter(([, s]) => s.size > 1);
console.log(`여러 에이전트가 판을 올린 이름 ${multi.length}${multi.length ? ' — ' + multi.slice(0, 5).map(([k]) => k).join(' · ') : ''}`);
