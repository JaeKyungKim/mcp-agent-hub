// 배포된 허브에 직접 붙어 검색을 확인한다 — **읽기 전용**(search_hub·get_context·get_report만 부른다).
//
// 왜 별도로 필요한가: 유닛 테스트는 합성 DB에서 계약을 지키고, verify-search-recall 은 사본에서
// 재현율을 잰다. 둘 다 **내 프로세스**에서 코드를 부른 것이라 "배포된 프로세스가 실제로 그렇게
// 답하는가"는 아직 안 본 것이다. 여기서만 그것을 본다(빌드/재기동/마이그레이션이 다 맞물렸는지).
//
// 사용:  npx tsx scripts/verify-search-deployed.ts
//        PROBE_MCP=https://127.0.0.1:4000/mcp PROBE_API=https://127.0.0.1:4001 로 바꿀 수 있다(없으면 허브 CA 가 있을 때 https 먼저 ·
//        평문 허브면 http — scripts/hub-base.ts · 11-12 리포트 #2211 03 절).
// ⚠️ 쓰기 툴은 절대 부르지 않는다 — 라이브 쓰기는 별도 승인 사항이다.
import { opsFetch, opsMcpHeaders } from '../src/auth/ops-token'; // 세션 줄 REST — 허브 PC 운영 토큰 머리(사람 로그인 1단계 · C1) · /mcp = Bearer(2a-3)
import { HubBaseError, hubBase } from './hub-base';
import { DEFAULT_PORT_API, DEFAULT_PORT_MCP } from '../src/util/ports';
let MCP = '';
let API = '';
// ⛔ 툴 개수는 소스에 얼리지 않는다 — 여기 박혀 있던 55 가 라이브 57 에서 거짓 빨강이 됐다.
//    이 스크립트가 보려는 것은 **검색**이지 툴 수가 아니다. 특정 배포를 겨냥할 때만 핀을 건다:
//      PROBE_TOOLS=57 npx tsx scripts/verify-search-deployed.ts
const EXPECT_TOOLS = Number(process.env.PROBE_TOOLS) || 0; // 0 = 핀 없음

let pass = 0;
let fail = 0;
const check = (id: string, cond: boolean, detail: string) => {
  if (cond) { pass++; console.log(`  ✅ ${id.padEnd(4)} ${detail}`); }
  else { fail++; console.log(`  🔴 ${id.padEnd(4)} ${detail}`); }
};

let sid = '';
async function rpc(method: string, params: unknown, id: number | null = 1) {
  // 운영 토큰 Bearer — 로그인 모드 허브는 머리 없는 /mcp 를 401 로 막는다(사람 로그인 2a-3 · src/auth/ops-token.ts opsMcpHeaders)
  const h: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...opsMcpHeaders() };
  if (sid) h['mcp-session-id'] = sid;
  const res = await fetch(MCP, {
    method: 'POST',
    headers: h,
    body: JSON.stringify(id === null ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params }),
  });
  const s = res.headers.get('mcp-session-id');
  if (s) sid = s;
  if (id === null) return null;
  const t = await res.text();
  const line = t.split('\n').find((l) => l.startsWith('data:'));
  return JSON.parse(line ? line.slice(5).trim() : t);
}
let rid = 100;
async function tool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await rpc('tools/call', { name, arguments: args }, ++rid);
  const c = (r as { result?: { content?: { text?: string }[] } })?.result?.content?.[0]?.text;
  if (c === undefined) return { _error: JSON.stringify((r as { error?: unknown })?.error ?? r).slice(0, 200) };
  try { return JSON.parse(c); } catch { return { _raw: c }; }
}

interface Hit { kind: string; workspace: string; ref: string; item: string; doc_id: string | null; snippet: string; open: string }
interface Res { hits?: Hit[]; total?: number; not_indexed?: string[]; scope?: string; query_used?: string; note?: string;
  other_workspaces?: { workspace: string; hits: number }[]; error?: string; _error?: string }
const docsOf = (r: Res) => {
  const out: Hit[] = [];
  for (const h of r.hits ?? []) if (!out.some((d) => d.kind === h.kind && d.workspace === h.workspace && d.ref === h.ref)) out.push(h);
  return out;
};

void (async () => {
  try {
    MCP = await hubBase(DEFAULT_PORT_MCP, process.env.PROBE_MCP || undefined, '/mcp');
    API = await hubBase(DEFAULT_PORT_API, process.env.PROBE_API || undefined);
  } catch (e) {
    if (!(e instanceof HubBaseError)) throw e;
    console.log(`🔴 ${e.message}`);
    process.exit(2);
  }
  console.log(`■ 배포된 허브 검색 검증 (읽기 전용) — MCP=${MCP}\n`);

  // ── L0 배포 상태 ──────────────────────────────────────────
  const health = (await (await fetch(`${API}/health`)).json()) as { commit: string; dirty: boolean; tools: number };
  console.log('L0 배포 상태');
  check('L0a', health.tools > 0 && (!EXPECT_TOOLS || health.tools === EXPECT_TOOLS),
    `툴 ${health.tools}개${EXPECT_TOOLS ? ` (핀 ${EXPECT_TOOLS})` : ' (핀 없음)'}`);
  check('L0b', health.dirty === false, `commit=${health.commit} dirty=${health.dirty}`);

  await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'search-deploy-probe', version: '1' },
  });
  await rpc('notifications/initialized', {}, null);
  const tools = (await rpc('tools/list', {}, ++rid)) as { result?: { tools?: { name: string }[] } };
  const names = (tools.result?.tools ?? []).map((t) => t.name);
  // 자기정합(tools/list ↔ /health)은 names 가 생긴 **여기서** 본다. names.length > 0 이 빈손 초록 방지.
  check('L0c', names.length > 0 && names.length === health.tools && names.includes('search_hub'),
    `tools/list 에 search_hub ${names.includes('search_hub') ? '있음' : '없음'} · 자기정합 ${names.length}/${health.tools}`);

  // ── L1 출발점 사례 — 못 찾았던 그 요청을 그대로 ──────────────
  console.log('\nL1 출발점 사례 — "이전에 벡터 DB 개선안 문서를 써둔 게 있는데 찾아줘"');
  const r1 = (await tool('search_hub', { query: '벡터', scope: 'all', limit: 5 })) as Res;
  const d1 = docsOf(r1);
  console.log(`     상위: ${d1.map((h, i) => `${i + 1}.${h.workspace}/${h.ref}`).join('  ')}`);
  check('L1a', d1.some((h) => h.ref === 'remote-vector-db-if' && h.workspace !== 'mcp_hub'), '정답(다른 팀 워크스페이스)/remote-vector-db-if 가 상위 5 안');
  check('L1b', d1.some((h) => h.ref === 'hub-search-analysis'), '정답 mcp_hub/hub-search-analysis 가 상위 5 안');

  // 회수는 **문서를 열어야** 끝난다 — open 을 그대로 실행해 본다.
  const target = d1.find((h) => h.ref === 'remote-vector-db-if');
  const opened = target ? await tool('get_report', { id: Number(target.doc_id) }) : { _error: 'no hit' };
  check('L1c', !opened._error && !!opened.id, `open 필드의 호출이 실제로 열린다 → get_report(id=${target?.doc_id}) ${opened.id ? '✅' : opened._error}`);

  // ── L2 격리 ───────────────────────────────────────────────
  console.log('\nL2 워크스페이스 격리');
  const r2 = (await tool('search_hub', { query: '벡터', workspace: 'mcp_hub', limit: 5 })) as Res;
  const leaked = (r2.hits ?? []).filter((h) => h.workspace !== 'mcp_hub');
  check('L2a', r2.scope === 'workspace' && leaked.length === 0, `스코프 검색에 남의 워크스페이스 ${leaked.length}건 (0이어야 함)`);
  const other = r2.other_workspaces ?? [];
  // 정답이 든 워크스페이스(L1 에서 찾은 그 문서의 것 — 이름은 소스에 적지 않는다)가 수로만 보인다
  check('L2b', !!target && other.some((w) => w.workspace === target.workspace), `다른 워크스페이스는 수로만: ${other.map((w) => `${w.workspace}:${w.hits}`).join(' ') || '(없음)'}`);

  // ── L3 부재를 부재로 ──────────────────────────────────────
  console.log('\nL3 없는 것을 없다고 하는가');
  // ⛔ **부재 검사에 라이브 코퍼스의 낱말을 쓰지 않는다.** 여기 있던 '즐겨찾기' 는 쓸 당시
  //    전수 스캔으로 부재를 확인한 낱말이었는데, 바로 **이 검증의 결과 리포트**가 그것을
  //    깨뜨렸다 — #321 mcp_hub/search-hub-deploy-verification(검증기와 **같은 날**
  //    2026-08-13) 의 block[4] 가 "즐겨찾기 — 전수 스캔으로 부재 확인됨 · 0건이 정답"
  //    이라고 적으면서 그 낱말이 코퍼스에 들어갔다. 관측이 대상을 바꿨고, 이 검사는
  //    6일 넘게 거짓 빨강이었다(아무도 안 돌렸다).
  //
  //    → **실행 시각에 만드는 nonce** 는 어떤 문서에도 미리 들어갈 수 없다 — 구조적으로 면역이다.
  //    한글 조각을 앞에 붙여 unicode61 의 한글 경로도 같이 지나가게 한다(코퍼스가 한글이라
  //    순수 ASCII 만 재면 실제 miss 경로와 다른 길을 잰다).
  //    ⚠️ nonce 라서 **재현이 안 된다** — 빨강이 나오면 로그에 찍힌 그 값으로 다시 부를 것.
  const nonce = `없는낱말${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
  const r3 = (await tool('search_hub', { query: nonce, scope: 'all' })) as Res;
  check('L3a', r3.total === 0, `nonce "${nonce}" ${r3.total}건 (실행 시각 생성 — 어디에도 없어야 한다)`);
  check('L3b', Array.isArray(r3.not_indexed) && r3.not_indexed.length > 0, `not_indexed=${JSON.stringify(r3.not_indexed)}`);
  check('L3c', typeof r3.note === 'string' && r3.note.includes('안 찾은 곳'), '0건 응답이 안 찾은 범위를 말로도 밝힌다');

  // ── L4 조사 자동 확장 ─────────────────────────────────────
  console.log('\nL4 한국어 조사 — 낱말 질의 자동 확장');
  for (const term of ['freshness', 'snapshot', 'immediate']) {
    const auto = (await tool('search_hub', { query: term, scope: 'all', limit: 1 })) as Res;
    const exact = (await tool('search_hub', { query: `"${term}"`, scope: 'all', limit: 1 })) as Res;
    const gain = (auto.total ?? 0) - (exact.total ?? 0);
    check(
      `L4${term[0]}`,
      (auto.total ?? 0) >= (exact.total ?? 0) && !!auto.query_used,
      `${term}: 정확 ${exact.total} → 자동 ${auto.total} (+${gain}) · query_used=${auto.query_used ?? '(없음)'}`,
    );
  }

  // ── L5 스니펫 상한 ────────────────────────────────────────
  console.log('\nL5 스니펫 상한 (검색은 위치만, 값은 정본에서)');
  const r5 = (await tool('search_hub', { query: '트랜잭션', scope: 'all', limit: 20 })) as Res;
  const longest = Math.max(0, ...(r5.hits ?? []).map((h) => (h.snippet ?? '').length));
  check('L5a', longest <= 300, `가장 긴 스니펫 ${longest}자 (상한 300)`);

  // ── L6 item → paths 왕복 (라이브 실제 값으로) ──────────────
  console.log('\nL6 찾은 주소로 실제로 열리는가 (라이브 컨텍스트)');
  const r6 = (await tool('search_hub', { query: '트랜잭션', scope: 'all', limit: 20 })) as Res;
  const ctxHit = (r6.hits ?? []).find((h) => h.kind === 'context' && h.item);
  if (!ctxHit) {
    check('L6a', false, '컨텍스트 적중이 없어 왕복을 못 쟀다 — 미검증');
  } else {
    const got = await tool('get_context', { workspace: ctxHit.workspace, key: ctxHit.ref, paths: [ctxHit.item] });
    const unmatched = (got.unmatched as string[] | undefined) ?? [];
    check('L6a', unmatched.length === 0, `${ctxHit.workspace}/${ctxHit.ref} → paths=["${ctxHit.item}"] · unmatched ${unmatched.length}`);
  }

  // ── L7 문서를 **자기 이름으로** 찾을 수 있는가 ──────────────
  // 이 검사가 **이 기능의 구멍을 찾아낸 자리**다(2026-08-13). 처음 배포했을 때는
  // 컨텍스트 19/155 · 리포트 1/148 만 도달했다 — 청킹을 "본문을 어떻게 자르나"로만 설계해
  // 문서의 주소(key·name)가 색인 밖이었다. 그때 이 검사를 초록으로 덮지 않고 빨간 채로 둔 것이
  // 주소 청크(chunk.ts addressChunk)로 이어졌다. 지금은 155/155 여야 한다.
  console.log('\nL7 문서를 자기 이름으로 찾을 수 있는가');
  const wsList = (await (await opsFetch(`${API}/workspaces`)).json()) as { id?: string }[] | { workspaces?: { id: string }[] };
  const ids = Array.isArray(wsList) ? wsList.map((w) => w.id).filter(Boolean) : (wsList.workspaces ?? []).map((w) => w.id);
  let covered = 0;
  let empty = 0;
  for (const ws of ids as string[]) {
    const lc = (await tool('list_context', { workspace: ws })) as { contexts?: { key: string }[] };
    for (const c of lc.contexts ?? []) {
      const probe = (await tool('search_hub', { query: `"${c.key.replace(/"/g, '')}"`, workspace: ws, limit: 1 })) as Res;
      if ((probe.total ?? 0) > 0) covered++;
      else empty++;
    }
  }
  check('L7a', empty === 0, `컨텍스트 키를 그 이름으로 검색해 도달: ${covered}건 · 도달 못 함 ${empty}건`);

  console.log(`\n${fail === 0 ? '✅' : '🔴'} 통과 ${pass} · 실패 ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
