/**
 * REST/MCP 엔드포인트 지연 + **이벤트 루프 차단** 벤치.
 *
 * ── 왜 이게 저장소에 있나 ────────────────────────────────────────────────────
 * "빨라졌다"를 주장하려면 **개선 전에 잰 수치**가 있어야 하는데, 그 수치가
 * scratchpad 에 있으면 세션과 함께 사라진다. 그래서 게이트와 같은 규칙으로 저장소에 둔다.
 *
 * ── 무엇을 재나 ──────────────────────────────────────────────────────────────
 * ① 각 엔드포인트 단독 지연(warm, 반복 중앙값)
 * ② **차단(blocking)** — 느린 요청이 도는 동안 *가벼운* 요청이 얼마나 늦어지나.
 *    허브는 REST(:4001)와 MCP(:4000)가 **한 프로세스**라, 동기 subprocess 호출이 있으면
 *    무관한 요청까지 같이 멈춘다. 그 크기를 숫자로 만든다 — 이게 이 스크립트의 핵심이고,
 *    단독 지연만 봐서는 절대 안 보인다.
 *
 * 읽기 전용(GET 만) — 라이브에 대고 돌려도 안전하다.
 *
 * ── 주소 · 상태(11-12 · 리포트 #2211 03 절) ─────────────────────────────────
 * 기본 주소 = 허브 CA 가 있으면 https 먼저 · 평문 허브면 http(scripts/hub-base.ts — held-locks · 배포와 같은 규칙). 예전엔 늘 http 라
 * HTTPS 라이브에선 평문 안내(426)를 쟀고, 상태를 안 봐 그 지연이 🟢 였다. 이제 **2xx 가 아닌 응답은 지연으로 세지 않는다**(ERR ·
 * 조건부 GET 은 304 도 받는다) — /health 가 2xx 가 아니면 시작하지 않고(2) · 끝에 2xx 가 아닌 것이 하나라도 있었으면 1.
 *
 * 사용:
 *   npx tsx scripts/bench-endpoints.ts
 *   BENCH_REST=https://127.0.0.1:4001 BENCH_MCP=https://127.0.0.1:4000 npx tsx scripts/bench-endpoints.ts
 *   BENCH_WS=mcp_hub BENCH_ROUNDS=5 npx tsx scripts/bench-endpoints.ts
 * 종료: 0 · 1 2xx 가 아닌 응답이 있었다(표의 ERR) · 2 허브에 못 닿음(/health 가 2xx 아님 · 인증서 실패 포함)
 */
import { opsFetch } from '../src/auth/ops-token'; // 세션 줄 REST — 허브 PC 운영 토큰 머리(사람 로그인 1단계 · C1)
import { HubBaseError, hubBase } from './hub-base';
import { DEFAULT_PORT_API, DEFAULT_PORT_MCP } from '../src/util/ports';
let REST = '';
let MCP = '';
const WS = process.env.BENCH_WS || 'mcp_hub';
const ROUNDS = Number(process.env.BENCH_ROUNDS) || 5;

/** 차단 실험에서 "느린 쪽"으로 쓸 경로. 가장 비싼 것을 골라야 차단이 드러난다. */
const HEAVY = `/workspaces/${WS}/feature-guides`;
/** 차단 실험에서 "가벼운 쪽". 단독으로는 ms 단위여야 한다(그래야 늦어짐이 곧 차단). */
const LIGHT_REST = '/workspaces';
const LIGHT_MCP = '/health';

const PATHS = [
  '/workspaces',
  '/workspaces/summary',
  `/agents?workspace=${WS}`,
  `/flow-graph?workspace=${WS}`,
  `/context?workspace=${WS}`,
  '/tools',
  '/tech',
  `/workspaces/${WS}/reports`,
  HEAVY,
];

/** 받을 상태가 아니었던 요청(주소 → 상태 · 오류) — 끝에 하나라도 있으면 1 */
const notOk = new Map<string, string>();
const is2xx = (st: number) => st >= 200 && st < 300;
/** 지연(ms) — 받을 상태가 아니면(기본 2xx · 조건부 GET 은 304 도) NaN(표의 ERR)이고 그 주소 · 상태를 적는다 */
async function timeGet(
  base: string,
  path: string,
  headers?: Record<string, string>,
  accept: (status: number) => boolean = is2xx,
): Promise<number> {
  const t0 = performance.now();
  try {
    const r = await opsFetch(`${base}${path}`, headers ? { headers } : {});
    await r.arrayBuffer(); // 본문까지 받아야 실제 지연이다
    if (!accept(r.status)) {
      notOk.set(`${base}${path}`, String(r.status));
      return NaN;
    }
  } catch (e) {
    notOk.set(`${base}${path}`, (e as Error).message);
    return NaN;
  }
  return performance.now() - t0;
}

/** 그 응답의 ETag 와 크기. 조건부 GET 을 재려면 태그가 먼저 있어야 한다. */
async function probe(base: string, path: string): Promise<{ etag: string | null; bytes: number }> {
  try {
    const r = await opsFetch(`${base}${path}`);
    const body = await r.arrayBuffer();
    return { etag: r.headers.get('etag'), bytes: body.byteLength };
  } catch {
    return { etag: null, bytes: NaN };
  }
}

const median = (xs: number[]): number => {
  const ok = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!ok.length) return NaN;
  return ok[Math.floor(ok.length / 2)]!;
};
const ms = (n: number) => (Number.isFinite(n) ? `${n.toFixed(1)}ms` : 'ERR');

async function reachable(): Promise<boolean> {
  const [a, b] = await Promise.all([timeGet(REST, '/health'), timeGet(MCP, '/health')]);
  return Number.isFinite(a) && Number.isFinite(b);
}

void (async () => {
  try {
    REST = await hubBase(DEFAULT_PORT_API, process.env.BENCH_REST);
    MCP = await hubBase(DEFAULT_PORT_MCP, process.env.BENCH_MCP);
  } catch (e) {
    if (!(e instanceof HubBaseError)) throw e;
    console.log(`🔴 ${e.message}`);
    process.exit(2);
  }
  if (!(await reachable())) {
    const why = [...notOk].map(([u, st]) => `${u} → ${st}`).join(' · ');
    console.log(`🔴 서버에 못 닿는다 (REST=${REST} · MCP=${MCP}) — /health 가 2xx 가 아니다: ${why}. 허브가 떠 있어야 한다.`);
    process.exit(2);
  }
  console.log(`■ REST=${REST} · MCP=${MCP} · ws=${WS} · rounds=${ROUNDS}\n`);

  // ── ① 단독 지연 ───────────────────────────────────────────
  console.log('── 단독 지연 (중앙값) ──');
  const solo = new Map<string, number>();
  for (const p of PATHS) {
    const runs: number[] = [];
    for (let i = 0; i < ROUNDS; i++) runs.push(await timeGet(REST, p));
    const m = median(runs);
    solo.set(p, m);
    const flag = m > 100 ? '  🔴' : m > 50 ? '  🟡' : '';
    console.log(`  ${p.padEnd(40)} ${ms(m).padStart(9)}${flag}`);
  }

  // ── ② 차단 ────────────────────────────────────────────────
  // 가벼운 요청을 (a) 단독으로 (b) 무거운 요청이 도는 중에 재고 비율을 낸다.
  // 이벤트 루프가 안 막히면 비율 ≈ 1. 동기 subprocess 가 있으면 수십~수백 배가 된다.
  console.log('\n── 차단 (무거운 요청 중에 가벼운 요청이 얼마나 늦어지나) ──');
  console.log(`  무거운 쪽: ${HEAVY}`);

  for (const [label, base, light] of [
    ['REST :4001', REST, LIGHT_REST],
    ['MCP  :4000', MCP, LIGHT_MCP],
  ] as const) {
    const baseline = median(await Promise.all([1, 2, 3].map(() => timeGet(base, light))));

    const during: number[] = [];
    for (let i = 0; i < 3; i++) {
      const heavy = timeGet(REST, HEAVY); // 백그라운드로 무거운 요청
      await new Promise((r) => setTimeout(r, 60)); // 확실히 진입시킨 뒤
      during.push(await timeGet(base, light));
      await heavy;
    }
    const d = median(during);
    const ratio = baseline > 0 ? d / baseline : NaN;
    const flag = ratio > 5 ? '  🔴 차단됨' : ratio > 2 ? '  🟡' : '  🟢';
    console.log(
      `  ${label}  ${light.padEnd(14)} 단독 ${ms(baseline).padStart(8)} → 동시 ${ms(d).padStart(9)}` +
        `  (${Number.isFinite(ratio) ? ratio.toFixed(0) + '배' : '?'})${flag}`,
    );
  }

  // ── ③ 조건부 GET — 304 가 정말 싼가 ──────────────────────
  // 3단계(ETag)만 있으면 **304 도 전액을 낸다** — 해시를 내려면 응답을 다 만들어야 하므로.
  // 5단계(싼 변경 토큰)는 본문을 아예 안 만든다. 절대값은 기계마다 다르니 **비율**로 본다:
  // 무본문 304 는 DB 를 안 건드리는 `/health` 수준이어야 한다. 비율이 1 에 가까우면
  // 선검사가 안 듣는 것이다(배선이 끊겼거나 0025 가 안 적용돼 fail-open 중).
  console.log('\n── 조건부 GET (같은 태그를 되돌려 보낼 때) ──');
  const floor = median(await Promise.all([1, 2, 3, 4, 5].map(() => timeGet(REST, '/health'))));
  console.log(`  기준선 /health(DB 안 건드림) ${ms(floor)}`);

  // 폴링 대상 = 대시보드가 반복해서 묻는 것들. 에이전트 상세 둘은 실제 id 가 필요하다.
  // ⚠️ **첫 에이전트를 그냥 쓰면 안 된다** — 실측 2026-09-18: 목록 첫 행이 가벼운 에이전트라
  // `/conversations` 가 123KB·5ms 로 나왔고, 같은 순간 무거운 에이전트는 764KB·72ms 였다.
  // 즉 기본값이 이 벤치가 재려는 문제를 **가린다**. 그래서 `?limit=1` 의 `total` 로 가장
  // 무거운 에이전트를 골라 잰다(그 응답이 최악의 경우다).
  let agentId = process.env.BENCH_AGENT ?? '';
  if (!agentId) {
    try {
      const rows = (await (await opsFetch(`${REST}/agents?workspace=${WS}`)).json()) as { id?: string }[];
      const ids = rows.map((r) => r.id).filter((x): x is string => !!x).slice(0, 10);
      let best = -1;
      for (const id of ids) {
        try {
          const r = (await (
            await opsFetch(`${REST}/agents/${encodeURIComponent(id)}/conversations?limit=1`)
          ).json()) as { total?: number };
          if ((r.total ?? 0) > best) {
            best = r.total ?? 0;
            agentId = id;
          }
        } catch {
          // 이 에이전트는 건너뛴다
        }
      }
      if (agentId) console.log(`  (가장 무거운 에이전트: ${agentId} · 대화 ${best}건)`);
    } catch {
      agentId = '';
    }
  }
  const POLLED = [
    `/agents?workspace=${WS}`,
    `/context?workspace=${WS}`,
    '/workspaces/summary',
    `/flow-graph?workspace=${WS}`,
    `/messages?workspace=${WS}&limit=50`,
    ...(agentId ? [`/agents/${agentId}/conversations`, `/agents/${agentId}/entries`] : []),
  ];
  if (!agentId) console.log('  ⚠️ 에이전트 id 를 못 구해 상세 2개를 건너뛴다 (BENCH_AGENT 로 지정)');

  const slow: string[] = [];
  const notagged: string[] = [];
  for (const p of POLLED) {
    const { etag, bytes } = await probe(REST, p);
    if (!etag) {
      notagged.push(p);
      console.log(`  ${p.padEnd(44)} 🔴 etag 없음 — 조건부 GET 이 아예 안 된다`);
      continue;
    }
    const t200 = median(await Promise.all([1, 2, 3].map(() => timeGet(REST, p))));
    const runs: number[] = [];
    for (let i = 0; i < ROUNDS; i++)
      runs.push(await timeGet(REST, p, { 'If-None-Match': etag }, (st) => st === 304 || is2xx(st)));
    const t304 = median(runs);
    const vsFloor = floor > 0 ? t304 / floor : NaN;
    const ok = t304 <= floor * 3;
    if (!ok) slow.push(p);
    console.log(
      `  ${p.padEnd(44)} ${String(bytes).padStart(8)}B  200 ${ms(t200).padStart(8)} → 304 ${ms(t304).padStart(8)}` +
        `  (/health 의 ${Number.isFinite(vsFloor) ? vsFloor.toFixed(1) : '?'}배) ${ok ? '🟢' : '🔴 본문을 만들고 있다'}`,
    );
  }

  // ── 통과선 ────────────────────────────────────────────────
  // 개선 작업의 목표치. 여기 숫자를 고칠 땐 왜 바꾸는지 커밋 메시지에 남길 것.
  // ⚠️ 절대 ms 를 통과선으로 쓰지 않는다(기계마다 다르고 조용히 낡는다) — 비율로 쓴다.
  console.log('\n── 통과선 ──');
  const heavySolo = solo.get(HEAVY) ?? NaN;
  const pass = (name: string, ok: boolean, detail: string) =>
    console.log(`  ${ok ? '✅' : '❌'} ${name.padEnd(34)} ${detail}`);
  pass('무거운 엔드포인트 ≤ 100ms', heavySolo <= 100, `${ms(heavySolo)}`);
  pass('폴링 대상 전부 etag 를 준다', notagged.length === 0, notagged.join(', ') || '전부 있음');
  pass(
    '무본문 304 ≤ /health × 3',
    slow.length === 0 && notagged.length === 0,
    slow.length ? `🔴 ${slow.join(', ')}` : '전부 통과',
  );
  console.log('\n(차단 비율은 위 표에서 육안 확인 — 🟢 이면 이벤트 루프가 안 막힌 것)');
  if (notOk.size) {
    console.log(`\n❌ 받을 상태가 아닌 응답 ${notOk.size}곳(2xx · 조건부는 304) — 그 줄의 지연은 세지 않았다(ERR):`);
    for (const [u, st] of notOk) console.log(`  ${u} → ${st}`);
    process.exit(1);
  }
})();
