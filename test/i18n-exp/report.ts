// 집계 — results/results.jsonl(점검 실행 빼고) → 칸 × 과제 표 · 같은 프롬프트 언어에서 설명 ko → en 비교 · "차이 큼" 판정.
//   npx tsx test/i18n-exp/report.ts [--label main] [--model haiku] > results/report.md
// 차이 큼(하나라도): ① 같은 프롬프트 언어에서 설명만 en 으로 바꿨을 때 어느 과제의 성공이 절반 이상 줄었다(예: 2/2 → 1/2 이하) — 되풀이가 적어
//   한 번 차이는 소음일 수 있어 그 과제는 다른 모델로 한 번 더 본다 ② 허브 툴 호출 중앙값 +30% 초과 ③ 설명 ko 에서는 없던 오류 꼴.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RESULTS } from './common';
import { parseStream } from './metrics';

/**
 * --rescore — 저장된 stream.jsonl 로 출력에서 나온 칸(오류 · 허브 오류 · 정의 없이 부름 · ToolSearch)을 지금 metrics.ts 로 다시 센다.
 * 판정(DB)은 그대로 · results.jsonl 은 .bak 를 남기고 다시 쓴다(11-14 — 허브 오류 본문 뒤에 클라이언트가 글을 덧붙인 꼴을 other 로 셌다).
 */
function rescore(): void {
  const file = join(RESULTS, 'results.jsonl');
  copyFileSync(file, `${file}.bak`);
  let n = 0;
  const out = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const r = JSON.parse(l) as Row;
      const stream = join(RESULTS, 'runs', r.runId, 'stream.jsonl');
      if (!existsSync(stream) || !r.init?.model) return JSON.stringify(r);
      const m = parseStream(stream, 'mcp-agent-hub');
      const errs = m.calls.filter((c) => c.isError);
      r.errors = errs.map((c) => `${c.name}:${c.errorCode}`);
      r.hubErrors = errs.filter((c) => c.hub).map((c) => `${c.name}:${c.errorCode}`);
      r.unloadedCalls = m.calls.filter((c) => c.hub && c.unloaded).map((c) => c.name);
      r.toolSearch = m.calls
        .filter((c) => c.name === 'ToolSearch')
        .map((c) => String((c.input as any)?.query ?? ''));
      r.otherCalls = m.calls.filter((c) => !c.hub && c.name !== 'ToolSearch').map((c) => c.name);
      n++;
      return JSON.stringify(r);
    });
  writeFileSync(file, out.join('\n') + '\n');
  console.log(`다시 셈 ${n}줄 (${file} · 옛 것 .bak)`);
}

type Row = Record<string, any>;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export const median = (xs: number[]): number | null => {
  const a = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((p, q) => p - q);
  if (a.length === 0) return null;
  const h = Math.floor(a.length / 2);
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
};
const mean = (xs: (number | null)[]): number | null => {
  const a = xs.filter((x): x is number => typeof x === 'number');
  return a.length ? a.reduce((p, q) => p + q, 0) / a.length : null;
};
const f = (x: number | null, d = 0) => (x === null ? '-' : x.toFixed(d));
const pct = (x: number | null) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const totalIn = (r: Row) =>
  r.usage ? r.usage.input + r.usage.cacheWrite + r.usage.cacheRead : null;

export function load(label?: string, model?: string): Row[] {
  const file = join(RESULTS, 'results.jsonl');
  if (!existsSync(file)) return [];
  return (
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Row)
      // 모델이 안 불린 실행(중간에 멈춘 것 등)은 잴 수 없다 — 빼고, 원장에는 남는다
      .filter(
        (r) =>
          !r.smoke &&
          r.init?.model &&
          (!label || r.label === label) &&
          (!model || r.model === model),
      )
  );
}

function summarize(rows: Row[]) {
  return {
    n: rows.length,
    ok: rows.filter((r) => r.ok).length,
    firstOk: rows.filter((r) => r.firstOk).length,
    hubCalls: median(rows.map((r) => r.hubCalls)),
    turns: median(rows.map((r) => r.turns)),
    errors: rows.reduce((a, r) => a + (r.errors?.length ?? 0), 0),
    errorCodes: [...new Set(rows.flatMap((r) => (r.errors ?? []) as string[]))],
    /** 허브 툴 오류만(허브 밖 툴 — Bash 등 — 의 거절은 뺀다) */
    hubErrorCodes: [...new Set(rows.flatMap((r) => (r.hubErrors ?? []) as string[]))],
    unloaded: rows.reduce((a, r) => a + (r.unloadedCalls?.length ?? 0), 0),
    calls: rows.map((r) => r.hubCalls as number),
    repeatExtra: median(rows.map((r) => r.repeatExtra)),
    prompt: median(rows.map((r) => r.firstPromptTokens)),
    totalIn: median(rows.map(totalIn) as number[]),
    out: median(rows.map((r) => r.usage?.output)),
    sec: median(rows.map((r) => (r.durationMs ?? r.wallMs) / 1000)),
    argKo: mean(rows.map((r) => r.argHangul)),
    finalKo: mean(rows.map((r) => r.finalHangul)),
    other: rows.reduce((a, r) => a + (r.otherCalls?.length ?? 0), 0),
  };
}

function main(): void {
  if (process.argv.includes('--rescore')) return rescore();
  const rows = load(arg('label'), arg('model'));
  if (rows.length === 0) {
    console.log('결과 없음');
    return;
  }
  const cells = ['ko-ko', 'ko-en', 'en-ko', 'en-en'];
  const tasks = [...new Set(rows.map((r) => r.task))];
  const models = [...new Set(rows.map((r) => r.model))];
  const out: string[] = [];
  out.push(
    `# 다국어 2단계 앞 조건 — 툴 설명 언어 × 프롬프트 언어 (${models.join(' · ')} · 실행 ${rows.length})`,
    '',
  );
  out.push(
    '칸 = 프롬프트 언어-툴 설명 언어 · 성공 = 격리 DB 판정 · 호출 = 허브 툴 호출 중앙값(실행마다) · 허브 오류 = 허브 툴의 오류 꼴 · ' +
      '정의 없이 = 정의를 싣지 않고 부른 허브 툴 수(설명을 안 읽었다) · 프롬프트 = 첫 API 호출 입력 토큰 중앙값 · 한글 = 글자 중 한글 비율',
    '',
  );
  out.push(
    '| 과제 | 칸 | 성공 | 처음 툴 맞음 | 호출(실행마다) | 턴 | 허브 오류 | 허브 밖 시도 | 정의 없이 | 프롬프트 토큰 | 입력 합 | 출력 | 초 | 인자 한글 | 답 한글 |',
  );
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of tasks)
    for (const c of cells) {
      const rs = rows.filter((r) => r.task === t && r.cell === c);
      const s = summarize(rs);
      if (!s.n) continue;
      const other = rs.flatMap((r) => (r.otherCalls ?? []) as string[]);
      out.push(
        `| ${t} | ${c} | ${s.ok}/${s.n} | ${s.firstOk}/${s.n} | ${f(s.hubCalls, 1)} (${s.calls.join(', ')}) | ${f(s.turns, 1)} | ` +
          `${s.hubErrorCodes.length ? s.hubErrorCodes.join(', ') : '-'} | ${other.length ? other.join(', ') : '-'} | ${s.unloaded} | ` +
          `${f(s.prompt)} | ${f(s.totalIn)} | ${f(s.out)} | ${f(s.sec)} | ${pct(s.argKo)} | ${pct(s.finalKo)} |`,
      );
    }
  out.push('', '## 칸 합계', '');
  out.push(
    '| 칸 | 성공 | 처음 툴 맞음 | 호출 중앙값 | 턴 중앙값 | 허브 오류 수 | 허브 밖 시도 | 정의 없이 | 프롬프트 토큰 | 입력 합 중앙값 | 출력 중앙값 | 초 중앙값 | 인자 한글 | 답 한글 |',
  );
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const sums: Record<string, ReturnType<typeof summarize>> = {};
  for (const c of cells) {
    const rs = rows.filter((r) => r.cell === c);
    const s = summarize(rs);
    sums[c] = s;
    if (!s.n) continue;
    const hubErr = rs.reduce((a, r) => a + (r.hubErrors?.length ?? 0), 0);
    out.push(
      `| ${c} | ${s.ok}/${s.n} | ${s.firstOk}/${s.n} | ${f(s.hubCalls, 1)} | ${f(s.turns, 1)} | ${hubErr} | ${s.other} | ${s.unloaded} | ` +
        `${f(s.prompt)} | ${f(s.totalIn)} | ${f(s.out)} | ${f(s.sec)} | ${pct(s.argKo)} | ${pct(s.finalKo)} |`,
    );
  }
  out.push('', '## 판정 — 같은 프롬프트 언어에서 툴 설명 ko → en', '');
  const flags: string[] = [];
  const codeOf = (e: string) => e.split(':').slice(1).join(':');
  for (const p of ['ko', 'en']) {
    const a = sums[`${p}-ko`];
    const b = sums[`${p}-en`];
    if (!a?.n || !b?.n) continue;
    const dropTasks: string[] = [];
    const callTasks: string[] = [];
    for (const t of tasks) {
      const x = summarize(rows.filter((r) => r.task === t && r.cell === `${p}-ko`));
      const y = summarize(rows.filter((r) => r.task === t && r.cell === `${p}-en`));
      if (x.n && y.n && x.ok / x.n - y.ok / y.n >= 0.5)
        dropTasks.push(`${t}(${x.ok}/${x.n} → ${y.ok}/${y.n})`);
      if (x.hubCalls && y.hubCalls && (y.hubCalls - x.hubCalls) / x.hubCalls > 0.3)
        callTasks.push(`${t}(${x.calls.join(',')} → ${y.calls.join(',')})`);
    }
    const callDelta = a.hubCalls && b.hubCalls ? (b.hubCalls - a.hubCalls) / a.hubCalls : null;
    const aCodes = new Set(a.hubErrorCodes.map(codeOf));
    const newCodes = [...new Set(b.hubErrorCodes.map(codeOf))].filter((code) => !aCodes.has(code));
    const newWhere = b.hubErrorCodes.filter((e) => newCodes.includes(codeOf(e)));
    const pctDelta =
      callDelta === null ? '-' : `${callDelta >= 0 ? '+' : ''}${Math.round(callDelta * 100)}%`;
    out.push(
      `- 프롬프트 ${p}: 성공 ${a.ok}/${a.n} → ${b.ok}/${b.n} · 허브 호출 중앙값 ${f(a.hubCalls, 1)} → ${f(b.hubCalls, 1)}(${pctDelta}) · ` +
        `+30% 넘은 과제 ${callTasks.length ? callTasks.join(', ') : '없음'} · 프롬프트 토큰 ${f(a.prompt)} → ${f(b.prompt)} · ` +
        `새 허브 오류 꼴 ${newWhere.length ? newWhere.join(', ') : '없음'} · 성공이 절반 이상 준 과제 ${dropTasks.length ? dropTasks.join(', ') : '없음'} · ` +
        `정의 없이 부름 ${a.unloaded} → ${b.unloaded}`,
    );
    if (dropTasks.length) flags.push(`프롬프트 ${p} 성공 감소: ${dropTasks.join(', ')}`);
    if (callDelta !== null && callDelta > 0.3)
      flags.push(`프롬프트 ${p} 호출 +${Math.round(callDelta * 100)}%`);
    if (callTasks.length) flags.push(`프롬프트 ${p} 과제별 호출 +30%: ${callTasks.join(', ')}`);
    if (newCodes.length) flags.push(`프롬프트 ${p} 새 허브 오류 꼴: ${newWhere.join(', ')}`);
  }
  out.push(
    '',
    flags.length ? `**걸린 것**: ${flags.join(' · ')}` : '**차이 작음** — 기준 모두 걸리지 않음',
    '',
  );
  console.log(out.join('\n'));
}

if (require.main === module) main();
