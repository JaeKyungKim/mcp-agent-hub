// 라이브 사본 검증 — 기획서 #317 §05의 2·5번 기준.
//
//   (A) blast radius : 색인을 세워도 **원본 데이터가 한 바이트도 안 바뀌는가**.
//                      색인 전/후로 두 번 돌려 해시를 비교한다(같아야 한다).
//   (B) 전수 스캔 대조: 색인이 **조용히 빠뜨린 것이 없는가**.
//                      ① 청크가 0개인 문서(= 검색에 영영 안 나오는 문서)를 센다.
//                      ② 청크 본문을 무식하게 훑어 나온 문서 집합과 FTS 결과를 대조한다.
//                         토크나이저가 한국어를 어떻게 자르는지에 대한 내 **가정을 검증**하는 자리다.
//
// 사용:  DB_PATH=./hub.db.blast  npx tsx scripts/verify-search-live.ts
// ⚠️ 라이브 hub.db 에 대고 돌리지 말 것 — 사본으로만.
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

const path = process.env.DB_PATH ?? 'hub.db';
const d = new Database(path, { readonly: true });

// ── (A) blast radius ────────────────────────────────────────
const hashTable = (sql: string) => {
  const h = createHash('sha256');
  for (const r of d.prepare(sql).all() as Record<string, unknown>[]) h.update(JSON.stringify(r));
  return h.digest('hex').slice(0, 16);
};
console.log(`■ (A) 원본 데이터 지문 — DB=${path}`);
const prints: Record<string, string> = {
  shared_context: hashTable('SELECT workspace_id, key, value, summary, owner_id, updated_at FROM shared_context ORDER BY workspace_id, key'),
  reports: hashTable('SELECT id, workspace_id, name, title, data FROM reports ORDER BY id'),
  context_snapshots: hashTable('SELECT id, workspace_id, key, value, reason FROM context_snapshots ORDER BY id'),
};
for (const [t, p] of Object.entries(prints)) {
  const n = (d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;
  console.log(`   ${t.padEnd(18)} ${String(n).padStart(5)}행  sha256:${p}`);
}
console.log('   → 색인 전/후 두 번 돌려 이 세 줄이 같으면 blast radius 0.\n');

const hasIndex = d
  .prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='search_chunks'")
  .get() as { c: number };
if (!hasIndex.c) {
  console.log('■ (B) 색인 없음 — 대조는 건너뛴다(색인 후 다시 돌릴 것).');
  d.close();
  process.exit(0);
}

// ── (B①) 청크가 0개인 문서 ──────────────────────────────────
console.log('■ (B①) 색인에 한 조각도 없는 문서 (있으면 영영 검색 불가)');
const ctxMissing = d
  .prepare(
    `SELECT s.workspace_id ws, s.key, LENGTH(s.value) n FROM shared_context s
      WHERE NOT EXISTS (SELECT 1 FROM search_chunks c WHERE c.kind='context' AND c.workspace_id=s.workspace_id AND c.ref=s.key)`,
  )
  .all() as { ws: string; key: string; n: number }[];
// 리포트는 name별 최신본만 색인 대상이다 — 옛 판은 여기서 "빠진 것"이 아니다.
const repMissing = d
  .prepare(
    `WITH latest AS (SELECT workspace_id ws, COALESCE(NULLIF(name,''), '#'||id) ref, MAX(id) id FROM reports GROUP BY workspace_id, COALESCE(NULLIF(name,''), '#'||id))
     SELECT l.ws, l.ref FROM latest l
      WHERE NOT EXISTS (SELECT 1 FROM search_chunks c WHERE c.kind='report' AND c.workspace_id=l.ws AND c.ref=l.ref)`,
  )
  .all() as { ws: string; ref: string }[];
console.log(`   컨텍스트 ${ctxMissing.length}건 · 리포트(최신본) ${repMissing.length}건`);
for (const m of ctxMissing.slice(0, 10)) console.log(`     · ${m.ws}/${m.key} (값 ${m.n ?? 0}자)`);
for (const m of repMissing.slice(0, 10)) console.log(`     · ${m.ws}/${m.ref}`);

// ── (B②) 무식한 훑기 vs FTS ─────────────────────────────────
// 청크 본문에서 토큰을 뽑아, 그 토큰을 포함한 청크 집합을 직접 세고 FTS 결과와 맞춰 본다.
// 표본은 **결정적**으로 고른다(난수 금지 — 재현 안 되는 검증은 근거가 못 된다).
console.log('\n■ (B②) 전수 훑기 vs FTS — 누락이 있는가');
const chunks = d.prepare('SELECT id, body FROM search_chunks').all() as { id: number; body: string }[];
const tokenRe = /[0-9A-Za-z_]{4,}|[가-힣]{2,}/g;

const freq = new Map<string, number>();
for (const c of chunks) for (const t of (c.body ?? '').match(tokenRe) ?? []) freq.set(t, (freq.get(t) ?? 0) + 1);
// 흔한 것/드문 것/한글/영문이 골고루 들어가게 결정적으로 고른다.
const sorted = [...freq.keys()].sort();
const hangul = sorted.filter((t) => /^[가-힣]+$/.test(t));
const latin = sorted.filter((t) => /^[0-9A-Za-z_]+$/.test(t));
const pick = <T,>(arr: T[], n: number) => Array.from({ length: Math.min(n, arr.length) }, (_, i) => arr[Math.floor((i * arr.length) / Math.min(n, arr.length))]);
const sample = [...pick(hangul, 30), ...pick(latin, 30)];

const match = (q: string): Set<number> => {
  try {
    return new Set(
      (d.prepare('SELECT rowid AS id FROM search_fts WHERE search_fts MATCH ?').all(q) as { id: number }[]).map((r) => r.id),
    );
  } catch {
    return new Set();
  }
};

let realMiss = 0;
let josaOnly = 0;
let checked = 0;
const examples: string[] = [];
const josaExamples: string[] = [];
for (const term of sample) {
  // 무식한 훑기 — 토큰 경계로 직접 센다(부분 문자열이 아니라 토큰)
  const brute = new Set<number>();
  for (const c of chunks) {
    for (const t of (c.body ?? '').match(tokenRe) ?? []) if (t === term) { brute.add(c.id); break; }
  }
  checked++;
  const exact = match(`"${term}"`);
  const missed = [...brute].filter((id) => !exact.has(id));
  if (!missed.length) continue;

  // ⚠️ 여기서 "누락"이라고 단정하면 틀린다(초판이 그렇게 3건을 오보했다).
  // unicode61 은 한글도 라틴도 alnum 이라 `only로`·`MockRenderer로` 가 **한 토큰**이다.
  // search_hub 는 낱말 질의를 접두까지 자동으로 넓히므로 그 자리는 **도달 가능**하다.
  // 접두로도 못 닿는 것만 진짜 누락이다.
  const prefixed = match(`"${term}" OR ${term}*`);
  const stillMissed = missed.filter((id) => !prefixed.has(id));
  if (stillMissed.length) {
    realMiss++;
    if (examples.length < 8) examples.push(`${term} — 훑기 ${brute.size} · 접두 포함 ${prefixed.size} · 진짜 누락 ${stillMissed.length}`);
  } else {
    josaOnly++;
    if (josaExamples.length < 6) josaExamples.push(`${term} (정확 ${exact.size} → 접두 ${prefixed.size})`);
  }
}
console.log(`   표본 ${checked}개(한글 ${pick(hangul, 30).length} + 영문/숫자 ${pick(latin, 30).length})`);
console.log(`   조사·접미 결합이라 접두 검색으로만 닿는 토큰: ${josaOnly}개 — search_hub 가 자동으로 넓히므로 도달 가능`);
for (const e of josaExamples) console.log(`     · ${e}`);
console.log(`   접두로도 못 닿는 **진짜 누락**: ${realMiss}개`);
for (const e of examples) console.log(`     🔴 ${e}`);
const mismatches = realMiss;

const ok = ctxMissing.length === 0 && repMissing.length === 0 && mismatches === 0;
console.log(`\n${ok ? '✅ 누락 0 — 색인이 원본을 다 덮는다' : '🔴 누락 있음 — 위 목록 확인'}`);
d.close();
process.exit(ok ? 0 : 1);
