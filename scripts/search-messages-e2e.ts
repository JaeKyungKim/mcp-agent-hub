// ④ 끝까지 — **라이브 DB 사본**(되채우기 뒤)에서 search_hub 핸들러로 메시지 · 엔트리를 찾아 본다(쓰지 않는다).
// 사용: DB_PATH=<사본(hub.db.pre-measure-…)> [CASE_WS=<출발점 사례의 워크스페이스>] npx tsx scripts/search-messages-e2e.ts
//   · 출발점 사례: "cargo tree" 를 CASE_WS(다른 팀 워크스페이스 · 이름은 소스에 적지 않는다 — 없으면 건너뜀)에서 → 메시지 적중이 있는가
//     (anchor #7610 — 10-16 결정이 DM 에만 있었다)
//   · 격리: 같은 질의를 mcp_hub 에서 scope=all → 다른 워크스페이스의 워크스페이스 메시지는 0 · mcp_hub 가 오간 DM 만
//   · open 이 실제로 열리는가(get_message · get_entry) · 값(본문)은 찍지 않는다 — 수와 번호만
// 종료 0 = 통과 · 1 = 사본 아님 · 실패.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

if (!/hub\.db\.pre-measure/.test(process.env.DB_PATH ?? '')) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 멈춘다.');
  process.exit(1);
}
type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;

(async () => {
  const { TOOL_REGISTRARS } = await import('../src/tools/registry.js');
  const { sqlite } = await import('../src/db/index.js');
  const handlers: Record<string, Handler> = {};
  const server = { registerTool: (n: string, _c: unknown, h: Handler) => (handlers[n] = h) } as unknown as McpServer;
  for (const r of TOOL_REGISTRARS) r(server);
  const call = async (tool: string, args: Record<string, unknown>) => JSON.parse((await handlers[tool](args, {})).content[0].text);
  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`  ${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) failed++;
  };

  const caseWs = process.env.CASE_WS ?? '';
  const kinds = (r: { hits: Array<{ kind: string }> }) => r.hits.reduce<Record<string, number>>((a, h) => ((a[h.kind] = (a[h.kind] ?? 0) + 1), a), {});
  const other = caseWs ? await call('search_hub', { query: '"cargo tree"', workspace: caseWs, limit: 50 }) : null;
  if (other) {
    console.log(`CASE_WS "cargo tree" — total ${other.total} · 실은 것 ${JSON.stringify(kinds(other))} · searched ${other.searched.join('+')} · not_indexed ${other.not_indexed.join(',')}`);
    check(other.hits.some((h: { kind: string }) => h.kind === 'message'), '메시지 적중이 있다(출발점 사례)');
  } else console.log('출발점 사례 — 건너뜀(CASE_WS 없음)');

  const hub = await call('search_hub', { query: '"cargo tree"', workspace: 'mcp_hub', scope: 'all', limit: 50 });
  const msgWs = new Set(hub.hits.filter((h: { kind: string }) => h.kind === 'message').map((h: { workspace: string }) => h.workspace));
  console.log(`mcp_hub scope=all — total ${hub.total} · 실은 것 ${JSON.stringify(kinds(hub))} · 메시지 워크스페이스 ${[...msgWs].join(',') || '없음'}`);
  check([...msgWs].every((w) => w === 'mcp_hub'), '메시지는 mcp_hub 청크만(다른 워크스페이스의 워크스페이스 메시지는 안 보임)');
  for (const h of hub.hits.filter((x: { kind: string }) => x.kind === 'message')) {
    const m = sqlite.prepare('SELECT is_direct AS d, workspace_id AS ws FROM messages WHERE id = ?').get(Number(h.doc_id)) as { d: number; ws: string };
    if (!(m.ws === 'mcp_hub' || m.d === 1)) check(false, `#${h.doc_id} 는 mcp_hub 메시지도 DM 도 아니다`);
  }

  const first = other?.hits.find((h: { kind: string }) => h.kind === 'message');
  if (first) {
    const got = await call('get_message', { msg_id: Number(first.doc_id), workspace: caseWs });
    check(!got.error && (got.msg_id ?? got.id) === Number(first.doc_id), `open 그대로 열림: ${first.open}`);
  }
  const ent = await call('search_hub', { query: '인계', workspace: 'mcp_hub', limit: 5 });
  const e = ent.hits.find((h: { kind: string }) => h.kind === 'entry');
  check(!!e, `엔트리 적중(mcp_hub "인계") — ${e ? e.open : '없음'}`);
  if (e) {
    const ge = await call('get_entry', { entry_id: Number(e.doc_id), workspace: 'mcp_hub' });
    check(ge.entry_id === Number(e.doc_id), 'get_entry 로 열림');
  }
  const none = await call('search_hub', { query: '"cargo tree"', limit: 50 });
  check(!none.hits.some((h: { kind: string }) => h.kind === 'message') && !none.searched.includes('messages'), 'workspace 없이 부르면 메시지는 찾지 않는다');
  console.log(failed ? `\n🔴 ${failed} 실패` : '\n✅ 모두 통과');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
