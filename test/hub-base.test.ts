// 운영 검증 스크립트의 허브 주소 — https 먼저 · 평문 허브면 http(scripts/hub-base.ts · 2026-11-12 리포트 #2211 03 절 · 묶음 E)
// + bench-endpoints 는 2xx 가 아닌 응답을 지연으로 세지 않는다.
//   ① HTTPS 이중 포트 허브(평문으로 오면 426 안내 — 라이브 꼴) + 그 CA → https(예전 기본 http 는 426 을 쟀다)
//   ② 평문 HTTP 허브 + CA 파일 있음(HTTPS 전환 전) → TLS 악수 실패 뒤에만 http
//   ③ CA 가 허브 인증서와 다르면 멈춘다(HubBaseError) — http 로 내려가 426 을 재지 않는다 · ④ CA 가 없으면 http(예전) · ⑤ 연결 거부는 멈춘다
//   ⑥ 주소를 밝히면 그대로
//   ⑦ bench — 426 만 주는 허브면 2(재지 않는다) · 하나라도 2xx 가 아니면 1(그 줄 ERR) · 다 2xx(조건부는 304)면 0
//   ⑧ 세 스크립트(bench-endpoints · verify-live-reports · verify-search-deployed)의 기본 주소가 글자 http 가 아니다 — hubBase 를 부른다
// tls.setDefaultCACertificates 는 프로세스 전체를 바꾼다 — 스킴 판정은 경우마다 자식 프로세스에서.
// ⚠️ 자식은 비동기 spawn — 시험 허브가 이 프로세스 안에 떠 있어 spawnSync 면 응답을 못 한다(held-locks 시험과 같은 까닭).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import type { AddressInfo, Server as NetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { listenDual } from '../src/util/dual-port';
import { fixtureTlsDir } from './tls-fixture';
import { freePort, makeTestTls } from './tls-helper';

const REPO = resolve(__dirname, '..');
const fwd = (p: string) => p.replace(/\\/g, '/');
const T = mkdtempSync(join(tmpdir(), 'hub-base-'));
const TLS = join(T, 'tls');
const WRONG = join(T, 'wrong-tls');
const NONE = join(T, 'no-tls');
const KEYS = join(T, 'keys'); // 운영 토큰 자리 — 이 PC 의 진짜 키 폴더를 읽지 않게(빈 폴더)
let dual: NetServer;
let tlsServer: HttpsServer;
let plainGuide: Server;
let plainHub: Server;
let dualPort = 0;
let plainPort = 0;

const close = (s: { close: (cb: () => void) => void } | undefined) =>
  new Promise<void>((r) => (s ? s.close(() => r()) : r()));
before(async () => {
  mkdirSync(NONE);
  mkdirSync(KEYS);
  mkdirSync(WRONG);
  copyFileSync(join(fixtureTlsDir(), 'ca.pem'), join(WRONG, 'ca.pem'));
  dualPort = await freePort();
  const t = makeTestTls(TLS, dualPort);
  tlsServer = createHttpsServer({ key: t.key, cert: t.cert }, (_q, s) => {
    s.setHeader('content-type', 'application/json');
    s.end('{"status":"ok"}');
  });
  plainGuide = createHttpServer((_q, s) => {
    s.statusCode = 426; // 라이브 허브의 평문 갈래 — 안내만
    s.end('https 로 오세요');
  });
  dual = await listenDual({ port: dualPort, host: '127.0.0.1', tls: tlsServer, plain: plainGuide });
  plainHub = createHttpServer((_q, s) => s.end('{"status":"ok"}'));
  await new Promise<void>((r) => plainHub.listen(0, '127.0.0.1', r));
  plainPort = (plainHub.address() as AddressInfo).port;
});
after(async () => {
  await close(dual);
  await close(plainHub);
  rmSync(T, { recursive: true, force: true });
});

/** 자식 프로세스를 비동기로 — 종료 코드 · 출력 */
function child(
  args: string[],
  env: NodeJS.ProcessEnv,
  killAfterMs = 120_000,
): Promise<{ status: number | null; out: string; stdout: string }> {
  return new Promise((done, reject) => {
    const p = spawn(process.execPath, args, { cwd: REPO, env, windowsHide: true });
    let out = '';
    let stdout = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => {
      out += c;
      stdout += c;
    });
    p.stderr.on('data', (c: string) => (out += c));
    const killer = setTimeout(() => p.kill(), killAfterMs);
    p.on('error', reject);
    p.on('close', (status) => {
      clearTimeout(killer);
      done({ status, out, stdout });
    });
  });
}
/** 자식 프로세스에서 hubScheme / hubBase — 결과 JSON */
async function scheme(
  port: number,
  tlsDir: string,
  explicit?: string,
): Promise<{ scheme?: string; why?: string; base?: string; error?: string; message?: string }> {
  const probe = join(T, 'probe.ts');
  writeFileSync(
    probe,
    `import { HubBaseError, hubBase, hubScheme } from '${fwd(join(REPO, 'scripts', 'hub-base'))}';
const [port, explicit] = process.argv.slice(2);
(explicit ? hubBase(Number(port), explicit).then((base) => ({ base })) : hubScheme(Number(port)))
  .then((r) => console.log(JSON.stringify(r)))
  .catch((e) => console.log(JSON.stringify({ error: e instanceof HubBaseError ? 'hub' : 'other', message: String(e && e.message) })));
`,
  );
  const env: NodeJS.ProcessEnv = { ...process.env, HUB_TLS_DIR: tlsDir, HUB_KEYS_DIR: KEYS };
  delete env.HUB_DATA_DIR;
  delete env.NODE_TEST_CONTEXT;
  const r = await child(
    ['--import', 'tsx', probe, String(port), ...(explicit ? [explicit] : [])],
    env,
  );
  assert.equal(r.status, 0, r.out);
  return JSON.parse(r.stdout.trim().split('\n').pop() ?? '{}');
}

describe('scripts/hub-base.ts — 기본 주소의 스킴', () => {
  test('① HTTPS 이중 포트 허브(평문은 426) + 그 CA → https', async () => {
    const r = await scheme(dualPort, fwd(TLS));
    assert.equal(r.scheme, 'https', JSON.stringify(r));
  });
  test('② 평문 HTTP 허브 + CA 파일 있음(HTTPS 전환 전) → TLS 악수 실패 뒤에만 http', async () => {
    const r = await scheme(plainPort, fwd(TLS));
    assert.equal(r.scheme, 'http', JSON.stringify(r));
    assert.match(r.why ?? '', /TLS 악수 실패/);
  });
  test('③ CA 가 허브 인증서와 다르면 멈춘다 — http(426)로 내려가지 않는다', async () => {
    const r = await scheme(dualPort, fwd(WRONG));
    assert.equal(r.error, 'hub', JSON.stringify(r));
    assert.match(r.message ?? '', /인증서 확인 실패/);
  });
  test('④ CA 가 없으면 http(평문 허브 — 예전 그대로) · ⑤ 연결 거부는 멈춘다', async () => {
    assert.equal((await scheme(dualPort, fwd(NONE))).scheme, 'http');
    const closed = await freePort();
    const r = await scheme(closed, fwd(TLS));
    assert.equal(r.error, 'hub', JSON.stringify(r));
    assert.match(r.message ?? '', /연결 거부/);
  });
  test('⑥ 주소를 밝히면 그대로(https 면 CA 를 믿게 할 뿐)', async () => {
    assert.deepEqual(await scheme(dualPort, fwd(TLS), 'http://example.invalid:1'), {
      base: 'http://example.invalid:1',
    });
    assert.deepEqual(await scheme(dualPort, fwd(TLS), `https://127.0.0.1:${dualPort}`), {
      base: `https://127.0.0.1:${dualPort}`,
    });
  });
});

describe('scripts/bench-endpoints.ts — 2xx 가 아닌 응답은 지연으로 세지 않는다', () => {
  /** 가짜 허브 — status(path) 로 상태 · ETag 를 주고 If-None-Match 가 맞으면 304 */
  const fake = (status: (path: string) => number) =>
    createHttpServer((q: IncomingMessage, s: ServerResponse) => {
      const st = status(q.url ?? '/');
      if (st !== 200) {
        s.statusCode = st;
        return s.end('x');
      }
      s.setHeader('etag', 'W/"t"');
      if (q.headers['if-none-match'] === 'W/"t"') {
        s.statusCode = 304;
        return s.end();
      }
      s.setHeader('content-type', 'application/json');
      s.end(q.url?.startsWith('/agents?') ? '[]' : '{"status":"ok"}');
    });
  const bench = async (srv: Server) => {
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      BENCH_REST: base,
      BENCH_MCP: base,
      BENCH_ROUNDS: '1',
      HUB_TLS_DIR: fwd(NONE),
      HUB_KEYS_DIR: KEYS,
    };
    delete env.NODE_TEST_CONTEXT;
    try {
      const r = await child(['--import', 'tsx', 'scripts/bench-endpoints.ts'], env);
      return { status: r.status, out: r.out };
    } finally {
      await close(srv);
    }
  };
  test('⑦ 426 만 주는 허브면 2 — 평문 안내의 지연을 재지 않는다', async () => {
    const r = await bench(fake(() => 426));
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /2xx 가 아니다: .*→ 426/);
    assert.doesNotMatch(r.out, /단독 지연/, '시작해 버렸다');
  });
  test('⑦-b 하나라도 2xx 가 아니면 1 — 그 줄은 ERR · 끝에 그 주소와 상태', async () => {
    const r = await bench(fake((p) => (p === '/tools' ? 500 : 200)));
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /\/tools\s+ERR/);
    assert.match(r.out, /받을 상태가 아닌 응답 1곳[\s\S]*\/tools → 500/);
  });
  test('⑦-c 다 2xx(조건부 GET 은 304)면 0', async () => {
    const r = await bench(fake(() => 200));
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.out, /ERR/);
  });
});

test('⑧ 운영 검증 스크립트 셋의 기본 주소가 글자 http 가 아니다 — hubBase(https 먼저)를 부른다', () => {
  for (const f of ['bench-endpoints.ts', 'verify-live-reports.ts', 'verify-search-deployed.ts']) {
    const code = readFileSync(join(REPO, 'scripts', f), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*)/.test(l))
      .join('\n');
    assert.doesNotMatch(
      code,
      /['"`]http:\/\/(127\.0\.0\.1|localhost):400[01]/,
      `${f}: 기본 주소가 글자 http`,
    );
    assert.match(
      code,
      /hubBase\(DEFAULT_PORT_API, process\.env\.\w+/,
      `${f}: REST 기본 주소를 hubBase 로 안 정한다`,
    );
    assert.match(
      code,
      /hubBase\(DEFAULT_PORT_MCP, process\.env\.\w+/,
      `${f}: MCP 기본 주소를 hubBase 로 안 정한다`,
    );
  }
});
