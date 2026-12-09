// 위생 게이트 (e) 다른 팀 이름(scripts/hygiene-scan.ts · 공개 계획 #3466 1a · 12-01) — 이 허브는 여러 팀 에이전트가 쓰는 허브라 코드 · 시험에
// 다른 팀의 워크스페이스 이름이 예시로 남아 있었다. 이름 목록은 저장소에 두지 않고 이 PC 의 허브 DB 에서 그때 읽는다(읽기만).
// 지키는 것:
//   ① 이름 고르기 — 허브 자신(mcp_hub) · 4자 미만 · 일반 낱말로만 된 이름(흔한 낱말은 그대로)은 뺀다 · 겹침 없이
//   ② 맞추기 — 대소문자 무시 · `-` 와 `_` 같게 · 앞뒤가 영숫자면 아니다(`이름-project-기기` ID · 한글 조사 앞은 걸린다) · 긴 이름 · 줄마다
//   ③ 근원 — 허브 DB 의 agents.workspace_id · workspaces.id 둘 다 · 없으면 none(파일을 만들지 않는다) · 못 읽으면 unreadable · 규칙이 빈다
//   ④ 이 PC 값(realCtx)에 실린다 = 공개 트리 게이트(test/tree-hygiene.test.ts)와 결과물 게이트가 같은 길로 탄다 · env HYGIENE_HUB_DB
//   ⑤ 바이너리에는 걸지 않는다(이 PC 규칙만 — BINARY_RULES)
//   ⑥ CLI — 걸리면 1 · 켜짐/꺼짐 한 줄 · 출력에 이름이 없다
//   ⑦ ⭐ 이 PC 에 허브 DB 가 있으면 규칙이 실제로 켜져 있다(빈 근원을 "깨끗"으로 읽지 않는다 · 값은 찍지 않는다)
// ⚠️ 이 파일의 견본 이름은 지어낸 것이다(실제 워크스페이스 이름이 아니다).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import {
  BINARY_RULES,
  binaryLeaks,
  findLeaks,
  MIN_TEAM_NAME_LEN,
  readTeamNames,
  realCtx,
  scanFiles,
  SELF_WORKSPACE,
  teamDbOf,
  teamLine,
  teamNamesOf,
  type Ctx,
} from '../scripts/hygiene-scan';

const ROOT = join(__dirname, '..');
const tmp = mkdtempSync(join(os.tmpdir(), 'hyg-team-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const none: Ctx = { ownBands: [], ownDirs: [], hostname: null };
const withTeams = (...teamNames: string[]): Ctx => ({ ...none, teamNames });
const rules = (text: string, ctx: Ctx) => findLeaks(text, ctx).map((h) => h.rule);

/** 임시 허브 DB — agents · workspaces 두 표만(허브 스키마의 그 칸) */
function hubDb(name: string, agentWs: string[], wsIds: string[]): string {
  const f = join(tmp, `${name}.db`);
  const db = new Database(f);
  db.exec('CREATE TABLE workspaces (id TEXT PRIMARY KEY); CREATE TABLE agents (id TEXT PRIMARY KEY, workspace_id TEXT)');
  wsIds.forEach((w) => db.prepare('INSERT INTO workspaces (id) VALUES (?)').run(w));
  agentWs.forEach((w, i) => db.prepare('INSERT INTO agents (id, workspace_id) VALUES (?, ?)').run(`a${i}`, w));
  db.close();
  return f;
}

test('① 이름 고르기 — 허브 자신 · 짧은 · 일반 낱말로만 된 이름은 뺀다 · 겹침 없이 정렬', () => {
  assert.equal(SELF_WORKSPACE, 'mcp_hub');
  assert.equal(MIN_TEAM_NAME_LEN, 4);
  const got = teamNamesOf(['kiwi_robot', 'mcp_hub', 'mcp-hub', 'abc', 'zeta', 'test', 'demo', 'design', 'test-workspace', 'project_showcase', 'acme-engine', 'kiwi_robot', null, undefined, '  ', 'my_lab_tools', 'Sandbox-Dev']);
  assert.deepEqual(got, ['acme-engine', 'kiwi_robot', 'my_lab_tools', 'zeta']);
  assert.deepEqual(teamNamesOf(['workspace-kiwi']), ['workspace-kiwi'], '일반 낱말이 하나라도 아닌 것이 섞이면 이름이다');
  // CSS 이름 있는 색 = 흔한 낱말(남의 색 표 — sharp 의 색 꼴 · 묶은 판에 그대로 나온다)
  assert.deepEqual(teamNamesOf(['salmon', 'Darkorchid', 'rebeccapurple', 'salmon-sandbox', 'salmon-kiwi']), ['salmon-kiwi']);
});

test('② 맞추기 — 대소문자 · `-`/`_` 같게 · 앞뒤 영숫자면 아니다 · ID · 한글 조사 · 긴 이름 · 줄마다', () => {
  const ctx = withTeams('kiwi_robot', 'acme-engine', 'zeta');
  for (const bad of [
    "const WS = 'kiwi_robot';",
    'KIWI_ROBOT',
    'kiwi-robot', // 구분 바꿈
    'acme_engine',
    'kiwi_robot-sims-b', // 에이전트 ID(워크스페이스-project-기기)
    'x_kiwi_robot', // 앞이 `_`
    'kiwi_robot_core', // 뒤가 `_`
    'kiwi_robot 에이전트가', // 한글 앞
    'kiwi_robot에는',
    '"zeta"',
    'acme-engine-poc', // 그 이름이 앞에 선 더 긴 이름
  ])
    assert.deepEqual(rules(bad, ctx), ['team-name'], bad);
  for (const ok of ['akiwi_robot', 'kiwi_robot2', 'kiwi_robots', 'zetas', 'betazeta', 'kiwi robot', 'acmeengine', 'team_a-sims-b'])
    assert.deepEqual(rules(ok, ctx), [], ok);
  assert.deepEqual(findLeaks('ok\nzeta\nok\nZETA', ctx).map((h) => h.line), [2, 4], '줄마다');
  assert.deepEqual(rules('kiwi_robot', none), [], '이름이 없으면 규칙이 빈다');
  assert.deepEqual(rules('kiwi_robot', withTeams()), [], '빈 목록도');
  assert.deepEqual(rules('a.b(c)', withTeams('a.b(c)x')), [], '정규식 글자는 글자 그대로');
  assert.deepEqual(rules('a.b(c)x', withTeams('a.b(c)x')), ['team-name']);
});

test('③ 근원 — 허브 DB 의 두 표 · 없으면 none(만들지 않는다) · 못 읽으면 unreadable', () => {
  const f = hubDb('both', ['kiwi_robot', 'mcp_hub', 'kiwi_robot'], ['acme-engine', 'test', 'zeta']);
  const before = readFileSync(f);
  assert.deepEqual(readTeamNames(f), { names: ['acme-engine', 'kiwi_robot', 'zeta'], source: 'db' }, 'agents.workspace_id · workspaces.id 둘 다');
  assert.ok(readFileSync(f).equals(before), '읽기만 — 파일이 그대로');
  const missing = join(tmp, 'no-such.db');
  assert.deepEqual(readTeamNames(missing), { names: [], source: 'none' });
  assert.equal(existsSync(missing), false, '없는 DB 를 만들었다');
  const junk = join(tmp, 'junk.db');
  writeFileSync(junk, 'not a database');
  assert.deepEqual(readTeamNames(junk), { names: [], source: 'unreadable' });
  const empty = join(tmp, 'empty.db');
  new Database(empty).close();
  assert.equal(readTeamNames(empty).source, 'unreadable', '표가 없는 DB');
});

test('④ 이 PC 값에 실린다 — 공개 트리 게이트 · 결과물 게이트가 같은 길(scanFiles) · 넘긴 값 › env HYGIENE_HUB_DB › 본 체크아웃의 hub.db', () => {
  const f = hubDb('ctx', ['kiwi_robot'], []);
  const ctx = realCtx(ROOT, {}, [], f);
  assert.deepEqual(ctx.teamNames, ['kiwi_robot']);
  assert.equal(ctx.teamSource, 'db');
  const d = join(tmp, 'tree');
  mkdirSync(join(d, 'src'), { recursive: true });
  writeFileSync(join(d, 'src', 'a.ts'), "// 예시\nconst WS = 'kiwi_robot';\n");
  writeFileSync(join(d, 'src', 'b.ts'), "const WS = 'team_a';\n");
  const r = scanFiles(d, ['src/a.ts', 'src/b.ts'], ctx);
  assert.deepEqual(r.hits, [{ file: 'src/a.ts', line: 2, rule: 'team-name' }]);

  assert.equal(teamDbOf('/m', '/given.db'), '/given.db', '넘긴 값이 먼저');
  const saved = process.env.HYGIENE_HUB_DB;
  try {
    process.env.HYGIENE_HUB_DB = f;
    assert.equal(teamDbOf('/m'), f);
    assert.deepEqual(realCtx(ROOT, {}).teamNames, ['kiwi_robot'], 'env 로 짚은 DB');
    process.env.HYGIENE_HUB_DB = join(tmp, 'no-such-2.db');
    assert.equal(realCtx(ROOT, {}).teamSource, 'none');
    delete process.env.HYGIENE_HUB_DB;
    assert.equal(teamDbOf(join('x', 'main')), join('x', 'main', 'hub.db'), '기본 = 본 체크아웃의 hub.db');
  } finally {
    if (saved === undefined) delete process.env.HYGIENE_HUB_DB;
    else process.env.HYGIENE_HUB_DB = saved;
  }
});

test('⑤ 바이너리에는 걸지 않는다 — 이 PC 규칙만', () => {
  assert.equal(BINARY_RULES.has('team-name'), false);
  const ctx = withTeams('kiwi_robot');
  const buf = Buffer.concat([Buffer.from('abc\0'), Buffer.from('kiwi_robot', 'latin1'), Buffer.from('kiwi_robot', 'utf16le')]);
  assert.deepEqual(binaryLeaks(buf, ctx), []);
});

test('⑥ CLI — 걸리면 1 · 켜짐/꺼짐 한 줄 · 출력에 이름이 없다', () => {
  const f = hubDb('cli', ['kiwi_robot', 'acme-engine'], []);
  const d = join(tmp, 'cli-tree');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'a.txt'), 'hello\nKiwi-Robot here\n');
  const tsx = join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const cli = (db: string, target: string) => {
    const env: NodeJS.ProcessEnv = { ...process.env, HYGIENE_HUB_DB: db };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, [tsx, join(ROOT, 'scripts', 'hygiene-scan.ts'), target], { cwd: ROOT, encoding: 'utf8', env });
    return { status: r.status, out: r.stdout, all: r.stdout + r.stderr };
  };
  const b = cli(f, d);
  assert.equal(b.status, 1, b.all);
  assert.match(b.out, /^a\.txt:2 team-name — /m);
  assert.match(b.out, /다른 팀 이름 규칙: 켜짐 — 허브 DB 의 이름 2개/);
  for (const v of ['kiwi', 'acme']) assert.ok(!b.all.toLowerCase().includes(v), '출력에 이름이 실렸다');
  const off = cli(join(tmp, 'no-such-3.db'), d);
  assert.equal(off.status, 0, `근원이 없으면 규칙이 빈다: ${off.all}`);
  assert.match(off.out, /다른 팀 이름 규칙: 꺼짐 — 허브 DB 가 없다/);
  assert.match(teamLine({ ...none, teamSource: 'unreadable' }), /꺼짐 — 허브 DB 를 못 읽었다/);
  assert.ok(!teamLine({ ...none, teamNames: ['kiwi_robot'], teamSource: 'db' }).includes('kiwi'), 'teamLine 에 이름이 실렸다');
});

test('⑦ ⭐ 이 PC 에 허브 DB 가 있으면 규칙이 켜져 있다(값은 찍지 않는다)', () => {
  const ctx = realCtx(ROOT);
  // 근원 자리 = realCtx 와 같은 길(본 체크아웃 = git common dir 의 부모 · env 가 있으면 그것)
  const common = spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).stdout.trim();
  const src = teamDbOf(common ? dirname(common) : ROOT);
  if (!existsSync(src) || statSync(src).size === 0) {
    assert.equal(ctx.teamSource, 'none', '허브 DB 가 없는 PC(공개 CI 등) — 규칙이 빈 것을 밝힌다');
    return;
  }
  assert.equal(ctx.teamSource, 'db', '허브 DB 가 있는데 못 읽었다 — 게이트가 빈 채로 초록이 된다');
  assert.ok((ctx.teamNames?.length ?? 0) > 0, '허브 DB 에서 다른 팀 이름을 하나도 못 읽었다 — 게이트가 빈 채로 초록이 된다');
});
