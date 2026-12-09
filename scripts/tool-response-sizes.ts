// 읽기 툴의 실제 응답 크기 — **라이브 DB 사본**에서 모든 툴을 가짜 서버에 걸어 실제 핸들러로 부른다.
// "어느 툴이 클라이언트 한도(REPORT_SAFE_CHARS)를 넘나"를 추측 대신 잰다(근거 = src/tools/CLAUDE.md "응답 예산").
//
// 사용(저장소 루트):
//   npx tsx scripts/backup-db.ts <임시 폴더>/hub.db.pre-measure-<날짜>     # 사본 (VACUUM INTO)
//   DB_PATH=<그 사본> npx tsx scripts/tool-response-sizes.ts [--guard]
//   --guard = 라이브와 같은 길(registerAllTools — 가드 포함). 없으면 툴 자체의 모양만 본다.
//
// ⚠️ 사본에 **쓴다** — touchAgent · 미읽 기본 모드는 읽음 처리(맨 마지막에 돈다). 그래서 사본이 아니면 멈춘다.
//    다 쓴 사본은 지운다(라이브 데이터 사본이다).
// 출력: 툴별 최대 응답 문자 수 · 한도 넘은 호출 수/부른 수 · 가장 큰 경우의 인자. 종료 1 = 잰 것이 0 이거나 오류.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const dbPath = process.env.DB_PATH ?? '';
if (!/hub\.db\.pre-measure/.test(dbPath)) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 라이브 DB 에 쓰지 않으려고 멈춘다.');
  process.exit(1);
}

type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;
type Stat = { calls: number; over: number; max: number; maxArgs: string; errors: number };

(async () => {
  // DB_PATH 를 확인한 **뒤에** 연다 — 정적 import 면 검사 전에 그 경로로 DB 가 열린다.
  const { TOOL_REGISTRARS, registerAllTools } = await import('../src/tools/registry.js');
  const { sqlite } = await import('../src/db/index.js');
  const { RESPONSE_SAFE_CHARS: LIMIT } = await import('../src/tools/response-budget.js');

  const handlers: Record<string, Handler> = {};
  const server = { registerTool: (n: string, _c: unknown, h: Handler) => (handlers[n] = h) } as unknown as McpServer;
  if (process.argv.includes('--guard')) registerAllTools(server);
  else for (const r of TOOL_REGISTRARS) r(server);

  const rows = (sql: string) => sqlite.prepare(sql).all() as Record<string, string>[];
  const workspaces = rows('SELECT id FROM workspaces').map((r) => r.id);
  const agentRows = rows("SELECT id, workspace_id AS ws FROM agents WHERE status != 'deleted'");
  const reportNames = rows('SELECT workspace_id AS ws, name, COUNT(*) AS n FROM reports WHERE name IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC LIMIT 10');
  const ctxKeys = rows('SELECT workspace_id AS ws, key FROM shared_context');

  const stats = new Map<string, Stat>();
  const measure = async (label: string, tool: string, args: Record<string, unknown>) => {
    const s = stats.get(label) ?? { calls: 0, over: 0, max: 0, maxArgs: '', errors: 0 };
    stats.set(label, s);
    s.calls++;
    try {
      const text = (await handlers[tool](args, {})).content[0].text;
      if (text.length > LIMIT) s.over++;
      if (text.length > s.max) {
        s.max = text.length;
        s.maxArgs = JSON.stringify(args).slice(0, 90);
      }
    } catch (e) {
      s.errors++;
      if (s.errors === 1) console.error(`${label}: ${(e as Error).message.slice(0, 120)}`);
    }
  };

  for (const a of agentRows) {
    await measure('read_messages last_n=0', 'read_messages', { agent_id: a.id, last_n: 0 });
    await measure('read_messages last_n=20', 'read_messages', { agent_id: a.id, last_n: 20 });
    await measure('read_messages last_n=5', 'read_messages', { agent_id: a.id, last_n: 5 });
    await measure('get_session_summary', 'get_session_summary', { agent_id: a.id, last_n: 200 });
  }
  await measure('list_agents (전체)', 'list_agents', {});
  for (const ws of workspaces) {
    const anyAgent = agentRows.find((a) => a.ws === ws)?.id ?? 'x';
    await measure('list_agents (ws)', 'list_agents', { workspace: ws });
    await measure('get_flow_graph', 'get_flow_graph', { workspace: ws });
    await measure('list_context', 'list_context', { workspace: ws });
    await measure('list_reports', 'list_reports', { workspace: ws });
    await measure('list_reports limit=200', 'list_reports', { workspace: ws, limit: 200 });
    await measure('list_entries', 'list_entries', { workspace: ws });
    await measure('list_files', 'list_files', { workspace: ws, from_agent_id: anyAgent });
    await measure('list_feature_guides', 'list_feature_guides', { workspace: ws });
    await measure('list_tech (ws)', 'list_tech', { workspace: ws });
  }
  for (const r of reportNames) await measure('list_report_versions', 'list_report_versions', { workspace: r.ws, name: r.name });
  for (const r of ctxKeys) {
    await measure('get_context', 'get_context', { workspace: r.ws, key: r.key });
    await measure('list_context_snapshots', 'list_context_snapshots', { workspace: r.ws, key: r.key });
  }
  await measure('list_tech (전체)', 'list_tech', {});
  await measure('list_report_templates', 'list_report_templates', {});
  await measure('get_machines', 'get_machines', {});
  for (const q of ['허브', '배포', 'report', 'machine', '에이전트']) await measure('search_hub', 'search_hub', { query: q, limit: 50 });
  // 미읽 기본 모드는 사본을 읽음 처리하므로 맨 마지막에
  for (const a of agentRows) await measure('read_messages (미읽)', 'read_messages', { agent_id: a.id });

  if (!stats.size) throw new Error('잰 것 0');
  console.log(`한도 ${LIMIT.toLocaleString()}자 · 에이전트 ${agentRows.length} · 워크스페이스 ${workspaces.length}`);
  for (const [label, s] of [...stats].sort((a, b) => b[1].max - a[1].max)) {
    console.log(
      `${String(s.max).padStart(9)}자  넘음 ${String(s.over).padStart(3)}/${String(s.calls).padEnd(4)} 오류 ${s.errors}  ${label}  ${s.over ? s.maxArgs : ''}`,
    );
  }
  sqlite.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
