// 기능 가이드 repo 등록 — 공개 전 남은 위험 셋(공개 계획 #3466 1b · 12-01 · src/feature-guides/repo-registry.ts 머리). 11-12 에 닫은 주소 꼴
// (로컬 · file · 평문 http · 맨 앞 `-`)은 test/feature-guide-repo-url.test.ts 가 본다.
//   ① 남의 등록 덮어쓰기 — 같은 bucket 의 **다른 주소**는 처음 등록한 에이전트만(다른 에이전트 · 이름 없는 호출 = repo_registered_by_other ·
//      주소 그대로 · 쓰기 0) · 같은 주소 다시 등록은 되지만 주인이 바뀌지 않는다 · 새 bucket 은 된다 · 남의 ID 를 밝히면 세션 신원 대조가 거절 ·
//      다른 워크스페이스의 에이전트는 거절 · 사람(REST)은 바꿀 수 있고 주인은 그대로
//   ② 전송 — 공개 기본 = https 만(ssh:// · scp 꼴 · git:// = remote_protocol_disabled · 등록 입구 둘 · 행 0) · env 로 켠다(ssh · git 만 —
//      file · http 는 env 로도 안 켜진다) · 저장된 행도 git 전에 거절 · git 자식 GIT_ALLOW_PROTOCOL 도 같은 값(insteadOf 로 ssh 가 된 https = git 이 거절)
//   ③ 크기 상한 — env FEATURE_GUIDE_REPO_MAX_MB(기본 1024 · 0 = 끔) · 감시가 넘친 자식을 나무째 끊는다(손자까지) · 첫 등록의 복제가 넘으면
//      등록을 되돌린다(새 행 지움 · 있던 행 = 옛 주소) · fetch 로 넘으면 미러를 지운다 · REST 도 같은 길
//   ④ pm2 길 — 두 env 를 ecosystem.config.js 가 mcp-hub 에 넘긴다(허브는 .env 를 스스로 안 읽는다) · .env 에 없으면 앱 설정이 예전과 같다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterFeatureGuideRepo, registerSyncFeatureGuideRepo } from '../src/tools/feature-guide-repos';
import {
  allowLocalRemotesForTest,
  cloneDirFor,
  DEFAULT_REPO_MAX_MB,
  dirBytes,
  enabledProtocols,
  ensureCloneAndFetch,
  protocolRefusal,
  remoteProtocolOf,
  repoMaxBytes,
  runWatched,
  upsertRepo,
} from '../src/feature-guides/repo-registry';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness, type ToolResult } from './helpers';

const { call, handlers } = makeToolHarness([registerRegisterAgent, registerRegisterFeatureGuideRepo, registerSyncFeatureGuideRepo]);
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid })).content[0].text);
const WS = 'fgrisk';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const OUTSIDER = 'fgriskx-p-x';
const work = mkdtempSync(join(tmpdir(), 'fgrisk-'));
let app: FastifyInstance;
let restoreLocal: () => void = () => {};
const MB = 1024 * 1024;

const row = (project = '') =>
  sqlite.prepare('SELECT remote_url AS url, registered_by AS by, local_path AS lp FROM feature_guide_repos WHERE workspace_id = ? AND project = ?').get(WS, project) as
    | { url: string; by: string | null; lp: string | null }
    | undefined;

function gitIn(dir: string, ...args: string[]) {
  execFileSync('git', ['-C', dir, '-c', 'user.email=t@t.local', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
}
/** 한 커밋짜리 로컬 저장소 — bytes 만큼 무작위(압축 안 되는) 파일을 싣는다 */
function repoWith(name: string, bytes = 16): string {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-q', '--', dir]);
  writeFileSync(join(dir, 'blob.bin'), randomBytes(bytes));
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', name);
  return dir;
}
function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (k: string, v: string | undefined) => {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  for (const [k, v] of Object.entries(vars)) put(k, v);
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) put(k, v);
  };
  let r: T;
  try {
    r = fn();
  } catch (e) {
    restore();
    throw e;
  }
  if (r instanceof Promise) return r.finally(restore) as T;
  restore();
  return r;
}

before(async () => {
  process.env.FEATURE_GUIDE_CLONES_DIR = join(work, 'clones');
  delete process.env.FEATURE_GUIDE_REPO_PROTOCOLS;
  delete process.env.FEATURE_GUIDE_REPO_MAX_MB;
  for (const l of ['a', 'b']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('register_agent', { workspace: 'fgriskx', project: 'p', laptop: 'x' });
  pinSessionAgent('sid-b', { method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: B } } });
  app = await buildApiApp();
  await app.ready();
  restoreLocal = allowLocalRemotesForTest(true);
});

after(async () => {
  restoreLocal();
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 남의 등록 덮어쓰기', () => {
  let r1 = '';
  let r2 = '';
  before(() => {
    r1 = repoWith('r1');
    r2 = repoWith('r2');
  });

  test('① 처음 등록한 에이전트가 주인 · 다른 에이전트 · 이름 없는 호출은 다른 주소로 못 바꾼다(주소 그대로)', async () => {
    const first = await call('register_feature_guide_repo', { workspace: WS, remote_url: r1, from_agent_id: A });
    assert.equal(first.registered, true, JSON.stringify(first));
    assert.deepEqual([row()?.url, row()?.by], [r1, A]);

    const other = await call('register_feature_guide_repo', { workspace: WS, remote_url: r2, from_agent_id: B });
    assert.equal(other.error, 'repo_registered_by_other', JSON.stringify(other));
    assert.equal(other.registered_by, A, '누가 등록했는지 알린다');
    const anon = await call('register_feature_guide_repo', { workspace: WS, remote_url: r2 });
    assert.equal(anon.error, 'repo_registered_by_other', '이름 없는 호출도');
    assert.equal(row()?.url, r1, '주소가 바뀌었다');
  });

  test('① 같은 주소 다시 등록은 되지만 주인이 바뀌지 않는다 — 그 뒤에도 못 바꾼다 · 주인은 바꾼다 · 새 bucket 은 된다', async () => {
    const again = await call('register_feature_guide_repo', { workspace: WS, remote_url: r1, from_agent_id: B });
    assert.equal(again.registered, true, JSON.stringify(again));
    assert.equal(row()?.by, A, '같은 주소 다시 등록으로 주인이 바뀌었다');
    const still = await call('register_feature_guide_repo', { workspace: WS, remote_url: r2, from_agent_id: B });
    assert.equal(still.error, 'repo_registered_by_other');

    const own = await call('register_feature_guide_repo', { workspace: WS, remote_url: r2, from_agent_id: A });
    assert.equal(own.registered, true, JSON.stringify(own));
    assert.deepEqual([row()?.url, row()?.by], [r2, A]);

    const fresh = await call('register_feature_guide_repo', { workspace: WS, project: 'b-own', remote_url: r1, from_agent_id: B });
    assert.equal(fresh.registered, true, '새 bucket');
    assert.equal(row('b-own')?.by, B);
  });

  test('① 등록한 쪽을 모르는 행(이름 없이 등록)은 에이전트가 못 바꾼다', async () => {
    const anon = await call('register_feature_guide_repo', { workspace: WS, project: 'anon', remote_url: r1 });
    assert.equal(anon.registered, true);
    assert.equal(row('anon')?.by, null);
    const a = await call('register_feature_guide_repo', { workspace: WS, project: 'anon', remote_url: r2, from_agent_id: A });
    assert.equal(a.error, 'repo_registered_by_other');
    assert.equal(a.registered_by, null);
    assert.equal(row('anon')?.url, r1);
  });

  test('① 남의 ID 를 밝히면 세션 신원 대조가 거절 · 다른 워크스페이스의 에이전트도 거절', async () => {
    const spoof = await callIn('sid-b', 'register_feature_guide_repo', { workspace: WS, remote_url: r1, from_agent_id: A });
    assert.equal(spoof.error, 'identity_mismatch', JSON.stringify(spoof));
    const outsider = await call('register_feature_guide_repo', { workspace: WS, project: 'x', remote_url: r1, from_agent_id: OUTSIDER });
    assert.equal(outsider.error, 'agent_not_in_workspace', JSON.stringify(outsider));
    assert.equal(row('x'), undefined, '쓰기 0');
  });

  test('① 사람(대시보드 REST)은 다른 주소로 바꿀 수 있다 · 주인은 그대로', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS}/feature-guide-repo`, payload: { remoteUrl: r1 } });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual([row()?.url, row()?.by], [r1, A]);
  });
});

describe('② 전송 — 공개 기본 = https 만', () => {
  const SSH = ['ssh://git@example.invalid/org/repo.git', 'git@example.invalid:org/repo.git'];
  const GIT = 'git://example.invalid/repo.git';

  test('② 켜진 전송 읽기 — https 늘 · ssh · git 은 env 로만 · 그 밖은 env 로도 안 켜진다', () => {
    assert.deepEqual(enabledProtocols({}), ['https']);
    assert.deepEqual(enabledProtocols({ FEATURE_GUIDE_REPO_PROTOCOLS: 'ssh' }), ['https', 'ssh']);
    assert.deepEqual(enabledProtocols({ FEATURE_GUIDE_REPO_PROTOCOLS: ' GIT , ssh ' }), ['https', 'ssh', 'git']);
    assert.deepEqual(enabledProtocols({ FEATURE_GUIDE_REPO_PROTOCOLS: 'file,http,ext,https' }), ['https']);
    assert.equal(remoteProtocolOf('https://example.invalid/r.git'), 'https');
    for (const u of SSH) assert.equal(remoteProtocolOf(u), 'ssh', u);
    assert.equal(remoteProtocolOf(GIT), 'git');
    assert.equal(remoteProtocolOf('http://example.invalid/r.git'), null, '꼴이 틀리면 null');
  });

  test('② 기본(env 없음) — ssh · scp · git 은 등록 입구 둘에서 remote_protocol_disabled · 행 0 · https 는 지난다', async () => {
    assert.equal(protocolRefusal('https://example.invalid/r.git'), null);
    for (const u of [...SSH, GIT]) {
      assert.match(String(protocolRefusal(u)), /FEATURE_GUIDE_REPO_PROTOCOLS/, u);
      const r = await call('register_feature_guide_repo', { workspace: WS, project: 'proto', remote_url: u, from_agent_id: A });
      assert.equal(r.error, 'remote_protocol_disabled', `${u}: ${JSON.stringify(r)}`);
      const rest = await app.inject({ method: 'POST', url: `/workspaces/${WS}/feature-guide-repo`, payload: { remoteUrl: u, project: 'proto' } });
      assert.equal(rest.statusCode, 400, rest.body);
      assert.equal(rest.json().code, 'remote_protocol_disabled');
    }
    assert.equal(row('proto'), undefined, '쓰기 0');
  });

  test('② env 로 켜면 그 전송만 지난다', () => {
    withEnv({ FEATURE_GUIDE_REPO_PROTOCOLS: 'ssh' }, () => {
      for (const u of SSH) assert.equal(protocolRefusal(u), null, u);
      assert.notEqual(protocolRefusal(GIT), null, 'git 은 따로 켠다');
    });
  });

  test('② 저장된 ssh 행(켠 허브에서 등록 · 지금은 꺼짐)은 git 을 부르지 않고 거절 · sync 툴도 그 코드', async () => {
    upsertRepo(WS, 'stored-ssh', SSH[1], A);
    const r = await ensureCloneAndFetch(WS, 'stored-ssh');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'remote_protocol_disabled');
    assert.match(String(r.error), /git 을 부르지 않았습니다/);
    assert.equal(existsSync(cloneDirFor(WS, 'stored-ssh')), false, '미러 자리가 생겼다(git 까지 갔다)');
    const s = await call('sync_feature_guide_repo', { workspace: WS, project: 'stored-ssh' });
    assert.equal(s.error, 'remote_protocol_disabled');
  });

  test('② git 자식도 같은 값 — insteadOf 로 ssh 가 된 https 주소를 git 이 거절한다(기본)', async () => {
    const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
    await withEnv(
      { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.ssh://git@example.invalid/.insteadOf', GIT_CONFIG_VALUE_0: 'https://example.invalid/', GIT_TERMINAL_PROMPT: '0' },
      async () => {
        upsertRepo(WS, 'rew-ssh', 'https://example.invalid/rew.git', A);
        const r = await ensureCloneAndFetch(WS, 'rew-ssh');
        assert.equal(r.ok, false);
        assert.match(String(r.error), /transport 'ssh' not allowed/, String(r.error));
      },
    );
    for (const k of keys) assert.equal(process.env[k], undefined, '시험 env 를 되돌렸다');
  });
});

describe('③ 크기 상한', () => {
  test('③ 상한 읽기 — 기본 1024MB · MB 단위 · 0 = 끔 · 틀린 값 = 기본', () => {
    assert.equal(DEFAULT_REPO_MAX_MB, 1024);
    assert.equal(repoMaxBytes({}), 1024 * MB);
    assert.equal(repoMaxBytes({ FEATURE_GUIDE_REPO_MAX_MB: '5' }), 5 * MB);
    assert.equal(repoMaxBytes({ FEATURE_GUIDE_REPO_MAX_MB: '0' }), Infinity);
    for (const v of ['abc', '-1', ' ']) assert.equal(repoMaxBytes({ FEATURE_GUIDE_REPO_MAX_MB: v }), 1024 * MB, v);
    const d = join(work, 'bytes');
    mkdirSync(join(d, 'a', 'b'), { recursive: true });
    writeFileSync(join(d, 'x'), Buffer.alloc(1000));
    writeFileSync(join(d, 'a', 'b', 'y'), Buffer.alloc(24));
    assert.equal(dirBytes(d), 1024);
    assert.equal(dirBytes(join(work, 'no-such')), 0);
  });

  test('③ 감시 — 상한을 넘으면 자식을 나무째 끊는다(손자가 쓰기를 이어 가지 않는다) · 감시 없으면 끝까지', async () => {
    // 부모 node 가 손자 node 를 띄우고 기다린다(git → index-pack 꼴) — 손자가 128KB 씩 40MB 까지 쓴다.
    // ⚠️ Windows 의 node 는 제 자식을 "부모가 죽으면 같이 죽는" 잡에 넣는다 — git 의 자식은 그렇지 않다 → 손자를 detached 로 띄워 잡 밖에
    // 둔다(그래야 부모만 끊는 판이 실제로 손자를 남긴다 · POSIX 는 같은 프로세스 그룹에 둔다 = git 의 자식과 같다).
    const writer = (out: string) =>
      `const fs=require('fs');const f=${JSON.stringify(out)};let n=0;const t=setInterval(()=>{fs.appendFileSync(f,Buffer.alloc(131072));if(++n>=320){clearInterval(t)}},10);`;
    const parent = (out: string) =>
      `const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(writer(out))}],{stdio:'inherit',windowsHide:true,detached:process.platform==='win32'});c.on('exit',(x)=>process.exit(x??0));`;
    const opts = { encoding: 'utf8' as const, windowsHide: true };

    const dCut = join(work, 'watch-cut');
    mkdirSync(dCut, { recursive: true });
    const t0 = Date.now();
    const cut = await runWatched(process.execPath, ['-e', parent(join(dCut, 'f'))], opts, { dir: dCut, maxBytes: MB, everyMs: 50 });
    const took = Date.now() - t0;
    assert.equal(cut.over, true, '감시가 넘침을 못 봤다');
    assert.notEqual(cut.code, 0);
    assert.ok(took < 3000, `끊고도 ${took}ms 동안 기다렸다 — 손자가 살아 stdio 를 쥐었다`);
    await new Promise((r) => setTimeout(r, 400));
    const after1 = statSync(join(dCut, 'f')).size;
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(statSync(join(dCut, 'f')).size, after1, '끊은 뒤에도 손자가 쓰고 있다');
    assert.ok(after1 < 12 * MB, `끊기 전까지 ${after1} 바이트 — 감시가 늦다`);

    const dAll = join(work, 'watch-none');
    mkdirSync(dAll, { recursive: true });
    const all = await runWatched(process.execPath, ['-e', writer(join(dAll, 'f'))], opts);
    assert.deepEqual([all.code, all.over], [0, false]);
    assert.equal(statSync(join(dAll, 'f')).size, 320 * 131072, '감시 없이는 끝까지');
  });

  test('③ 첫 등록의 복제가 넘으면 미러를 지우고 등록을 되돌린다 — 새 행은 지움 · 있던 행은 옛 주소', async () => {
    const big = repoWith('big', 3 * MB);
    const small = repoWith('small', 1000);
    await withEnv({ FEATURE_GUIDE_REPO_MAX_MB: '1' }, async () => {
      const r = await call('register_feature_guide_repo', { workspace: WS, project: 'big-new', remote_url: big, from_agent_id: A });
      assert.equal(r.registered, false, JSON.stringify(r));
      assert.equal(r.initial_sync.code, 'repo_too_large');
      assert.match(r.initial_sync.error, /FEATURE_GUIDE_REPO_MAX_MB/);
      assert.equal(row('big-new'), undefined, '새 등록이 남았다');
      assert.equal(existsSync(cloneDirFor(WS, 'big-new')), false, '넘친 미러가 남았다');

      const ok = await call('register_feature_guide_repo', { workspace: WS, project: 'big-old', remote_url: small, from_agent_id: A });
      assert.equal(ok.registered, true, JSON.stringify(ok));
      const swap = await call('register_feature_guide_repo', { workspace: WS, project: 'big-old', remote_url: big, from_agent_id: A, branch: 'main' });
      assert.equal(swap.registered, false);
      assert.equal(swap.freshness_branch, '', '되돌린 등록에 브랜치를 걸었다');
      assert.deepEqual([row('big-old')?.url, row('big-old')?.lp], [small, null], '옛 주소로 · 미러 없음');

      const rest = await app.inject({ method: 'POST', url: `/workspaces/${WS}/feature-guide-repo`, payload: { remoteUrl: big, project: 'big-rest' } });
      assert.equal(rest.statusCode, 422, rest.body);
      assert.deepEqual([rest.json().code, rest.json().registered], ['repo_too_large', false]);
      assert.equal(row('big-rest'), undefined);
    });
  });

  test('③ fetch 로 넘으면 미러를 지운다(localPath 없음) · 등록은 남는다 · 상한을 끄면(0) 받는다', async () => {
    const grow = repoWith('grow', 1000);
    await withEnv({ FEATURE_GUIDE_REPO_MAX_MB: '1' }, async () => {
      const first = await call('register_feature_guide_repo', { workspace: WS, project: 'grow', remote_url: grow, from_agent_id: A });
      assert.equal(first.registered, true, JSON.stringify(first));
      writeFileSync(join(grow, 'more.bin'), randomBytes(3 * MB));
      gitIn(grow, 'add', '-A');
      gitIn(grow, 'commit', '-q', '-m', 'more');
      const s = await call('sync_feature_guide_repo', { workspace: WS, project: 'grow' });
      assert.equal(s.error, 'repo_too_large', JSON.stringify(s));
      assert.deepEqual([row('grow')?.url, row('grow')?.lp], [grow, null]);
      assert.equal(existsSync(cloneDirFor(WS, 'grow')), false, '넘친 미러가 남았다');
    });
    await withEnv({ FEATURE_GUIDE_REPO_MAX_MB: '0' }, async () => {
      const s = await call('sync_feature_guide_repo', { workspace: WS, project: 'grow' });
      assert.equal(s.action, 'cloned', JSON.stringify(s));
    });
  });
});

describe('④ pm2 길 — 실행 폴더 .env 의 두 칸이 허브에 닿는다', () => {
  // 허브 프로세스는 .env 를 스스로 읽지 않는다 — pm2 가 ecosystem.config.js 의 env 로 넘긴다. 배포는 옛 · 새 ecosystem 을 같은 .env 로 풀어
  // 앱 설정 sha256(scripts/hub-env.cjs --apps)을 견주고 다르면 종료 3(pm2 delete + start) — 그 같은 길로 본다.
  const KEYS = ['FEATURE_GUIDE_REPO_PROTOCOLS', 'FEATURE_GUIDE_REPO_MAX_MB'];
  const ROOT = join(__dirname, '..');
  const src = readFileSync(join(ROOT, 'ecosystem.config.js'), 'utf8');
  /** 두 칸을 넘기기 전 판(목록에서 두 칸을 뺀 글) — git 판에 기대지 않는다 */
  const before = src.replace("  'FEATURE_GUIDE_REPO_PROTOCOLS',\n  'FEATURE_GUIDE_REPO_MAX_MB',\n", '');
  /** 배포의 eco_same 꼴 — 같은 임시 폴더 · 같은 .env 에서 옛 · 새 판을 차례로 풀어 앱 설정 sha256 둘(cwd 가 앱 설정에 든다) */
  const appsShaPair = (oldText: string, newText: string, envText: string) => {
    const d = mkdtempSync(join(work, 'eco-'));
    writeFileSync(join(d, '.env'), envText);
    return [oldText, newText].map((t) => {
      writeFileSync(join(d, 'ecosystem.config.js'), t);
      return execFileSync(process.execPath, [join(ROOT, 'scripts', 'hub-env.cjs'), '--apps', join(d, 'ecosystem.config.js')], { encoding: 'utf8' }).trim();
    });
  };
  const hubEnvOf = (envText: string) => {
    const d = mkdtempSync(join(work, 'eco-'));
    const eco = join(d, 'ecosystem.config.js');
    writeFileSync(eco, src);
    writeFileSync(join(d, '.env'), envText);
    const conf = createRequire(eco)(eco) as { apps: { name: string; env: Record<string, string> }[] };
    return (name: string) => conf.apps.find((a) => a.name === name)!.env;
  };

  test('④ .env 의 두 칸을 mcp-hub 에 넘긴다 · 대시보드(hub-ui)는 안 받는다', () => {
    assert.notEqual(before, src, '시험 전제: 목록에서 두 칸을 찾았다');
    const env = hubEnvOf('HUB_HOST=0.0.0.0\nFEATURE_GUIDE_REPO_PROTOCOLS=ssh\nFEATURE_GUIDE_REPO_MAX_MB=2048\n');
    assert.equal(env('mcp-hub').FEATURE_GUIDE_REPO_PROTOCOLS, 'ssh');
    assert.equal(env('mcp-hub').FEATURE_GUIDE_REPO_MAX_MB, '2048');
    for (const k of KEYS) assert.equal(k in env('hub-ui'), false, `hub-ui 에 ${k}`);
    const none = hubEnvOf('HUB_HOST=0.0.0.0\n');
    for (const k of KEYS) assert.equal(k in none('mcp-hub'), false, `.env 에 없는데 ${k} 칸이 생겼다`);
  });

  test('④ 배포 판정 — .env 에 두 칸이 없으면 앱 설정이 예전과 같다(종료 3 아님) · 있으면 다르다(종료 3 = pm2 delete + start)', () => {
    const plain = 'HUB_HOST=0.0.0.0\nDB_PATH=x.db\n';
    const [a, b] = appsShaPair(before, src, plain);
    assert.match(a, /^[0-9a-f]{64}$/, '앱 설정 sha256 을 읽었다');
    assert.equal(a, b, '.env 에 두 칸이 없는데 앱 설정이 바뀌었다(배포가 종료 3 으로 멈춘다)');
    for (const line of ['FEATURE_GUIDE_REPO_PROTOCOLS=ssh', 'FEATURE_GUIDE_REPO_MAX_MB=2048']) {
      const [c, d] = appsShaPair(before, src, `${plain}${line}\n`);
      assert.notEqual(c, d, `${line} 을 넣었는데 앱 설정이 같다(허브에 안 닿는다)`);
    }
  });
});
