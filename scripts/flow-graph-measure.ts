// get_flow_graph(⑤) 실측 — **라이브 DB 사본**에서 실제 핸들러 · REST 라우트를 부른다(쓰지 않는다).
// 사용: DB_PATH=<사본(hub.db.pre-measure-…)> npx tsx scripts/flow-graph-measure.ts [workspace = 엣지가 가장 많은 곳]
//   · MCP: 인자 없음(응답 한도 가드에 걸리나) · pairs · agent(그 워크스페이스에서 엣지가 가장 많은 에이전트) · since(오늘 0시 KST) · limit 100 — 응답 글자 수 · 시간
//   · REST GET /flow-graph: 옛 계산(엣지 전부 → JS 로 짝마다 최신)과 바이트까지 같은가 · 시간
// 값(라벨 · 메시지)은 찍지 않는다 — 수와 크기만. 종료 0 = 통과 · 1 = 사본 아님 · 어긋남.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { performance } from 'node:perf_hooks';

if (!/hub\.db\.pre-measure/.test(process.env.DB_PATH ?? '')) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 멈춘다.');
  process.exit(1);
}
type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;

(async () => {
  const { TOOL_REGISTRARS } = await import('../src/tools/registry.js');
  const { withResponseBudget } = await import('../src/tools/response-budget.js');
  const { sqlite } = await import('../src/db/index.js');
  const { buildApiApp } = await import('../src/api/index.js');
  const handlers: Record<string, Handler> = {};
  const fake = { registerTool: (n: string, _c: unknown, h: Handler) => (handlers[n] = h) } as unknown as McpServer;
  // 라이브와 같은 길 — 응답 예산 가드를 씌운다
  const guarded = withResponseBudget(fake);
  for (const r of TOOL_REGISTRARS) r(guarded);
  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`  ${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) failed++;
  };
  const ws = process.argv[2] ?? (sqlite.prepare('SELECT workspace_id AS ws FROM flow_edges GROUP BY workspace_id ORDER BY COUNT(*) DESC LIMIT 1').get() as { ws: string }).ws;
  const busiest = (sqlite.prepare('SELECT n.agent_id AS a FROM flow_edges e JOIN flow_nodes n ON n.id = e.from_node_id WHERE e.workspace_id = ? GROUP BY n.agent_id ORDER BY COUNT(*) DESC LIMIT 1').get(ws) as { a: string }).a;
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00+09:00';
  console.log(`워크스페이스 ${ws} · 엣지 ${(sqlite.prepare('SELECT COUNT(*) AS n FROM flow_edges WHERE workspace_id = ?').get(ws) as { n: number }).n}`);

  const run = async (label: string, args: Record<string, unknown>) => {
    const t0 = performance.now();
    const text = (await handlers.get_flow_graph({ workspace: ws, ...args }, {})).content[0].text;
    const ms = performance.now() - t0;
    const j = JSON.parse(text);
    console.log(`  ${label.padEnd(26)} ${String(text.length).padStart(9)}자 · ${ms.toFixed(1)}ms${j.error ? ` · ${j.error}` : ''}${j.pairs ? ` · 짝 ${j.pairs.length}/${j.pairs_total}` : ''}${j.edges ? ` · 엣지 ${j.edges.length}${j.edges_total !== undefined ? `/${j.edges_total}` : ''}` : ''}`);
    return { text, j };
  };
  console.log('\nMCP get_flow_graph(라이브와 같은 응답 예산 가드)');
  const all = await run('인자 없음', {});
  check(all.j.error === 'response_too_large' && String(all.j.hint ?? '').includes('pairs'), '인자 없음은 가드에 걸리고 안내가 새 인자를 가리킨다');
  const pairs = await run('mode=pairs', { mode: 'pairs' });
  check(!pairs.j.error && pairs.text.length <= 40_000, 'pairs 는 한도 안');
  await run(`agent=${busiest.slice(0, 18)}…`, { agent: busiest });
  const since = await run('since=오늘 0시 KST', { since: today });
  check(!since.j.error, 'since 는 거절 없이');
  const lim = await run('limit=100', { limit: 100 });
  check(!lim.j.error && lim.j.edges.length === 100 && lim.j.next_before_id !== null, 'limit 100 · 이어 받기 번호');
  await run('pairs + since', { mode: 'pairs', since: today });

  console.log('\nREST GET /flow-graph — 옛 계산과 바이트');
  const app = await buildApiApp();
  const t0 = performance.now();
  const res = await app.inject({ method: 'GET', url: `/flow-graph?workspace=${encodeURIComponent(ws)}` });
  const ms = performance.now() - t0;
  const nodes = sqlite.prepare('SELECT id, agent_id AS agentId, label, pos_x AS posX, pos_y AS posY, color FROM flow_nodes WHERE workspace_id = ?').all(ws);
  const allEdges = sqlite.prepare('SELECT id, from_node_id AS fromNodeId, to_node_id AS toNodeId, message_id AS messageId, label, status FROM flow_edges WHERE workspace_id = ?').all(ws) as Array<{ id: number; fromNodeId: number; toNodeId: number }>;
  const latest = new Map<string, (typeof allEdges)[number]>();
  for (const e of allEdges) {
    const k = `${e.fromNodeId}->${e.toNodeId}`;
    const cur = latest.get(k);
    if (!cur || e.id > cur.id) latest.set(k, e);
  }
  const old = JSON.stringify({ workspace: ws, nodes, edges: [...latest.values()] });
  check(res.statusCode === 200 && JSON.stringify(JSON.parse(res.body)) === old, `REST 응답 = 옛 계산(${res.body.length}자 · ${ms.toFixed(1)}ms)`);
  await app.close();
  console.log(failed ? `\n🔴 ${failed} 실패` : '\n✅ 모두 통과');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
