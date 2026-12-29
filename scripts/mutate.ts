// 돌연변이 실행기(#1117 ⑧ · 2026-10-28) — 시험이 진짜로 잡는지(판별력)를 본다. 묶음(test/mutations/<이름>.ts)마다
//   ① 원본에서 그 시험이 통과하는지 → ② 돌연변이를 하나씩 넣고 시험을 돌려 **실패해야** "잡음" → ③ 반드시 되돌린다(바이트 대조).
// 사용: npm run mutate -- --list | --check [묶음…] | <묶음…> | --all   [--only M1,M3] [--timeout 초(기본 600)] [--full]
// By default a mutation runs only the tests its `expect` names (node --test-name-pattern — the verdict looks at those
// names anyway), and the baseline run must show each of them passing; a mutation without `expect`, or --full, runs the
// whole test files as before. A long test file then costs seconds per mutation instead of minutes.
// 종료: 0 모두 잡음 · 1 놓친 것 있음 · 2 사용법 · 낡은 목록(바꿀 글이 0번 또는 여러 번 — 목록을 고친다) ·
//       3 원본에서 시험이 실패 · 되돌리기 문제 · 앞 실행이 남긴 일지를 되돌림
// ⛔ 셸 · 셸 timeout 없이 자식을 띄우고, 시간 초과면 **나무째** 죽인다(10-21: 셸만 죽고 손자 node 가 파이프를 쥐어 3시간 멈췄다 ·
//    그동안 소스가 돌연변이 상태였다 — 메모리 feedback_mutation_runner_no_shell_timeout). 돌연변이를 넣기 전에 원본을 일지
//    (test/mutations/.journal.json)에 적고, 다음 실행이 일지를 보면 먼저 되돌린 뒤 멈춘다 · Ctrl+C 도 되돌리고 끝낸다.
// ⛔ 돌리는 동안 그 파일을 고치지 않는다(끝나면 원본 바이트로 덮는다) · 재접속 시험대가 도는 동안 돌리지 않는다(같은 src 를 띄운다).
// 시험용: --root <폴더>(그 폴더의 test/mutations · 소스 · 시험으로 돈다 — test/mutate-runner.test.ts).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadBundles, mutatedFiles, problemsOf, testsOf } from '../test/mutations/core';
import type { Mutation, MutationBundle } from '../test/mutations/types';

interface Opts {
  root: string;
  names: string[];
  all: boolean;
  list: boolean;
  check: boolean;
  only: Set<string> | null;
  timeoutS: number;
  full: boolean;
}

function parseArgs(argv: string[]): Opts | string {
  const o: Opts = {
    root: resolve(__dirname, '..'),
    names: [],
    all: false,
    list: false,
    check: false,
    only: null,
    // 600 = 한 묶음 원본 시험의 상한(11-28 D17: setup-hub-tls-pair.test.ts 가 261초 → 311초 · 옛 300 이면 그 파일을 쓰는 여섯 묶음이 종료 3)
    timeoutS: 600,
    full: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') o.all = true;
    else if (a === '--list') o.list = true;
    else if (a === '--check') o.check = true;
    else if (a === '--root') o.root = resolve(argv[++i] ?? '');
    else if (a === '--only') o.only = new Set((argv[++i] ?? '').split(',').filter(Boolean));
    else if (a === '--timeout') o.timeoutS = Number(argv[++i]);
    else if (a === '--full') o.full = true;
    else if (a.startsWith('-')) return `모르는 옵션 ${a}`;
    else o.names.push(a);
  }
  if (!(o.timeoutS > 0)) return '--timeout 은 양수(초)';
  if (!o.list && !o.check && !o.all && o.names.length === 0)
    return '묶음 이름 · --all · --list · --check 중 하나';
  return o;
}

// ─── 일지 — 돌연변이를 넣은 동안만 있다(원본 내용 그대로) ───
const journalPath = (root: string) => join(root, 'test', 'mutations', '.journal.json');
let ACTIVE: { root: string; originals: Map<string, Buffer> } | null = null;

function restoreActive(): string[] {
  const bad: string[] = [];
  if (!ACTIVE) return bad;
  for (const [f, buf] of ACTIVE.originals) {
    const p = join(ACTIVE.root, f);
    writeFileSync(p, buf);
    if (!readFileSync(p).equals(buf)) bad.push(f);
  }
  if (bad.length === 0) rmSync(journalPath(ACTIVE.root), { force: true });
  ACTIVE = null;
  return bad;
}

function recoverJournal(root: string): string[] | null {
  const p = journalPath(root);
  if (!existsSync(p)) return null;
  const j = JSON.parse(readFileSync(p, 'utf8')) as { files: Record<string, string> };
  const done: string[] = [];
  for (const [f, b64] of Object.entries(j.files)) {
    writeFileSync(join(root, f), Buffer.from(b64, 'base64'));
    done.push(f);
  }
  rmSync(p, { force: true });
  return done;
}

/**
 * 지금 도는 시험 자식(나무의 뿌리) — Ctrl+C · TERM 때 함께 끈다. POSIX 는 자식을 detached(제 프로세스 그룹)로 띄워 터미널의 SIGINT 가
 * 그 그룹에 안 간다 → 실행기만 끝나고 시험 나무가 고아로 계속 돌았다(11-13 리포트 #2211 하 8.9 · Windows 는 콘솔 그룹이 같아 해당 없음).
 */
let RUNNING: number | null = null;

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    // 먼저 끈다 — 되돌린 소스를 고아가 계속 읽지 않게(되돌리기 전이면 돌연변이 상태를 더 보지 않게)
    if (RUNNING) killTree(RUNNING);
    const bad = restoreActive();
    console.log(
      `\n${sig} — 돌연변이를 되돌리고 멈춘다${bad.length ? ` ⚠️ 되돌리기 실패: ${bad.join(', ')}` : ''}`,
    );
    process.exit(130);
  });
}
process.on('exit', () => {
  restoreActive();
});

// ─── 시험 돌리기 — 셸 없이 · 시간 초과면 나무째 ───
interface TestRun {
  status: number | null;
  timedOut: boolean;
  failed: string[];
  passed: string[];
  ms: number;
}

/** --test-name-pattern values for a mutation — null = no `expect`, run the whole files */
const patternsOf = (m: Mutation): string[] | null =>
  m.expect?.length ? m.expect.map((re) => (re.flags ? `/${re.source}/${re.flags}` : re.source)) : null;
const TSX_IMPORT = pathToFileURL(require.resolve('tsx')).href;

function killTree(pid: number): void {
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // 이미 끝났다
    }
  }
}

function runTests(root: string, tests: string[], timeoutS: number, patterns: string[] | null = null): Promise<TestRun> {
  const args = ['--import', TSX_IMPORT];
  if (existsSync(join(root, 'test', '_env.ts'))) args.push('--import', './test/_env.ts');
  args.push('--test', '--test-force-exit', '--test-reporter=spec');
  for (const p of patterns ?? []) args.push(`--test-name-pattern=${p}`);
  args.push(...tests);
  const t0 = Date.now();
  // ⛔ NODE_TEST_CONTEXT 를 물려주지 않는다 — node --test 안에서 띄워진 실행기(test/mutate-runner.test.ts)의 자식이 이것을 받으면
  //    제 시험을 돌리지 않고 부모 시험기에 보고하는 꼴로 0.1초 만에 종료 0 — 모든 돌연변이가 "놓침"이 됐다(10-28 실측).
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // Dashboard component tests (.tsx) need the dashboard's JSX settings — with the root tsconfig they stop at "React is not defined".
  if (tests.every((f) => f.startsWith('hub-ui/') && f.endsWith('.tsx'))) env.TSX_TSCONFIG_PATH = join(root, 'hub-ui', 'tsconfig.app.json');
  return new Promise((done) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    RUNNING = child.pid ?? null;
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c: string) => (out += c));
    child.stderr.on('data', (c: string) => (out += c));
    let timedOut = false;
    let settled = false;
    const finish = (status: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (RUNNING === child.pid) RUNNING = null;
      const failed = [
        ...new Set(
          [...out.matchAll(/^\s*✖ (.+?)(?: \(\d[\d.]*m?s\))?$/gm)].map((x) => x[1].trim()),
        ),
      ].filter((f) => f !== 'failing tests:');
      const passed = [
        ...new Set([...out.matchAll(/^\s*✔ (.+?)(?: \(\d[\d.]*m?s\))?$/gm)].map((x) => x[1].trim())),
      ];
      done({ status, timedOut, failed, passed, ms: Date.now() - t0 });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid);
      // 나무를 죽였는데도 파이프가 안 닫히면(손자가 쥠) 기다리지 않는다
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(null);
      }, 10_000).unref();
    }, timeoutS * 1000);
    child.on('error', () => finish(null));
    child.on('close', (code) => finish(code));
  });
}

const caughtBy = (m: Mutation, r: TestRun): boolean =>
  r.timedOut ||
  (r.status !== 0 && (m.expect ?? []).every((re) => r.failed.some((f) => re.test(f))));

async function runBundle(
  o: Opts,
  name: string,
  b: MutationBundle,
): Promise<{ caught: number; total: number; code: number }> {
  const read = (f: string) => readFileSync(join(o.root, f), 'utf8');
  const problems = problemsOf(o.root, b, read);
  if (problems.length) {
    console.log(
      `✗ ${name} — 낡은 목록(돌리지 않음):\n${problems.map((p) => `    ${p}`).join('\n')}`,
    );
    return { caught: 0, total: 0, code: 2 };
  }
  const muts = b.mutations.filter((m) => !o.only || o.only.has(m.id));
  const pats = (m: Mutation) => (o.full ? null : patternsOf(m));
  // ① 원본에서 통과하는지 — 쓰는 시험 묶음마다 한 번. Filtered, it runs the union of those mutations' expected tests,
  //    and each expected test must show up passing: a renamed (or skipped) test must not make a verdict look real.
  const sets = new Map<string, { tests: string[]; patterns: string[] | null; ms: Mutation[] }>();
  for (const m of muts) {
    const key = JSON.stringify(testsOf(b, m));
    const s = sets.get(key) ?? { tests: testsOf(b, m), patterns: [], ms: [] };
    const p = pats(m);
    s.patterns = s.patterns === null || p === null ? null : [...new Set([...s.patterns, ...p])];
    s.ms.push(m);
    sets.set(key, s);
  }
  for (const { tests, patterns, ms } of sets.values()) {
    const r = await runTests(o.root, tests, o.timeoutS, patterns);
    if (r.status !== 0) {
      console.log(
        `✗ ${name} — 원본에서 시험이 실패한다(${tests.join(' ')} · 종료 ${r.status}${r.timedOut ? ' · 시간 초과' : ''}) — 판별력을 잴 수 없다`,
      );
      for (const f of r.failed.slice(0, 5)) console.log(`    ✖ ${f}`);
      return { caught: 0, total: muts.length, code: 3 };
    }
    const absent = ms.flatMap((m) =>
      (m.expect ?? []).filter((re) => !r.passed.some((f) => re.test(f))).map((re) => `${m.id} ${re}`),
    );
    if (absent.length) {
      console.log(
        `✗ ${name} — 기대한 시험이 원본 실행에서 통과로 안 보인다(이름이 바뀌었나 · 이 OS 에서 건너뛰나 · ${tests.join(' ')}) — 판별력을 잴 수 없다`,
      );
      for (const a of absent.slice(0, 5)) console.log(`    ? ${a}`);
      return { caught: 0, total: muts.length, code: 3 };
    }
  }
  console.log(
    `▶ ${name} — ${b.about} · 돌연변이 ${muts.length} · 원본 통과 · ${o.full ? '시험 파일 통째(--full)' : '기대한 시험만(없으면 통째)'}`,
  );
  let caught = 0;
  let code = 0;
  const missed: string[] = [];
  for (const m of muts) {
    const next = mutatedFiles(m, read);
    const originals = new Map([...next.keys()].map((f) => [f, readFileSync(join(o.root, f))]));
    writeFileSync(
      journalPath(o.root),
      JSON.stringify({
        bundle: name,
        id: m.id,
        files: Object.fromEntries([...originals].map(([f, buf]) => [f, buf.toString('base64')])),
      }),
    );
    ACTIVE = { root: o.root, originals };
    let r: TestRun | undefined;
    let bad: string[];
    try {
      for (const [f, s] of next) writeFileSync(join(o.root, f), s);
      r = await runTests(o.root, testsOf(b, m), o.timeoutS, pats(m));
    } finally {
      bad = restoreActive(); // 시험이 던져도 되돌린다 — 그때는 되돌린 뒤 예외가 그대로 올라간다
    }
    if (bad.length) {
      console.log(
        `  ⚠️ ${m.id} 되돌리기 실패 — ${bad.join(', ')} · 일지 ${journalPath(o.root)} 를 지우지 않았다`,
      );
      return { caught, total: muts.length, code: 3 };
    }
    if (!r) throw new Error(`${m.id}: 시험 결과가 없다`);
    const hit = caughtBy(m, r);
    if (hit) caught++;
    else missed.push(m.id);
    const why = r.timedOut ? '시간 초과(나무째 죽임)' : `종료 ${r.status}`;
    const fails = r.failed
      .slice(0, 2)
      .map((f) => f.slice(0, 40))
      .join(' | ');
    console.log(
      `  ${hit ? '잡음' : '놓침'} ${m.id} ${m.name} — ${why} · ${(r.ms / 1000).toFixed(1)}초${fails ? ` · ✖ ${fails}` : ''}`,
    );
  }
  if (missed.length) code = 1;
  console.log(
    `  = ${name} ${caught}/${muts.length}${missed.length ? ` · 놓침 ${missed.join(', ')}` : ''}`,
  );
  return { caught, total: muts.length, code };
}

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  if (typeof o === 'string') {
    console.log(
      `사용법: npm run mutate -- --list | --check [묶음…] | <묶음…> | --all [--only M1,M3] [--timeout 초] [--full] — ${o}`,
    );
    return 2;
  }
  const recovered = recoverJournal(o.root);
  if (recovered) {
    console.log(
      `⚠️ 앞 실행이 되돌리지 못하고 멈췄다 — 일지대로 원본을 되돌렸다: ${recovered.join(', ')} · git diff 로 확인한 뒤 다시 돌린다`,
    );
    return 3;
  }
  const bundles = await loadBundles(o.root);
  if (o.list) {
    for (const [n, b] of bundles)
      console.log(`${n} · 돌연변이 ${b.mutations.length} · ${b.tests.join(' ')} — ${b.about}`);
    return 0;
  }
  const chosen = o.all || (o.check && o.names.length === 0) ? [...bundles.keys()] : o.names;
  const unknown = chosen.filter((n) => !bundles.has(n));
  if (unknown.length) {
    console.log(`없는 묶음: ${unknown.join(', ')} — 있는 것: ${[...bundles.keys()].join(', ')}`);
    return 2;
  }
  if (o.check) {
    let bad = 0;
    for (const n of chosen) {
      const b = bundles.get(n)!;
      const p = problemsOf(o.root, b, (f) => readFileSync(join(o.root, f), 'utf8'));
      if (p.length) bad++;
      console.log(
        `${p.length ? '✗' : '✓'} ${n} · 돌연변이 ${b.mutations.length}${p.map((x) => `\n    ${x}`).join('')}`,
      );
    }
    return bad ? 2 : 0;
  }
  let caught = 0;
  let total = 0;
  let code = 0;
  for (const n of chosen) {
    const r = await runBundle(o, n, bundles.get(n)!);
    caught += r.caught;
    total += r.total;
    code = Math.max(code, r.code);
  }
  console.log(`돌연변이 ${caught}/${total} 잡음 · 묶음 ${chosen.length} · 종료 ${code}`);
  return code;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    restoreActive();
    console.log(`실행기 오류 — ${(e as Error).stack ?? e}`);
    process.exit(3);
  },
);
