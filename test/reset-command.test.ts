// 다시 정하기 명령 글 한 곳(src/auth/reset-command.ts · 12-02 실기기 ④ 뒤 · 소유자 "네, 고침")
//   ① 두 갈래의 글 — 꾸러미 = 꾸러미 폴더의 node tools/auth-reset.cjs · 그 밖 = 옛 글 그대로(npx tsx scripts/auth-reset.ts · 허브 PC 에서 · 저장소 폴더)
//      · 이 프로세스(tsx)는 꾸러미가 아니다 → RESET = 옛 글
//   ② 게이트 — src · scripts/auth-reset.ts 의 코드 줄(주석 빼고)에 명령 글자 `scripts/auth-reset.ts` · `tools/auth-reset.cjs` 가 reset-command.ts 밖에 없다
//      (다른 곳에 다시 적으면 꾸러미 갈래를 잃는다 — 12-02 전 글 여섯 곳이 그랬다)
//   ③ 읽는 곳이 실제로 읽는다(help-login ko · en · setup · log-events · auth-reset 사용법)
// 꾸러미 판의 실제 글(묶은 hub.cjs 의 /help/login · tools/auth-reset.cjs 사용법)은 test/package-build.test.ts ③ 이 진짜로 띄워 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { RESET, resetText } from '../src/auth/reset-command';

const REPO = path.resolve(__dirname, '..');
const rel = (p: string) => path.relative(REPO, p).split(path.sep).join('/');

test('① 두 갈래의 글 · tsx 는 꾸러미가 아니다', () => {
  assert.deepEqual(resetText(false), {
    cmd: 'npx tsx scripts/auth-reset.ts',
    folderKo: '저장소 폴더',
    folderEn: 'the repository folder',
    atKo: '허브 PC 에서',
    atEn: 'on the hub PC',
  });
  assert.deepEqual(resetText(true), {
    cmd: 'node tools/auth-reset.cjs',
    folderKo: '꾸러미 폴더',
    folderEn: 'the package folder',
    atKo: '허브 PC 의 꾸러미 폴더에서',
    atEn: 'in the package folder on the hub PC',
  });
  assert.deepEqual(RESET, resetText(false), 'tsx 로 돈 이 시험은 꾸러미가 아니다(__HUB_PACKAGE__ 는 묶을 때만)');
});

/** 주석 줄 · 줄 끝 주석을 뺀 코드 줄 */
function codeLines(file: string): { n: number; line: string }[] {
  const out: { n: number; line: string }[] = [];
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((raw, i) => {
      const t = raw.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      out.push({ n: i + 1, line: raw.replace(/\s\/\/\s.*$/, '') });
    });
  return out;
}

test('② 명령 글자는 reset-command.ts 한 곳 — src · scripts/auth-reset.ts 의 코드 줄', () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.ts$/.test(n)) files.push(p);
    }
  };
  walk(path.join(REPO, 'src'));
  files.push(path.join(REPO, 'scripts', 'auth-reset.ts'));
  assert.ok(files.length > 100, `훑은 파일 ${files.length} — 너무 적다(자리가 바뀌었나)`);
  const hits: string[] = [];
  for (const f of files) {
    if (rel(f) === 'src/auth/reset-command.ts') continue;
    for (const { n, line } of codeLines(f)) if (/scripts\/auth-reset\.ts|tools\/auth-reset\.cjs/.test(line)) hits.push(`${rel(f)}:${n}`);
  }
  assert.deepEqual(hits, [], '다시 정하기 명령을 글자로 다시 적었다 — RESET(src/auth/reset-command.ts)을 쓴다');
});

test('③ 읽는 곳이 실제로 읽는다', () => {
  const src = (p: string) => readFileSync(path.join(REPO, p), 'utf8');
  const want: [string, RegExp[]][] = [
    ['src/auth/help-login.ts', [/\$\{RESET\.folderKo\}에서/, /\$\{RESET\.cmd\} --list/, /\$\{RESET\.cmd\} &lt;ID&gt; --all/]],
    ['src/auth/help-login-en.ts', [/in \$\{RESET\.folderEn\}/, /\$\{RESET\.cmd\} --list/]],
    ['src/auth/setup.ts', [/\$\{RESET\.atKo\} <code>\$\{RESET\.cmd\}/, /<code>\$\{RESET\.cmd\} &lt;ID&gt;<\/code> \$\{RESET\.atEn\}/]],
    ['src/util/log-events.ts', [/\$\{RESET\.atKo\} \$\{RESET\.cmd\} <ID>/]],
    ['scripts/auth-reset.ts', [/사용법: \$\{RESET\.cmd\} --list/]],
  ];
  for (const [f, res] of want) for (const re of res) assert.match(src(f), re, `${f} 가 ${re} 를 안 쓴다`);
});
