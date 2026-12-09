// 실험 실행기 — 칸(프롬프트 언어 × 툴 설명 언어) × 과제 × 되풀이 · 실행마다 새 격리 허브(4160/4161 · 새 DB).
//   npx tsx test/i18n-exp/run.ts --label main --model haiku --reps 2 [--tasks msg,entry] [--cells ko-ko,ko-en,en-ko,en-en] [--dry]
//   --smoke = 결과표에 넣지 않는 점검(원장에는 센다)
// ⚠️ 헤드리스 실행 = 구독 사용량 — 실행마다 원장(results/ledger.jsonl)에 한 줄 · 원장 + 이번 계획이 상한(I18N_EXP_CAP · 기본 80)을 넘으면 하나도 돌리지 않는다.
// 칸 순서는 과제마다 섞는다(원격 플래그 · 캐시가 시간에 따라 바뀌어도 한 칸에만 몰리지 않게).
// 칸마다 헤드리스 전에 그 칸의 글이 클라이언트에 그대로 가나(verifyLang)를 본다 — 아니면 멈춘다.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EN_JSON,
  KO_JSON,
  MCP_URL,
  RESULTS,
  hangulRatio,
  openReadonly,
  probe,
  startHub,
  verifyLang,
  type Lang,
  type Strings,
} from './common';
import {
  CC_CONFIG,
  CC_VERSION,
  CWD_BASE,
  authStatus,
  install,
  runHeadless,
  syncBack,
  syncIn,
  wipeConfigCredentials,
} from './cc';
import { parseStream, repeats } from './metrics';
import { SIZE_TASK, TASKS, seedSanity } from './tasks';

const SERVER = 'mcp-agent-hub'; // 운영과 같은 서버 이름 — 모델이 보는 툴 이름 mcp__mcp-agent-hub__<툴>
const CAP = Number(process.env.I18N_EXP_CAP ?? 80);
const LEDGER = join(RESULTS, 'ledger.jsonl');
const OUT = join(RESULTS, 'results.jsonl');

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

function ledgerCount(): number {
  return existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).length : 0;
}

/** 정해진 씨앗의 섞기(라벨 · 과제 · 되풀이가 같으면 같은 순서) */
function shuffle<T>(xs: T[], seedText: string): T[] {
  let s = [...seedText].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function main(): Promise<void> {
  const label = arg('label', 'main')!;
  const model = arg('model', 'haiku')!;
  const reps = Number(arg('reps', '2'));
  const taskIds = (arg('tasks') ?? TASKS.map((t) => t.id).join(',')).split(',');
  const cells = (arg('cells') ?? 'ko-ko,ko-en,en-ko,en-en').split(',') as `${Lang}-${Lang}`[];
  const smoke = process.argv.includes('--smoke');
  const dry = process.argv.includes('--dry');
  const timeoutMs = Number(arg('timeout-s', model === 'haiku' ? '420' : '720')) * 1000;
  const budget = Number(arg('budget', model === 'haiku' ? '1' : '3'));
  const noToolSearch = process.argv.includes('--no-tool-search');
  const tasks = taskIds.map((id) => {
    const t = [...TASKS, SIZE_TASK].find((x) => x.id === id);
    if (!t) throw new Error(`모르는 과제 ${id}`);
    return t;
  });
  const plan: { task: (typeof tasks)[number]; cell: `${Lang}-${Lang}`; rep: number }[] = [];
  for (let rep = 1; rep <= reps; rep++)
    for (const task of tasks)
      for (const cell of shuffle(cells, `${label}/${task.id}/${rep}`))
        plan.push({ task, cell, rep });
  const used = ledgerCount();
  console.log(
    `계획 ${plan.length}번(${label} · ${model} · 되풀이 ${reps}) · 원장 ${used} · 상한 ${CAP}`,
  );
  if (used + plan.length > CAP) {
    console.log(`⛔ 상한을 넘는다(${used} + ${plan.length} > ${CAP}) — 돌리지 않는다`);
    process.exit(2);
  }
  if (dry) {
    for (const p of plan) console.log(`  ${p.task.id} ${p.cell} r${p.rep}`);
    return;
  }
  const ko = JSON.parse(readFileSync(KO_JSON, 'utf8')) as Strings;
  const needEn = plan.some((p) => p.cell.endsWith('-en'));
  if (needEn && !existsSync(EN_JSON)) throw new Error(`영어 초안이 없다(${EN_JSON})`);
  const en = needEn ? (JSON.parse(readFileSync(EN_JSON, 'utf8')) as Strings) : ko;
  const cc = install();
  mkdirSync(RESULTS, { recursive: true });
  syncIn();
  const status = await authStatus(cc);
  const st = syncBack(); // auth status 가 갱신했으면 사용자 파일도 새 칸으로(다음 syncIn 이 옛 칸을 다시 옮기지 않게)
  console.log(
    `Claude Code ${cc.version}(${CC_VERSION}) · 설정 폴더 따로 · ${status} · 로그인 칸 남은 분 ${st.user.minutesLeft}${st.synced ? ' (갱신 → 되돌려 씀)' : ''}`,
  );
  try {
    let seq = used;
    for (const p of plan) {
      seq++;
      const [promptLang, descLang] = p.cell.split('-') as [Lang, Lang];
      const runId = `${String(seq).padStart(3, '0')}-${label}-${p.task.id}-${p.cell}-${model}-r${p.rep}`;
      const dir = join(RESULTS, 'runs', runId);
      mkdirSync(dir, { recursive: true });
      const h = await startHub(join(dir, 'hub'), descLang, runId);
      let row: Record<string, unknown> = {
        runId,
        label,
        smoke,
        task: p.task.id,
        cell: p.cell,
        promptLang,
        descLang,
        model,
        rep: p.rep,
        toolSearchOff: noToolSearch,
      };
      try {
        const pr = await probe('i18n-exp-harness');
        let seed: Record<string, unknown>;
        try {
          const bad = await verifyLang(pr.client, descLang, ko, en);
          if (bad.length)
            throw new Error(
              `칸 조건이 안 섰다(${descLang}): ${bad.slice(0, 5).join(' ')} … ${bad.length}곳`,
            );
          seed = await p.task.seed(pr.client, promptLang);
          const sane = await seedSanity(pr.client, p.task, seed);
          if (sane) throw new Error(sane);
        } finally {
          await pr.close();
        }
        const promptFile = join(dir, 'prompt.txt');
        writeFileSync(promptFile, p.task.prompt[promptLang], 'utf8');
        const mcpFile = join(dir, 'mcp.json');
        writeFileSync(
          mcpFile,
          JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: MCP_URL } } }),
        );
        appendFileSync(
          LEDGER,
          JSON.stringify({ seq, at: new Date().toISOString(), runId, model, smoke }) + '\n',
        );
        const slotBefore = syncIn();
        const r = await runHeadless({
          cc,
          promptFile,
          mcpConfigFile: mcpFile,
          serverName: SERVER,
          model,
          cwd: join(CWD_BASE, runId),
          streamFile: join(dir, 'stream.jsonl'),
          stderrFile: join(dir, 'stderr.txt'),
          timeoutMs,
          maxBudgetUsd: budget,
          extraEnv: noToolSearch ? { ENABLE_TOOL_SEARCH: 'false' } : {},
        });
        const back = syncBack();
        const m = parseStream(r.streamFile, SERVER);
        const db = openReadonly(h.dbPath);
        let j;
        try {
          j = p.task.judge(db, promptLang, seed, m.result.text);
        } finally {
          db.close();
        }
        const hubCalls = m.calls.filter((c) => c.hub);
        const errs = m.calls.filter((c) => c.isError);
        const rp = repeats(m.hubSeq);
        const logs = h.sink.map((l) => l.text);
        row = {
          ...row,
          ok: j.ok,
          checks: j.checks,
          judgeNote: j.note ?? null,
          firstHub: m.hubSeq[0] ?? null,
          firstOk: m.hubSeq.length > 0 && p.task.expectFirst.includes(m.hubSeq[0]),
          hubCalls: hubCalls.length,
          // 허브 툴은 늦게 실린다(2.1.321 · 툴이 많으면 이름만 보이고 ToolSearch 로 정의를 싣는다) — 그 질의를 따로 센다
          toolSearch: m.calls
            .filter((c) => c.name === 'ToolSearch')
            .map((c) => String((c.input as any)?.query ?? '')),
          otherCalls: m.calls.filter((c) => !c.hub && c.name !== 'ToolSearch').map((c) => c.name),
          hubSeq: m.hubSeq,
          repeatExtra: rp.extra,
          repeatB2B: rp.backToBack,
          errors: errs.map((c) => `${c.name}:${c.errorCode}`),
          hubErrors: errs.filter((c) => c.hub).map((c) => `${c.name}:${c.errorCode}`),
          unloadedCalls: m.calls.filter((c) => c.hub && c.unloaded).map((c) => c.name),
          hubLogUnknownArgs: logs.filter((t) => t.includes('Unknown args')).length,
          turns: m.result.numTurns,
          apiCalls: m.apiCalls,
          firstPromptTokens: m.firstPromptTokens,
          usage: m.usage,
          costUsd: m.result.costUsd,
          durationMs: m.result.durationMs,
          wallMs: r.wallMs,
          exitCode: r.exitCode,
          timedOut: r.timedOut,
          resultSubtype: m.result.subtype,
          resultIsError: m.result.isError,
          denials: m.result.denials,
          argHangul: m.argText.ratio,
          argChars: m.argText.chars,
          finalHangul: null as number | null,
          init: m.init,
          modelUsage: m.modelUsage ? Object.keys(m.modelUsage) : null,
          auth: { before: slotBefore.minutesLeft, synced: back.synced },
        };
        row.finalHangul = hangulRatio(m.result.text);
        writeFileSync(join(dir, 'hub.log'), logs.join('\n'));
        console.log(
          `${runId} ok=${j.ok} first=${row.firstHub} hub=${hubCalls.length} err=${errs.length} turns=${m.result.numTurns} ` +
            `prompt=${m.firstPromptTokens} out=${m.usage.output} ${Math.round((m.result.durationMs ?? r.wallMs) / 1000)}s ` +
            `mcp=${m.init.mcp} tools=${m.init.hubTools} model=${m.init.model}${back.synced ? ' (로그인 칸 갱신 → 되돌려 씀)' : ''}`,
        );
        appendFileSync(OUT, JSON.stringify(row) + '\n');
        const authFail =
          m.result.isError && /auth|log ?in|401|oauth|credential|token/i.test(m.result.text);
        if (!m.init.model || authFail)
          throw new Error(
            `헤드리스가 모델을 못 불렀다(${m.result.subtype}: ${m.result.text.slice(0, 120)}) — 멈춘다`,
          );
        if (!m.init.mcp || !/connected/.test(m.init.mcp))
          throw new Error(`허브 MCP 가 안 붙었다(${m.init.mcp}) — 멈춘다`);
      } finally {
        await h.hub.stop();
      }
    }
  } finally {
    wipeConfigCredentials();
    console.log(`끝 · 원장 ${ledgerCount()}/${CAP} · 설정 폴더 비밀 지움(${CC_CONFIG})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
