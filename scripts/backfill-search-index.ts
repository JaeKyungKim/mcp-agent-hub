// 검색 색인 되채우기 — **멱등** · 로직은 src/search/backfill.ts(시험은 그 함수를 직접).
//
// 사용:  DB_PATH=./hub.db  npx tsx scripts/backfill-search-index.ts [--kinds=context,report,message,entry] [--batch=100] [--rebuild-fts]
//        (사본에 먼저 돌려볼 것. 라이브에 돌리기 전 backup-db.ts)
//   · 모든 단계가 짧은 트랜잭션(문서마다 교체 · batch 개씩 — 리포트는 batch/10 · 기본 100 = 가장 긴 트랜잭션 0.7초(사본)) + 고아 청크 지우기 — 라이브가 돌아도 쓰기를 막지 않는다.
//     끝에 가장 긴 트랜잭션 시간을 찍는다(busy_timeout 5초보다 한참 작아야 한다).
//   · `--rebuild-fts` = FTS 전체를 원본에서 다시 세운다(한 트랜잭션 · 사본 12.9초 — 갈라짐이 의심될 때만 · 라이브에선 한가할 때).
import { sqlite } from '../src/db';
import { BACKFILL_KINDS, backfillSearchIndex } from '../src/search/backfill';
import type { SearchKind } from '../src/search/store';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const kinds = new Set((arg('kinds') ?? BACKFILL_KINDS.join(',')).split(',').map((s) => s.trim()) as SearchKind[]);
for (const k of kinds) if (!(BACKFILL_KINDS as readonly string[]).includes(k)) throw new Error(`모르는 kind: ${k} (${BACKFILL_KINDS.join(', ')})`);
const batch = arg('batch') ? Number(arg('batch')) : undefined;
if (batch !== undefined && !(Number.isInteger(batch) && batch > 0)) throw new Error('--batch 는 양의 정수');

const r = backfillSearchIndex({ kinds, batch, rebuildFts: process.argv.includes('--rebuild-fts') });
console.log(`■ 되채우기 — ${[...kinds].join(',')} · ${r.ms}ms · 트랜잭션 ${r.transactions}개 · 가장 긴 것 ${r.maxTxMs}ms(${Object.entries(r.maxTxMsBy).map(([k, v]) => `${k} ${v}`).join(' · ')})${r.rebuiltFts ? ' · FTS rebuild 함' : ''}`);
for (const k of BACKFILL_KINDS) if (r.docs[k] !== undefined) console.log(`   ${k.padEnd(8)} 문서 ${r.docs[k]!.toLocaleString()}${r.orphans[k] ? ` · 고아 ${r.orphans[k]} 지움` : ''}`);
const byKind = sqlite.prepare('SELECT kind, COUNT(*) AS c FROM search_chunks GROUP BY kind ORDER BY kind').all() as { kind: string; c: number }[];
for (const b of byKind) console.log(`   청크 ${b.kind.padEnd(8)} ${b.c.toLocaleString()}`);

// 색인이 실제로 답하는지 여기서 한 번 확인한다 — "재구축했다"는 로그만 남고 비어 있으면 최악이다.
const probes: Array<[string, string]> = [];
if (kinds.has('report') || kinds.has('context')) probes.push(['벡터*', "kind IN ('context', 'report')"]);
if (kinds.has('message')) probes.push(['허브*', "kind = 'message'"]);
if (kinds.has('entry')) probes.push(['인계*', "kind = 'entry'"]);
let bad = 0;
for (const [q, where] of probes) {
  const c = (sqlite.prepare(`SELECT COUNT(*) AS c FROM search_fts f JOIN search_chunks c ON c.id = f.rowid WHERE search_fts MATCH ? AND c.${where}`).get(q) as { c: number }).c;
  console.log(`   자가확인: '${q}' (${where}) 매칭 ${c}건 ${c > 0 ? '✅' : '🔴 색인이 비었다'}`);
  if (c === 0) bad++;
}
if (bad) process.exit(1);
