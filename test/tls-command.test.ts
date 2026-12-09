// 인증서 만들기 명령의 글 한 곳(src/util/tls-command.ts · 12-02 · 인계 #1425 남은 것 · 소유자 "네, 6번 고침")
//   ① 두 갈래의 글 — 저장소(tsx · 실행 폴더) = 옛 글 그대로(바이트까지) · 꾸러미 = tools/make-hub-tls.cjs + node install.cjs --relaunch
//   ② 게이트 — src · hub-ui/src 의 코드 줄(주석 빼고)에 명령 글자 `scripts/make-hub-tls.ts` · `tools/make-hub-tls.cjs` 가 tls-command.ts 밖에 없다
//      (hub-ui 는 tlsCmd 를 안 주는 옛 허브 대비 authClient.ts 의 기본값 한 줄만 — 다른 곳에 다시 적으면 꾸러미 갈래를 잃는다 · 12-02 전 글 열 곳이 그랬다)
//   ③ 읽는 곳이 실제로 읽는다(gate · login ko · en · setup ko · en · help-login ko · en · hub-tls · /auth/me · 대시보드 셋)
//   ④ /auth/me 가 tlsCmd 를 싣는다 · hub-tls 경고 글 = 이 프로세스의 글(저장소 갈래)
// 꾸러미 판의 실제 값(묶은 hub.cjs 의 /auth/me tlsCmd)은 test/package-build.test.ts ③ 이 진짜로 띄워 본다.
import './setup-testdb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { TLS_CMD, tlsCmdText } from '../src/util/tls-command';
import { meRequest } from '../src/auth/login';
import { describeHubTls } from '../src/util/hub-tls';

const REPO = path.resolve(__dirname, '..');
const rel = (p: string) => path.relative(REPO, p).split(path.sep).join('/');
const LITERAL = /scripts\/make-hub-tls\.ts|tools\/make-hub-tls\.cjs/;

test('① 두 갈래의 글 · 저장소 갈래 = 옛 글 그대로 · tsx 는 꾸러미가 아니다', () => {
  assert.deepEqual(tlsCmdText(false), {
    script: 'scripts/make-hub-tls.ts',
    cmd: 'npx tsx scripts/make-hub-tls.ts',
    reload: 'bash scripts/deploy-live.sh <라이브 커밋> --restart · hub-ui 다시 띄우기',
  });
  assert.deepEqual(tlsCmdText(true), {
    script: 'tools/make-hub-tls.cjs',
    cmd: 'node tools/make-hub-tls.cjs',
    reload: '꾸러미 폴더에서 node install.cjs --relaunch · 대시보드도 같이 다시 뜬다',
  });
  assert.ok(!/deploy-live|scripts\/|tsx/.test(JSON.stringify(tlsCmdText(true))), '꾸러미 갈래가 꾸러미에 없는 것(배포 · scripts · tsx)을 가리킨다');
  assert.deepEqual(TLS_CMD, tlsCmdText(false), 'tsx 로 돈 이 시험은 꾸러미가 아니다(__HUB_PACKAGE__ 는 묶을 때만)');
});

/** 주석 줄 · 줄 끝 주석을 뺀 코드 줄(test/reset-command.test.ts 와 같은 셈) */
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
function walk(d: string, ext: RegExp, files: string[] = []): string[] {
  for (const n of readdirSync(d)) {
    const p = path.join(d, n);
    if (statSync(p).isDirectory()) walk(p, ext, files);
    else if (ext.test(n)) files.push(p);
  }
  return files;
}

test('② 명령 글자는 tls-command.ts 한 곳 — src · hub-ui/src 의 코드 줄(대시보드는 옛 허브 기본값 한 줄)', () => {
  const src = walk(path.join(REPO, 'src'), /\.ts$/);
  const ui = walk(path.join(REPO, 'hub-ui', 'src'), /\.tsx?$/);
  assert.ok(src.length > 100 && ui.length > 50, `훑은 파일 src ${src.length} · hub-ui ${ui.length} — 너무 적다(자리가 바뀌었나)`);
  const hits: string[] = [];
  for (const f of [...src, ...ui]) {
    if (rel(f) === 'src/util/tls-command.ts') continue;
    for (const { n, line } of codeLines(f)) if (LITERAL.test(line)) hits.push(`${rel(f)}:${n}`);
  }
  assert.equal(hits.length, 1, `인증서 명령을 글자로 다시 적었다 — TLS_CMD(src/util/tls-command.ts) · 대시보드는 tlsCmdOf 를 쓴다:\n${hits.join('\n')}`);
  assert.match(hits[0], /^hub-ui\/src\/auth\/authClient\.ts:\d+$/, '대시보드의 한 줄 = authClient 의 옛 허브 기본값');
});

test('③ 읽는 곳이 실제로 읽는다', () => {
  const src = (p: string) => readFileSync(path.join(REPO, p), 'utf8');
  const want: [string, RegExp[]][] = [
    ['src/auth/login-guide.ts', [/인증서를 만들고\(\$\{TLS_CMD\.cmd\}\) 다시 띄우세요/]],
    ['src/i18n/en/rest.ts', [/인증서를 만들고\(\{0\}\) 다시 띄우세요":/, /on the hub PC \(\{0\}\) and restart"/]],
    ['src/auth/login.ts', [/허브 PC 에서 \$\{TLS_CMD\.cmd\} 로 인증서를/, /create a certificate with \$\{TLS_CMD\.cmd\} and restart/, /tlsCmd: TLS_CMD\.cmd/]],
    ['src/auth/setup.ts', [/허브 PC 에서 <code>\$\{TLS_CMD\.cmd\}<\/code> 로 인증서를/, /create a certificate with <code>\$\{TLS_CMD\.cmd\}<\/code>/]],
    ['src/auth/help-login.ts', [/인증서를 만든 뒤\(\$\{TLS_CMD\.cmd\}\)부터다/]],
    ['src/auth/help-login-en.ts', [/certificate on the hub PC \(\$\{TLS_CMD\.cmd\}\)/]],
    ['src/util/hub-tls.ts', [/모두 치우기 · \$\{TLS_CMD\.cmd\}\)/, /\(\$\{TLS_CMD\.script\} --renew-server\)/, /const RELOAD = TLS_CMD\.reload;/, /허브 PC 에서 \$\{TLS_CMD\.cmd\} --force/, /HTTPS 로 띄우려면 허브 PC 에서 \$\{TLS_CMD\.cmd\}`/]],
    ['hub-ui/src/auth/authClient.ts', [/return \{ kind: 'https', cmd: tlsCmdOf\(s\) \}/, /tlsCmd: typeof r\.data\.tlsCmd === 'string'/]],
    ['hub-ui/src/auth/AuthGate.tsx', [/cmd: <code>\{tlsCmdOf\(s\)\}<\/code>/]],
    ['hub-ui/src/auth/SetupBanner.tsx', [/cmd: <code>\{notice\.cmd\}<\/code>/]],
    ['hub-ui/src/start/GettingStarted.tsx', [/tlsCmd=\{tlsCmdOf\(auth\)\}/, /cmd: <Code>\{p\.tlsCmd\}<\/Code>/]],
  ];
  for (const [f, res] of want) for (const re of res) assert.match(src(f), re, `${f} 가 ${re} 를 안 쓴다`);
});

test('④ /auth/me 가 tlsCmd 를 싣는다(모드와 상관없이) · hub-tls 기동 줄 = 이 프로세스의 글', () => {
  const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } } as unknown as Parameters<typeof meRequest>[0];
  for (const mode of ['off', 'https_required'] as const) {
    const r = meRequest(req, mode);
    assert.equal(r.status, 200);
    assert.equal((r.body as { tlsCmd?: string }).tlsCmd, TLS_CMD.cmd, `${mode} 의 /auth/me 에 tlsCmd 가 없다`);
  }
  assert.ok(describeHubTls(null, 'X:/tls').endsWith(`HTTPS 로 띄우려면 허브 PC 에서 ${TLS_CMD.cmd}`));
});
