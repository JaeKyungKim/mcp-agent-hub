// 라이브 배포 검증 — reports append-only 계약이 **실제로 서 있는가**.
//
// ■ 무엇을 지키는 검증인가
// `/reports/:id` 는 영구 고정 주소다. 라이브 문서가 이 주소를 수백 건 참조하므로(측정치는 아래에서
// 다시 센다) 내용이 움직이면 그 참조들이 조용히 다른 것을 가리킨다. 그 계약을 세우는 것은 두 층이다:
//   ① DB 트리거 reports_no_update / reports_no_delete (경로 무관 — 앱·셸·스크립트 전부)
//   ② 정적 게이트 test/reports-append-only-gate.test.ts (병합 전 차단, 이 스크립트가 아니라 npm test)
// 여기서는 ①이 **배포된 라이브에서 실제로 무는지**를 확인한다. 초록 테스트는 테스트 DB 얘기지
// 라이브 얘기가 아니다.
//
// ■ 안전
// 트리거 확인은 진짜 UPDATE/DELETE 를 **시도**해야 의미가 있다(존재만 세는 것은 무력화된 트리거를
// 못 잡는다 — 실제로 이름만 바꾼 무효 주입에 속은 적이 있다). 그래서 시도는 **트랜잭션 안에서 하고
// 결과와 무관하게 항상 ROLLBACK** 한다. 트리거가 없어서 UPDATE 가 성공해버리는 경우에도 라이브
// 데이터는 바뀌지 않는다.
//
// ■ 사용
//   npx tsx scripts/verify-live-reports.ts              # 읽기 + 트리거 프로브(롤백) — 기본
//   npx tsx scripts/verify-live-reports.ts --roundtrip  # + 실제 발행 왕복(라이브에 행 2개 생김)
//   EXPECT_COMMIT=<sha7> npx tsx scripts/verify-live-reports.ts
//   주소 = REST_URL · MCP_URL(없으면 허브 CA 가 있을 때 https 먼저 · 평문 허브면 http — scripts/hub-base.ts · 11-12 리포트 #2211 03 절)
import { opsFetch, opsMcpHeaders } from '../src/auth/ops-token'; // 세션 줄 REST — 허브 PC 운영 토큰 머리(사람 로그인 1단계 · C1) · /mcp = Bearer(2a-3)
import Database from 'better-sqlite3';
import path from 'node:path';
import { HubBaseError, hubBase } from './hub-base';
import { DEFAULT_PORT_API, DEFAULT_PORT_MCP } from '../src/util/ports';

let REST = '';
let MCP = '';
const WS = process.env.VERIFY_WS ?? 'mcp_hub';
const AGENT = process.env.VERIFY_AGENT ?? 'mcp_hub-mcp-hub-a';
const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), 'hub.db');
const EXPECT_COMMIT = process.env.EXPECT_COMMIT ?? '';
const ROUNDTRIP = process.argv.includes('--roundtrip');
const NAME = '__verify-live-reports';

const results: [string, boolean, string][] = [];
const check = (label: string, ok: boolean, detail = '') => results.push([label, ok, detail]);

// ─── MCP 세션 (장수 세션은 새 툴을 못 보므로 매번 새로 연다) ──
let sessionId = '';
function unwrap(text: string): { result?: { content?: { text: string }[]; isError?: boolean }; error?: unknown } {
  const line = /^(event|data):/m.test(text) ? (text.split('\n').find((l) => l.startsWith('data: '))?.slice(6) ?? '') : text;
  if (!line) throw new Error(`본문을 못 읽었다: ${text.slice(0, 200)}`);
  return JSON.parse(line) as { result?: { content?: { text: string }[]; isError?: boolean }; error?: unknown };
}
async function rpc(body: unknown, expectOk = true): Promise<{ text: string; res: Response }> {
  // 운영 토큰 Bearer — 로그인 모드 허브는 머리 없는 /mcp 를 401 로 막는다(사람 로그인 2a-3 · src/auth/ops-token.ts opsMcpHeaders)
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...opsMcpHeaders() };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  const res = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok && expectOk) throw new Error(`MCP ${res.status}: ${text.slice(0, 200)}`);
  return { text, res };
}
async function connect(): Promise<void> {
  const { res, text } = await rpc({
    jsonrpc: '2.0', id: 0, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'verify-live-reports', version: '1' } },
  });
  sessionId = res.headers.get('mcp-session-id') ?? '';
  if (!sessionId) throw new Error(`세션 ID 를 못 받았다: ${text.slice(0, 200)}`);
  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, false);
}
/** 툴 결과. isError 인데 본문이 **평문**이면(SDK 가 잡은 예외 · 인자 검증) JSON.parse 하면 진짜 원인이 가려진다 → __toolError.
 *  허브의 err() 봉투는 11-07 부터 isError 지만 본문이 JSON 이라 그대로 읽는다(error 칸 = 코드). */
async function callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { text } = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const env = unwrap(text);
  if (env.error) throw new Error(`JSON-RPC: ${JSON.stringify(env.error).slice(0, 200)}`);
  const body = env.result?.content?.[0]?.text ?? '{}';
  if (env.result?.isError) {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return { __toolError: body };
    }
  }
  return JSON.parse(body) as Record<string, unknown>;
}

async function main(): Promise<void> {
  try {
    REST = await hubBase(DEFAULT_PORT_API, process.env.REST_URL);
    MCP = await hubBase(DEFAULT_PORT_MCP, process.env.MCP_URL, '/mcp');
  } catch (e) {
    if (!(e instanceof HubBaseError)) throw e;
    console.log(`🔴 ${e.message}`);
    process.exit(2);
  }
  console.log(`대상: REST=${REST} · MCP=${MCP} · DB=${DB_PATH}${ROUNDTRIP ? ' · --roundtrip' : ''}\n`);

  // ── ① 프로세스 ────────────────────────────────────────────
  const health = (await (await fetch(`${REST}/health`)).json()) as { commit?: string; tools?: number; dirty?: boolean };
  console.log(`health: ${JSON.stringify(health)}`);
  check('/health 응답', typeof health.tools === 'number', JSON.stringify(health));
  check('워킹트리 clean 으로 배포됨', health.dirty === false, `dirty=${String(health.dirty)}`);
  if (EXPECT_COMMIT) check(`커밋 ${EXPECT_COMMIT}`, health.commit === EXPECT_COMMIT, `commit=${String(health.commit)}`);

  // 툴 수는 **기억한 숫자와 대조하지 않는다** — 자기정합성만 본다.
  const mcpHealth = (await (await fetch(`${MCP.replace('/mcp', '')}/health`)).json()) as { toolCount?: number; tools?: string[] };
  check(
    'toolCount === tools.length (자기정합)',
    typeof mcpHealth.toolCount === 'number' && mcpHealth.toolCount === (mcpHealth.tools ?? []).length,
    `toolCount=${String(mcpHealth.toolCount)} tools=${(mcpHealth.tools ?? []).length}`,
  );
  check('정정 툴이 노출되지 않는다', !(mcpHealth.tools ?? []).includes('update_report'), '(update_report 가 목록에 있다)');

  // ── ② 스키마 ──────────────────────────────────────────────
  const ro = new Database(DB_PATH, { readonly: true });
  const mig = ro.prepare('SELECT name FROM `_migrations` ORDER BY name').all() as { name: string }[];
  check('0023_reports_append_only 적용', mig.some((m) => m.name === '0023_reports_append_only'), mig.slice(-3).map((m) => m.name).join(', '));

  const trig = (ro.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='reports'").all() as { name: string }[])
    .map((t) => t.name);
  check('reports_no_update 존재', trig.includes('reports_no_update'), trig.join(', '));
  check('reports_no_delete 존재', trig.includes('reports_no_delete'), trig.join(', '));

  const snapTable = (ro.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='report_snapshots'").get() as { c: number }).c;
  check('report_snapshots 없음 (정정 경로 잔재 0)', snapTable === 0, `count=${snapTable}`);

  // 참조 규모를 매번 다시 센다 — 이 계약이 무엇을 지키는지의 근거이므로 숫자를 기억하지 않는다.
  let refs = 0;
  const refDocs = new Set<string>();
  for (const [sql, key] of [
    ['SELECT key AS k, value AS body FROM shared_context', 'ctx'],
    ["SELECT COALESCE(name,'#'||id) AS k, data AS body FROM reports", 'rep'],
  ] as const) {
    for (const r of ro.prepare(sql).all() as { k: string; body: string | null }[]) {
      const m = String(r.body ?? '').match(/\/reports\/\d+/g);
      if (m) { refs += m.length; refDocs.add(`${key}:${r.k}`); }
    }
  }
  console.log(`\n참조 실측: /reports/N ${refs}건 · ${refDocs.size}개 문서 — 이 주소들이 지켜지는 대상이다`);
  check('참조가 실재한다 (계약의 근거)', refs > 0, `refs=${refs}`);
  const total = (ro.prepare('SELECT COUNT(*) c FROM reports').get() as { c: number }).c;

  // ── ②b 묶음 위생 ─────────────────────────────────────────
  // 버전 목록(list_report_versions)이 `name` 으로 묶는다. 즉 **name 이 곧 묶음**이고, 오염되면
  // 이력이 조용히 쪼개지거나(오타) 무관한 문서가 한 이력으로 합쳐진다(이름 재사용).
  //
  // ⛔ 여기서 **방어를 짓지 않는다** — 정규화·유사도 경고·rename 은 오염이 0 인데 만드는 추론이다.
  //    측정기를 먼저 두고, 0 이 깨지면 그때 무엇을 지을지 정한다(기획서 #439 §05-5 차단선).
  // 네 축이 0 인 것은 규율 덕분이지 시스템 보장 덕분이 아니다 — 그래서 매 배포마다 다시 잰다.
  interface Row { id: number; ws: string; name: string | null; title: string; createdAt: string | null; tag: string | null }
  const rows = ro
    .prepare("SELECT id, workspace_id AS ws, name, title, created_at AS createdAt, json_extract(data, '$.meta.tag') AS tag FROM reports ORDER BY id")
    .all() as Row[];

  // 축 1 — name 이 없으면 애초에 묶을 수가 없다.
  const nameless = rows.filter((r) => !r.name);
  check('위생① name 없는 리포트 0', nameless.length === 0, `${nameless.length}건: ${nameless.slice(0, 5).map((r) => '#' + r.id).join(' ')}`);

  // 축 2 — 오타가 그룹을 조용히 쪼갠다: 정규화하면 같아지는 **서로 다른** name.
  const norm = (n: string) => n.toLowerCase().replace(/[-_. ]/g, '');
  const byNorm = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.name) continue;
    const k = JSON.stringify([r.ws, norm(r.name)]); // 구분자 대신 JSON — name 에 어떤 문자가 와도 안 섞인다
    (byNorm.get(k) ?? byNorm.set(k, new Set()).get(k)!).add(r.name);
  }
  const collisions = [...byNorm.values()].filter((v) => v.size > 1);
  check('위생② 정규화 충돌 0', collisions.length === 0, collisions.slice(0, 3).map((v) => [...v].join(' vs ')).join(' | '));

  // 축 3·4 — 같은 묶음의 **인접 판**을 본다. 이름 재사용이면 시간이 멀거나 주제가 다르다.
  // ⚠️ created_at 은 포맷이 섞여 있다(툴 계층 ISO+Z · DB 기본값 CURRENT_TIMESTAMP). 30일이라는
  //    거친 눈금이라 시간대 몇 시간 차이는 판정을 뒤집지 않는다.
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.name) continue;
    const k = JSON.stringify([r.ws, r.name]);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const DAY = 86400000;
  const words = (t: string) =>
    new Set(t.toLowerCase().split(/[^0-9a-z\uac00-\ud7a3]+/).filter((w) => w.length >= 2));
  const farApart: string[] = [];
  const noOverlap: string[] = [];
  const titleOnly: string[] = []; // 제목만으로 걸린 것 — 완화의 **비용**을 계속 보이게 둔다

  // ⚠️ 축 4 는 2026-09-08 에 **느슨해졌다. 왜인지 여기 적어 둔다** (게이트 완화는 이유 없이 하지 않는다).
  //
  // 원래 축은 "인접 두 판의 **제목**이 낱말을 하나도 안 나누면 이름 재사용을 의심한다" 였다.
  // 2026-09-03 등록분에서 5일 넘게 빨강이던 유일한 건이 **오탐**이었다:
  //   #449 "H-45 추적 — ADR-028 은 닫혔고, 원인은 …"   tag "H-45 / ADR-028"
  //   #451 "H-52 는 닫혔다 — 그리고 같은 커밋이 …"       tag "H-45 / H-52 / ADR-028"
  // 같은 추적 문서가 다음 가설로 넘어간 것이고, **작성자가 태그에 H-45 를 그대로 이어 적었다**.
  // 제목만 보면 못 잇는 이유가 둘: (a) 가설 번호가 45→52 로 바뀌고 (b) 한국어 어미가 갈린다
  // ("닫혔고" vs "닫혔다" 는 서로 다른 토큰이다 — search_hub 의 조사 문제와 같은 뿌리).
  //
  // 그래서 **제목과 태그가 둘 다** 안 겹칠 때만 위반으로 본다. 근거는 측정이다(2026-09-08):
  //   · 태그 채움률 **485/485 = 100%** · 인접 쌍 **270/270 이 양쪽 다 태그 보유** → 성긴 신호가 아니다
  //   · 이 규칙으로 **215묶음 전수 0건** (제목만으로는 1건)
  // ⛔ 태그가 비면 낱말집합이 공집합이라 "안 겹침"으로 판정된다 = **제목 신호가 그대로 살아난다**.
  //    즉 완화는 태그가 실제로 증거를 줄 때만 작동하고, 증거가 없으면 옛 축으로 되돌아간다.
  // ⚠️ 느슨해진 만큼 아래 참고 줄에 **제목만으로 몇 건인지** 계속 찍는다 — 비용을 숨기지 않는다.
  for (const [k, g] of groups) {
    const name = (JSON.parse(k) as string[])[1];
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i];
      const ta = Date.parse(String(a.createdAt ?? '')), tb = Date.parse(String(b.createdAt ?? ''));
      if (Number.isFinite(ta) && Number.isFinite(tb) && tb - ta >= 30 * DAY) {
        farApart.push(`${name} #${a.id}→#${b.id} ${Math.round((tb - ta) / DAY)}일`);
      }
      const wa = words(a.title), wb = words(b.title);
      if (!(wa.size && wb.size && ![...wa].some((w) => wb.has(w)))) continue;
      titleOnly.push(`${name} #${a.id}→#${b.id}`);
      const ga = words(a.tag ?? ''), gb = words(b.tag ?? '');
      if (![...ga].some((w) => gb.has(w))) {
        noOverlap.push(`${name} #${a.id}"${a.title}"(${a.tag}) → #${b.id}"${b.title}"(${b.tag})`);
      }
    }
  }
  check('위생③ 판 간격 30일 이상 0', farApart.length === 0, farApart.slice(0, 3).join(' | '));
  console.log(
    `위생④ 참고: 제목만으로는 ${titleOnly.length}건${titleOnly.length ? ' (' + titleOnly.slice(0, 3).join(' | ') + ')' : ''}` +
      ` → 태그까지 보면 ${noOverlap.length}건 (완화의 비용을 숨기지 않는다)`,
  );
  check('위생④ 제목·태그 **둘 다** 공통낱말 0 인 인접 쌍 0', noOverlap.length === 0, noOverlap.slice(0, 3).join(' | '));

  const multi = [...groups.values()].filter((g) => g.length > 1).length;
  console.log(`묶음 실측: ${groups.size}개 그룹 (2판 이상 ${multi}개 · 최대 ${Math.max(0, ...[...groups.values()].map((g) => g.length))}판)`);

  ro.close();

  // ── ③ 트리거가 **실제로 무는가** (트랜잭션 안 · 항상 롤백) ──
  // 존재만 세면 무력화된 트리거(이름만 있고 RAISE 가 없는)를 못 잡는다.
  const rw = new Database(DB_PATH);
  const target = rw.prepare('SELECT id, title FROM reports ORDER BY id DESC LIMIT 1').get() as { id: number; title: string };
  const probe = (label: string, fn: () => void): boolean => {
    let blocked = false;
    rw.exec('BEGIN');
    try { fn(); } catch { blocked = true; }
    rw.exec('ROLLBACK'); // 트리거가 없어 성공해버려도 라이브는 안 바뀐다
    check(label, blocked, '막히지 않았다 — 트리거가 없거나 무력화됐다');
    return blocked;
  };
  probe('UPDATE 시도가 거부된다', () => rw.prepare('UPDATE reports SET title = ? WHERE id = ?').run('__verify__', target.id));
  probe('DELETE 시도가 거부된다', () => rw.prepare('DELETE FROM reports WHERE id = ?').run(target.id));
  const after = rw.prepare('SELECT title FROM reports WHERE id = ?').get(target.id) as { title: string };
  check('프로브 후 대상 행 불변', after.title === target.title, `${JSON.stringify(target.title)} → ${JSON.stringify(after.title)}`);
  rw.close();

  // ── ④ 발행 왕복 (옵션 — 라이브에 행이 생긴다) ──────────────
  if (ROUNDTRIP) {
    await connect();
    const bl = (t: string) => [{ type: 'callout', kind: 'info', text: t }];
    const v1 = await callTool('register_report', { workspace: WS, from_agent_id: AGENT, name: NAME, title: 'verify v1', blocks: bl('첫 판'), meta: { tag: 'verify' } });
    const v2 = await callTool('register_report', { workspace: WS, from_agent_id: AGENT, name: NAME, title: 'verify v2', blocks: bl('둘째 판'), meta: { tag: 'verify' } });
    check('발행 2판이 서로 다른 id', v1['id'] !== v2['id'], `${String(v1['id'])} → ${String(v2['id'])}`);
    const old = (await (await opsFetch(`${REST}/reports/${String(v1['id'])}`)).json()) as { title?: string };
    check('⭐ 옛 id 가 옛 내용을 그대로 준다', old.title === 'verify v1', `title=${String(old.title)}`);
    const closed = (await (await opsFetch(`${REST}/workspaces/${WS}/reports/closed`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME }),
    })).json()) as { ok?: boolean };
    check('검증용 리포트 종료 처리 (지울 수 없으므로 접는다)', closed.ok === true, JSON.stringify(closed));
  } else {
    console.log('\n(--roundtrip 생략 — 발행 왕복은 라이브에 행을 만들므로 명시적으로 요청할 때만 돈다)');
  }

  // ── 판정 ──────────────────────────────────────────────────
  console.log(`\n리포트 ${total}행 기준\n`);
  let bad = 0;
  for (const [label, ok, detail] of results) {
    console.log(`${ok ? '✅' : '⛔'} ${label}${ok ? '' : `  ← ${detail}`}`);
    if (!ok) bad++;
  }
  console.log(bad === 0 ? `\n판정: ✅ ${results.length}/${results.length} 통과` : `\n판정: ⛔ ${bad}건 실패`);
  if (bad) process.exitCode = 1;
}

main().catch((e) => {
  // 실패를 조용히 초록으로 만들지 않는다 — 못 돌린 것과 통과한 것을 구분한다.
  console.error('❌ 검증 중단:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
