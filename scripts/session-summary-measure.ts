// get_session_summary(⑧) 실측 — **라이브 DB 사본**에서 많이 보낸 · 많이 받은 에이전트로 실제 핸들러를 부른다(쓰지 않는다).
//
// 사용(저장소 루트):
//   npx tsx scripts/backup-db.ts <임시 폴더>/hub.db.pre-measure-<이름>
//   DB_PATH=<그 사본> npx tsx scripts/session-summary-measure.ts [since ISO · 기본 = 오늘 0시 KST]
// 하는 일: 보낸 수 위 3 · 받은 수 위 2 에이전트마다
//   · 옛 칸 = 옛 계산(created_at 순 · 최근 20 건)과 같은가 · totals = GROUP BY 로 센 정답과 같은가
//   · since 경계 = 전량을 훑어 찾은 정답과 같은가(정답 셈만 전량 — 사본이라 괜찮다) · 경계 탐색이 읽은 행
//   · 핸들러 시간 · 옛 보낸 목록 쿼리(created_at 순) 시간 vs id 순
// 종료 1 = 사본 아님 · 어긋남.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { performance } from 'node:perf_hooks';

const dbPath = process.env.DB_PATH ?? '';
if (!/hub\.db\.pre-measure/.test(dbPath)) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 멈춘다.');
  process.exit(1);
}
type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;

(async () => {
  const { TOOL_REGISTRARS } = await import('../src/tools/registry.js');
  const { sqlite } = await import('../src/db/index.js');
  const { firstMessageIdAtOrAfter, parseSince } = await import('../src/messaging/session-counts.js');
  const handlers: Record<string, Handler> = {};
  const server = { registerTool: (n: string, _c: unknown, h: Handler) => (handlers[n] = h) } as unknown as McpServer;
  for (const r of TOOL_REGISTRARS) r(server);
  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`  ${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) failed++;
  };
  const kstMidnight = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00+09:00';
  const since = parseSince(process.argv[2] ?? kstMidnight)!;
  const timed = <T>(f: () => T) => {
    const t0 = performance.now();
    const v = f();
    return { v, ms: performance.now() - t0 };
  };

  // 정답 — since 경계(전량을 훑는다 · 사본에서만)
  const all = sqlite.prepare('SELECT id, created_at AS at FROM messages ORDER BY id').all() as Array<{ id: number; at: string }>;
  const truth = all.find((r) => Date.parse(r.at) >= since.ms)?.id ?? null;
  const b = timed(() => firstMessageIdAtOrAfter(since.ms));
  console.log(`since ${since.iso} · 메시지 ${all.length} 건`);
  check(b.v.id === truth, `경계 #${b.v.id} = 정답 #${truth} · 읽은 행 ${b.v.probes} · ${b.ms.toFixed(2)}ms`);

  const senders = sqlite.prepare('SELECT from_agent_id AS a FROM messages WHERE from_agent_id IS NOT NULL GROUP BY from_agent_id ORDER BY COUNT(*) DESC LIMIT 3').all() as Array<{ a: string }>;
  const receivers = sqlite.prepare('SELECT to_agent_id AS a FROM message_targets GROUP BY to_agent_id ORDER BY COUNT(*) DESC LIMIT 2').all() as Array<{ a: string }>;
  for (const a of [...new Set([...senders, ...receivers].map((x) => x.a))]) {
    const t0 = performance.now();
    const r = JSON.parse((await handlers.get_session_summary({ agent_id: a, last_n: 20, since: since.iso }, {})).content[0].text);
    const ms = performance.now() - t0;
    const sent = (sqlite.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_agent_id = ?').get(a) as { n: number }).n;
    const tg = sqlite.prepare('SELECT status, message_id AS m FROM message_targets WHERE to_agent_id = ?').all(a) as Array<{ status: string; m: number }>;
    const sentSince = truth == null ? 0 : (sqlite.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_agent_id = ? AND id >= ?').get(a, truth) as { n: number }).n;
    const want = { sent, received: tg.length, pending: tg.filter((t) => t.status === 'pending').length, since: since.iso, from_msg_id: truth, sent_since: sentSince, received_since: truth == null ? 0 : tg.filter((t) => t.m >= truth).length };
    console.log(`\n${a} — 핸들러 ${ms.toFixed(1)}ms`);
    check(JSON.stringify(r.totals) === JSON.stringify(want), `totals ${JSON.stringify(r.totals)}`);
    const oldSent = timed(() => sqlite.prepare('SELECT id FROM messages WHERE from_agent_id = ? ORDER BY created_at DESC LIMIT 20').all(a) as Array<{ id: number }>);
    const newSent = timed(() => sqlite.prepare('SELECT id FROM messages WHERE from_agent_id = ? ORDER BY id DESC LIMIT 20').all(a) as Array<{ id: number }>);
    check(JSON.stringify(oldSent.v) === JSON.stringify(newSent.v) && r.sent_count === newSent.v.length, `보낸 목록 옛(created_at) ${oldSent.ms.toFixed(1)}ms = 새(id) ${newSent.ms.toFixed(1)}ms · 같은 ${newSent.v.length} 건`);
  }
  console.log(failed ? `\n🔴 ${failed} 어긋남` : '\n✅ 모두 같음');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
