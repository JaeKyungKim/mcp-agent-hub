// 기능 가이드 freshness — git 이 실패하면 🟢 fresh 가 아니라 "판정 불가"(리포트 #2211 M4 · 2026-11-12).
//
// 그 전: src/git/freshness.ts 가 diff 의 종료 코드를 안 보고 출력만 썼다(단건 · 배치) — diff 가 실패하거나 시간을 넘기면(출력 "")
// 바뀐 파일 0 → 🟢 fresh · ls-tree 실패는 "모두 있음" · merge-base 오류(0 · 1 밖)는 diverged · 배치는 rev-list 를 못 읽으면 diff 를
// 건너뛰어 fresh · 그리고 그 답을 캐시가 tip 이 바뀔 때까지 들고 있었다(던질 때만 지우는데 git 은 던지지 않는다).
//   ① diff 만 실패 — 앵커 커밋의 tree 객체를 뺀다 · 단건 · 배치 모두 unknown(git_failed) · 옛 = fresh(commitsSince=1)
//   ② ls-tree 실패 — tip 의 하위 tree 객체를 뺀다 · 앵커 = tip(배치는 diff 를 건너뛴다) · 앵커 뒤(pathspec diff 는 그 tree 를 안 읽는다) · 옛 = fresh
//   ③ merge-base 오류 — 중간 커밋 객체를 뺀다(종료 128) · 옛 = diverged · 진짜 이탈(종료 1)은 그대로 diverged
//   ④ 시간 초과 — execFile 을 바꿔 그 git 하나만 끝나지 않은 것처럼(run.ts 의 진짜 시간 초과 길 · code 124 · 로그 한 줄) · 명령마다 unknown(timeout) ·
//      rev-list 만 넘기면 배치는 diff 로 잰다(옛 = 건너뛰어 fresh)
//   ⑤ 캐시 — 판정 불가는 담지 않는다(객체를 되돌리면 tip 이 그대로여도 다음 조회가 drift) · 정상 답은 그대로 담는다
//   ⑥ 대조군 — 저장소가 멀쩡하면 예전 답 그대로(판정 불가를 남발하지 않는다)
//   ⑦ 같은 엔진을 쓰는 곳 — 검증 신선도(verified_at) · 상세 문구(기준 브랜치 · 미러 꼬리를 안 붙인다) · MCP get/list · REST 목록 · 상세
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ancestryFailure, computeFreshness, computeFreshnessBatch, type Freshness } from '../src/git/freshness';
import {
  computeFreshnessBatchCached,
  computeFreshnessCached,
  clearFreshnessCache,
  freshnessCacheStats,
} from '../src/git/freshness-cache';
import {
  FRESHNESS_UNKNOWN,
  FRESHNESS_UNKNOWN_REASONS,
  type FreshnessUnknownReason,
} from '../src/git/freshness-states';
import { detailFreshness, detailVerification } from '../src/feature-guides/guide-view';
import type { GuideNode } from '../src/feature-guides/nodes';
import { setLogSinksForTest } from '../src/util/log';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetFeatureGuide } from '../src/tools/feature-guide/write';
import { registerVerifyFeatureGuide } from '../src/tools/feature-guide/patch';
import {
  registerGetFeatureGuide,
  registerListFeatureGuides,
} from '../src/tools/feature-guide/read';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';

const { timeout: TIMEOUT, gitFailed: GIT_FAILED } = FRESHNESS_UNKNOWN_REASONS;

// ─── 임시 저장소 ───────────────────────────────────────────
const made: string[] = [];
function git(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}
function newRepo(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  git(d, ['init', '-q']);
  git(d, ['config', 'core.autocrlf', 'false']);
  return d;
}
function commit(dir: string, files: Record<string, string>, msg: string): string {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  git(dir, ['add', '-A']);
  git(dir, [
    '-c',
    'user.email=t@t.local',
    '-c',
    'user.name=t',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '-m',
    msg,
  ]);
  return git(dir, ['rev-parse', 'HEAD']);
}
/** 느슨한 객체 하나를 저장소에서 뺀다 — 그 객체를 읽는 git 만 실패한다. 되돌리는 함수를 돌려준다. */
function dropObject(repo: string, sha: string): () => void {
  const file = join(repo, '.git', 'objects', sha.slice(0, 2), sha.slice(2));
  const bytes = readFileSync(file);
  chmodSync(file, 0o644); // git 객체 파일은 읽기 전용 — Windows 는 그대로 못 지운다
  rmSync(file);
  return () => writeFileSync(file, bytes);
}

function assertUnknown(f: Freshness, reason: FreshnessUnknownReason, what: string): void {
  assert.equal(f.state, FRESHNESS_UNKNOWN, `${what} — 판정 불가여야 한다: ${JSON.stringify(f)}`);
  assert.equal((f as { reason?: string }).reason, reason, `${what} — 까닭: ${JSON.stringify(f)}`);
}

// ─── git 하나만 시간 초과처럼 ────────────────────────────────
// run.ts 의 runGit 은 execFile 의 콜백이 killed 로 오면 시간 초과(code 124 + 로그 한 줄)로 읽는다 — 그 모양을 그 명령에만 돌려준다.
// 나머지 git 은 진짜로 돈다. (상한을 1ms 로 낮추면 저장소인가부터 넘어가 diff 갈래에 못 닿는다 — 그래서 명령을 고른다.)
type ExecCb = (e: unknown, out: string, err: string) => void;
function subOf(args: readonly string[]): string {
  return args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-C') ?? '?';
}
function stallGit(sub: string, when: (args: readonly string[]) => boolean = () => true) {
  const real = childProcess.execFile as unknown as (...a: unknown[]) => unknown;
  return mock.method(childProcess, 'execFile', ((
    file: string,
    args: readonly string[],
    opts: unknown,
    cb: ExecCb,
  ) => {
    if (file === 'git' && subOf(args) === sub && when(args)) {
      setImmediate(() =>
        cb(
          Object.assign(new Error('timed out'), { killed: true, code: null, signal: 'SIGTERM' }),
          '',
          '',
        ),
      );
      return { stdin: { end() {} } };
    }
    return real(file, args, opts, cb);
  }) as never);
}
async function withLogs<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [];
  const restore = setLogSinksForTest({
    out: (l) => void lines.push(l),
    err: (l) => void lines.push(l),
  });
  try {
    return { value: await fn(), lines };
  } finally {
    restore();
  }
}

// 저장소 셋 — 앞 시험이 뺀 객체는 그 시험이 되돌린다(finally)
let R1 = ''; // ① · ④ · ⑤ · ⑥ · ⑦ : C1(a1 · b1) → C2(a2) · 그리고 이탈 커밋 OFF
let R1_C1 = '';
let R1_C2 = '';
let R1_OFF = '';
let R2 = ''; // ② : C1(a1 · d/x1) → C2(d/x2)
let R2_C1 = '';
let R2_C2 = '';
let R3 = ''; // ③ : C1(a1) → C2(a2) → C3(b)
let R3_C1 = '';
let R3_C2 = '';

before(() => {
  R1 = newRepo('fresh-unknown-1-');
  R1_C1 = commit(R1, { 'a.ts': 'a1\n', 'b.ts': 'b1\n' }, 'c1');
  R1_C2 = commit(R1, { 'a.ts': 'a2\n' }, 'c2');
  R1_OFF = commit(R1, { 'c.ts': 'c\n' }, 'off');
  git(R1, ['reset', '-q', '--hard', R1_C2]); // OFF 는 있지만 HEAD 의 조상이 아니다(진짜 이탈)

  R2 = newRepo('fresh-unknown-2-');
  R2_C1 = commit(R2, { 'a.ts': 'a1\n', 'd/x.ts': 'x1\n' }, 'c1');
  R2_C2 = commit(R2, { 'd/x.ts': 'x2\n' }, 'c2');

  R3 = newRepo('fresh-unknown-3-');
  R3_C1 = commit(R3, { 'a.ts': 'a1\n' }, 'c1');
  R3_C2 = commit(R3, { 'a.ts': 'a2\n' }, 'c2');
  commit(R3, { 'b.ts': 'b\n' }, 'c3');
});

after(() => {
  for (const d of made) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  }
});

describe('① diff 만 실패(앵커의 tree 객체를 뺀다)', () => {
  test('⭐ 단건 · 배치 모두 판정 불가(git_failed) — 옛 = 🟢 fresh(commitsSince=1)', async () => {
    const restore = dropObject(R1, git(R1, ['rev-parse', `${R1_C1}^{tree}`]));
    try {
      for (const keys of [['a.ts'], ['b.ts'], ['a.ts', 'b.ts']]) {
        assertUnknown(await computeFreshness(R1, R1_C1, keys), GIT_FAILED, `단건 ${keys}`);
        const [b] = await computeFreshnessBatch(R1, [{ anchor: R1_C1, keyFiles: keys }]);
        assertUnknown(b.freshness, GIT_FAILED, `배치 ${keys}`);
        assert.equal(b.commitsSince, 1, '셀 수 있는 것(rev-list)은 그대로 싣는다');
      }
      // 감시 파일이 없으면 diff 를 볼 일이 없다 — 단건과 같이 fresh(판정 불가를 남발하지 않는다)
      assert.equal((await computeFreshness(R1, R1_C1, [])).state, 'fresh');
      assert.equal(
        (await computeFreshnessBatch(R1, [{ anchor: R1_C1, keyFiles: [] }]))[0].freshness.state,
        'fresh',
      );
      // 같은 배치의 다른 앵커(tip — diff 를 안 부른다)는 멀쩡하게 잰다
      const mixed = await computeFreshnessBatch(R1, [
        { anchor: R1_C1, keyFiles: ['a.ts'] },
        { anchor: R1_C2, keyFiles: ['a.ts'] },
      ]);
      assertUnknown(mixed[0].freshness, GIT_FAILED, '깨진 앵커');
      assert.equal(mixed[1].freshness.state, 'fresh', '멀쩡한 앵커까지 판정 불가로 번지지 않는다');
    } finally {
      restore();
    }
  });
});

describe('② ls-tree 실패(tip 의 하위 tree 객체를 뺀다)', () => {
  test('⭐ 앵커 = tip — 단건 · 배치 모두 판정 불가 · 옛 = 🟢 fresh(있는지 못 본 경로를 "있음"으로)', async () => {
    const restore = dropObject(R2, git(R2, ['rev-parse', `${R2_C2}:d`]));
    try {
      for (const keys of [['nope.ts'], ['a.ts']]) {
        assertUnknown(await computeFreshness(R2, R2_C2, keys), GIT_FAILED, `단건 ${keys}`);
        const [b] = await computeFreshnessBatch(R2, [{ anchor: R2_C2, keyFiles: keys }]);
        assertUnknown(b.freshness, GIT_FAILED, `배치(diff 건너뜀) ${keys}`);
        assert.equal(b.commitsSince, 0);
      }
    } finally {
      restore();
    }
  });

  test('⭐ 앵커 뒤 — 단건(pathspec diff 는 성공) · 배치(전체 diff 도 실패) 모두 판정 불가 · 옛 = 🟢 fresh', async () => {
    const restore = dropObject(R2, git(R2, ['rev-parse', `${R2_C2}:d`]));
    try {
      assertUnknown(await computeFreshness(R2, R2_C1, ['nope.ts']), GIT_FAILED, '단건');
      assertUnknown(
        (await computeFreshnessBatch(R2, [{ anchor: R2_C1, keyFiles: ['nope.ts'] }]))[0].freshness,
        GIT_FAILED,
        '배치',
      );
    } finally {
      restore();
    }
  });
});

describe('③ merge-base 오류(중간 커밋 객체를 뺀다)', () => {
  test('⭐ 종료 128 은 이탈이 아니라 판정 불가 — 단건 · 배치 · 옛 = 🔴 diverged', async () => {
    const restore = dropObject(R3, R3_C2);
    try {
      assertUnknown(await computeFreshness(R3, R3_C1, ['a.ts']), GIT_FAILED, '단건');
      const [b] = await computeFreshnessBatch(R3, [{ anchor: R3_C1, keyFiles: ['a.ts'] }]);
      assertUnknown(b.freshness, GIT_FAILED, '배치');
      assert.equal(b.commitsSince, null, 'rev-list 도 실패 — 모르는 수는 null');
    } finally {
      restore();
    }
  });

  test('진짜 이탈(종료 1)은 그대로 diverged — 판정 불가로 덮지 않는다', async () => {
    assert.equal((await computeFreshness(R1, R1_OFF, ['a.ts'])).state, 'diverged');
    assert.equal(
      (await computeFreshnessBatch(R1, [{ anchor: R1_OFF, keyFiles: ['a.ts'] }]))[0].freshness
        .state,
      'diverged',
    );
  });

  test('③-b 옛 git 의 꼴 — 객체가 빠져도 1 + "error: Could not read" = 판정 불가 · 말없는 1 · warning 줄만 = 이탈 그대로(CI ubuntu 12-07)', () => {
    // Ubuntu 24.04 기본 git 2.43 은 위 ③ 의 저장소에서 128 이 아니라 1 + error 줄로 끝낸다(Windows 2.53 = 128) — 이 판별은 git 판과 무관하게 여기서 본다
    assert.equal(ancestryFailure({ code: 1, err: 'error: Could not read 832b89e96964bd072cf91489d2b72e4226e75fcf' }), GIT_FAILED, 'git 2.43 꼴');
    assert.equal(ancestryFailure({ code: 1, err: 'fatal: bad object HEAD' }), GIT_FAILED, 'fatal 줄');
    assert.equal(ancestryFailure({ code: 1, err: '' }), null, '진짜 이탈은 말없이 1');
    assert.equal(ancestryFailure({ code: 1, err: 'warning: refname is ambiguous' }), null, 'warning 줄은 실패가 아니다');
    assert.equal(ancestryFailure({ code: 0, err: '' }), null, '조상');
    assert.equal(ancestryFailure({ code: 128, err: 'error: could not parse commit x' }), GIT_FAILED, 'git 2.53 꼴');
    assert.equal(ancestryFailure({ code: 124, err: 'timed out after 1ms' }), FRESHNESS_UNKNOWN_REASONS.timeout, '시간 초과');
  });
});

describe('④ 시간 초과 — 그 git 하나만 끝나지 않은 것처럼(run.ts 의 code 124)', () => {
  const CASES: Array<{
    label: string;
    sub: string;
    when?: (a: readonly string[]) => boolean;
    old: string;
  }> = [
    { label: 'diff', sub: 'diff', old: '🟢 fresh' },
    { label: 'ls-tree', sub: 'ls-tree', old: 'drift(있음으로 침)' },
    { label: 'merge-base', sub: 'merge-base', old: '🔴 diverged' },
    { label: 'cat-file(앵커 있나)', sub: 'cat-file', old: '🔴 bad_anchor' },
    {
      label: 'rev-parse --git-dir(저장소인가)',
      sub: 'rev-parse',
      when: (a) => a.includes('--git-dir'),
      old: '🔴 no_repo',
    },
    {
      label: 'rev-parse --short(tip)',
      sub: 'rev-parse',
      when: (a) => a.includes('--short'),
      old: 'drift(head 빈 글)',
    },
  ];
  for (const c of CASES) {
    test(`⭐ ${c.label} → 단건 · 배치 모두 판정 불가(timeout) + 로그 · 옛 = ${c.old}`, async () => {
      const m = stallGit(c.sub, c.when);
      try {
        const single = await withLogs(() => computeFreshness(R1, R1_C1, ['a.ts']));
        assertUnknown(single.value, TIMEOUT, `단건 ${c.label}`);
        assert.ok(
          single.lines.some((l) => l.includes(`timed out`) && l.includes(`git ${c.sub}`)),
          `시간 초과 로그(run.ts) — ${single.lines.join(' | ')}`,
        );
        const batch = await computeFreshnessBatch(R1, [{ anchor: R1_C1, keyFiles: ['a.ts'] }]);
        assertUnknown(batch[0].freshness, TIMEOUT, `배치 ${c.label}`);
      } finally {
        m.mock.restore();
      }
    });
  }

  test('⭐ 배치에서 rev-list 만 넘기면 diff 로 잰다 — 셀 수 없는 것을 0 으로 읽지 않는다(옛 = diff 를 건너뛰어 🟢 fresh)', async () => {
    const m = stallGit('rev-list');
    try {
      const [b] = await computeFreshnessBatch(R1, [{ anchor: R1_C1, keyFiles: ['a.ts'] }]);
      assert.equal(b.freshness.state, 'drift', JSON.stringify(b));
      assert.equal(b.commitsSince, null, '모르는 수는 null');
      assert.deepEqual(b.freshness, await computeFreshness(R1, R1_C1, ['a.ts']), '단건과 같은 답');
    } finally {
      m.mock.restore();
    }
  });
});

describe('⑤ 캐시 — 판정 불가는 담지 않는다', () => {
  const ttl = process.env.FRESHNESS_TIP_TTL_MS;
  before(() => {
    process.env.FRESHNESS_TIP_TTL_MS = '60000'; // tip 을 다시 읽지 않는다 — 키가 그대로라 담았으면 그 답이 나온다
  });
  after(() => {
    if (ttl === undefined) delete process.env.FRESHNESS_TIP_TTL_MS;
    else process.env.FRESHNESS_TIP_TTL_MS = ttl;
    clearFreshnessCache();
  });

  test('⭐ 배치 — 객체를 되돌리면 tip 이 같아도 다음 조회가 drift · 정상 답은 담는다', async () => {
    clearFreshnessCache();
    const items = [{ anchor: R1_C1, keyFiles: ['a.ts'] }];
    const restore = dropObject(R1, git(R1, ['rev-parse', `${R1_C1}^{tree}`]));
    try {
      assertUnknown(
        (await computeFreshnessBatchCached(R1, items))[0].freshness,
        GIT_FAILED,
        '깨졌을 때',
      );
      assert.equal(
        freshnessCacheStats().results,
        0,
        '판정 불가를 캐시에 남겼다 — tip 이 바뀔 때까지 같은 답',
      );
    } finally {
      restore();
    }
    assert.equal(
      (await computeFreshnessBatchCached(R1, items))[0].freshness.state,
      'drift',
      '되돌린 뒤에도 옛 답',
    );
    assert.equal(freshnessCacheStats().results, 1, '정상 답은 담는다');
    assert.equal((await computeFreshnessBatchCached(R1, items))[0].freshness.state, 'drift');
    assert.equal(freshnessCacheStats().results, 1);
  });

  test('⭐ 단건 — 시간 초과가 풀리면 바로 다시 잰다', async () => {
    clearFreshnessCache();
    const m = stallGit('diff');
    try {
      assertUnknown(await computeFreshnessCached(R1, R1_C1, ['a.ts']), TIMEOUT, '넘었을 때');
      assert.equal(freshnessCacheStats().results, 0, '판정 불가를 캐시에 남겼다');
    } finally {
      m.mock.restore();
    }
    assert.equal((await computeFreshnessCached(R1, R1_C1, ['a.ts'])).state, 'drift');
    assert.equal(freshnessCacheStats().results, 1);
  });
});

describe('⑥ 대조군 — 멀쩡하면 예전 그대로', () => {
  test('단건 · 배치 — drift · fresh · 이탈 · 앵커 없음 · 경로 없음', async () => {
    const BAD = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
    const items = [
      { anchor: R1_C1, keyFiles: ['a.ts'] },
      { anchor: R1_C1, keyFiles: ['b.ts'] },
      { anchor: R1_OFF, keyFiles: ['a.ts'] },
      { anchor: BAD, keyFiles: ['a.ts'] },
      { anchor: R1_C2, keyFiles: ['nope.ts'] },
    ];
    const batch = await computeFreshnessBatch(R1, items);
    assert.deepEqual(
      batch.map((r) => r.freshness.state),
      ['drift', 'fresh', 'diverged', 'bad_anchor', 'moved'],
    );
    for (const [i, it] of items.entries())
      assert.deepEqual(
        batch[i].freshness,
        await computeFreshness(R1, it.anchor, it.keyFiles),
        `[${i}]`,
      );
  });
});

// ─── ⑦ 같은 엔진을 쓰는 곳 ─────────────────────────────────
const node = (anchor: string, verifiedAt: string | null = null): GuideNode =>
  ({
    id: 'fg_test',
    kind: 'guide',
    anchorCommit: anchor,
    keyFiles: JSON.stringify([{ path: 'a.ts' }]),
    verifiedAt,
    verifiedBy: verifiedAt ? 'someone' : null,
  }) as unknown as GuideNode;

describe('⑦ 검증 신선도 · 상세 문구(guide-view)', () => {
  test('⭐ 검증 신선도(verified_at)도 판정 불가 — 옛 = ✅ "지도 신뢰 가능"', async () => {
    clearFreshnessCache(); // 앞에서 담긴 정상 답(같은 tip)은 맞는 답이라 깨진 뒤에도 나온다 — 비우고 잰다
    const restore = dropObject(R1, git(R1, ['rev-parse', `${R1_C1}^{tree}`]));
    try {
      const v = await detailVerification(node(R1_C2, R1_C1), R1);
      assertUnknown(v.verification as Freshness, GIT_FAILED, '검증 신선도');
      assert.match(v.verificationNote ?? '', /판정 불가/);
      assert.doesNotMatch(v.verificationNote ?? '', /신뢰 가능/);
    } finally {
      restore();
    }
  });

  test('⭐ 상세 — 판정 불가 문구 · 기준 브랜치 · 미러 꼬리를 안 붙인다(재지 못했다) · 대조 drift 는 붙인다', async () => {
    clearFreshnessCache();
    const restore = dropObject(R1, git(R1, ['rev-parse', `${R1_C1}^{tree}`]));
    try {
      const d = await detailFreshness(node(R1_C1), R1, 'HEAD', 'main', { lastSyncedAt: null });
      assertUnknown(d.freshness as Freshness, GIT_FAILED, '상세');
      assert.match(d.freshnessNote, /판정 불가/);
      assert.doesNotMatch(d.freshnessNote, /🟢|최신/);
      assert.doesNotMatch(d.freshnessNote, /기준 브랜치=|미러 기준/);
    } finally {
      restore();
    }
    const ok = await detailFreshness(node(R1_C1), R1, 'HEAD', 'main', { lastSyncedAt: null });
    assert.equal(ok.freshness.state, 'drift');
    assert.match(ok.freshnessNote, /기준 브랜치=main/);
    assert.match(ok.freshnessNote, /미러 기준/);
  });
});

describe('⑦ MCP get · list · REST 목록 · 상세 — 같은 서비스', () => {
  const WS = 'fuws';
  const { call } = makeToolHarness([
    registerRegisterAgent,
    registerSetFeatureGuide,
    registerVerifyFeatureGuide,
    registerGetFeatureGuide,
    registerListFeatureGuides,
  ]);
  let app: Awaited<ReturnType<typeof buildApiApp>>;
  const prevRepos = process.env.FEATURE_GUIDE_REPOS;

  before(async () => {
    process.env.FEATURE_GUIDE_REPOS = JSON.stringify({ [WS]: R1 });
    const a = await call('register_agent', { workspace: WS, project: 'be', laptop: 'a' });
    assert.ok(a.agent_id, JSON.stringify(a));
    const s = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'g',
      summary: 's',
      key_files: [{ path: 'a.ts' }],
      anchor_commit: R1_C1,
      from_agent_id: a.agent_id,
    });
    assert.equal(s.error, undefined, JSON.stringify(s));
    const v = await call('verify_feature_guide', {
      workspace: WS,
      feature_key: 'g',
      from_agent_id: a.agent_id,
      commit: R1_C1,
    });
    assert.equal(v.error, undefined, JSON.stringify(v));
    app = await buildApiApp();
    await app.ready();
  });
  after(async () => {
    await app?.close();
    if (prevRepos === undefined) delete process.env.FEATURE_GUIDE_REPOS;
    else process.env.FEATURE_GUIDE_REPOS = prevRepos;
    try {
      sqlite.close();
      rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('⭐ 깨졌을 때 네 곳 모두 판정 불가 · 되돌리면 drift', async () => {
    clearFreshnessCache();
    const restore = dropObject(R1, git(R1, ['rev-parse', `${R1_C1}^{tree}`]));
    try {
      const g = await call('get_feature_guide', { workspace: WS, feature_key: 'g' });
      assertUnknown(g.freshness, GIT_FAILED, 'get_feature_guide');
      assert.match(g.freshness_note, /판정 불가/);
      assertUnknown(g.verification, GIT_FAILED, 'get_feature_guide 검증 신선도');
      const l = await call('list_feature_guides', { workspace: WS });
      assert.equal(
        l.guides.find((x: { feature_key: string }) => x.feature_key === 'g')?.freshness,
        FRESHNESS_UNKNOWN,
        'list_feature_guides',
      );
      const rl = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides` });
      assert.equal(
        rl.json().data.find((x: { featureKey: string }) => x.featureKey === 'g')?.freshness,
        FRESHNESS_UNKNOWN,
        'REST 목록',
      );
      const rd = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides/g` });
      assertUnknown(rd.json().freshness, GIT_FAILED, 'REST 상세');
      assertUnknown(rd.json().verification, GIT_FAILED, 'REST 상세 검증 신선도');
    } finally {
      restore();
    }
    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'g' });
    assert.equal(g.freshness.state, 'drift');
    assert.equal(g.verification.state, 'drift');
  });
});
