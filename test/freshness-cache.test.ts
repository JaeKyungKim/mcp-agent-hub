// freshness 캐시 — **정확성이 성능보다 중요하다**를 테스트로 못 박는다.
//
// 낡은 캐시가 freshness 를 돌려주면 드리프트를 🟢 로 보여준다. 이번 전수 검증에서 거짓 초록이
// 얼마나 비싼지 확인했으므로, 여기 단언의 대부분은 "빨라졌나"가 아니라 **"같은 답인가"** 다.
//
// 무효화 축은 셋: tip SHA · items · TTL. 각각을 실제 git 저장소를 만들어 밟는다.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { computeFreshness, computeFreshnessBatch } from '../src/git/freshness';
import {
  computeFreshnessCached,
  computeFreshnessBatchCached,
  clearFreshnessCache,
  freshnessCacheStats,
} from '../src/git/freshness-cache';

let repo: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

function commitFile(name: string, body: string): string {
  writeFileSync(path.join(repo, name), body);
  git('add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', `touch ${name}`);
  return git('rev-parse', 'HEAD');
}

describe('freshness 캐시', () => {
  let first: string;

  before(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'fresh-cache-'));
    execFileSync('git', ['-C', repo, 'init', '-q'], { stdio: 'ignore' });
    first = commitFile('a.ts', 'one');
  });

  after(() => rmSync(repo, { recursive: true, force: true }));
  beforeEach(() => clearFreshnessCache());

  test('캐시 결과가 원함수와 **완전히 같다** (배치)', async () => {
    const items = [{ anchor: first, keyFiles: ['a.ts'] }];
    const raw = (await computeFreshnessBatch(repo, items));
    const cached = (await computeFreshnessBatchCached(repo, items));
    assert.deepEqual(cached, raw);
    // 두 번째 호출(=캐시 적중)도 같아야 한다
    assert.deepEqual((await computeFreshnessBatchCached(repo, items)), raw);
  });

  test('캐시 결과가 원함수와 **완전히 같다** (단건)', async () => {
    const raw = (await computeFreshness(repo, first, ['a.ts']));
    assert.deepEqual((await computeFreshnessCached(repo, first, ['a.ts'])), raw);
    assert.deepEqual((await computeFreshnessCached(repo, first, ['a.ts'])), raw);
  });

  test('⭐ 새 커밋이 감시 파일을 바꾸면 drift 로 **바뀐다** (거짓 초록 방지)', async () => {
    // ⚠️ 여기서 clearFreshnessCache() 를 쓰면 **실제 무효화 경로 대신 우회로**를 밟는다.
    // TTL 을 0 으로 두어 tip 을 매번 다시 읽게 하고, 그 결과로 키가 갈리는지를 본다.
    process.env['FRESHNESS_TIP_TTL_MS'] = '1';
    try {
      const items = [{ anchor: first, keyFiles: ['a.ts'] }];
      const before = (await computeFreshnessBatchCached(repo, items));
      assert.equal(before[0]!.freshness.state, 'fresh');

      commitFile('a.ts', 'two'); // 감시 파일 변경

      const after = (await computeFreshnessBatchCached(repo, items));
      assert.equal(after[0]!.freshness.state, 'drift', '커밋 후에도 fresh — 캐시가 거짓 초록을 만들었다');
      assert.deepEqual(after, (await computeFreshnessBatch(repo, items)), '캐시와 원함수의 답이 갈렸다');
    } finally {
      delete process.env['FRESHNESS_TIP_TTL_MS'];
    }
  });

  test('TTL 안에서는 옛 tip 을 쓴다 (유계 낡음 — 계약을 정직하게 못 박는다)', async () => {
    process.env['FRESHNESS_TIP_TTL_MS'] = '60000'; // 60초 — 이 테스트 동안 절대 만료 안 됨
    try {
      const items = [{ anchor: first, keyFiles: ['a.ts'] }];
      const before = (await computeFreshnessBatchCached(repo, items));
      commitFile('a.ts', 'three');
      const after = (await computeFreshnessBatchCached(repo, items));
      assert.deepEqual(after, before, 'TTL 안인데 tip 을 다시 읽었다 — 캐시가 아무 일도 안 한다');
      // 그리고 그 답은 **의도적으로** 원함수와 다르다. 이게 캐시의 대가이고, 상한이 TTL 이다.
      assert.notDeepEqual(after, (await computeFreshnessBatch(repo, items)));
    } finally {
      delete process.env['FRESHNESS_TIP_TTL_MS'];
    }
  });

  test('items 가 다르면 캐시가 섞이지 않는다', async () => {
    const head = git('rev-parse', 'HEAD');
    const watched = (await computeFreshnessBatchCached(repo, [{ anchor: first, keyFiles: ['a.ts'] }]));
    const unwatched = (await computeFreshnessBatchCached(repo, [{ anchor: first, keyFiles: ['nope.ts'] }]));
    // 같은 앵커·같은 tip 이라도 key_files 가 다르면 답이 다르다(하나는 drift, 하나는 moved)
    assert.notDeepEqual(watched, unwatched, 'key_files 가 달라도 같은 답 — 캐시 키가 items 를 안 본다');
    assert.equal(unwatched[0]!.freshness.state, 'moved', '없는 경로는 moved 여야 한다');
    assert.ok(head.length > 0);
  });

  test('앵커가 다르면 캐시가 섞이지 않는다', async () => {
    const second = git('rev-parse', 'HEAD');
    const a = (await computeFreshnessCached(repo, first, ['a.ts']));
    const b = (await computeFreshnessCached(repo, second, ['a.ts']));
    assert.notDeepEqual(a, b, '앵커가 달라도 같은 답 — 캐시 키가 앵커를 안 본다');
  });

  test('repo 가 없으면 캐시를 안 쓰고 위임한다 (못 재는 상황을 굳히지 않는다)', async () => {
    const r = (await computeFreshnessBatchCached(null, [{ anchor: first, keyFiles: ['a.ts'] }]));
    assert.equal(r[0]!.freshness.state, 'no_repo');
    assert.equal(freshnessCacheStats().results, 0, 'no_repo 를 캐시에 넣었다 — 복구돼도 계속 no_repo 가 된다');
  });

  test('캐시가 실제로 적중한다 (성능 축)', async () => {
    const items = [{ anchor: first, keyFiles: ['a.ts'] }];
    await computeFreshnessBatchCached(repo, items);
    const afterFirst = freshnessCacheStats().results;
    await computeFreshnessBatchCached(repo, items);
    await computeFreshnessBatchCached(repo, items);
    assert.equal(freshnessCacheStats().results, afterFirst, '반복 호출마다 엔트리가 늘었다 — 적중하지 않는다');
    assert.equal(afterFirst, 1);
  });

  test('동시에 온 같은 계산은 하나를 나눠 쓴다(진행 중 공유 · 10-20 B8)', async () => {
    // 기동 직후 에이전트 둘이 같은 목록을 열면 git 이 두 번 돌던 것을 한 번으로 — 같은 Promise 를 받으면 결과가 **같은 객체**다
    process.env['FRESHNESS_TIP_TTL_MS'] = '60000';
    try {
      const items = [{ anchor: first, keyFiles: ['a.ts'] }];
      const [a, b] = await Promise.all([computeFreshnessBatchCached(repo, items), computeFreshnessBatchCached(repo, items)]);
      assert.equal(a, b, '두 호출이 따로 계산했다(같은 객체가 아니다)');
      assert.equal(freshnessCacheStats().results, 1);
      const [s1, s2] = await Promise.all([computeFreshnessCached(repo, first, ['a.ts']), computeFreshnessCached(repo, first, ['a.ts'])]);
      assert.equal(s1, s2, '단건도 나눠 쓴다');
    } finally {
      delete process.env['FRESHNESS_TIP_TTL_MS'];
    }
  });
});
