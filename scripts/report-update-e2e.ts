// update_report_blocks 끝까지 — **라이브 DB 사본**에서 큰 리포트 하나를 에이전트처럼 고쳐 본다(설계 docs/DESIGN-report-block-update.md 5 절 4 단계).
//
// 사용(저장소 루트):
//   npx tsx scripts/backup-db.ts <임시 폴더>/hub.db.pre-measure-<날짜>     # 사본 (VACUUM INTO)
//   DB_PATH=<그 사본> npx tsx scripts/report-update-e2e.ts [workspace/name] [--block k]
//   인자가 없으면: name 있는 최신본 중 get_report 통째 응답이 한도를 넘는 것 · 판이 가장 많은 것(같으면 큰 것).
//   --block 이 없으면 가운데 블록을 고친다.
//
// 하는 일(에이전트 흐름 그대로 · 실제 핸들러 · 가짜 서버):
//   1 get_report(workspace, name) → 한도 초과 색인 + note 의 update_report_blocks 안내(base_id)
//   2 get_report(blocks=[k]) → 고칠 블록 하나
//   3 update_report_blocks — replace k(글 칸 끝에 한 줄 · expect_type) + insert 맨 끝(callout) · base_id = 안내의 값
//   4 검증 — 새 판 · 판 수 +1 · 옛 판 data 그대로 · 옮긴 블록 바이트 그대로 · 제목 · meta 그대로 · 검색 색인이 새 판 · 상태
//   5 같은 base_id 로 다시 → base_conflict(latest_id = 새 판) · 아무것도 안 씀
//   6 새 판에 같은 블록 그대로 replace → no_change · 아무것도 안 씀
//   비교 — 보낸 바이트(update 인자) vs 같은 결과를 register_report 로 통째 보냈다면 · 받은 글자 수(색인 + 블록 + 응답) vs 통째 읽기
//
// ⚠️ 사본에 **쓴다**(새 판 · touchAgent) — 사본이 아니면 멈춘다. 다 쓴 사본은 지운다(라이브 데이터 사본이다).
// 종료 1 = 사본이 아님 · 고를 리포트 없음 · 검증 하나라도 실패.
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
const pick = argv.find((a) => !a.startsWith('--') && a.includes('/'));
const blockArg = argv.includes('--block') ? Number(argv[argv.indexOf('--block') + 1]) : null;

(async () => {
  // DB_PATH 를 확인한 **뒤에** 연다 — 정적 import 면 검사 전에 그 경로로 DB 가 열린다.
  const { TOOL_REGISTRARS } = await import('../src/tools/registry.js');
  const { sqlite } = await import('../src/db/index.js');
  const { REPORT_SAFE_CHARS } = await import('../src/reports/store.js');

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
  const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`  ${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) failed++;
  };

  // ── 고르기
  type Cand = { id: number; ws: string; name: string; versions: number; len: number };
  const cands = sqlite
    .prepare(
      `SELECT r.id, r.workspace_id AS ws, r.name, LENGTH(r.data) AS len,
              (SELECT COUNT(*) FROM reports x WHERE x.workspace_id = r.workspace_id AND x.name = r.name) AS versions
         FROM reports r
        WHERE r.name IS NOT NULL
          AND r.id = (SELECT MAX(m.id) FROM reports m WHERE m.workspace_id = r.workspace_id AND m.name = r.name)`,
    )
    .all() as Cand[];
  let target: Cand | undefined;
  if (pick) {
    const [ws, ...rest] = pick.split('/');
    target = cands.find((c) => c.ws === ws && c.name === rest.join('/'));
  } else {
    const big: Cand[] = [];
    for (const c of cands.filter((x) => x.len > REPORT_SAFE_CHARS / 2)) {
      if ((await timed('get_report', { workspace: c.ws, name: c.name })).json.too_large) big.push(c);
    }
    console.log(`후보: name 있는 최신본 ${cands.length} · 그중 통째로 못 읽는 것 ${big.length}`);
    target = big.sort((a, b) => b.versions - a.versions || b.len - a.len)[0];
  }
  if (!target) {
    console.error('🔴 고칠 리포트가 없다');
    process.exit(1);
  }
  const { ws, name } = target;
  const agentRow = sqlite
    .prepare(
      `SELECT a.id FROM agents a WHERE a.workspace_id = ? AND a.status != 'deleted'
        ORDER BY (a.id = (SELECT agent_id FROM reports WHERE id = ?)) DESC, a.last_seen DESC LIMIT 1`,
    )
    .get(ws, target.id) as { id: string } | undefined;
  if (!agentRow) {
    console.error(`🔴 ${ws} 에 살아 있는 에이전트가 없다 — from_agent_id 를 정할 수 없다`);
    process.exit(1);
  }
  const agent = agentRow.id;
  const versions = () => (sqlite.prepare('SELECT COUNT(*) AS c FROM reports WHERE workspace_id = ? AND name = ?').get(ws, name) as { c: number }).c;
  const rowOf = (id: number) => sqlite.prepare('SELECT id, agent_id AS agentId, title, data FROM reports WHERE id = ?').get(id) as { id: number; agentId: string | null; title: string; data: string };

  const base = rowOf(target.id);
  const baseData = JSON.parse(base.data) as { meta: Json | null; blocks: Json[] };
  const baseHash = sha(base.data);
  const v0 = versions();
  console.log(`\n대상: ${ws}/${name} · 최신 판 #${base.id} · 판 ${v0} · data ${kb(Buffer.byteLength(base.data))} · 블록 ${baseData.blocks.length} · 고치는 쪽 ${agent}`);

  // ── 1 통째로 부르면 색인 + 안내
  const whole = await timed('get_report', { workspace: ws, name });
  console.log(`\n1 get_report(통째) — ${whole.chars.toLocaleString()}자 · ${whole.ms.toFixed(1)}ms`);
  check(whole.json.too_large === true && Array.isArray(whole.json.block_index), `한도(${REPORT_SAFE_CHARS.toLocaleString()}자) 초과 → 색인(통째 ${Number(whole.json.rendered_size).toLocaleString()}자)`);
  const hintBase = Number(/base_id=(\d+)/.exec(String(whole.json.note))?.[1]);
  check(String(whole.json.note).includes('update_report_blocks(') && hintBase === base.id, `note 의 안내 — update_report_blocks · base_id=${hintBase}`);

  // ── 2 고칠 블록 하나
  const k = blockArg ?? Math.floor(baseData.blocks.length / 2);
  const part = await timed('get_report', { workspace: ws, name, blocks: [k] });
  const orig = part.json.blocks?.[0]?.block as Json | undefined;
  console.log(`\n2 get_report(blocks=[${k}]) — ${part.chars.toLocaleString()}자 · ${part.ms.toFixed(1)}ms · 블록 type=${orig?.type} · ${kb(Buffer.byteLength(JSON.stringify(orig)))}`);
  check(!!orig && part.json.blocks[0].i === k, '고른 블록이 {i, block} 으로 왔다');
  if (!orig) process.exit(1);
  const field = ['text', 'title', 'subTitle'].find((f) => typeof orig[f] === 'string');
  const edited = field ? { ...orig, [field]: `${orig[field]} — 고침(update_report_blocks 실측 · 사본)` } : { type: 'callout', kind: 'info', text: '고침(update_report_blocks 실측 · 사본)' };
  const added = { type: 'callout', kind: 'info', text: 'update_report_blocks 실측 — 라이브 사본에서만 넣은 블록' };

  // ── 3 고치기
  const args = {
    workspace: ws, name, from_agent_id: agent, base_id: hintBase,
    ops: [
      { op: 'replace', i: k, block: edited, ...(field ? { expect_type: orig.type } : {}) },
      { op: 'insert', before: baseData.blocks.length, block: added },
    ],
  };
  const upd = await timed('update_report_blocks', args);
  const r = upd.json;
  console.log(`\n3 update_report_blocks — ${upd.ms.toFixed(1)}ms · 응답 ${upd.chars.toLocaleString()}자 · ${field ? `${field} 칸 끝에 한 줄` : '블록 통째 바꿈'} + 맨 끝 callout`);
  check(typeof r.id === 'number' && r.id > base.id, `새 판 #${r.id}${r.error ? ` (거절 ${r.error}: ${r.message})` : ''}`);
  if (typeof r.id !== 'number') {
    console.log(`\n🔴 ${failed} 실패`);
    process.exit(1);
  }

  // ── 4 검증
  console.log('\n4 검증');
  const nw = rowOf(r.id);
  const nwData = JSON.parse(nw.data) as { meta: Json | null; blocks: Json[] };
  check(versions() === v0 + 1 && r.version === v0 + 1, `판 수 ${v0} → ${versions()} · 응답 version=${r.version}`);
  check(sha(rowOf(base.id).data) === baseHash, '옛 판 data 그대로(해시)');
  const carried = baseData.blocks.map((_, j) => j).filter((j) => j !== k);
  const sameBytes = carried.every((j) => JSON.stringify(nwData.blocks[j]) === JSON.stringify(baseData.blocks[j]));
  check(sameBytes, `옮긴 블록 ${carried.length} 개 바이트 그대로`);
  const before = JSON.stringify(baseData.blocks.slice(0, k)).slice(1, -1);
  const after = JSON.stringify(baseData.blocks.slice(k + 1)).slice(1, -1);
  check((!before || nw.data.includes(before)) && (!after || nw.data.includes(after)), '새 판 data 안에 바탕 판의 앞 · 뒤 블록 문자열이 그대로 들어 있다');
  check(JSON.stringify(nwData.blocks[k]) === JSON.stringify(edited) && JSON.stringify(nwData.blocks[nwData.blocks.length - 1]) === JSON.stringify(added), '바꾼 블록 · 넣은 블록');
  check(nwData.blocks.length === baseData.blocks.length + 1 && r.blocks === nwData.blocks.length, `블록 수 ${baseData.blocks.length} → ${nwData.blocks.length}`);
  check(nw.title === base.title && JSON.stringify(nwData.meta) === JSON.stringify(baseData.meta), '제목 · meta 그대로');
  check(nw.agentId === agent, `새 판 저자 = ${agent}`);
  const docs = sqlite.prepare("SELECT DISTINCT doc_id FROM search_chunks WHERE kind = 'report' AND workspace_id = ? AND ref = ?").all(ws, name) as { doc_id: string }[];
  check(docs.length === 1 && docs[0].doc_id === String(r.id), `검색 색인 = 새 판 하나(doc_id ${docs.map((d) => d.doc_id).join(',')})`);
  const st = await timed('get_report', { workspace: ws, name, blocks_only: true });
  check(st.json.id === r.id, `get_report 최신본 = #${st.json.id} · 상태 ${st.json.status?.state ?? '없음'}${r.status_lapsed ? ` · 풀린 상태 ${r.status_lapsed.state}` : ''}`);
  check(r.readable_whole === (r.rendered_size <= REPORT_SAFE_CHARS), `readable_whole=${r.readable_whole} · rendered_size ${Number(r.rendered_size).toLocaleString()}자`);

  // ── 5 늦게 고친 쪽
  const late = await timed('update_report_blocks', args);
  check(late.json.error === 'base_conflict' && late.json.latest_id === r.id && versions() === v0 + 1, `5 같은 base_id 로 다시 → ${late.json.error} · latest_id=${late.json.latest_id} · 판 수 그대로`);
  // ── 6 바뀐 것 없음
  const same = await timed('update_report_blocks', { workspace: ws, name, from_agent_id: agent, base_id: r.id, ops: [{ op: 'replace', i: k, block: edited }] });
  check(same.json.error === 'no_change' && versions() === v0 + 1, `6 같은 블록으로 replace → ${same.json.error} · 판 수 그대로`);

  // ── 견줌: 같은 결과를 register_report 로 통째(사본에 판 하나 더 — 위 검증이 끝난 뒤라 판정에 영향 없음)
  const regArgs = { workspace: ws, name, from_agent_id: agent, title: nw.title, ...(nwData.meta ? { meta: nwData.meta } : {}), blocks: nwData.blocks };
  const reg = await timed('register_report', regArgs);
  check(typeof reg.json.id === 'number', `견줌 — 같은 결과를 register_report 로 통째 → #${reg.json.id ?? reg.json.error}`);

  // ── 비교
  const sent = Buffer.byteLength(JSON.stringify(args));
  const full = Buffer.byteLength(JSON.stringify(regArgs));
  const got = whole.chars + part.chars + upd.chars;
  console.log('\n비교');
  console.log(`  보낸 바이트: update_report_blocks ${kb(sent)} vs 같은 결과를 register_report 로 통째 ${kb(full)} → ${pct(sent, full)}`);
  console.log(`  받은 글자: 색인 + 블록 + 응답 ${got.toLocaleString()}자 vs 통째 읽기 ${Number(whole.json.rendered_size).toLocaleString()}자(한 번엔 클라이언트가 거부 — 조각으로 나눠 받아야 함)`);
  console.log(`  핸들러 시간: update_report_blocks ${upd.ms.toFixed(1)}ms vs register_report ${reg.ms.toFixed(1)}ms · 거절(base_conflict) ${late.ms.toFixed(1)}ms · no_change ${same.ms.toFixed(1)}ms`);

  console.log(failed ? `\n🔴 검증 ${failed} 실패` : '\n✅ 검증 모두 통과');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
