// update_report_blocks 의 칸 고치기(edit_text · replace_rows · ③-2) 끝까지 — **라이브 DB 사본**에서 큰 리포트의 큰 블록 한 곳을
// 에이전트처럼 창으로 읽고 고쳐 본다(설계 docs/DESIGN-anchor-requests-1019.md ③ · 블록 통째 실측은 scripts/report-update-e2e.ts).
//
// 사용(저장소 루트):
//   npx tsx scripts/backup-db.ts <임시 폴더>/hub.db.pre-measure-<이름>     # 사본 (VACUUM INTO)
//   DB_PATH=<그 사본> npx tsx scripts/report-edit-e2e.ts [workspace/name] [--block k] [--field path]
//   인자가 없으면 mcp_hub/hub-backlog(판이 많은 큰 리포트 · 처음엔 anchor #1175 의 다른 워크스페이스 리포트였다) · 블록 · 칸은 색인 fields 에서 가장 큰 글 칸.
//
// 하는 일(실제 핸들러 · 가짜 서버):
//   1 get_report(blocks_only) → 색인의 fields · base_id
//   2 get_report(block, field, offset = 가운데, max_chars 200) → 창 · 그 앞 24자를 expect 로
//   3 update_report_blocks — edit_text(창의 offset · expect · expect + 표시) [+ 표 블록이 있으면 replace_rows 첫 줄 복제]
//   4 검증 — 판 +1 · 옛 판 그대로 · 고친 블록 = 바탕 블록에서 그 칸만 바뀜(바이트) · 나머지 블록 바이트 · 제목 · meta · 색인 · 같은 창에 새 글
//   5 다른 expect → op_target_mismatch · 옛 base_id → base_conflict · 둘 다 아무것도 안 씀
//   비교 — 보낸 바이트: edit_text vs 같은 블록 통째 replace vs register_report 통째
//
// ⚠️ 사본에 **쓴다** — 사본이 아니면 멈춘다. 다 쓴 사본은 지운다(라이브 데이터 사본이다). 종료 1 = 사본 아님 · 대상 없음 · 검증 실패.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const dbPath = process.env.DB_PATH ?? '';
if (!/hub\.db\.pre-measure/.test(dbPath)) {
  console.error('🔴 DB_PATH 가 측정용 사본(hub.db.pre-measure-…)이 아니다 — 라이브 DB 에 쓰지 않으려고 멈춘다.');
  process.exit(1);
}

type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const argv = process.argv.slice(2);
const pick = argv.find((a) => !a.startsWith('--') && a.includes('/')) ?? 'mcp_hub/hub-backlog';
const opt = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);

(async () => {
  const { TOOL_REGISTRARS } = await import('../src/tools/registry.js');
  const { sqlite } = await import('../src/db/index.js');
  const { parsePath, resolvePath, withPath } = await import('../src/reports/block-path.js');

  const handlers: Record<string, Handler> = {};
  const server = { registerTool: (n: string, _c: unknown, h: Handler) => (handlers[n] = h) } as unknown as McpServer;
  for (const r of TOOL_REGISTRARS) r(server);
  const timed = async (tool: string, args: Json) => {
    const t0 = performance.now();
    const text = (await handlers[tool](args, {})).content[0].text;
    return { ms: performance.now() - t0, chars: text.length, json: JSON.parse(text) as Json };
  };
  const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
  const kb = (n: number) => `${(n / 1024).toFixed(1)}KB`;
  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`  ${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) failed++;
  };

  const [ws, ...rest] = pick.split('/');
  const name = rest.join('/');
  const latest = sqlite.prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?').get(ws, name) as { id: number | null };
  if (!latest.id) {
    console.error(`🔴 ${ws}/${name} 가 없다`);
    process.exit(1);
  }
  const agentRow = sqlite
    .prepare(`SELECT a.id FROM agents a WHERE a.workspace_id = ? AND a.status != 'deleted' ORDER BY (a.id = (SELECT agent_id FROM reports WHERE id = ?)) DESC, a.last_seen DESC LIMIT 1`)
    .get(ws, latest.id) as { id: string } | undefined;
  if (!agentRow) {
    console.error(`🔴 ${ws} 에 살아 있는 에이전트가 없다`);
    process.exit(1);
  }
  const agent = agentRow.id;
  const versions = () => (sqlite.prepare('SELECT COUNT(*) AS c FROM reports WHERE workspace_id = ? AND name = ?').get(ws, name) as { c: number }).c;
  const rowOf = (id: number) => sqlite.prepare('SELECT id, title, data FROM reports WHERE id = ?').get(id) as { id: number; title: string; data: string };
  const base = rowOf(latest.id);
  const baseData = JSON.parse(base.data) as { meta: Json | null; blocks: Json[] };
  const v0 = versions();
  console.log(`대상: ${ws}/${name} · 최신 판 #${base.id} · 판 ${v0} · data ${kb(Buffer.byteLength(base.data))} · 블록 ${baseData.blocks.length} · 고치는 쪽 ${agent}`);

  // ── 1 색인
  const idx = await timed('get_report', { workspace: ws, name, blocks_only: true });
  console.log(`\n1 get_report(blocks_only) — ${idx.chars.toLocaleString()}자 · ${idx.ms.toFixed(1)}ms`);
  const rows = (idx.json.block_index ?? []) as Array<{ i: number; type: string; size?: number; fields?: Array<{ path: string; kind: string; size: number }> }>;
  const withText = rows.flatMap((b) => (b.fields ?? []).filter((f) => f.kind === 'text').map((f) => ({ i: b.i, ...f })));
  const k = opt('--block') !== undefined ? Number(opt('--block')) : withText.sort((a, b) => b.size - a.size)[0]?.i;
  const field = opt('--field') ?? withText.filter((f) => f.i === k).sort((a, b) => b.size - a.size)[0]?.path;
  check(idx.json.id === base.id && typeof k === 'number' && !!field, `색인 id=#${idx.json.id} · 고칠 곳 블록 ${k} · ${field}`);
  if (typeof k !== 'number' || !field) process.exit(1);
  const path = parsePath(field)!;
  const baseText = resolvePath(baseData.blocks[k], path);
  if (!baseText.ok || typeof baseText.value !== 'string') {
    console.error(`🔴 블록 ${k} 의 ${field} 가 글이 아니다`);
    process.exit(1);
  }
  const s = baseText.value;

  // ── 2 창
  const mid = Math.floor(s.length / 2);
  const w = await timed('get_report', { workspace: ws, name, block: k, field, offset: mid, max_chars: 200 });
  console.log(`\n2 get_report(block=${k}, field=${field}, offset=${mid}, max_chars=200) — ${w.chars.toLocaleString()}자 · ${w.ms.toFixed(1)}ms`);
  check(w.json.mode === 'window' && w.json.offset === mid && typeof w.json.text === 'string', `창 · size ${Number(w.json.size).toLocaleString()} · returned ${w.json.returned}`);
  let n = Math.min(24, String(w.json.text).length);
  const cu = String(w.json.text).charCodeAt(n - 1);
  if (cu >= 0xd800 && cu <= 0xdbff) n--;
  const expect = String(w.json.text).slice(0, n);
  const insert = `${expect} [③-2 e2e · 사본]`;

  // ── 3 고치기
  const table = baseData.blocks.findIndex((b, j) => j !== k && b?.type === 'table' && Array.isArray(b.rows) && b.rows.length > 0);
  const ops: Json[] = [{ op: 'edit_text', i: k, field, offset: mid, expect, insert }];
  if (table >= 0) ops.push({ op: 'replace_rows', i: table, field: 'rows', from: 0, to: 0, rows: [baseData.blocks[table].rows[0]] });
  const args = { workspace: ws, name, from_agent_id: agent, base_id: idx.json.id, ops };
  const upd = await timed('update_report_blocks', args);
  const r = upd.json;
  console.log(`\n3 update_report_blocks — ${upd.ms.toFixed(1)}ms · 응답 ${upd.chars.toLocaleString()}자 · edit_text${table >= 0 ? ` + replace_rows(블록 ${table})` : ''}`);
  check(typeof r.id === 'number' && r.id > base.id, `새 판 #${r.id}${r.error ? ` (거절 ${r.error}: ${r.message})` : ''} · applied ${JSON.stringify(r.applied)}`);
  if (typeof r.id !== 'number') process.exit(1);

  // ── 4 검증
  console.log('\n4 검증');
  const nw = rowOf(r.id);
  const nwData = JSON.parse(nw.data) as { meta: Json | null; blocks: Json[] };
  check(versions() === v0 + 1, `판 수 ${v0} → ${versions()}`);
  check(sha(rowOf(base.id).data) === sha(base.data), '옛 판 data 그대로(해시)');
  const wantK = withPath(baseData.blocks[k], path, s.slice(0, mid) + insert + s.slice(mid + expect.length));
  check(JSON.stringify(nwData.blocks[k]) === JSON.stringify(wantK), `블록 ${k} = 바탕 블록에서 ${field} 만 바뀐 것(바이트)`);
  if (table >= 0) {
    const wantT = { ...baseData.blocks[table], rows: [baseData.blocks[table].rows[0], ...baseData.blocks[table].rows] };
    check(JSON.stringify(nwData.blocks[table]) === JSON.stringify(wantT), `블록 ${table} = rows 첫 줄 복제만`);
  }
  const carried = baseData.blocks.map((_, j) => j).filter((j) => j !== k && j !== table);
  check(carried.every((j) => JSON.stringify(nwData.blocks[j]) === JSON.stringify(baseData.blocks[j])), `옮긴 블록 ${carried.length} 개 바이트 그대로`);
  check(nw.title === base.title && JSON.stringify(nwData.meta) === JSON.stringify(baseData.meta), '제목 · meta 그대로');
  const docs = sqlite.prepare("SELECT DISTINCT doc_id FROM search_chunks WHERE kind = 'report' AND workspace_id = ? AND ref = ?").all(ws, name) as { doc_id: string }[];
  check(docs.length === 1 && docs[0].doc_id === String(r.id), `검색 색인 = 새 판 하나(doc_id ${docs.map((d) => d.doc_id).join(',')})`);
  const again = await timed('get_report', { workspace: ws, name, block: k, field, offset: mid, max_chars: 200 });
  check(String(again.json.text).startsWith(insert) && again.json.id === r.id, '같은 창에 새 글(새 판)');

  // ── 5 거절은 쓰지 않는다
  const wrong = await timed('update_report_blocks', { ...args, base_id: r.id, ops: [{ op: 'edit_text', i: k, field, offset: mid, expect: `${expect}X`, insert: 'x' }] });
  check(wrong.json.error === 'op_target_mismatch' && versions() === v0 + 1, `다른 expect → ${wrong.json.error} · 실제 글 ${JSON.stringify(String(wrong.json.actual ?? '').slice(0, 30))} · 판 수 그대로`);
  const late = await timed('update_report_blocks', args);
  check(late.json.error === 'base_conflict' && late.json.latest_id === r.id && versions() === v0 + 1, `옛 base_id → ${late.json.error} · 판 수 그대로`);

  // ── 비교
  const sent = Buffer.byteLength(JSON.stringify(args));
  const asReplace = Buffer.byteLength(JSON.stringify({ ...args, ops: [{ op: 'replace', i: k, block: wantK }, ...(table >= 0 ? [{ op: 'replace', i: table, block: nwData.blocks[table] }] : [])] }));
  const asRegister = Buffer.byteLength(JSON.stringify({ workspace: ws, name, from_agent_id: agent, title: nw.title, meta: nwData.meta, blocks: nwData.blocks }));
  console.log('\n비교(보낸 바이트 · UTF-8)');
  console.log(`  edit_text${table >= 0 ? ' + replace_rows' : ''} ${kb(sent)} · 같은 결과를 블록 통째 replace ${kb(asReplace)} · register_report 통째 ${kb(asRegister)}`);
  console.log(`  핸들러 시간: update ${upd.ms.toFixed(1)}ms · 거절 ${wrong.ms.toFixed(1)}ms · ${late.ms.toFixed(1)}ms`);
  console.log(failed ? `\n🔴 검증 ${failed} 실패` : '\n✅ 검증 모두 통과');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
