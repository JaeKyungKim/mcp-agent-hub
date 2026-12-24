// scripts/held-locks.sh + deploy-live.sh 의 "쥔 잠금이 있으면 멈춤"(2026-10-13 · docs/DESIGN-machine-lock-2.md §1·§6).
//   ① 진짜 HTTP 허브(이 프로세스 안)에 잠금을 잡아 두고 스크립트를 돌린다 — 쥔 것 = 6 + 한 줄씩 · 없음 = 0 · 줄은 알려만 준다
//   ② **허브 없음 = 3**(그 포트에 아무도 없다 — curl 7) · **닿았지만 확인 못 함 = 4**(머신 목록이 아닌 응답 · HTTP 오류 · 시간 초과 ·
//      인증서) — 0 으로 위장하지 않는다 · 3 과 4 를 가르는 까닭(10-20 B1)은 스크립트 머리
//   ③ deploy-live.sh 배선 — 재기동이 필요할 때만 · --dry-run 보다 **앞**(검사로 보여 준다) · 6 이면 --allow-held 없이는 멈춘다 ·
//      허브 없음(3)은 경고하고 잇는다 · 확인 못 함(4)은 --allow-unverified 없이는 멈춘다(종료 7)
//   ④ HTTPS 허브 — 맞는 CA 면 닿는다 · 틀린 CA 면 4(인증서) · ⑤ 인자 없는 길(HELD_LOCKS_PORT) — 평문 허브면 TLS 악수 실패(35)
//      뒤에만 http 로 · 인증서 실패 뒤엔 http 로 안 간다(426 안내가 "못 닿음"으로 둔갑하던 것) · 옛 CA 백업 후보를 알려만 준다
// ⚠️ 스크립트는 비동기 spawn — 허브가 이 프로세스 안에 떠 있어서 spawnSync 면 응답을 못 한다(machine-scripts 와 같은 이유).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo, type Server as NetServer, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { listenDual } from '../src/util/dual-port';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { freePort as freeTlsPort, makeTestTls } from './tls-helper';
import { fixtureTlsDir } from './tls-fixture';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type https from 'node:https';
import { sqlite } from '../src/db';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { claimMachine, joinMachine, releaseClaim, type Refusal } from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';
import { tempDir } from './temp-dir';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'scripts', 'held-locks.sh').replace(/\\/g, '/');
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const { call } = makeToolHarness([registerRegisterAgent]);
const A = 'hl-p-a';
const B = 'hl-p-b';
let app: FastifyInstance;
let base = '';
let odd: Server;
let oddBase = '';
let err500: Server;
let err500Base = '';
let hung: NetServer;
let hungBase = '';
let crafted: Server;
let craftedBase = '';
const hungSockets = new Set<Socket>();

function okOf<T extends { ok: boolean }>(r: T | Refusal): Exclude<T, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<T, Refusal>;
}
function run(arg: string, env: Record<string, string> = {}): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    const p = spawn(BASH, arg ? [SCRIPT, arg] : [SCRIPT], { env: { ...process.env, ...env } });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (out += c));
    p.on('close', (code) => done({ code, out }));
  });
}

before(async () => {
  for (const l of ['a', 'b']) {
    const r = await call('register_agent', { workspace: 'hl', project: 'p', laptop: l });
    assert.ok(!r.error, JSON.stringify(r));
  }
  const fp = createHash('sha256').update(`${FINGERPRINT_PREFIX}hl-box`, 'utf8').digest('hex');
  okOf(joinMachine({ agentId: A, fingerprint: fp, name: 'hl-box' }));
  okOf(joinMachine({ agentId: B, fingerprint: fp }));
  app = await buildApiApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  odd = createServer((_q, s) => {
    s.setHeader('content-type', 'application/json');
    s.end('{"status":"ok"}');
  });
  await new Promise<void>((r) => odd.listen(0, '127.0.0.1', () => r()));
  oddBase = `http://127.0.0.1:${(odd.address() as AddressInfo).port}`;
  err500 = createServer((_q, s) => {
    s.statusCode = 500;
    s.end('{"error":"x"}');
  });
  await new Promise<void>((r) => err500.listen(0, '127.0.0.1', () => r()));
  err500Base = `http://127.0.0.1:${(err500.address() as AddressInfo).port}`;
  // 손으로 만든 머신 목록(11-13 리포트 #2211 하 2.2) — ID 는 글자 검사 없이 만들어져 \" 가 들 수 있다 · 칸 순서가 바뀐 응답
  const CRAFTED: Record<string, unknown> = {
    '/esc/machines': {
      machines: [{ name: 'bo"x', holders: [{ claimId: 'c1', agentId: 'a"b\\', workspace: 'w', mode: 'exclusive', note: null }], queueLength: 0 }],
    },
    '/order/machines': {
      machines: [{ name: 'box', holders: [{ claimId: 'c1', mode: 'x', agentId: 'a', workspace: 'w' }], queueLength: 0 }],
    },
  };
  crafted = createServer((q, s) => {
    s.setHeader('content-type', 'application/json');
    s.end(JSON.stringify(CRAFTED[q.url ?? ''] ?? {}));
  });
  await new Promise<void>((r) => crafted.listen(0, '127.0.0.1', () => r()));
  craftedBase = `http://127.0.0.1:${(crafted.address() as AddressInfo).port}`;
  // 받기만 하고 답하지 않는다(멈춘 허브) — 읽지도 않아 curl 이 끊어도 끝을 모른다 → 끝낼 때 소켓을 직접 닫는다(안 그러면 close 가
  // 영영 안 돌아온다 · 11-13 서버를 하나 더 두자 그것이 남아 프로세스가 안 끝났다)
  hung = createNetServer((sock) => hungSockets.add(sock));
  await new Promise<void>((r) => hung.listen(0, '127.0.0.1', () => r()));
  hungBase = `http://127.0.0.1:${(hung.address() as AddressInfo).port}`;
});
after(async () => {
  try {
    await app?.close();
    await new Promise((r) => odd?.close(r));
    await new Promise((r) => err500?.close(r));
    for (const s of hungSockets) s.destroy();
    await new Promise((r) => hung?.close(r));
    await new Promise((r) => crafted?.close(r));
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('held-locks.sh', () => {
  test('⭐ 쥔 잠금이 있으면 6 + 한 줄씩(머신 · 모드 · 에이전트 · claim) · 줄은 알려만 준다 · 풀면 0', async () => {
    assert.equal((await run(base)).code, 0, '처음엔 없다');
    const a = okOf(
      claimMachine({
        agentId: A,
        machines: ['hl-box'],
        mode: 'exclusive',
        note: '"name":"x" 따옴표 든 설명',
      }),
    );
    const b = okOf(claimMachine({ agentId: B, machines: ['hl-box'], mode: 'shared' }));
    assert.equal(b.status, 'queued');
    const r = await run(base);
    assert.equal(r.code, 6, r.out);
    assert.match(r.out, new RegExp(`쥔 잠금: hl-box · exclusive · ${A} · ${a.claimId}`));
    assert.match(r.out, /줄: hl-box · 1/);
    assert.equal(r.out.match(/쥔 잠금:/g)?.length, 1, '설명 칸의 따옴표에 속지 않는다');
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
    const r2 = await run(base);
    assert.equal(r2.code, 6, '줄에 있던 B 가 잡혔다');
    assert.match(r2.out, new RegExp(`hl-box · shared · ${B}`));
    okOf(releaseClaim({ agentId: B, claimId: b.claimId }));
    const r3 = await run(base);
    assert.equal(r3.code, 0);
    assert.match(r3.out, /쥔 잠금 없음/);
  });

  test('허브 없음(그 포트에 아무도 없다) = 3', async () => {
    const dead = await run('http://127.0.0.1:1');
    assert.equal(dead.code, 3, dead.out);
    assert.match(dead.out, /가 없다 — 연결 거부/);
  });

  test('닿았지만 확인 못 함 = 4 — 머신 목록이 아닌 응답 · HTTP 오류 · 답 없음(없음으로도 "허브 없음"으로도 위장하지 않는다)', async () => {
    const shape = await run(oddBase);
    assert.equal(shape.code, 4, shape.out);
    assert.match(shape.out, /모양이 다르다/);
    const e5 = await run(err500Base);
    assert.equal(e5.code, 4, e5.out);
    assert.match(e5.out, /HTTP 오류 — .*500/);
    const h = await run(hungBase);
    assert.equal(h.code, 4, h.out);
    assert.match(h.out, /시간 초과/);
  });

  test('⭐ ID 속 \\" · \\\\ 도 쥔 잠금으로 센다(옛 [^"]* 는 끊겨 0 = 배포가 잇는다) · 못 읽은 잠금이 있으면 0 이 아니라 4(리포트 #2211 하 2.2)', async () => {
    const esc = await run(`${craftedBase}/esc`);
    assert.equal(esc.code, 6, esc.out);
    assert.ok(esc.out.includes('쥔 잠금: bo\\"x · exclusive · a\\"b\\\\ · c1'), esc.out);
    const order = await run(`${craftedBase}/order`);
    assert.equal(order.code, 4, order.out);
    assert.match(order.out, /쥔 잠금을 다 읽지 못했다 — 응답의 잠금 1개 중 0개/);
  });
});

describe('deploy-live.sh 배선 (정적)', () => {
  const src = readFileSync(join(REPO, 'scripts', 'deploy-live.sh'), 'utf8');
  test('재기동이 필요할 때만 · --dry-run 보다 앞 · 6 은 --allow-held · 확인 못 함은 --allow-unverified 없이는 멈춘다 · 허브 없음은 잇는다', () => {
    const at = src.indexOf('bash "$REPO/scripts/held-locks.sh"'); // 호출(머리 설명 말고)
    assert.ok(at > 0, 'held-locks.sh 를 부른다');
    const block = src.slice(
      src.lastIndexOf('if [ "$NEED_RESTART" = 1 ]; then', at),
      src.indexOf('\nfi\n', at),
    );
    assert.ok(block.startsWith('if [ "$NEED_RESTART" = 1 ]'), '재기동이 필요할 때만');
    assert.ok(at < src.indexOf('if [ "$DRY" = 1 ]'), '--dry-run 에도 보여 준다(검사)');
    assert.ok(at < src.indexOf('pm2 stop mcp-hub'), 'pm2 stop 보다 앞');
    assert.ok(
      at < src.indexOf('npx tsx scripts/backup-db.ts "$BACKUP" ||'), // 10-20 --restart: 같은 커밋이면 이름에 시각(BACKUP)
      '백업보다 앞(멈출 거면 아무것도 안 한다)',
    );
    assert.match(block, /6\) if \[ "\$ALLOW_HELD" = 1 \]; then[\s\S]*else[\s\S]*exit 6; fi ;;/);
    assert.match(block, /\n\s+3\) echo "⚠️ 허브가 없다[^"]*" ;;/, '허브 없음(3)은 경고하고 잇는다(줄 머리부터 — `33)` 같은 것에 속지 않게)');
    assert.match(block, /\*\) if \[ "\$ALLOW_UNVERIFIED" = 1 \]; then[\s\S]*else[\s\S]*exit 7; fi ;;/, '확인 못 함(4 · 그 밖)은 --allow-unverified 없이는 7');
    assert.match(src, /--allow-unverified\) ALLOW_UNVERIFIED=1 ;;/);
    assert.match(src, /7 쥔 잠금을 확인하지 못했다/, '머리의 종료 코드 목록에 7');
    assert.match(src, /--allow-held\) ALLOW_HELD=1 ;;/);
    assert.match(src, /6 쥔 머신 잠금이 있다/, '머리의 종료 코드 목록');
  });
});

describe('④⑤ HTTPS 허브 — 주소가 https 면 HUB_CA 로 확인 · 인자 없는 길(HELD_LOCKS_PORT)', () => {
  let sport = 0;
  let fx = '';
  let sapp: FastifyInstance;
  let dual: { close: () => void };
  const plainPort = () => new URL(base).port;
  before(async () => {
    sport = await freeTlsPort();
    fx = tempDir('held-tls-');
    const tls = makeTestTls(fx, sport); // 폐기 목록 주소 = 이 시험 허브(Windows curl 이 받아 본다)
    sapp = await buildApiApp({ tls });
    await sapp.ready();
    const plain = createServer(
      createPlainRestGuide(() => ({ mcpPort: 4000, apiPort: sport, fingerprint: tls.fingerprint256, caPem: tls.ca, crl: tls.crl })),
    );
    dual = await listenDual({ port: sport, host: '127.0.0.1', tls: sapp.server as unknown as https.Server, plain });
  });
  after(async () => {
    dual?.close();
    await sapp?.close();
  });
  const fwd = (p: string) => p.replace(/\\/g, '/');

  test('④ 맞는 CA 면 닿는다 · 틀린 CA 면 4(인증서 · http 로 안 내려간다)', async () => {
    const sbase = `https://127.0.0.1:${sport}`;
    const ok = await run(sbase, { HUB_CA: fwd(join(fx, 'ca.pem')) });
    assert.ok(ok.code === 0 || ok.code === 6, JSON.stringify(ok));
    const bad = await run(sbase, { HUB_CA: fwd(join(fixtureTlsDir(), 'ca.pem')) });
    assert.equal(bad.code, 4, `다른 CA 면 4 — ${JSON.stringify(bad)}`);
    assert.match(bad.out, /인증서 확인 실패/);
  });

  test('⑤-a 인자 없는 길 · 평문 HTTP 허브 + CA 파일 있음(HTTPS 전환 배포) — TLS 악수 실패(35) 뒤 http 로 → 0', async () => {
    const r = await run('', { HELD_LOCKS_PORT: plainPort(), HUB_TLS_DIR: fwd(fx) });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /쥔 잠금 없음/);
  });

  test('⑤-b 인자 없는 길 · HTTPS 허브인데 CA 가 다름(CA 를 새로 만든 직후) — 4 · http(426)로 안 내려간다 · 옛 CA 후보를 알려만 준다', async () => {
    // <dir>/mcphub-tls/ca.pem = 새(틀린) CA · <dir>/mcphub-tls.bak-1/ca.pem = 라이브가 든 옛(맞는) CA
    const root = mkdtempSync(join(tmpdir(), 'held-rot-'));
    mkdirSync(join(root, 'mcphub-tls'));
    mkdirSync(join(root, 'mcphub-tls.bak-1'));
    copyFileSync(join(fixtureTlsDir(), 'ca.pem'), join(root, 'mcphub-tls', 'ca.pem'));
    copyFileSync(join(fx, 'ca.pem'), join(root, 'mcphub-tls.bak-1', 'ca.pem'));
    try {
      const r = await run('', { HELD_LOCKS_PORT: String(sport), HUB_TLS_DIR: fwd(join(root, 'mcphub-tls')) });
      assert.equal(r.code, 4, r.out);
      assert.match(r.out, /인증서 확인 실패/, '426 안내(HTTP 오류)로 둔갑하지 않는다');
      // 경계를 둔다 — 무작위 포트(…:54260)나 임시 폴더 이름 속 숫자 "426" 에 걸리지 않게(11-07 실제로 걸렸다)
      assert.doesNotMatch(r.out, /HTTP 오류|\b426\b/);
      assert.match(r.out, /옛 CA 후보: .*mcphub-tls\.bak-1\/ca\.pem/);
      // 안내대로 옛 CA 를 주면 확인된다
      const old = r.out.match(/옛 CA 후보: (\S+)/)![1];
      const again = await run(`https://127.0.0.1:${sport}`, { HUB_CA: old });
      assert.ok(again.code === 0 || again.code === 6, again.out);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('⑤-c 인자 없는 길 · 그 포트에 아무도 없다 — 3', async () => {
    const r = await run('', { HELD_LOCKS_PORT: '1', HUB_TLS_DIR: fwd(fx) });
    assert.equal(r.code, 3, r.out);
  });
});
