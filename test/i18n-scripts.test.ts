// 다국어 3단계 첫 묶음(B1 · B2 작은 스크립트 셋 · B3 · 11-24 · 기획 리포트 hub-i18n-plan · docs/claude/i18n.md "3단계") — 허브가 권하는 스크립트의 글 언어.
//   ① 목록(GET /scripts) = 요청 언어(?lang= › Accept-Language › 허브 언어) — 한국어는 예전 글 그대로 · 영어는 한글 0 · 항목의 url · bytes · sha256 =
//      그 url 로 받은 바이트(언어마다 · 본문은 Accept-Language 를 안 본다) · url 은 허브 언어가 아닐 때만 ?lang= · 모르는 ?lang= 는 무시
//   ② 본문(GET /scripts/:file) = ?lang=ko|en › 허브 언어(Accept-Language 는 안 본다) — 언어 자리(__HUB_LANG__)가 바뀐다 · 허브 en 이면 영어
//   ③ 돌려 보기 — 받은 언어로 찍는다 · HUB_SCRIPT_LANG 이 이긴다(셋 모두) · 한국어 · 영어 모두 종료 코드 같음 · 영어 판 표준 오류에 한글 0
//   ④ 자리표가 안 바뀐 사본(저장소 원본 · 플러그인 사본) = 영어 · HUB_SCRIPT_LANG=ko 면 한국어
//   ⑤ 기계가 읽는 줄(태그 · 시각 · [상태 코드] · 칸)은 두 언어에서 같다 — wait-inbox 표준 출력 · run-on-machine 알림 줄(가짜 허브)
//   ⑥ 둘째 묶음 — 설정 스크립트 둘(sh · ps1)의 언어 자리 · 받는 명령의 언어(평문 안내 · /help/login · 그때만 따옴표) · 명령이 실제로 그 본문을 받는다
// 돌연변이 = npm run mutate -- i18n-p3-scripts
// ⚠️ 스크립트는 비동기 spawn 으로 돌린다(가짜 허브가 이 프로세스 안에 떠 있다 — spawnSync 면 응답을 못 한다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { devOnly } from './_public-export';
import { buildApiApp } from '../src/api/index';
import { hostPolicy } from '../src/util/host-check';
import {
  AGENT_SCRIPTS,
  HUB_LANG_TOKEN,
  MACHINE_ID_SCRIPT,
  RUN_ON_MACHINE_SCRIPT,
  SETUP_TLS_PS1,
  SETUP_TLS_SH,
  WAIT_INBOX_SCRIPT,
} from '../src/agent-scripts/catalog';
import { setHubLangForTest } from '../src/i18n/lang';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { httpsGuide } from '../src/util/https-guide';
import { helpLoginHtml, setupCommands } from '../src/auth/help-login';

const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
/** note · say 짝을 쓰는 작은 스크립트(첫 묶음 셋 — 설정 스크립트 둘은 ⑥ · test/setup-hub-tls*.test.ts) */
const SMALL = [MACHINE_ID_SCRIPT, WAIT_INBOX_SCRIPT, RUN_ON_MACHINE_SCRIPT];
const SRC = (f: string) => join(process.cwd(), 'src', 'agent-scripts', f);
const PLUGIN = (f: string) => join(process.cwd(), 'plugin', 'lan-agent-hub', 'scripts', f);

let app: FastifyInstance;
let HOST = '';

interface Run {
  code: number | null;
  out: string;
  err: string;
}
function runBash(file: string, args: string[], env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const p = spawn(BASH, [posix(file), ...args], { env: { ...process.env, HUB: '', ...env } });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const killer = setTimeout(() => {
      if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
      else p.kill('SIGKILL');
    }, 60_000);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      resolve({ code, out: out.trim(), err: err.trim() });
    });
  });
}

/** 명령 하나를 비동기로(cwd 에서) — 이 프로세스 안의 서버가 응답할 수 있게 · 60초면 나무째 끈다 */
function runIn(cmd: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true, env: { ...process.env, HUB: '', ...env } });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const killer = setTimeout(() => {
      if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
      else p.kill('SIGKILL');
    }, 60_000);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      resolve({ code, out: out.trim(), err: err.trim() });
    });
  });
}

async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

interface Index {
  how: string;
  lang: string;
  scripts: Array<{ file: string; summary: string; usage: string; requires: string[]; exitCodes: Record<string, string>; url: string; bytes: number; sha256: string }>;
}
async function list(q = '', headers: Record<string, string> = {}) {
  const res = await app.inject({ method: 'GET', url: `/scripts${q}`, headers: { host: HOST, ...headers } });
  assert.equal(res.statusCode, 200, res.body);
  return { res, idx: res.json() as Index };
}
async function body(path: string, headers: Record<string, string> = {}) {
  const res = await app.inject({ method: 'GET', url: path, headers: { host: HOST, ...headers } });
  assert.equal(res.statusCode, 200, `${path}: ${res.body.slice(0, 200)}`);
  return res.body;
}
/** 목록의 url 마다 받아 bytes · sha256 대조 — 머리 없이 · 반대 언어의 Accept-Language 로도(본문은 그 머리를 안 본다) */
async function assertChecksums(idx: Index) {
  assert.ok(idx.scripts.length >= SMALL.length);
  for (const s of idx.scripts) {
    const u = new URL(s.url);
    for (const al of [undefined, 'en', 'ko']) {
      const got = await body(u.pathname + u.search, al ? { 'accept-language': al } : {});
      assert.equal(sha(got), s.sha256, `${s.url} (Accept-Language ${al ?? '없음'}) — 목록의 sha256 ≠ 받은 본문`);
      assert.equal(Buffer.byteLength(got, 'utf8'), s.bytes, `${s.url} bytes`);
    }
  }
}
/** 받은 본문을 파일로 */
async function fetched(file: string, q = ''): Promise<string> {
  const text = await body(`/scripts/${file}${q}`);
  const f = join(TEST_TMP_DIR, `i18n-${q.replace(/[^a-z]/g, '') || 'def'}-${file}`);
  writeFileSync(f, text);
  return f;
}
/** 알림 줄의 머리 — `<태그> HH:MM:SS` 만(사람이 읽는 줄은 빠진다) */
const tags = (s: string) =>
  s
    .split('\n')
    .map((l) => /^([A-Z][A-Z_]+) \d\d:\d\d:\d\d /.exec(l)?.[1])
    .filter((x): x is string => Boolean(x));

before(async () => {
  app = await buildApiApp({ hostPolicy: hostPolicy({ tls: false, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'hub.test' } }) });
  await app.ready();
  HOST = 'hub.test:4001';
});
after(async () => {
  await app?.close();
});

describe('① 목록 GET /scripts — 요청 언어 · 체크섬 = 받은 바이트', () => {
  test('머리 없음(허브 ko) = 한국어 · lang=ko · url 에 ?lang 없음 · 한국어 글은 예전 그대로(AGENT_SCRIPTS)', async () => {
    const { res, idx } = await list();
    assert.equal(idx.lang, 'ko');
    assert.ok(HANGUL.test(idx.how));
    for (const s of idx.scripts) {
      assert.ok(!s.url.includes('?'), s.url);
      const ko = AGENT_SCRIPTS.find((x) => x.file === s.file)!;
      assert.deepEqual({ summary: s.summary, usage: s.usage, requires: s.requires, exitCodes: s.exitCodes }, { summary: ko.summary, usage: ko.usage, requires: ko.requires, exitCodes: ko.exitCodes });
    }
    assert.match(String(res.headers.vary), /Accept-Language/i);
    await assertChecksums(idx);
  });

  test('Accept-Language: en = 영어(한글 0) · lang=en · url 에 ?lang=en · 체크섬 = 그 url 의 영어 본문', async () => {
    const ko = await list();
    const { res, idx } = await list('', { 'accept-language': 'en-US,en;q=0.9' });
    assert.equal(idx.lang, 'en');
    assert.ok(!HANGUL.test(res.body), `영어 목록에 한글: ${res.body.match(/.{0,40}[\uAC00-\uD7AF].{0,40}/)?.[0]}`);
    for (const s of idx.scripts) assert.ok(s.url.endsWith(`/scripts/${s.file}?lang=en`), s.url);
    assert.notEqual(res.headers.etag, ko.res.headers.etag, '언어가 다르면 ETag 도 다르다(본문 해시)');
    const small = idx.scripts.filter((s) => SMALL.includes(s.file));
    for (const s of small) assert.notEqual(s.sha256, ko.idx.scripts.find((x) => x.file === s.file)!.sha256, `${s.file}: 언어마다 본문이 다르다`);
    await assertChecksums(idx);
  });

  test('?lang= 가 이긴다(머리보다) · 모르는 값은 무시(요청 언어) · 대소문자 · 공백', async () => {
    const q = await list('?lang=en');
    assert.equal(q.idx.lang, 'en');
    assert.ok(!HANGUL.test(q.res.body), '?lang=en 이면 글도 영어');
    await assertChecksums(q.idx);
    const back = await list('?lang=ko', { 'accept-language': 'en' });
    assert.equal(back.idx.lang, 'ko');
    assert.ok(HANGUL.test(back.idx.scripts[0].summary));
    for (const v of ['xx', 'en-US', '', 'english']) {
      const r = await list(`?lang=${encodeURIComponent(v)}`);
      assert.equal(r.idx.lang, 'ko', `?lang=${v} — 무시하고 요청 언어(머리 없음 = 허브 ko)`);
      for (const s of r.idx.scripts) assert.ok(!s.url.includes('?'), s.url);
    }
    assert.equal((await list('?lang=%20EN%20')).idx.lang, 'en');
  });

  test('허브 en — 머리 없음 = 영어 · url 에 ?lang 없음 · Accept-Language: ko = 한국어 · url 에 ?lang=ko', async () => {
    const restore = setHubLangForTest('en');
    try {
      const en = await list();
      assert.equal(en.idx.lang, 'en');
      assert.ok(!HANGUL.test(en.res.body));
      for (const s of en.idx.scripts) assert.ok(!s.url.includes('?'), s.url);
      await assertChecksums(en.idx);
      const ko = await list('', { 'accept-language': 'ko' });
      assert.equal(ko.idx.lang, 'ko');
      for (const s of ko.idx.scripts) assert.ok(s.url.endsWith('?lang=ko'), s.url);
      await assertChecksums(ko.idx);
    } finally {
      restore();
    }
  });
});

describe('② 본문 GET /scripts/:file — ?lang › 허브 언어 · Accept-Language 는 안 본다', () => {
  test('언어 자리가 바뀐다 — 기본 ko · ?lang=en · 모르는 값 무시 · 브라우저 머리는 안 본다', async () => {
    for (const f of SMALL) {
      assert.ok(readFileSync(SRC(f), 'utf8').includes(`MSG_LANG='${HUB_LANG_TOKEN}'`), `${f}: 원본에 언어 자리`);
      const ko = await body(`/scripts/${f}`);
      assert.ok(ko.includes("MSG_LANG='ko'") && !ko.includes(HUB_LANG_TOKEN), `${f}: 기본 = 허브 언어(ko)`);
      assert.ok((await body(`/scripts/${f}?lang=en`)).includes("MSG_LANG='en'"), `${f}: ?lang=en`);
      assert.ok((await body(`/scripts/${f}?lang=EN`)).includes("MSG_LANG='en'"), `${f}: ?lang=EN`);
      assert.equal(await body(`/scripts/${f}?lang=xx`), ko, `${f}: 모르는 ?lang 은 무시`);
      assert.equal(await body(`/scripts/${f}`, { 'accept-language': 'en' }), ko, `${f}: Accept-Language 는 셸 글을 정하지 않는다`);
    }
  });

  test('허브 en — ?lang 없으면 영어 · ?lang=ko 면 한국어', async () => {
    const restore = setHubLangForTest('en');
    try {
      for (const f of SMALL) {
        assert.ok((await body(`/scripts/${f}`)).includes("MSG_LANG='en'"), `${f}: 허브 en`);
        assert.ok((await body(`/scripts/${f}?lang=ko`)).includes("MSG_LANG='ko'"), `${f}: ?lang=ko`);
      }
    } finally {
      restore();
    }
  });
});

/** 사용법 오류를 내는 인자(허브 없이 바로 1) */
const BAD_ARGS: Record<string, string[]> = {
  [MACHINE_ID_SCRIPT]: ['x'],
  [WAIT_INBOX_SCRIPT]: [],
  [RUN_ON_MACHINE_SCRIPT]: [],
};

describe('③ 돌려 보기 — 받은 언어로 찍는다 · HUB_SCRIPT_LANG 이 이긴다', () => {
  for (const f of SMALL) {
    test(`${f} — 사용법 오류: ko = 사용: · en = Usage:(한글 0) · env 가 받은 언어를 이긴다 · 종료 코드 같음`, async () => {
      const ko = await fetched(f);
      const en = await fetched(f, '?lang=en');
      const cases: Array<[string, Record<string, string>, 'ko' | 'en']> = [
        [ko, {}, 'ko'],
        [en, {}, 'en'],
        [ko, { HUB_SCRIPT_LANG: 'en' }, 'en'],
        [en, { HUB_SCRIPT_LANG: 'ko' }, 'ko'],
        [en, { HUB_SCRIPT_LANG: 'KO' }, 'ko'],
        [ko, { HUB_SCRIPT_LANG: 'ja' }, 'ko'], // 모르는 값 = 받은 언어 그대로
      ];
      for (const [file, env, want] of cases) {
        const r = await runBash(file, BAD_ARGS[f], env);
        const at = `${f} ${JSON.stringify(env)} → ${JSON.stringify(r)}`;
        assert.equal(r.code, 1, at);
        if (want === 'ko') assert.ok(r.err.startsWith('사용:'), at);
        else {
          assert.ok(r.err.startsWith('Usage:'), at);
          assert.ok(!HANGUL.test(r.err), at);
        }
      }
    });
  }

  test('machine-id.sh — ID 를 못 읽으면 두 언어 모두 5 · 지문 0 · 영어는 한글 0', async () => {
    const env = { MACHINE_ID_OS: 'Linux', MACHINE_ID_FILES: '/no/such/machine-id' };
    const ko = await runBash(await fetched(MACHINE_ID_SCRIPT), [], env);
    const en = await runBash(await fetched(MACHINE_ID_SCRIPT, '?lang=en'), [], env);
    for (const r of [ko, en]) {
      assert.equal(r.code, 5, JSON.stringify(r));
      assert.equal(r.out, '');
    }
    assert.match(ko.err, /샌드박스/);
    assert.match(en.err, /Could not read the machine ID \(empty\)[\s\S]*sandbox/);
    assert.ok(!HANGUL.test(en.err), en.err);
  });

  test('wait-inbox.sh · run-on-machine.sh — HTTPS 인데 인증서 파일 없음: 두 언어 모두 1 · 영어는 한글 0', async () => {
    const env = { HUB: 'https://127.0.0.1:9', HUB_CA: posix(join(TEST_TMP_DIR, 'no-such-ca.pem')) };
    const args: Record<string, string[]> = { [WAIT_INBOX_SCRIPT]: ['a', '1', '1'], [RUN_ON_MACHINE_SCRIPT]: ['a', 'm', 'x', '5', '--', 'true'] };
    for (const f of [WAIT_INBOX_SCRIPT, RUN_ON_MACHINE_SCRIPT]) {
      const ko = await runBash(await fetched(f), args[f], env);
      const en = await runBash(await fetched(f, '?lang=en'), args[f], env);
      assert.equal(ko.code, 1, JSON.stringify(ko));
      assert.equal(en.code, 1, JSON.stringify(en));
      assert.match(ko.err, /인증서 파일이 없다/);
      assert.match(en.err, /certificate file is missing/);
      assert.ok(!HANGUL.test(en.err), en.err);
    }
  });
});

describe('④ 허브에서 안 받은 사본(자리표 그대로) = 영어', () => {
  // 설정 플러그인 사본(plugin/)은 개발 저장소에만 있다(공개 계획 #3466 1e — 공개 범위 밖) — 공개 내보내기면 사본 단언만 건너뛴다(까닭 = skip 글 ·
  // test/_public-export.ts · 개발 저장소에서 건너뛰지 않는다는 것은 test/public-export-skip.test.ts ③). 원본 단언은 어디서나 돈다.
  const pluginSkip = devOnly(process.cwd(), 'plugin/lan-agent-hub/scripts', '설정 플러그인 사본');
  const enKo = async (file: string, f: string) => {
    const en = await runBash(file, BAD_ARGS[f]);
    assert.equal(en.code, 1, JSON.stringify(en));
    assert.ok(en.err.startsWith('Usage:') && !HANGUL.test(en.err), `${file}: ${en.err}`);
    const ko = await runBash(file, BAD_ARGS[f], { HUB_SCRIPT_LANG: 'ko' });
    assert.ok(ko.err.startsWith('사용:'), `${file}: ${ko.err}`);
  };
  for (const f of SMALL) {
    test(`${f} — 저장소 원본 = 영어 · HUB_SCRIPT_LANG=ko 면 한국어`, async () => {
      await enKo(SRC(f), f);
    });
    test(`${f} — 플러그인 사본 = 원본(바이트) · 영어 · HUB_SCRIPT_LANG=ko 면 한국어`, { skip: pluginSkip }, async () => {
      assert.ok(readFileSync(PLUGIN(f)).equals(readFileSync(SRC(f))), `${f}: 플러그인 사본 = 원본(바이트)`);
      await enKo(PLUGIN(f), f);
    });
  }
  test('wait-inbox.sh 원본 — 허브 주소가 없다는 말도 영어(종료 1)', async () => {
    const r = await runBash(SRC(WAIT_INBOX_SCRIPT), ['a', '1', '1']);
    assert.equal(r.code, 1, JSON.stringify(r));
    assert.match(r.err, /^No hub address/);
  });
});

describe('⑤ 기계가 읽는 줄은 두 언어에서 같다', () => {
  test('wait-inbox.sh — 표준 출력 HUB_UNREACHABLE <시각> last=[000] 가 두 언어 모두 같은 꼴', async () => {
    const closed = await freePort();
    const env = { HUB: `http://127.0.0.1:${closed}`, WAIT_INBOX_MAX_FAILS: '1' };
    const outs: string[] = [];
    for (const q of ['', '?lang=en']) {
      const r = await runBash(await fetched(WAIT_INBOX_SCRIPT, q), ['a', '0.1', '30'], env);
      assert.equal(r.code, 3, JSON.stringify(r));
      outs.push(r.out.replace(/\d\d:\d\d:\d\d/, 'T'));
    }
    assert.equal(outs[0], 'HUB_UNREACHABLE T last=[000]');
    assert.equal(outs[1], outs[0]);
  });

  test('run-on-machine.sh — 가짜 허브: 잡힘 → 연장 401 → 끝: 태그 · [401] · claim= 같음 · 종료 6 · 이미 쥔 잠금 = 4 · 영어는 한글 0', async () => {
    // 가짜 허브 — 기계 m = 잡힘 · 연장은 늘 401(로그인 끝남) · 기계 dup = 이 ID 로 이미 쥔 잠금(already)
    const fake: Server = createServer((req, res) => {
      const url = String(req.url);
      req.resume();
      req.on('end', () => {
        const send = (code: number, o: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
        if (req.method === 'POST' && url === '/machines/m/claims') return send(200, { claimId: 'c-1', status: 'held', mode: 'x', position: 0 });
        if (req.method === 'POST' && url === '/machines/dup/claims') return send(200, { claimId: 'c-9', status: 'held', mode: 'x', already: true });
        if (req.method === 'POST' && url.endsWith('/extend')) return send(401, { error: 'login_required' });
        if (req.method === 'DELETE') return send(200, { released: true });
        send(404, { error: 'not_found' });
      });
    });
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
    try {
      const env = {
        HUB: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`,
        RUN_ON_MACHINE_EXTEND_S: '0',
        RUN_ON_MACHINE_EXTEND_RETRY_S: '0',
        RUN_ON_MACHINE_TICK_S: '0.2',
        RUN_ON_MACHINE_LOGIN_MARGIN_S: '99999', // 끝낼 때가 이미 지났다 — 첫 401 뒤 바로 끝낸다
        RUN_ON_MACHINE_KILL_GRACE_S: '1',
      };
      const runs: Record<string, Run> = {};
      const dups: Record<string, Run> = {};
      for (const [lang, q] of [['ko', ''], ['en', '?lang=en']] as const) {
        const file = await fetched(RUN_ON_MACHINE_SCRIPT, q);
        runs[lang] = await runBash(file, ['a', 'm', 'x', '5', '--', 'sleep', '8'], env);
        dups[lang] = await runBash(file, ['a', 'dup', 'x', '5', '--', 'true'], env);
      }
      for (const lang of ['ko', 'en']) {
        const r = runs[lang];
        assert.equal(r.code, 6, `${lang}: ${r.err}`);
        assert.deepEqual(tags(r.err), ['HELD', 'LOGIN_REQUIRED', 'LOCK_LOST'], `${lang}: ${r.err}`);
        assert.match(r.err, /^HELD \d\d:\d\d:\d\d m x claim=c-1$/m);
        assert.match(r.err, /^LOGIN_REQUIRED \d\d:\d\d:\d\d \[401\] /m);
        assert.match(r.err, /^LOCK_LOST \d\d:\d\d:\d\d \[401\] /m);
        assert.ok(r.err.includes('{"error":"login_required"}'), `${lang}: 허브 응답 그대로`);
        const d = dups[lang];
        assert.equal(d.code, 4, `${lang}: ${d.err}`);
        assert.deepEqual(tags(d.err), ['CLAIM_REFUSED'], `${lang}: ${d.err}`);
        assert.match(d.err, /claim=c-9 mode=x status=held/);
      }
      assert.ok(HANGUL.test(runs.ko.err) && HANGUL.test(dups.ko.err), '한국어 판은 한국어 글');
      assert.ok(!HANGUL.test(runs.en.err), `영어 판 표준 오류에 한글: ${runs.en.err}`);
      assert.ok(!HANGUL.test(dups.en.err), `영어 판 표준 오류에 한글: ${dups.en.err}`);
      assert.match(runs.en.err, /sign-in did not resume before the lease end \(\d\d:\d\d:\d\d\)/);
      assert.match(dups.en.err, /neither runs nor releases/);
    } finally {
      await new Promise<void>((r) => fake.close(() => r()));
    }
  });
});

// ── ⑥ 둘째 묶음(11-24) — 설정 스크립트 둘 · 받는 명령의 언어(평문 안내 · /help/login) ──────────────────────────────
//   본문 자리(sh MSG_LANG · ps1 $MsgLang) · 받는 명령 = agentScriptUrl 규칙(화면 언어가 허브 언어와 다를 때만 ?lang= · 그때만 따옴표 —
//   zsh 는 ? 를 글롭으로 읽는다) · 명령이 실제로 그 언어의 본문을 받는다 · 영어 안내 페이지는 "👉 Tell the user:" 를 가리킨다.
//   스크립트를 끝까지 돌려 보는 시험(두 언어 · B3 · 짝짓기 · PowerShell)은 test/setup-hub-tls-lang.test.ts.
/** 자리 줄 그대로(줄 앞뒤까지 — ps1 의 HUB_SCRIPT_LANG 줄에도 "$MsgLang = 'ko'" 가 있다) */
const SETUP_LANG: Array<[string, (l: string) => string]> = [
  [SETUP_TLS_SH, (l) => `\nMSG_LANG='${l}'\n`],
  [SETUP_TLS_PS1, (l) => `\n$MsgLang = '${l}'\n`],
];
describe('⑥ 설정 스크립트 둘 · 받는 명령의 언어(둘째 묶음)', () => {
  test('본문 — 원본엔 언어 자리 · 기본 ko · ?lang=en · 모르는 값 무시 · Accept-Language 안 봄 · 허브 en 이면 영어(sh · ps1)', async () => {
    for (const [f, at] of SETUP_LANG) {
      assert.ok(readFileSync(SRC(f), 'utf8').includes(at(HUB_LANG_TOKEN)), `${f}: 원본에 언어 자리`);
      const ko = await body(`/scripts/${f}`);
      assert.ok(ko.includes(at('ko')) && !ko.includes(HUB_LANG_TOKEN), `${f}: 기본 = 허브 언어(ko)`);
      assert.ok((await body(`/scripts/${f}?lang=en`)).includes(at('en')), `${f}: ?lang=en`);
      assert.equal(await body(`/scripts/${f}?lang=xx`), ko, `${f}: 모르는 ?lang 은 무시`);
      assert.equal(await body(`/scripts/${f}`, { 'accept-language': 'en' }), ko, `${f}: Accept-Language 는 안 본다`);
    }
    const restore = setHubLangForTest('en');
    try {
      for (const [f, at] of SETUP_LANG) {
        assert.ok((await body(`/scripts/${f}`)).includes(at('en')), `${f}: 허브 en`);
        assert.ok((await body(`/scripts/${f}?lang=ko`)).includes(at('ko')), `${f}: 허브 en + ?lang=ko`);
      }
    } finally {
      restore();
    }
  });

  test('허브 없이 도는 줄(사용법 · 혼자가 아닌 모드 · HUB 없음) — 받은 언어로 · 표준 오류에만 · 종료 1 · HUB_SCRIPT_LANG 이 이긴다 · 원본 = 영어(sh · ps1)', async () => {
    const ko = await fetched(SETUP_TLS_SH);
    const en = await fetched(SETUP_TLS_SH, '?lang=en');
    const a = await runBash(ko, ['--bogus']);
    const b = await runBash(en, ['--bogus']);
    assert.equal(a.code, 1);
    assert.equal(b.code, 1);
    assert.equal(a.out, '', '사용법 오류는 표준 오류에만');
    assert.equal(b.out, '', '사용법 오류는 표준 오류에만(영어 판도)');
    assert.match(a.err, /^사용법: bash setup-hub-tls\.sh \[--check \| --pair/);
    assert.match(b.err, /^Usage: bash setup-hub-tls\.sh \[--check \| --pair/);
    assert.ok(!HANGUL.test(b.err), b.err);
    assert.equal((await runBash(ko, ['--bogus'], { HUB_SCRIPT_LANG: 'en' })).err, b.err, '한국어 판 + en = 영어');
    assert.equal((await runBash(en, ['--bogus'], { HUB_SCRIPT_LANG: 'ko' })).err, a.err, '영어 판 + ko = 한국어');
    const m = await runBash(en, ['--check', '--pair']);
    assert.equal(m.code, 1);
    assert.match(m.err, /— only one of --pair · --pair-start · --pair-finish · --oauth · --oauth-off · --check goes alone$/);
    const raw = await runBash(SRC(SETUP_TLS_SH), []);
    assert.equal(raw.code, 1);
    assert.match(raw.err, /^HUB must be the hub's https REST address \(e\.g\. https:\/\/192\.168\.1\.200:4001\) — now: __HUB_REST_BASE__$/, '원본 = 영어');
    assert.match((await runBash(SRC(SETUP_TLS_SH), [], { HUB_SCRIPT_LANG: 'ko' })).err, /^HUB 는 허브의 https REST 주소여야 한다/);
    assert.match((await runBash(SRC(SETUP_TLS_SH), [], { HUB_SCRIPT_LANG: 'ja' })).err, /^HUB must be/, '모르는 값 = 받은 언어(원본 = 영어)');
    if (process.platform !== 'win32') return;
    // PowerShell — HUB 검사가 먼저(받은 판의 기본 주소 = http://hub.test:4001 → https 가 아니다 → 1)
    const pko = await fetched(SETUP_TLS_PS1);
    const pen = await fetched(SETUP_TLS_PS1, '?lang=en');
    const ps = (f: string, env: Record<string, string> = {}) => runIn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], TEST_TMP_DIR, env);
    const pa = await ps(pko);
    const pb = await ps(pen);
    assert.equal(pa.code, 1, pa.out + pa.err);
    assert.equal(pb.code, 1, pb.out + pb.err);
    assert.match(pa.err, /^HUB 는 허브의 https REST 주소여야 한다 — 지금: http:\/\/hub\.test:4001$/);
    assert.match(pb.err, /^HUB must be the hub's https REST address — now: http:\/\/hub\.test:4001$/);
    assert.equal(pb.out, '');
    assert.equal((await ps(pko, { HUB_SCRIPT_LANG: 'EN' })).err, pb.err, 'ps1 한국어 판 + EN = 영어(대소문자 무시)');
    assert.equal((await ps(pen, { HUB_SCRIPT_LANG: 'ko' })).err, pa.err, 'ps1 영어 판 + ko = 한국어');
    const praw = await ps(SRC(SETUP_TLS_PS1));
    assert.match(praw.err, /^HUB must be the hub's https REST address — now: __HUB_REST_BASE__$/, 'ps1 원본 = 영어');
    // 혼자가 아닌 모드 — HUB 가 https 면 사용법 줄(1) · 영어 판 = 영어
    const pm = await runIn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', pen, '-Check', '-Pair'], TEST_TMP_DIR, { HUB: 'https://x:4001' });
    assert.equal(pm.code, 1, pm.out + pm.err);
    assert.match(pm.err, /^Usage: setup-hub-tls\.ps1 \[-Check \| -Pair .* — only one of -Pair · -PairStart · -PairFinish · -OAuth · -OAuthOff · -Check goes alone$/);
  });

  test('목록 — 설정 스크립트 항목도 목록 언어의 url · sha256(영어 목록 = ?lang=en · 받은 바이트와 같다)', async () => {
    const { idx } = await list('', { 'accept-language': 'en' });
    for (const f of [SETUP_TLS_SH, SETUP_TLS_PS1]) {
      const s = idx.scripts.find((x) => x.file === f);
      assert.ok(s, f);
      assert.ok(s!.url.endsWith(`/scripts/${f}?lang=en`), s!.url);
      const u = new URL(s!.url);
      assert.equal(sha(await body(u.pathname + u.search)), s!.sha256, `${f}: sha256 = 영어 본문`);
    }
  });

  test('평문 안내(httpsGuide) — 허브 ko: 한국어 = 예전 그대로 · 영어 = "…?lang=en"(따옴표) · 허브 en: 영어 = ?lang 없음 · 한국어 = "…?lang=ko"', () => {
    const o = { mcpPort: 4000, apiPort: 4001, fingerprint: null };
    const ko = httpsGuide('192.0.2.5:4000', o, 'ko');
    const en = httpsGuide('192.0.2.5:4000', o, 'en');
    assert.equal(ko.setup.bash, 'curl -fsS http://192.0.2.5:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh');
    assert.equal(en.setup.bash, 'curl -fsS "http://192.0.2.5:4001/scripts/setup-hub-tls.sh?lang=en" -o setup-hub-tls.sh && bash setup-hub-tls.sh');
    assert.match(en.setup.powershell, /^curl\.exe -fsS "http:\/\/192\.0\.2\.5:4001\/scripts\/setup-hub-tls\.ps1\?lang=en" -o setup-hub-tls\.ps1; /);
    assert.ok(en.text.includes(en.setup.bash) && en.text.includes(en.setup.powershell), '모델에게 가는 글에도 같은 줄');
    const restore = setHubLangForTest('en');
    try {
      assert.equal(httpsGuide('192.0.2.5:4000', o, 'en').setup.bash, ko.setup.bash, '허브 en · 영어 화면 = ?lang 없음');
      assert.equal(httpsGuide('192.0.2.5:4000', o, 'ko').setup.bash, en.setup.bash.replace('lang=en', 'lang=ko'), '허브 en · 한국어 화면 = ?lang=ko');
    } finally {
      restore();
    }
  });

  test('/help/login — 받는 명령 = 그 페이지 언어(허브 ko: 영어 판만 ?lang=en) · 영어 판은 "👉 Tell the user:" · 한국어 판은 두 머리를 다 알린다 · 옛 "in Korean" 글 없음', () => {
    const base = { hostHeader: '192.0.2.5:4001', apiPort: 4001, fingerprint: null, mode: 'session' as const };
    assert.equal(setupCommands('192.0.2.5:4001', 4001, '--pair', '-Pair', 'en').bash, 'curl -fsS "http://192.0.2.5:4001/scripts/setup-hub-tls.sh?lang=en" -o setup-hub-tls.sh && bash setup-hub-tls.sh --pair');
    assert.equal(setupCommands('192.0.2.5:4001', 4001, '--pair', '-Pair', 'ko').bash, 'curl -fsS http://192.0.2.5:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh --pair');
    const en = helpLoginHtml({ ...base, lang: 'en' });
    const ko = helpLoginHtml({ ...base, lang: 'ko' });
    assert.ok(en.includes('curl -fsS &quot;http://192.0.2.5:4001/scripts/setup-hub-tls.sh?lang=en&quot; -o setup-hub-tls.sh &amp;&amp; bash setup-hub-tls.sh --pair'), '영어 판 명령');
    assert.ok(!en.includes('scripts/setup-hub-tls.sh -o'), '영어 판에 ?lang 없는 받는 명령이 남지 않는다');
    assert.ok(en.includes('the "👉 Tell the user:" line goes to the person as is') && en.includes('the final "👉 Tell the user:" line'), '영어 판 = 영어 머리');
    assert.ok(!/in Korean/.test(en), '옛 "스크립트가 한국어로 찍는다" 글 없음');
    assert.ok(!HANGUL.test(en), '영어 판 한글 0');
    assert.ok(ko.includes('"👉 사용자에게 전한다:" 줄을 사람에게 그대로') && ko.includes('"👉 Tell the user:"'), '한국어 판 = 한국어 머리 + 영어 머리 안내');
    assert.ok(!ko.includes('?lang='), '허브 ko · 한국어 판 = 예전 명령');
    const restore = setHubLangForTest('en');
    try {
      assert.ok(helpLoginHtml({ ...base, lang: 'ko' }).includes('setup-hub-tls.sh?lang=ko&quot;'), '허브 en · 한국어 판 = ?lang=ko');
      assert.ok(!helpLoginHtml({ ...base, lang: 'en' }).includes('?lang='), '허브 en · 영어 판 = ?lang 없음');
    } finally {
      restore();
    }
  });

  test('받는 명령이 실제로 그 언어의 본문을 받는다(평문 갈래 · bash 를 failglob 로 = zsh 처럼 맞는 파일 없는 글롭은 실패) · 따옴표 없으면 실패', async () => {
    const PORT = await freePort();
    const srv: Server = createServer(createPlainRestGuide(() => ({ mcpPort: 4000, apiPort: PORT, fingerprint: null, caPem: null, crl: null })));
    await new Promise<void>((r) => srv.listen(PORT, '127.0.0.1', r));
    try {
      const g = httpsGuide(`127.0.0.1:${PORT}`, { mcpPort: 4000, apiPort: PORT, fingerprint: null }, 'en');
      const dl = g.setup.bash.replace(` && bash ${SETUP_TLS_SH}`, '');
      assert.ok(dl.includes('?lang=en"'), dl);
      const out = join(TEST_TMP_DIR, 'cmd-en');
      mkdirSync(out, { recursive: true });
      // ⚠️ 비동기 spawn — 평문 갈래 서버가 이 프로세스 안에 떠 있다(spawnSync 면 응답을 못 해 curl 이 멈춘다)
      const r = await runIn(BASH, ['-O', 'failglob', '-c', dl], out);
      assert.equal(r.code, 0, `${r.out}\n${r.err}`);
      assert.ok(readFileSync(join(out, SETUP_TLS_SH), 'utf8').includes("MSG_LANG='en'"), '받은 본문 = 영어');
      const plain = (q: string, headers: Record<string, string> = {}) =>
        fetch(`http://127.0.0.1:${PORT}/scripts/${SETUP_TLS_SH}${q}`, { headers }).then((x) => x.text());
      assert.ok((await plain('', { 'accept-language': 'en' })).includes("MSG_LANG='ko'"), '평문 갈래도 Accept-Language 는 안 본다(허브 ko)');
      assert.ok((await plain('?lang=xx')).includes("MSG_LANG='ko'"), '평문 갈래 · 모르는 ?lang 은 무시');
      const bare = await runIn(BASH, ['-O', 'failglob', '-c', dl.replace(/"/g, '')], out);
      assert.notEqual(bare.code, 0, '따옴표가 없으면 글롭 실패(zsh 의 no matches found 와 같다) — 그래서 감싼다');
      if (process.platform === 'win32') {
        const ps = g.setup.powershell.split('; powershell ')[0];
        const p = await runIn('powershell.exe', ['-NoProfile', '-Command', ps], out);
        assert.equal(p.code, 0, `${p.out}\n${p.err}`);
        assert.ok(readFileSync(join(out, SETUP_TLS_PS1), 'utf8').includes("$MsgLang = 'en'"), 'PowerShell 명령도 영어 본문');
      }
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });
});
