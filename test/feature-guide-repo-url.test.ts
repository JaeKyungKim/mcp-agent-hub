// 기능 가이드 원격 주소(중-14 · 리포트 #2211 "3차 코드 점검" 02 절 · 보안 경화) — 받는 꼴 = https:// · ssh:// · git:// · scp 꼴
// (user@host:path = ssh)만. http(평문) · file:// · 드라이브 · UNC · 유닉스 절대 · 상대 경로 · 맨 앞 `-` 는 주소가 아니다.
//
// 경위: 옛 검사는 scp 꼴(`user@host:path`)의 앞 문자 집합에 `-` 가 있어 `-uX@h:…` 를 통과시켰고, clone 은 `git clone --mirror <url> <dir>`
// 로 주소를 옵션 자리에 두었다(`-u` = --upload-pack) — ⚠️ 11-12 이 시험을 고치기 전 코드(1a7d421)에 돌리자 등록 한 번으로 허브 프로세스
// 자리에 표식 파일이 실제로 생겼다(git 이 upload-pack 을 셸로 돌린다). 묶음 A 로 `-` 거절 + `--` 를 넣었고(ddd60b3), 소유자 11-12
// "주소 좁히기 먼저"로 받는 꼴을 좁히고 겹을 더했다:
//   겹 1  등록 입구 둘(MCP register_feature_guide_repo · REST POST /workspaces/:ws/feature-guide-repo) = looksLikeGitUrl
//   겹 2  저장된 행도 clone · fetch 전에 같은 검사 — 통과 못 하면 git 을 부르지 않는다(좁히기 전 등록 · DB 를 손으로 고친 행)
//   겹 3  clone 의 git 자식 env GIT_ALLOW_PROTOCOL=https:ssh:git — 검사를 지난 주소가 git 설정(url.*.insteadOf) · 리다이렉트로
//         file · ext · http 로 바뀌어도 git 이 거절한다
//   겹 4  clone argv 는 `--` 뒤에 주소(mirrorCloneArgs) — 앞 겹이 막아 닿지 않지만 마지막 겹으로 둔다
// 시험의 로컬 원격(임시 bare repo)은 운영 env 스위치 없이 allowLocalRemotesForTest 로만 연다(④ — src 에서는 안 부른다).
// ⚠️ 12-01(#3466 1b ②) 부터 ssh · git 은 공개 기본 꺼짐이다 — 이 시험은 **꼴 겹**을 보므로 전송을 다 켠 허브(이 허브처럼 ssh 를 켠 운영)로
//    돈다(before 의 FEATURE_GUIDE_REPO_PROTOCOLS) · 꺼짐 겹 자체는 test/feature-guide-repo-risks.test.ts ②.
//
//   ① looksLikeGitUrl — 받는 꼴 넷 · 거절 꼴 각각 · 맨 앞 `-`
//   ② 등록 입구 둘 = invalid_remote_url · 400 · 행 0 · 주입 꼴 실행 0(표식 파일 — 실행되면 빨강 · after 가 지운다)
//   ③ 저장된 행 — 로컬 경로 행 = 겹 2 가 git 전에 거절 · 주입 꼴 = 거절 · 실행 0 · insteadOf 로 로컬이 된 https = 겹 3 이 거절
//      (시험 스위치를 켜면 같은 설정이 복제된다 = 설정이 맞다는 대조) · mirrorCloneArgs 의 `--`
//   ④ 시험 스위치는 시험만 — src 에서 부르지 않는다 · env 로 켜지지 않는다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterFeatureGuideRepo } from '../src/tools/feature-guide-repos';
import {
  allowLocalRemotesForTest,
  cloneDirFor,
  ensureCloneAndFetch,
  looksLikeGitUrl,
  mirrorCloneArgs,
  upsertRepo,
} from '../src/feature-guides/repo-registry';
import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterFeatureGuideRepo]);
const WS = 'fgurl';
const work = mkdtempSync(join(tmpdir(), 'fgurl-'));
const home = join(work, 'home');
let app: FastifyInstance;
/** 주입한 명령이 실행되면 생기는 표식 — 허브(이 프로세스)의 cwd 기준 상대 이름(git 이 upload-pack 을 그 자리에서 셸로 돌린다) */
const MARKER = `fgurl-injected-${process.pid}`;
const INJECT = `-uX@h:;touch\${IFS}${MARKER};`; // 옛 scp 꼴 정규식을 통과하던 꼴(`-u` = --upload-pack)
const ran = () => existsSync(MARKER) || existsSync(join(home, MARKER));
const NOT_ALLOWED = /허브가 받는 꼴이 아닙니다/;

const repoRows = () =>
  (
    sqlite.prepare('SELECT COUNT(*) c FROM feature_guide_repos WHERE workspace_id = ?').get(WS) as {
      c: number;
    }
  ).c;

/** 한 커밋짜리 로컬 저장소(원격 대신) — git 을 바로 부른다(허브 코드를 거치지 않는다) */
function localRepo(dir: string): string {
  execFileSync('git', ['init', '-q', '--', dir]);
  execFileSync('git', [
    '-C',
    dir,
    '-c',
    'user.email=t@t.local',
    '-c',
    'user.name=t',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'c1',
  ]);
  return dir;
}

before(async () => {
  process.env.FEATURE_GUIDE_CLONES_DIR = join(work, 'clones');
  process.env.FEATURE_GUIDE_REPO_PROTOCOLS = 'ssh,git'; // 꼴 겹만 보게(머리 ⚠️) — 꺼짐 겹이 먼저 막아 꼴 겹의 구멍을 가리지 않게
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  try {
    rmSync(MARKER, { force: true }); // 실행됐다면(시험은 이미 빨강) 흔적을 남기지 않는다
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const DASHED = [
  INJECT,
  '-oProxyCommand@h:x',
  '--upload-pack=x@h:y',
  '-c@h:core.sshCommand=x',
  '  -uX@h:y', // 입구는 trim 뒤에 본다
];
/**
 * 11-12 좁히기로 거절되는 꼴(예전에 받던 로컬 · 평문 포함). 이름은 `.invalid`(풀리지 않는 예약 이름) — 고치기 전 코드 · 돌연변이가
 * 이것을 실제로 복제하려 들어도 LAN 에 닿지 않게(UNC 를 한 낱말 이름으로 두면 Windows 가 이웃에 이름을 묻고 SMB 로 붙으러 간다).
 */
const NARROWED = [
  'http://example.invalid/repo.git', // 평문 http
  'file:///D:/x/repo', // file URL
  'file:///srv/git/repo.git',
  'C:\\work\\repo', // Windows 드라이브(역슬래시)
  'D:/work/repo', // Windows 드라이브(슬래시)
  '\\\\example.invalid\\share\\repo', // UNC
  '//example.invalid/share/repo', // UNC(슬래시 꼴)
  '/srv/git/repo.git', // 유닉스 절대 경로
  './repo', // 상대 경로
  '../repo',
  'team/repo.git',
  'repo',
  'ssh://-oProxyCommand=x/y', // :// 바로 뒤 `-` = 옵션처럼 보이는 user · host
  'git://-x/y',
  'ext::sh -c true', // git 원격 도우미
  'git+ssh://host/repo.git', // 별칭 꼴은 받지 않는다
  'HTTPS://github.com/org/repo.git', // 소문자 스킴만
  'https://', // 주소 없음
];

describe('① looksLikeGitUrl — 받는 꼴 = https · ssh · git · scp', () => {
  test('⭐ 받는 꼴 넷(https:// · ssh:// · git:// · scp 꼴 user@host:path)', () => {
    for (const u of [
      'https://github.com/org/repo.git',
      'https://x-access-token@github.com/org/repo',
      'ssh://git@github.com/org/repo.git',
      'ssh://git@host:22/org/repo.git',
      'git://host/repo.git',
      'git@github.com:org/repo.git',
      'my-user@host-1.lan:team/repo-2.git',
    ])
      assert.equal(looksLikeGitUrl(u), true, u);
  });

  test('⭐ 거절 꼴 각각 — 평문 http · file · 드라이브 · UNC · 유닉스 절대 · 상대 · `-` 뒤 · 원격 도우미 · 별칭', () => {
    for (const u of NARROWED) assert.equal(looksLikeGitUrl(u), false, u);
  });

  test('⭐ 맨 앞 `-` 는 어느 꼴이든 거절(옛 scp 꼴 통과분 포함)', () => {
    for (const u of DASHED) assert.equal(looksLikeGitUrl(u.trim()), false, u);
  });
});

describe('② 등록 입구 둘 — invalid_remote_url · 행 0 · 실행 0', () => {
  test('⭐ MCP register_feature_guide_repo', async () => {
    for (const u of [...DASHED, ...NARROWED]) {
      const r = await call('register_feature_guide_repo', { workspace: WS, remote_url: u });
      assert.equal(r.error, 'invalid_remote_url', `${u}: ${JSON.stringify(r)}`);
    }
    assert.equal(repoRows(), 0);
    assert.equal(ran(), false, '주입한 명령이 허브에서 실행됐다');
  });

  test('⭐ REST POST /workspaces/:ws/feature-guide-repo = 400', async () => {
    for (const u of [...DASHED, ...NARROWED]) {
      const r = await app.inject({
        method: 'POST',
        url: `/workspaces/${WS}/feature-guide-repo`,
        payload: { remoteUrl: u },
      });
      assert.equal(r.statusCode, 400, `${u}: ${r.body}`);
    }
    assert.equal(repoRows(), 0);
    assert.equal(ran(), false, '주입한 명령이 허브에서 실행됐다');
  });
});

describe('③ 저장된 행 — clone · fetch 전에 같은 검사 · git 은 받는 전송만', () => {
  test('⭐ 로컬 경로로 저장된 행(좁히기 전 등록을 흉내)은 sync 가 git 을 부르지 않고 거절한다', async () => {
    const remote = localRepo(join(home, 'local-remote'));
    upsertRepo(WS, 'loc', remote);
    const r = await ensureCloneAndFetch(WS, 'loc');
    assert.equal(r.ok, false, '로컬 경로가 복제됐다');
    assert.match(String(r.error), NOT_ALLOWED, `git 까지 갔다: ${r.error}`);
    assert.equal(existsSync(cloneDirFor(WS, 'loc')), false, '미러 자리가 생겼다');
  });

  test('⭐ 검사 전에 저장된 주입 꼴(`-uX@h:;…;`)도 git 전에 거절 · 명령 실행 0', async () => {
    upsertRepo(WS, 'inj', INJECT);
    const r = await ensureCloneAndFetch(WS, 'inj');
    assert.equal(r.ok, false);
    assert.match(String(r.error), NOT_ALLOWED);
    assert.equal(ran(), false, '저장된 주소가 옵션으로 읽혀 upload-pack 명령이 실행됐다');
  });

  test('⭐ 검사를 지난 https 주소를 git 설정(url.*.insteadOf)이 로컬로 바꿔도 git 이 거절(GIT_ALLOW_PROTOCOL) — 시험 스위치를 켜면 같은 설정이 복제된다', async () => {
    localRepo(join(home, 'rew.git'));
    const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'] as const;
    const saved = keys.map((k) => process.env[k]);
    // git 2.31+ — 이 프로세스의 env 로만 건다(전역 설정을 건드리지 않는다)
    process.env.GIT_CONFIG_COUNT = '1';
    process.env.GIT_CONFIG_KEY_0 = `url.${home.replace(/\\/g, '/')}/.insteadOf`;
    process.env.GIT_CONFIG_VALUE_0 = 'https://example.invalid/';
    try {
      upsertRepo(WS, 'rew', 'https://example.invalid/rew.git');
      const blocked = await ensureCloneAndFetch(WS, 'rew');
      assert.equal(blocked.ok, false, '로컬로 바뀐 주소가 복제됐다 — git 이 file 전송을 받았다');
      assert.match(String(blocked.error), /transport 'file' not allowed/, String(blocked.error));
      const restore = allowLocalRemotesForTest(true);
      try {
        const control = await ensureCloneAndFetch(WS, 'rew');
        assert.equal(
          control.ok,
          true,
          `대조(file 을 받으면 복제된다)가 실패 — 시험 설정이 틀렸다: ${control.error}`,
        );
      } finally {
        restore();
      }
    } finally {
      keys.forEach((k, i) =>
        saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i]),
      );
    }
  });

  test('⭐ mirrorCloneArgs — `--` 뒤에 주소: 상대 경로 `-remote` 를 옵션이 아니라 경로로 복제한다', () => {
    assert.deepEqual(mirrorCloneArgs('-remote', 'out.git'), [
      'clone',
      '--mirror',
      '--',
      '-remote',
      'out.git',
    ]);
    localRepo(join(home, '-remote'));
    // git 을 그 argv 그대로(허브 겹 1 · 2 를 거치지 않는다) — `--` 가 없으면 git 이 `-remote` 를 옵션으로 읽고 129 로 끝난다
    execFileSync('git', mirrorCloneArgs('-remote', join(work, 'dash.git')), {
      cwd: home,
      stdio: 'pipe',
    });
    assert.ok(statSync(join(work, 'dash.git')).isDirectory());
    assert.ok(readdirSync(join(work, 'dash.git')).includes('HEAD'), 'bare 미러가 아니다');
  });

  test('배선 — clone 은 mirrorCloneArgs 로 · clone · fetch 의 git 은 gitNetEnv 로 · 저장된 행 검사가 git 보다 먼저', () => {
    const src = readFileSync(
      join(__dirname, '..', 'src', 'feature-guides', 'repo-registry.ts'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    assert.match(src, /await gitAsync\(mirrorCloneArgs\(row\.remoteUrl, dir\)(, watch)?\)/); // watch = 크기 감시(#3466 1b ③)
    assert.doesNotMatch(src, /gitAsync\(\['clone'/, 'clone argv 를 손으로 다시 짰다');
    const fn = src.slice(src.indexOf('export async function ensureCloneAndFetch'));
    assert.ok(fn.indexOf('if (!looksLikeGitUrl(row.remoteUrl))') > 0, '저장된 행 검사가 없다');
    assert.ok(
      fn.indexOf('if (!looksLikeGitUrl(row.remoteUrl))') < fn.indexOf('await isGitRepo(dir)'),
      '검사가 git 보다 늦다',
    );
  });
});

describe('④ 시험 스위치는 시험만', () => {
  test('⭐ src 에서 allowLocalRemotesForTest 를 부르지 않는다 · 스위치는 env 를 읽지 않는다', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(d, e.name));
        else if (e.name.endsWith('.ts')) files.push(join(d, e.name));
      }
    };
    walk(join(__dirname, '..', 'src'));
    const users = files.filter((f) => readFileSync(f, 'utf8').includes('allowLocalRemotesForTest'));
    assert.deepEqual(
      users.map((f) => f.replace(/\\/g, '/').split('/src/')[1]),
      ['feature-guides/repo-registry.ts'],
    );
    const src = readFileSync(
      join(__dirname, '..', 'src', 'feature-guides', 'repo-registry.ts'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    const start = src.indexOf('export function allowLocalRemotesForTest(');
    assert.ok(start > 0, '시험 함수를 못 찾았다');
    const body = src.slice(start, src.indexOf('\n}\n', start));
    const outside = src.replace(body, '');
    assert.deepEqual(
      outside.match(/localRemotesForTest\s*=(?!=)[^;\n]*/g),
      ['localRemotesForTest = false'],
      '스위치는 처음 값(false) 말고는 시험 함수 안에서만 바뀐다',
    );
    assert.doesNotMatch(body, /process\.env/, '시험 함수가 env 를 읽는다(= env 로 켜진다)');
  });
});
