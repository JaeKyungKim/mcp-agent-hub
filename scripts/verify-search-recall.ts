// 재현율 판정 — test/fixtures/search-recall-cases.ts 의 통과선을 **라이브 사본**에 대고 잰다.
//
// 왜 유닛 테스트가 아닌가: 재현율은 **실제 코퍼스**에 대해서만 의미가 있다. test/*.test.ts 는
// 합성 DB(setup-testdb)에서 계약과 동작을 지키고, 이 스크립트는 진짜 문서 더미에서 "찾아지는가"를 잰다.
// 둘은 다른 질문이라 한쪽이 다른 쪽을 대신하지 못한다.
//
// 사용:  DB_PATH=./hub.db.search-work  npx tsx scripts/verify-search-recall.ts
// ⚠️ 라이브 hub.db 에 대고 돌리지 말 것 — 읽기뿐이지만 사본으로 재는 것이 이 저장소의 규약이다.
import { searchHub, type SearchHit } from '../src/search/store';
import { OTHER_WORKSPACE, RECALL_CASES, TOP_N, type ExpectedDoc } from '../test/fixtures/search-recall-cases';

const sameWorkspace = (got: string, want: string) => (want === OTHER_WORKSPACE ? got !== 'mcp_hub' : got === want);
const matches = (h: SearchHit, e: ExpectedDoc) => h.kind === e.kind && sameWorkspace(h.workspace, e.workspace) && h.ref === e.ref;

let failed = 0;
console.log(`■ 재현율 — 상위 ${TOP_N}건 안에 정답이 오는가 (DB=${process.env.DB_PATH ?? 'hub.db'})\n`);

for (const c of RECALL_CASES) {
  // 사례는 사람이 묻는 자리라 스코프를 좁히지 않는다(A1의 정답이 다른 워크스페이스에 있다).
  const res = searchHub(c.query, { scope: 'all', limit: TOP_N });
  // 문서 단위로 접는다 — 같은 문서의 여러 청크가 상위 N칸을 다 먹으면 재현율 판정이 왜곡된다.
  const docs: SearchHit[] = [];
  for (const h of res.hits) if (!docs.some((d) => d.kind === h.kind && d.workspace === h.workspace && d.ref === h.ref)) docs.push(h);

  const hitOk = c.expect.every((e) => docs.some((h) => matches(h, e)));
  const isNeg = c.expect.length === 0;
  const pass = isNeg ? res.total === 0 : hitOk;
  if (!pass) failed++;

  console.log(`${pass ? '✅' : '🔴'} [${c.tier}] ${c.id}   질의 \`${c.query}\`  (매칭 청크 ${res.total})`);
  if (isNeg) {
    console.log(`     기대: 0건이 정답${res.total ? ` → 실제 ${res.total}건이 나왔다` : ''}`);
  } else {
    for (const e of c.expect) {
      const at = docs.findIndex((h) => matches(h, e));
      console.log(`     ${at >= 0 ? `✅ ${at + 1}위` : '🔴 없음 '}  [${e.kind}] ${e.workspace}/${e.ref}`);
    }
  }
  console.log(`     실제 상위: ${docs.map((h, i) => `${i + 1}.${h.workspace}/${h.ref}`).join('  ') || '(없음)'}`);
  if (c.notAnswer?.length) {
    const onlyNot = docs.length > 0 && docs.every((h) => c.notAnswer!.some((n) => matches(h, n)));
    if (onlyNot) { console.log('     🔴 사후에 만든 문서만 올라왔다 — 찾은 게 아니라 자기가 쓴 글을 찾은 것이다'); failed++; }
  }
  console.log('');
}

console.log(failed === 0 ? `✅ 재현율 통과 — ${RECALL_CASES.length}건 전부` : `🔴 ${failed}건 실패`);
process.exit(failed === 0 ? 0 : 1);
