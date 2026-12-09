// ④ 0단계 — 메시지 · 엔트리를 search_hub 색인에 넣으면 무엇이 드나(설계 docs/DESIGN-anchor-requests-1019.md ④ · 통과선 = 소유자 F4).
// **라이브 DB 사본**에서만(사본에 쓴다). 색인 꼴은 설계안 그대로 흉내 낸다(1단계 구현 전 · 같은 SQL · 같은 쪼개기):
//   메시지 = 보이는 워크스페이스마다(워크스페이스 메시지 = 그 워크스페이스 · DM = 보낸 쪽 + 받는 쪽 워크스페이스) · 4,000자 단위 ·
//   hub: 알림 제외 · 엔트리 = summary + decided + pending + next_actions.
//
// 사용(저장소 루트):
//   npx tsx scripts/backup-db.ts <임시 폴더>/hub.db.pre-measure-<이름>
//   DB_PATH=<그 사본> npx tsx scripts/search-messages-measure.ts [보내기 횟수 = 1000]
// 재는 것:
//   ① 보내기(실제 deliverMessage) p50 · p99 — 되채우기 전
//   ② 되채우기 시간(전량 · 500 건씩 immediate 트랜잭션) · 색인 크기 전후(dbstat)
//   ③ 보내기 + 그 메시지 색인 쓰기(따로 트랜잭션 — 실제는 같은 트랜잭션이라 이보다 싸다) p50 · p99 — 되채우기 뒤(큰 색인)
//   ①b 되채우기 뒤 체크포인트하고 색인 없이 보내기 — 큰 DB · WAL 영향과 색인 쓰기 영향을 가른다
//   ③b 나눠 보기 — 색인 쓰기만 · 빈 immediate 트랜잭션(따로 트랜잭션의 덧비용) · 본문 4,000자 넘는 것과 아닌 것의 p99
//   ④ 판정: p99 ③/① ≤ 1.6(처음 1.5 · 10-19 소유자가 고침) · 색인 증가 ≤ 60MB · 되채우기 ≤ 120초 · 덤으로 "cargo tree" 가 CASE_WS(출발점 사례의 다른 팀 워크스페이스 · env · 없으면 건너뜀) 메시지에서 찾아지는가
// 종료 0 = 통과 · 1 = 사본 아님 · 실패 · 2 = 통과선 넘음.
import { performance } from 'node:perf_hooks';

const dbPath = process.env.DB_PATH ?? '';
if (!/hub\.db\.pre-measure/.test(dbPath)) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 사본에 쓰는 스크립트라 멈춘다.');
  process.exit(1);
}
const N = Number(process.argv[2] ?? 1000);
const CHUNK = 4_000;
const MB = 1024 * 1024;

(async () => {
  const { sqlite } = await import('../src/db/index.js');
  const { deliverMessage } = await import('../src/messaging/deliver.js');

  const sizes = () => {
    const rows = sqlite.prepare("SELECT name, SUM(pgsize) AS b FROM dbstat WHERE name LIKE 'search%' GROUP BY name").all() as Array<{ name: string; b: number }>;
    const page = sqlite.pragma('page_size', { simple: true }) as number;
    const pages = sqlite.pragma('page_count', { simple: true }) as number;
    return { search: rows.reduce((n, r) => n + r.b, 0), file: page * pages };
  };
  const pct = (xs: number[], p: number) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  };

  // 보내기 시험 자리 — mcp_hub 의 살아 있는 에이전트 둘 · 본문은 실제 메시지 본문에서 고루(크기 분포를 그대로)
  const ag = sqlite.prepare("SELECT id FROM agents WHERE workspace_id = 'mcp_hub' AND status != 'deleted' ORDER BY id LIMIT 2").all() as Array<{ id: string }>;
  if (ag.length < 2) throw new Error('mcp_hub 에 에이전트가 둘 없다');
  const total = (sqlite.prepare('SELECT MAX(id) AS m FROM messages').get() as { m: number }).m;
  const sample = Array.from({ length: N }, (_, k) => (sqlite.prepare('SELECT content FROM messages WHERE id >= ? AND from_system IS NULL ORDER BY id LIMIT 1').get(Math.floor(((k + 0.5) / N) * total)) as { content: string } | undefined)?.content ?? 'x');
  const avg = sample.reduce((n, s) => n + s.length, 0) / sample.length;
  const send = (content: string) => {
    const t0 = performance.now();
    const r = deliverMessage({ fromAgentId: ag[0].id, workspace: 'mcp_hub', content, type: 'notify', targets: [ag[1].id] });
    if (!r.ok) throw new Error(`보내기 실패: ${r.code}`);
    return { ms: performance.now() - t0, id: (r as { msgId?: number; message_id?: number }).msgId ?? (r as { message_id?: number }).message_id };
  };
  const chunksOf = (s: string) => {
    const out: string[] = [];
    for (let i = 0; i < s.length; i += CHUNK) out.push(s.slice(i, i + CHUNK));
    return out.length ? out : [''];
  };
  const ins = sqlite.prepare('INSERT INTO search_chunks (kind, workspace_id, ref, item, doc_id, body) VALUES (?, ?, ?, ?, ?, ?)');
  const visible = sqlite.prepare('SELECT DISTINCT a.workspace_id AS ws FROM message_targets t JOIN agents a ON a.id = t.to_agent_id WHERE t.message_id = ?');
  const indexMessage = (m: { id: number; workspace_id: string | null; content: string; is_direct: number | null }) => {
    const wss = new Set<string>();
    if (m.workspace_id) wss.add(m.workspace_id);
    if (m.is_direct) for (const r of visible.all(m.id) as Array<{ ws: string }>) wss.add(r.ws);
    const parts = chunksOf(m.content ?? '');
    for (const ws of wss) parts.forEach((p, i) => ins.run('message', ws, `#${m.id}`, parts.length > 1 ? `part${i}` : '', String(m.id), p));
    return wss.size * parts.length;
  };

  console.log(`사본 ${dbPath}\n메시지 ${total} · 보내기 ${N} 번(본문 평균 ${Math.round(avg)}자)`);
  const s0 = sizes();
  console.log(`색인 크기(전) ${(s0.search / MB).toFixed(1)}MB · 파일 ${(s0.file / MB).toFixed(1)}MB`);

  // ① 보내기 — 되채우기 전
  for (let k = 0; k < 20; k++) send(sample[k]);
  const before = sample.map((c) => send(c).ms);
  console.log(`\n① 보내기(되채우기 전) p50 ${pct(before, 50).toFixed(2)}ms · p99 ${pct(before, 99).toFixed(2)}ms`);

  // ② 되채우기 — 메시지 전량 + 엔트리 전량
  const t0 = performance.now();
  let chunks = 0;
  let msgs = 0;
  let after = 0;
  for (;;) {
    const page = sqlite.prepare('SELECT id, workspace_id, content, is_direct FROM messages WHERE id > ? AND from_system IS NULL ORDER BY id LIMIT 500').all(after) as Array<{ id: number; workspace_id: string | null; content: string; is_direct: number | null }>;
    if (!page.length) break;
    sqlite.transaction(() => {
      for (const m of page) chunks += indexMessage(m);
    }).immediate();
    msgs += page.length;
    after = page[page.length - 1].id;
  }
  const entries = sqlite.prepare('SELECT id, workspace_id, summary, decided, pending, next_actions FROM entries').all() as Array<Record<string, string | number | null>>;
  sqlite.transaction(() => {
    for (const e of entries) {
      const body = [e.summary, e.decided, e.pending, e.next_actions].filter(Boolean).join('\n');
      chunksOf(body).forEach((p, i, all) => ins.run('entry', e.workspace_id, `#${e.id}`, all.length > 1 ? `part${i}` : '', String(e.id), p));
      chunks++;
    }
  }).immediate();
  const backfillMs = performance.now() - t0;
  const s1 = sizes();
  const grow = s1.search - s0.search;
  console.log(`\n② 되채우기 — 메시지 ${msgs} · 엔트리 ${entries.length} → 청크 ${chunks} · ${(backfillMs / 1000).toFixed(1)}초`);
  console.log(`   색인 크기(뒤) ${(s1.search / MB).toFixed(1)}MB(+${(grow / MB).toFixed(1)}MB) · 파일 ${(s1.file / MB).toFixed(1)}MB`);

  // ①b 되채우기 뒤 · 체크포인트 뒤 · 색인 없이
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  for (let k = 0; k < 20; k++) send(sample[k]);
  const plainAfter = sample.map((c) => send(c).ms);
  console.log(`\n①b 보내기(되채우기 · 체크포인트 뒤 · 색인 없이) p50 ${pct(plainAfter, 50).toFixed(2)}ms · p99 ${pct(plainAfter, 99).toFixed(2)}ms`);

  // ③ 보내기 + 색인 쓰기 — 되채우기 뒤
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  for (let k = 0; k < 20; k++) send(sample[k]);
  const idxOnly: number[] = [];
  const empty: number[] = [];
  const hooked = sample.map((c) => {
    const s = send(c);
    const last = sqlite.prepare('SELECT id, workspace_id, content, is_direct FROM messages ORDER BY id DESC LIMIT 1').get() as { id: number; workspace_id: string; content: string; is_direct: number };
    const t1 = performance.now();
    sqlite.transaction(() => indexMessage(last)).immediate();
    const t2 = performance.now();
    sqlite.transaction(() => undefined).immediate();
    empty.push(performance.now() - t2);
    idxOnly.push(t2 - t1);
    return s.ms + (t2 - t1);
  });
  const ratio = pct(hooked, 99) / pct(before, 99);
  console.log(`\n③ 보내기 + 색인(되채우기 뒤) p50 ${pct(hooked, 50).toFixed(2)}ms · p99 ${pct(hooked, 99).toFixed(2)}ms · p99 비 ×${ratio.toFixed(2)}`);
  const big = hooked.filter((_, k) => sample[k].length > CHUNK);
  const small = hooked.filter((_, k) => sample[k].length <= CHUNK);
  console.log(`③b 색인 쓰기만 p50 ${pct(idxOnly, 50).toFixed(2)}ms · p99 ${pct(idxOnly, 99).toFixed(2)}ms · 빈 immediate 트랜잭션 p50 ${pct(empty, 50).toFixed(2)}ms · p99 ${pct(empty, 99).toFixed(2)}ms`);
  console.log(`    본문 ≤ ${CHUNK}자 ${small.length} 건 p99 ${small.length ? pct(small, 99).toFixed(2) : '-'}ms · 넘는 것 ${big.length} 건 p99 ${big.length ? pct(big, 99).toFixed(2) : '-'}ms`);

  // 덤 — 출발점 사례
  const caseWs = process.env.CASE_WS ?? '';
  if (caseWs) {
    const hits = sqlite.prepare("SELECT COUNT(*) AS n FROM search_fts f JOIN search_chunks c ON c.id = f.rowid WHERE search_fts MATCH ? AND c.kind = 'message' AND c.workspace_id = ?").get('"cargo tree"', caseWs) as { n: number };
    console.log(`\n덤 — "cargo tree" 가 CASE_WS 메시지 청크에서 ${hits.n} 건`);
  } else console.log('\n덤 — 건너뜀(CASE_WS 없음 · 출발점 사례의 워크스페이스를 env 로 준다)');

  const pass = { p99: ratio <= 1.6, size: grow <= 60 * MB, time: backfillMs <= 120_000 };
  console.log(`\n④ 판정(F4): p99 ×${ratio.toFixed(2)} ${pass.p99 ? '✅' : '🔴'}(≤ 1.6) · 색인 +${(grow / MB).toFixed(1)}MB ${pass.size ? '✅' : '🔴'}(≤ 60) · 되채우기 ${(backfillMs / 1000).toFixed(1)}초 ${pass.time ? '✅' : '🔴'}(≤ 120)`);
  process.exit(pass.p99 && pass.size && pass.time ? 0 : 2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
