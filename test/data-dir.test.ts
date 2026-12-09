// 허브 자료 자리 한곳(src/util/data-dir.ts · 2026-10-29 소유자 "포트와 데이터 폴더를 환경변수로")
//   ① HUB_DATA_DIR 가 없으면 예전 자리 그대로(라이브 무변화) ② 있으면 넷 다 그 아래 ③ 개별 변수가 이긴다 ④ 빈 값 = 없음
//   ⑤ 허브 쪽(hub-tls · 파일 보관소)이 이 규칙을 따른다 ⑥ 게이트 — 다른 파일이 이 넷의 자리를 다시 짜지 않는다
import './setup-testdb'; // src/files/store 가 src/db 를 연다 — 시험 DB 로(라이브 hub.db 를 열지 않게)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { hubDataDir, hubDbPath, hubFilesDir, hubKeysDir, hubReposDir, hubTlsDir } from '../src/util/data-dir';
import { tlsDir } from '../src/util/hub-tls';
import { filesConfig } from '../src/files/store';

const REPO = path.resolve(__dirname, '..');
const PARENT = path.resolve(REPO, '..');
const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;

test('① HUB_DATA_DIR 가 없으면 예전 자리 그대로 — DB = cwd/hub.db · 나머지 = 저장소 옆 mcphub-*', () => {
  const cwd = path.join(PARENT, 'somewhere');
  assert.equal(hubDbPath(env({}), cwd), path.join(cwd, 'hub.db'));
  assert.equal(hubFilesDir(env({})), path.join(PARENT, 'mcphub-files'));
  assert.equal(hubTlsDir(env({})), path.join(PARENT, 'mcphub-tls'));
  assert.equal(hubReposDir(env({})), path.join(PARENT, 'mcphub-repos'));
  assert.equal(hubKeysDir(env({})), path.join(PARENT, 'mcphub-keys'));
  assert.equal(hubDataDir(env({})), null);
});

test('② HUB_DATA_DIR 하나로 넷 다 그 아래(상대 경로는 절대로)', () => {
  const e = env({ HUB_DATA_DIR: 'data-x' });
  const d = path.resolve('data-x');
  assert.equal(hubDataDir(e), d);
  assert.equal(hubDbPath(e, '/ignored'), path.join(d, 'hub.db'));
  assert.equal(hubFilesDir(e), path.join(d, 'files'));
  assert.equal(hubTlsDir(e), path.join(d, 'tls'));
  assert.equal(hubKeysDir(e), path.join(d, 'keys'));
  assert.equal(hubReposDir(e), path.join(d, 'repos'));
});

test('③ 개별 변수(DB_PATH · HUB_FILES_DIR · HUB_TLS_DIR · FEATURE_GUIDE_CLONES_DIR)가 늘 이긴다', () => {
  const e = env({
    HUB_DATA_DIR: '/d',
    DB_PATH: '/x/a.db',
    HUB_FILES_DIR: '/x/f',
    HUB_TLS_DIR: '/x/t',
    FEATURE_GUIDE_CLONES_DIR: '/x/r',
    HUB_KEYS_DIR: '/x/k',
  });
  assert.equal(hubDbPath(e), '/x/a.db');
  assert.equal(hubKeysDir(e), '/x/k');
  assert.equal(hubFilesDir(e), '/x/f');
  assert.equal(hubTlsDir(e), '/x/t');
  assert.equal(hubReposDir(e), '/x/r');
});

test('④ 빈 HUB_DATA_DIR · 빈 개별 변수 = 없음', () => {
  assert.equal(hubDataDir(env({ HUB_DATA_DIR: '  ' })), null);
  assert.equal(hubDbPath(env({ HUB_DATA_DIR: '', DB_PATH: '' }), '/c'), path.join('/c', 'hub.db'));
  assert.equal(hubTlsDir(env({ HUB_TLS_DIR: '' })), path.join(PARENT, 'mcphub-tls'));
});

test('⑤ 허브 쪽이 이 규칙을 따른다 — 인증서(hub-tls) · 파일 보관소(store)', () => {
  const e = env({ HUB_DATA_DIR: '/hub-data' });
  assert.equal(tlsDir(e), path.join(path.resolve('/hub-data'), 'tls'));
  assert.equal(filesConfig(e).dir, path.join(path.resolve('/hub-data'), 'files'));
  assert.equal(tlsDir(env({})), path.join(PARENT, 'mcphub-tls'));
  assert.equal(filesConfig(env({})).dir, path.join(PARENT, 'mcphub-files'));
});

/** 자리 변수를 env 에서 읽는 꼴 · 옛 기본 자리를 글자로 짜는 꼴 */
const READS =
  /env(?:\.|\[\s*['"])(DB_PATH|HUB_DATA_DIR|HUB_FILES_DIR|HUB_TLS_DIR|FEATURE_GUIDE_CLONES_DIR)\b/;
const LEGACY = /['"]mcphub-(?:files|tls|repos|keys)['"]/;
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|cjs|js)$/.test(n) ? [p] : [];
  });

test('⑥ 게이트 — src/ · 대시보드 설정 · apply-sql 에서 자리를 다시 짜는 곳이 data-dir.ts 밖에 없다', () => {
  // 스캐너가 빈손으로 초록이 되지 않게 — 아는 꼴은 잡아야 한다
  assert.match('const p = process.env.DB_PATH || x', READS);
  assert.match("path.resolve(__dirname, '..', 'mcphub-files')", LEGACY);
  const files = [
    ...walk(path.join(REPO, 'src')),
    path.join(REPO, 'hub-ui', 'vite.config.ts'),
    path.join(REPO, 'scripts', 'apply-sql.ts'),
  ].filter((f) => !f.endsWith(path.join('util', 'data-dir.ts')));
  assert.ok(files.length > 50, `훑은 파일이 ${files.length}개뿐 — 경로가 틀렸나`);
  const bad = files.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((line, i) => ({
        line: line.replace(/\/\/.*$/, ''),
        at: `${path.relative(REPO, f)}:${i + 1}`,
      }))
      .filter(({ line }) => READS.test(line) || LEGACY.test(line))
      .map(({ at }) => at),
  );
  assert.deepEqual(
    bad,
    [],
    'src/util/data-dir.ts 의 hubDbPath · hubFilesDir · hubTlsDir · hubReposDir 를 부른다',
  );
  // 부르는 쪽이 실제로 부른다
  for (const [f, fn] of [
    ['src/db/index.ts', 'hubDbPath('],
    ['src/files/store.ts', 'hubFilesDir('],
    ['src/util/hub-tls.ts', 'hubTlsDir('],
    ['src/feature-guides/repo-registry.ts', 'hubReposDir('],
    ['hub-ui/vite.config.ts', 'hubTlsDir('],
    ['scripts/apply-sql.ts', 'hubDbPath('],
  ])
    assert.ok(readFileSync(path.join(REPO, f), 'utf8').includes(fn), `${f} 가 ${fn} 을 안 부른다`);
});
