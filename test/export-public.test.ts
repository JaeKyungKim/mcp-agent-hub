// 공개 저장소의 첫 커밋 만들기(scripts/export-public.ts · 공개 계획 #3466 3단계 리허설)
// 지키는 것:
//   ① 이 저장소 HEAD → 저장소 밖 임시 폴더 — 대조 여섯(파일마다 원본 blob sha · 모드 = 새 커밋 · 파일 수 = 공개 목록 수 · CLAUDE.md 는 루트
//      하나 = 원본 루트 CLAUDE.md(공개용 한 줄) 바이트 · README.md = README.en.md 바이트 · CLAUDE.local.md(이 PC 운영 규칙) · docs/claude ·
//      bridge · plugin 0) · 커밋 하나 · author = committer · main · 원격 없음 · 작업 트리 깨끗 — 시험이 git 으로 따로 다시 잰다(도구의 대조만
//      믿지 않는다)
//   ② 거절(종료 2 · 아무것도 쓰지 않는다): 저장소 안 out(worktree ↔ 본 체크아웃 · 대소문자) · 비어 있지 않은 out · 파일인 out ·
//      noreply 아닌 author · 한글 · 빈 메시지 · 풀리지 않는 커밋 · 저장소 아닌 root · 모르는 인자
//   ③ 고정물 저장소(임시 · 이 PC 값 없음) — 바이트 그대로(CRLF 로 든 blob · 바이너리 · 실행 비트) · 이름 바꾸기 · 빼는 것
//   ④ 멈춤(종료 1 · 커밋 전): 심볼릭 링크 · 이름 바꾸기 원본 없음 · 공개 밖 링크(쓰기 전) · 위생 걸림(주입한 규칙 — 파일 · 커밋 메시지 ·
//      값은 안 찍는다 · 쓴 파일은 남기고 git init 전)
//   ⑤ 대조 함수 · 부품(가짜 목록) ⑥ CLI 종료 코드
// ⚠️ 이 파일도 공개 트리 안 — 이 PC 의 경로 · 주소 · 이름을 넣지 않는다(위생 걸림은 주입한 가짜 팀 이름으로).
// 돌연변이 = npm run mutate -- export-public
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import {
  commitProblems,
  DEFAULT_MESSAGE,
  exportPublic,
  isInside,
  main,
  modeProblems,
  parseAuthor,
  parseBatch,
  verifyExport,
  type CommitInfo,
  type ExportOpts,
  type TreeEntry,
} from '../scripts/export-public';
import { exportMap, inPublicScope, trackedFiles } from '../scripts/export-manifest';
import type { Ctx } from '../scripts/hygiene-scan';

const ROOT = join(__dirname, '..');
// ① 은 이 저장소 HEAD 를 실제로 내보낸다 — 내보내기 원본(git 이 운영 노트 docs/claude 를 추적하는 개발 저장소)에서만 돈다.
// 공개 저장소(운영 노트가 있어도 추적 밖)에선 이름 바꾸기 원본(README.en.md)이 없어 건너뛴다 — export-manifest 시험의 SOURCE_ONLY 와 같은 신호.
const IS_SOURCE = trackedFiles(ROOT).some((f) => f.startsWith('docs/claude/'));
const tmp = mkdtempSync(join(os.tmpdir(), 'export-public-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
let seq = 0;
/** 아직 없는 자리(tmp 아래) */
const fresh = (name: string) => join(tmp, `${name}-${++seq}`);
const AUTHOR = 'Export Test <1+export-test@users.noreply.github.com>';

const run = (o: Partial<ExportOpts> & { out: string }) => {
  const lines: string[] = [];
  const code = exportPublic({ root: ROOT, commit: 'HEAD', author: AUTHOR, ...o }, { out: (s) => lines.push(s), err: (s) => lines.push(s) });
  return { code, text: lines.join('\n') };
};
const gitOut = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

/** 시험이 따로 읽는 트리(도구의 파서를 쓰지 않는다) — 경로 → 모드 · blob sha */
function tree(dir: string, rev = 'HEAD'): Map<string, { mode: string; sha: string }> {
  const m = new Map<string, { mode: string; sha: string }>();
  for (const rec of gitOut(dir, 'ls-tree', '-r', '-z', '--full-tree', rev).split('\0').filter(Boolean)) {
    const tab = rec.indexOf('\t');
    const [mode, , sha] = rec.slice(0, tab).split(' ');
    m.set(rec.slice(tab + 1), { mode, sha });
  }
  return m;
}
/** 내보낼 때 이름 바꾸기 — 시험은 따로 적는다(도구의 목록과 같은 결과여야) */
const RENAME: Record<string, string> = { 'README.en.md': 'README.md' };

/** 대조 여섯 + 커밋 · 원격 · 작업 트리 — 원본 저장소 srcDir 의 HEAD ↔ 새 저장소 out */
function assertExported(srcDir: string, out: string) {
  const src = tree(srcDir);
  const pub = [...src.keys()].filter(inPublicScope);
  const dst = tree(out);
  assert.equal(dst.size, pub.length, '파일 수 = 공개 목록 수');
  const wrong = pub.filter((p) => JSON.stringify(dst.get(RENAME[p] ?? p)) !== JSON.stringify(src.get(p)));
  assert.deepEqual(wrong, [], '원본 blob sha · 모드 = 새 커밋(이름 바꾸기 뒤 자리)');
  assert.ok(pub.some((p) => src.get(p)?.mode === '100755'), '실행 비트 파일이 공개 목록에 있어야 모드 대조가 빈 검사가 아니다');
  assert.deepEqual([...dst.keys()].filter((p) => /(^|\/)claude\.md$/i.test(p)), ['CLAUDE.md'], 'CLAUDE.md 는 루트 하나');
  assert.ok(src.has('CLAUDE.md'), '원본 루트에 CLAUDE.md(공개용 한 줄)가 있다');
  assert.equal(dst.get('CLAUDE.md')?.sha, src.get('CLAUDE.md')?.sha, 'CLAUDE.md = 원본 루트 CLAUDE.md 바이트');
  assert.equal(dst.get('README.md')?.sha, src.get('README.en.md')?.sha, 'README.md = README.en.md 바이트');
  assert.notEqual(dst.get('README.md')?.sha, src.get('README.md')?.sha, '옛 README.md 가 아니다');
  for (const re of [/^CLAUDE\.local\.md$/, /^docs\/claude\//, /^bridge\//, /^plugin\//]) {
    assert.ok([...src.keys()].some((p) => re.test(p)), `${re} — 원본에 있어야 빈 검사가 아니다`);
    assert.deepEqual([...dst.keys()].filter((p) => re.test(p)), [], String(re));
  }
  assert.equal(gitOut(out, 'rev-list', '--count', 'HEAD').trim(), '1', '커밋 하나');
  assert.equal(gitOut(out, 'log', '-1', '--format=%P|%an <%ae>|%cn <%ce>').trim(), `|${AUTHOR}|${AUTHOR}`, '부모 없음 · author = committer = --author');
  assert.equal(gitOut(out, 'symbolic-ref', 'HEAD').trim(), 'refs/heads/main');
  assert.equal(gitOut(out, 'remote').trim(), '', '원격 없음(push 하지 않는다)');
  assert.equal(gitOut(out, 'status', '--porcelain').trim(), '', '작업 트리 깨끗(이 PC 의 git 설정 그대로)');
}

// ─── 고정물 저장소(임시 · 이 PC 값 없음) ───────────────
const gitIn = (dir: string, args: string[], input?: string) =>
  execFileSync('git', ['-C', dir, '-c', 'user.email=t@t.local', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args], {
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
const BIN = Buffer.from([0xff, 0x00, 0xfe, 0x0d, 0x0a, 0x80]);
const BASE: Record<string, string | Buffer> = {
  'README.en.md': '# Hub\n\n**English** · [한국어](README.ko.md)\n',
  'README.ko.md': '# 허브\n',
  'README.md': '# 옛 한국어 판\n',
  'CLAUDE.md': '@AGENTS.md\n',
  'CLAUDE.local.md': '# 이 PC 운영 규칙\n',
  'AGENTS.md': '# Agents\n',
  'src/a.ts': 'export const a = 1;\n',
  'src/x/CLAUDE.md': '# 폴더 노트\n',
  'docs/README.md': '# Docs\n',
  'docs/claude/deploy.md': '# 운영 노트\n',
  'plugin/p/README.md': '# plugin\n',
  'bridge/b.cjs': '// bridge\n',
  'init.sh': '#!/bin/sh\necho hi\n',
  'test/crlf.txt': 'a\r\nb\r\n',
  'test/bin.dat': BIN,
};
/**
 * 고정물 저장소 — 파일을 먼저 더하고(core.autocrlf=false · 속성 없음 → CRLF 가 blob 에 그대로) 그 뒤 .gitattributes(`* text=auto eol=lf`
 * — 이 저장소와 같은 꼴)를 더해 커밋 하나 · init.sh 는 실행 비트 · link 를 주면 심볼릭 링크(120000) 항목도
 */
function makeRepo(files: Record<string, string | Buffer>, extra: { link?: string } = {}): string {
  const dir = fresh('repo');
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  execFileSync('git', ['init', '-q', '-b', 'dev', dir], { stdio: 'ignore' });
  gitIn(dir, ['add', '-A']);
  writeFileSync(join(dir, '.gitattributes'), '* text=auto eol=lf\n');
  gitIn(dir, ['add', '.gitattributes']);
  if ('init.sh' in files) gitIn(dir, ['update-index', '--chmod=+x', 'init.sh']);
  if (extra.link) {
    const sha = gitIn(dir, ['hash-object', '-w', '--stdin'], 'src/a.ts').trim();
    gitIn(dir, ['update-index', '--add', '--cacheinfo', `120000,${sha},${extra.link}`]);
  }
  gitIn(dir, ['commit', '-q', '-m', 'fixture']);
  return dir;
}

// ─── ① ───────────────────────────────────────────────
test('① 이 저장소 HEAD → 저장소 밖 임시 폴더 — 대조 여섯 · 커밋 하나 · author = committer · 원격 없음 · 작업 트리 깨끗', { skip: IS_SOURCE ? false : '공개 저장소 — 내보내기 원본(이름 바꾸기 전 파일)이 없다' }, () => {
  const out = fresh('head');
  const r = run({ out });
  assert.equal(r.code, 0, r.text);
  assertExported(ROOT, out);
  assert.equal(gitOut(out, 'log', '-1', '--format=%B').trim(), DEFAULT_MESSAGE, '기본 메시지');
  assert.match(DEFAULT_MESSAGE, /^[\x20-\x7e]+$/, '기본 메시지 = 영어 한 줄');
  assert.ok(r.text.includes(`✅ 새 커밋 ${gitOut(out, 'rev-parse', 'HEAD').trim()}`), r.text);
  assert.match(r.text, /^ {2}git push -u origin main$/m, 'push 는 안내만');
  assert.ok(!r.text.includes(out) && !r.text.includes(out.replace(/\\/g, '/')), '출력에 --out 절대 경로를 싣지 않는다');
});

// ─── ② ───────────────────────────────────────────────
test('② 거절(종료 2 · 아무것도 쓰지 않는다) — 저장소 안 out · 비어 있지 않은 out · noreply 아닌 author · 한글 메시지 · 커밋 · root · 인자', () => {
  const repo = makeRepo(BASE);
  const wt = fresh('wt');
  gitIn(repo, ['worktree', 'add', '-q', '--detach', wt]);
  const rej = (o: Partial<ExportOpts> & { out: string }, why: RegExp) => {
    const r = run({ root: repo, ...o });
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, why);
  };

  // 저장소 안 — 그 저장소 · 아래 폴더 · worktree 에서 본 체크아웃 · 본 체크아웃에서 worktree · 저장소 자신 · 대소문자(가리지 않는 OS)
  const inside: [string, string][] = [
    [repo, join(repo, 'pub')],
    [repo, join(repo, 'src', 'deep', 'pub')],
    [wt, join(repo, 'pub')],
    [repo, join(wt, 'pub')],
    [repo, repo],
  ];
  if (process.platform === 'win32') inside.push([repo, join(repo.toUpperCase(), 'pub')]);
  for (const [root, out] of inside) rej({ root, out }, /체크아웃 안이다/);
  assert.ok(!existsSync(join(repo, 'pub')) && !existsSync(join(wt, 'pub')) && !existsSync(join(repo, 'src', 'deep')), '저장소 안에 아무것도 만들지 않았다');

  // 비어 있지 않은 out · 파일인 out — 그대로 둔다
  const full = fresh('full');
  mkdirSync(full);
  writeFileSync(join(full, 'keep.txt'), 'x');
  rej({ out: full }, /비어 있지 않다/);
  assert.deepEqual(readdirSync(full), ['keep.txt']);
  const file = fresh('file');
  writeFileSync(file, 'x');
  rej({ out: file }, /폴더가 아니다/);

  // author — GitHub noreply 만(꼴 · 도메인 끝 · 이름)
  const out = fresh('never');
  for (const a of ['A <a@example.com>', 'A <a@evilusers.noreply.github.com>', 'A <a@users.noreply.github.com.example>', '<1+a@users.noreply.github.com>', 'A 1+a@users.noreply.github.com', ''])
    rej({ out, author: a }, /--author/);
  assert.deepEqual(parseAuthor('Jane Doe <12+jdoe@users.noreply.github.com>'), { name: 'Jane Doe', email: '12+jdoe@users.noreply.github.com' });
  assert.deepEqual(parseAuthor('jdoe <jdoe@Users.NoReply.GitHub.com>'), { name: 'jdoe', email: 'jdoe@Users.NoReply.GitHub.com' }, '도메인 대소문자');

  // 메시지 — 영어 · 비지 않게 · 읽을 수 있게
  const ko = join(tmp, 'msg-ko.txt');
  writeFileSync(ko, 'Initial commit\n\n공개 첫 커밋\n');
  rej({ out, messageFile: ko }, /한글/);
  const empty = join(tmp, 'msg-empty.txt');
  writeFileSync(empty, ' \r\n\n');
  rej({ out, messageFile: empty }, /비었다/);
  rej({ out, messageFile: join(tmp, 'no-such-msg.txt') }, /못 읽었다/);

  // 커밋 · root
  rej({ out, commit: 'no-such-rev' }, /--commit/);
  const plain = fresh('plain');
  mkdirSync(plain);
  rej({ out, root: plain }, /git 저장소가 아니다/);
  assert.ok(!existsSync(out), '거절하면 --out 을 만들지 않는다');

  // 인자(main · 같은 프로세스)
  const io = { out: () => undefined, err: () => undefined };
  assert.equal(main(['--out', out], io), 2, '--author 없음');
  assert.equal(main(['--author', AUTHOR], io), 2, '--out 없음');
  assert.equal(main(['--out', out, '--author', AUTHOR, '--bogus', 'x'], io), 2, '모르는 인자');
  assert.equal(main(['--out', out, '--author'], io), 2, '값 없음');
  assert.ok(!existsSync(out));
});

// ─── ③ ───────────────────────────────────────────────
test('③ 고정물 저장소 — 바이트 그대로(CRLF 로 든 blob · 바이너리 · 실행 비트) · 이름 바꾸기 · 빼는 것 · 메시지 파일', () => {
  const repo = makeRepo(BASE);
  assert.ok(gitOut(repo, 'cat-file', 'blob', 'HEAD:test/crlf.txt').includes('\r\n'), '고정물 blob 에 CRLF 가 있어야 빈 검사가 아니다');
  const out = fresh('fx');
  const msg = join(tmp, 'msg-en.txt');
  writeFileSync(msg, 'Initial public commit\r\n\r\nWhy: publish the hub as open source.\r\n\r\n');
  const r = run({ root: repo, out, messageFile: msg });
  assert.equal(r.code, 0, r.text);
  assertExported(repo, out);
  assert.deepEqual(readFileSync(join(out, 'test', 'bin.dat')), BIN, '바이너리 바이트 그대로');
  assert.equal(readFileSync(join(out, 'test', 'crlf.txt'), 'latin1'), 'a\r\nb\r\n', 'CRLF 그대로(작업 트리)');
  assert.equal(tree(out).get('init.sh')?.mode, '100755', '실행 비트');
  assert.equal(gitOut(out, 'log', '-1', '--format=%B'), 'Initial public commit\n\nWhy: publish the hub as open source.\n\n', '메시지 = 줄바꿈 LF · 끝 공백 없이');
  assert.match(r.text, /공개 목록 \d+\(이름 바꾸기 1 · 실행 비트 1\)/);
  assert.match(r.text, /위생: 글 \d+ · 바이너리 1\(이 PC 규칙만\) · 걸림 0/);
});

// ─── ④ ───────────────────────────────────────────────
test('④ 멈춤(종료 1 · 커밋 전) — 심볼릭 링크 · 이름 바꾸기 원본 없음 · 공개 밖 링크 · 위생 걸림(파일 · 커밋 메시지 · 값은 안 찍는다)', () => {
  // 심볼릭 링크(120000) — 쓰기 전에
  let out = fresh('link');
  let r = run({ root: makeRepo(BASE, { link: 'src/link' }), out });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /src\/link — 모드 120000\(blob\)/);
  assert.ok(!existsSync(out), '쓰기 전에 멈춘다');

  // 이름 바꾸기 원본 없음 — 쓰기 전에
  const noEn = Object.fromEntries(Object.entries(BASE).filter(([k]) => k !== 'README.en.md'));
  r = run({ root: makeRepo(noEn), out: (out = fresh('noen')) });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /README\.en\.md — 이름 바꾸기 원본인데 공개 트리에 없다/);
  assert.ok(!existsSync(out), '쓰기 전에 멈춘다');

  // 공개 .md 가 공개 밖(운영 노트)을 가리킨다 — 쓰기 전에
  r = run({ root: makeRepo({ ...BASE, 'docs/README.md': '[ops](claude/deploy.md)\n' }), out: (out = fresh('lnk')) });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /docs\/README\.md — 링크 claude\/deploy\.md 가 공개 저장소 밖을 가리킨다/);
  assert.ok(!existsSync(out), '쓰기 전에 멈춘다');

  // 위생 — 주입한 규칙(이 PC 값이 아니다): 다른 팀 이름 하나 · `-` 와 `_` 는 같게
  const team = ['zq', 'fixture', 'team'].join('-');
  const ctx = (): Ctx => ({ ownBands: [], ownDirs: [], hostname: null, teamNames: [team], teamSource: 'db' });
  const said = /zq.fixture.team/i;
  r = run({ root: makeRepo({ ...BASE, 'src/b.ts': `// ${team.replace(/-/g, '_')} 설정\n` }), out: (out = fresh('leak')), ctx });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /🔴 위생 src\/b\.ts:1 team-name/);
  assert.ok(!said.test(r.text), '걸린 값을 찍었다');
  assert.ok(existsSync(join(out, 'src', 'b.ts')), '쓴 파일은 남긴다');
  assert.ok(!existsSync(join(out, '.git')), 'git init 전에 멈춘다(커밋 없음)');

  const msg = join(tmp, 'msg-team.txt');
  writeFileSync(msg, `Add ${team} support\n`);
  r = run({ root: makeRepo(BASE), out: (out = fresh('msg')), ctx, messageFile: msg });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /🔴 위생 \(커밋 메시지\):1 team-name/);
  assert.ok(!said.test(r.text), '걸린 값을 찍었다');
  assert.ok(!existsSync(join(out, '.git')), 'git init 전에 멈춘다(커밋 없음)');
});

// ─── ⑤ ───────────────────────────────────────────────
test('⑤ 대조 · 부품 — verifyExport(바이트 · 모드 · 빠짐 · 남음 · 빼는 자리 · 이름 바꾸기 바이트) · commitProblems · modeProblems · isInside · parseBatch', () => {
  const E = (path: string, c: string, mode = '100644'): TreeEntry => ({ path, sha: c.repeat(40), mode, type: 'blob' });
  const src = [E('README.en.md', 'e'), E('CLAUDE.md', 'c'), E('src/a.ts', 'a'), E('init.sh', '1', '100755')];
  const { map } = exportMap(src.map((e) => e.path));
  const good = [E('README.md', 'e'), E('CLAUDE.md', 'c'), E('src/a.ts', 'a'), E('init.sh', '1', '100755')];
  assert.deepEqual(verifyExport(src, map, good), []);
  const has = (dst: TreeEntry[], re: RegExp, why: string, s = src, m = map) => {
    const p = verifyExport(s, m, dst);
    assert.ok(p.some((x) => re.test(x)), `${why}: ${p.join(' | ')}`);
  };
  const swap = (path: string, e: Partial<TreeEntry>) => good.map((x) => (x.path === path ? { ...x, ...e } : x));
  has(swap('src/a.ts', { sha: 'b'.repeat(40) }), /^src\/a\.ts — 바이트가 다르다/, '바이트');
  has(swap('init.sh', { mode: '100644' }), /^init\.sh — 모드가 다르다\(100755 → 100644\)/, '실행 비트');
  has(good.filter((e) => e.path !== 'src/a.ts'), /^src\/a\.ts — 새 커밋에 없다/, '빠짐');
  has([...good, E('src/extra.ts', 'f')], /^src\/extra\.ts — 공개 목록에 없는 파일/, '남음');
  // 빼는 자리 — 목록(범위)이 새도 따로 잡는다: 원본 목록에 들어 그대로 옮겨진 경우
  for (const p of ['CLAUDE.local.md', 'docs/claude/x.md', 'bridge/a.cjs', 'plugin/p/x.md', 'src/x/CLAUDE.md']) {
    const s2 = [...src, E(p, 'f')];
    const p2 = verifyExport(s2, exportMap(s2.map((e) => e.path)).map, [...good, E(p, 'f')]);
    assert.equal(p2.length, 1, `${p}: ${p2.join(' | ')}`);
    assert.match(p2[0], /— 새 커밋에 1개\(0 이어야\)/, p);
  }
  // 이름 바꾸기 바이트 — 목록이 이름을 안 바꿔도 따로 잡는다
  const noRename = src.map((e) => ({ from: e.path, to: e.path }));
  const p3 = verifyExport(src, noRename, src);
  assert.deepEqual(p3.map((x) => x.split(' — ')[0]), ['README.md'], p3.join(' | '));
  // 루트 CLAUDE.md(공개용 한 줄) — 원본 · 새 트리에 있어야(목록 · 새 트리가 서로 맞아도)
  const noClaude = src.filter((e) => e.path !== 'CLAUDE.md');
  const p4 = verifyExport(noClaude, exportMap(noClaude.map((e) => e.path)).map, good.filter((e) => e.path !== 'CLAUDE.md'));
  assert.deepEqual(p4, ['CLAUDE.md — CLAUDE.md 의 바이트가 아니다(원본에 CLAUDE.md 가 없다)'], p4.join(' | '));

  const who = { name: 'A', email: '1+a@users.noreply.github.com' };
  const ok: CommitInfo = { commits: 1, parents: [], author: 'A <1+a@users.noreply.github.com>', committer: 'A <1+a@users.noreply.github.com>' };
  assert.deepEqual(commitProblems(ok, who), []);
  assert.match(commitProblems({ ...ok, commits: 2 }, who).join(), /커밋이 2개다/);
  assert.match(commitProblems({ ...ok, parents: ['f'.repeat(40)] }, who).join(), /부모가 있다/);
  assert.match(commitProblems({ ...ok, author: 'B <b@b.example>' }, who).join(), /^author 가/);
  assert.match(commitProblems({ ...ok, committer: 'B <b@b.example>' }, who).join(), /^committer 가/);

  const modes = modeProblems([E('a', 'a'), E('b', 'b', '100755'), E('c', 'c', '120000'), { ...E('d', 'd', '160000'), type: 'commit' }, E('e', 'e', '100664')]);
  assert.deepEqual(modes.map((x) => x.split(' — ')[0]), ['c', 'd', 'e']);

  // 자리 견주기 — 자기 자신 · 아래 · 이름 앞부분만 같은 옆 폴더는 밖 · 대소문자를 안 가리는 OS 는 없는 꼬리도 대소문자 무시
  assert.equal(isInside(tmp, tmp), true);
  assert.equal(isInside(join(tmp, 'a', 'b'), join(tmp, 'a')), true);
  assert.equal(isInside(join(tmp, 'ab'), join(tmp, 'a')), false, '이름 앞부분만 같으면 밖');
  assert.equal(isInside(join(tmp, 'NoSuch', 'x'), join(tmp, 'nosuch')), process.platform === 'win32' || process.platform === 'darwin', '대소문자');

  const [s1, s2] = ['1'.repeat(40), '2'.repeat(40)];
  const got = parseBatch(Buffer.concat([Buffer.from(`${s1} blob 3\n`), Buffer.from([0x00, 0x0a, 0xff]), Buffer.from(`\n${s2} blob 0\n\n`)]));
  assert.deepEqual([...got.keys()], [s1, s2]);
  assert.deepEqual(got.get(s1), Buffer.from([0x00, 0x0a, 0xff]), '본문 안 LF · NUL 그대로');
  assert.equal(got.get(s2)?.length, 0);
  assert.throws(() => parseBatch(Buffer.from(`${s1} blob 5\nab\n`)), /잘렸다/);
  assert.throws(() => parseBatch(Buffer.from(`${s1} missing\n`)), /blob 이 아니다/);
});

// ─── ⑥ ───────────────────────────────────────────────
const tsx = join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = (...args: string[]) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [tsx, join(ROOT, 'scripts', 'export-public.ts'), ...args], { cwd: ROOT, encoding: 'utf8', env });
  return { status: r.status, all: r.stdout + r.stderr };
};

test('⑥ CLI — 종료 코드 그대로(0 만듦 · 1 멈춤 · 2 사용법)', () => {
  assert.equal(cli('--out', fresh('cli-x')).status, 2, '--author 없음');
  const out = fresh('cli');
  const ok = cli('--root', makeRepo(BASE), '--out', out, '--author', AUTHOR, '--commit', 'HEAD');
  assert.equal(ok.status, 0, ok.all);
  assert.match(ok.all, /✅ 새 커밋 [0-9a-f]{40} /);
  assert.equal(gitOut(out, 'rev-list', '--count', 'HEAD').trim(), '1');
  const stop = cli('--root', makeRepo(BASE, { link: 'src/link' }), '--out', fresh('cli-link'), '--author', AUTHOR);
  assert.equal(stop.status, 1, stop.all);
});
