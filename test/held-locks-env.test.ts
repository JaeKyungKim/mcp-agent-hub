// scripts/held-locks.sh — 손으로 부를 때 실행 폴더 설정(.env)을 읽는가 · 배포 길은 그대로인가(리포트 #2211 운영 꼬리 · 11-14 묶음 M ·
// 돌연변이 audit3-m-ops). 진짜 허브에 대는 시험(잠금 · 인증서 · 실제 응답 모양)은 test/held-locks.test.ts.
//   ① 손으로(주소 · HELD_LOCKS_PORT 없이) — 실행 폴더(MCPHUB_LIVE_DIR)의 ecosystem.config.js + .env 의 PORT_API 로 묻는다 ·
//      .env 의 HUB_DATA_DIR/tls 에 CA 가 있으면 https + 그 CA(옛 판 = 4001 · 저장소 옆 mcphub-tls 글자 — 잠복)
//   ② 배포 길(deploy-live.sh 가 실행 폴더 설정을 읽어 HELD_LOCKS_PORT · HUB_TLS_DIR 를 넘긴다) — 실행 폴더 설정이 달라도 넘긴 값 그대로 ·
//      종료 코드 그대로(쥔 잠금 6 · 없음 0 · 허브 없음 3 · 닿았지만 확인 못 함 4)
//   ③ 실행 폴더를 못 읽으면(없음) 옛 기본(4001)
// ⛔ 망에 묻지 않는다 — 가짜 curl 이 받은 주소 · CA 를 적고, 정해 둔 포트에만 답한다(그 밖 = 연결 거부 7). 옛 판 · 돌연변이 판이
//    4001(허브 PC 에선 라이브 허브 자리)을 물어도 망에 안 나간다. 가짜는 **내보낸 bash 함수 curl** 로 끼운다 — PATH 맨 앞 파일은 안 된다
//    (Git 의 bin/bash.exe 가 mingw64/bin(진짜 curl)을 PATH 앞에 붙인다 · 11-14 첫 판이 그래서 진짜 curl 로 4001 을 한 번 물었다) ·
//    함수는 PATH 보다 먼저 찾는다 · 끼워졌는지는 before 가 먼저 보고, 아니면 아무 경우도 안 돌린다 · ⭐ 그리고 **돌릴 때마다** 가짜가
//    불렸는지 본다 — 스크립트는 어느 길이든 curl 을 한 번은 부르므로 가짜 기록이 비면 진짜 curl(망)로 나간 것 = 그 경우가 빨강.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'scripts', 'held-locks.sh').replace(/\\/g, '/');
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const fwd = (p: string) => p.replace(/\\/g, '/');
const ROOT = mkdtempSync(join(tmpdir(), 'held-env-'));
after(() => rmSync(ROOT, { recursive: true, force: true }));

// 가짜 curl — 망에 안 나간다
const FAKE_CURL = `
const fs = require('fs');
const a = process.argv.slice(2);
const url = a.find((x) => /^https?:\\/\\//.test(x)) || '';
const i = a.indexOf('--cacert');
fs.appendFileSync(process.env.FAKE_CURL_LOG, JSON.stringify({ url, cacert: i >= 0 ? a[i + 1].replace(/\\\\/g, '/') : null }) + '\\n');
const m = /^https?:\\/\\/127\\.0\\.0\\.1:(\\d+)\\//.exec(url);
const r = JSON.parse(process.env.FAKE_CURL_ROUTES || '{}')[m ? m[1] : ''];
if (!r) { process.stderr.write('curl: (7) Failed to connect (가짜 curl — 정하지 않은 포트)\\n'); process.exit(7); }
if (r.rc) { process.stderr.write('curl: (' + r.rc + ') ' + (r.err || 'x') + '\\n'); process.exit(r.rc); }
process.stdout.write(r.body);
`;
writeFileSync(join(ROOT, 'fake-curl.cjs'), FAKE_CURL);
/** bash -c 로 감싼다 — curl 을 함수로 내보내고(자식 bash 가 받는다) 그 다음 명령을 그대로 띄운다 */
const WRAP = 'curl() { node "$FAKE_CURL_JS" "$@"; }; export -f curl; exec bash "$0" "$@"';

const LIVE_PORT = 45101; // 실행 폴더 .env 의 REST 포트(가짜 — 아무도 안 듣는다 · 가짜 curl 이 답한다)
const DEPLOY_PORT = 45102; // 배포가 넘기는 포트
type Route = { body: string } | { rc: number; err?: string };
const HELD: Route = {
  body: JSON.stringify({ machines: [{ name: 'box', holders: [{ claimId: 'c1', agentId: 'a1', workspace: 'w', mode: 'exclusive', note: null }], queueLength: 0 }] }),
};
const NONE: Route = { body: JSON.stringify({ machines: [{ name: 'box', holders: [], queueLength: 0 }] }) };
const ODD: Route = { body: '{"status":"ok"}' };
const E500: Route = { rc: 22, err: 'The requested URL returned error: 500' };

let n = 0;
/** 가짜 실행 폴더(진짜 ecosystem.config.js + 그 .env) — 저장소 · 라이브와 상관없는 임시 폴더 */
function liveDir(envLines: string[]): string {
  const live = join(ROOT, `live-${++n}`);
  mkdirSync(live);
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(live, 'ecosystem.config.js'));
  writeFileSync(join(live, '.env'), envLines.join('\n') + '\n');
  return live;
}

function run(
  env: Record<string, string>,
  routes: Record<number, Route>,
  arg = '',
  script = SCRIPT,
): Promise<{ code: number | null; out: string; calls: { url: string; cacert: string | null }[] }> {
  const log = join(ROOT, `curl-${++n}.log`);
  writeFileSync(log, '');
  const e: Record<string, string> = { ...(process.env as Record<string, string>) };
  for (const k of Object.keys(e))
    if (/^(held_locks_port|hub_tls_dir|hub_ca|mcphub_live_dir|hub_data_dir|db_path|node_test_context)$/i.test(k)) delete e[k];
  Object.assign(e, { FAKE_CURL_JS: fwd(join(ROOT, 'fake-curl.cjs')), FAKE_CURL_LOG: log, FAKE_CURL_ROUTES: JSON.stringify(routes), ...env });
  return new Promise((done, fail) => {
    const p = spawn(BASH, ['-c', WRAP, script, ...(arg ? [arg] : [])], { env: e, windowsHide: true });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (out += c));
    p.on('close', (code) => {
      const calls = readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { url: string; cacert: string | null });
      // 진짜 망에 닿았으면 빨강 — 어느 길이든 curl 을 부르는데 가짜 기록이 비었다 = 진짜 curl 이 불렸다
      if (calls.length === 0) return fail(new Error(`가짜 curl 이 한 번도 안 불렸다 — 진짜 curl(망)로 나갔을 수 있다 · 종료 ${code}: ${out}`));
      done({ code, out, calls });
    });
  });
}

// 전제 — 감싼 bash 의 curl 이 가짜다(아니면 아래 경우들이 진짜 망 · 4001 을 물을 수 있다 → 아무것도 안 돌린다)
before(async () => {
  const probe = join(ROOT, 'probe.sh');
  writeFileSync(probe, 'type -t curl\ncurl -s -m 2 http://127.0.0.1:9/probe\n');
  const r = await run({}, {}, '', fwd(probe));
  assert.match(r.out, /^function$/m, `curl 이 함수가 아니다 — 가짜가 안 끼워졌다: ${r.out}`);
  assert.deepEqual(r.calls, [{ url: 'http://127.0.0.1:9/probe', cacert: null }], `가짜 curl 이 안 불렸다: ${r.out}`);
  assert.equal(r.code, 7, '가짜 curl 의 연결 거부');
});

test('⓪ 거름망 자체 — 가짜 기록이 비면 그 경우는 빨강이다(진짜 망에 닿았을 때와 같은 꼴 · 여기선 가짜가 다른 파일에 적어 흉내 낸다)', async () => {
  const elsewhere = join(ROOT, 'elsewhere.log');
  await assert.rejects(run({ FAKE_CURL_LOG: elsewhere, HELD_LOCKS_PORT: String(DEPLOY_PORT) }, {}), /가짜 curl 이 한 번도 안 불렸다/);
  assert.match(readFileSync(elsewhere, 'utf8'), /127\.0\.0\.1:45102\/machines/, '가짜는 불렸다(망에 안 나갔다)');
});

test('① 손으로 부를 때 — 실행 폴더 .env 의 PORT_API 로 묻는다(옛 판 = 4001 글자) · 쥔 잠금 = 6', async () => {
  const live = liveDir([`PORT_API=${LIVE_PORT}`, `HUB_DATA_DIR=${fwd(join(ROOT, 'no-data'))}`]);
  const r = await run({ MCPHUB_LIVE_DIR: fwd(live) }, { [LIVE_PORT]: HELD });
  assert.deepEqual(r.calls.map((c) => c.url), [`http://127.0.0.1:${LIVE_PORT}/machines`], r.out);
  assert.equal(r.code, 6, r.out);
  assert.match(r.out, /쥔 잠금: box · exclusive · a1 · c1/);
});

test('①-b 손으로 부를 때 — 실행 폴더 .env 의 HUB_DATA_DIR/tls 에 CA 가 있으면 https + 그 CA(옛 판 = 저장소 옆 mcphub-tls)', async () => {
  const data = join(ROOT, 'data');
  mkdirSync(join(data, 'tls'), { recursive: true });
  writeFileSync(join(data, 'tls', 'ca.pem'), 'fake-ca\n'); // 가짜 curl 은 파일을 안 읽는다
  const live = liveDir([`PORT_API=${LIVE_PORT}`, `HUB_DATA_DIR=${fwd(data)}`]);
  const r = await run({ MCPHUB_LIVE_DIR: fwd(live) }, { [LIVE_PORT]: NONE });
  assert.deepEqual(r.calls, [{ url: `https://127.0.0.1:${LIVE_PORT}/machines`, cacert: fwd(join(data, 'tls', 'ca.pem')) }], r.out);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /쥔 잠금 없음/);
});

test('② 배포 길(HELD_LOCKS_PORT · HUB_TLS_DIR 를 넘김) — 실행 폴더 설정이 달라도 넘긴 값 그대로 · 종료 코드 그대로(6 · 0 · 3 · 4)', async () => {
  // 실행 폴더 .env 는 다른 포트(쥔 잠금이 있다고 답하는 쪽)를 가리킨다 — 넘긴 값이 이겨야 한다
  const live = liveDir([`PORT_API=${LIVE_PORT}`]);
  const noTls = join(ROOT, 'no-tls');
  mkdirSync(noTls, { recursive: true });
  const cases: [string, Route | null, number, RegExp][] = [
    ['쥔 잠금', HELD, 6, /쥔 잠금: box · exclusive · a1 · c1/],
    ['없음', NONE, 0, /쥔 잠금 없음/],
    ['허브 없음', null, 3, /가 없다 — 연결 거부/],
    ['머신 목록이 아님', ODD, 4, /모양이 다르다/],
    ['HTTP 오류', E500, 4, /HTTP 오류 — .*500/],
  ];
  for (const [what, route, code, says] of cases) {
    const routes: Record<number, Route> = { [LIVE_PORT]: HELD };
    if (route) routes[DEPLOY_PORT] = route;
    const r = await run({ MCPHUB_LIVE_DIR: fwd(live), HELD_LOCKS_PORT: String(DEPLOY_PORT), HUB_TLS_DIR: fwd(noTls) }, routes);
    assert.deepEqual(r.calls.map((c) => c.url), [`http://127.0.0.1:${DEPLOY_PORT}/machines`], `${what}: ${r.out}`);
    assert.equal(r.code, code, `${what}: ${r.out}`);
    assert.match(r.out, says, what);
  }
});

test('③ 실행 폴더를 못 읽으면(없음) 옛 기본 — 4001 로 묻는다(가짜 curl 이 막는다 · 망에 안 나간다) · 허브 없음 = 3', async () => {
  const r = await run({ MCPHUB_LIVE_DIR: fwd(join(ROOT, 'nope')) }, {});
  assert.equal(r.calls.length >= 1, true, r.out);
  for (const c of r.calls) assert.match(c.url, /^https?:\/\/127\.0\.0\.1:4001\/machines$/);
  assert.equal(r.code, 3, r.out);
});
