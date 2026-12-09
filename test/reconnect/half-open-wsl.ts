// 진짜 반쯤 열림(B5 · 10-20) — 클라이언트 경로가 FIN 없이 죽은 MCP GET 스트림을 허브가 알아채나 · 같은 세션의 새 GET 이
// 409 → 200 으로 바뀌나. 모델 호출 없음.
//
// 왜 WSL: localhost 로는 반쯤 열림을 못 만든다(프로세스가 죽어도 커널이 FIN 을 보낸다 · 재접속 시험대 장면 E 는 중계기가 서버 쪽
// 연결을 살려 둔다). WSL 은 같은 PC 의 **다른 TCP 스택**이다 — WSL 에서 GET 스트림을 연 뒤 WSL 안에 허브 주소로 가는
// `blackhole` 경로를 넣으면 그 뒤 WSL 이 보내는 패킷(ACK · keepalive 응답)이 모두 사라진다 = 경로가 죽은 것(NAT 매핑 소실 ·
// Wi-Fi 끊김)과 같다. FIN 도 RST 도 안 간다.
//
// 격리 허브(4186/4187 · 새 DB · 그때그때 만든 인증서) 를 keepalive 끔(0) · 켬(30000) 두 번. 각 판:
//   ① Windows 에서 initialize → 세션 ② WSL curl 이 그 세션의 GET 스트림을 연다 ③ WSL 에 blackhole 경로(T0)
//   ④ 3초마다 Windows 에서 같은 세션 GET → 409(옛 스트림을 쥐고 있다) / 200(정리됐다) · 허브 로그의 GET stream closed 줄과 까닭
// 끝나면 경로를 지우고 WSL curl 을 끝낸다 · 처음에 배포판이 꺼져 있었으면 다시 끈다(--terminate).
// 사용(저장소 폴더): npx tsx test/reconnect/half-open-wsl.ts [--distro Ubuntu-24.04] [--wait 120]   — 결과 test/reconnect/results/half-open-wsl/
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from './hub';
import { makeTestTls } from '../tls-helper';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'half-open-wsl');
const MCP = 4186;
const API = 4187;
const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const DISTRO = arg('--distro', 'Ubuntu-24.04');
const WAIT_S = Number(arg('--wait', '120'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function wsl(cmd: string, timeoutMs = 60_000): { code: number | null; out: string } {
  const r = spawnSync('wsl.exe', ['-d', DISTRO, '-u', 'root', '--', 'sh', '-c', cmd], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\0/g, '').trim() };
}
function distroRunning(): boolean {
  const r = spawnSync('wsl.exe', ['-l', '-v'], { encoding: 'utf16le', windowsHide: true });
  const line = String(r.stdout ?? '')
    .split(/\r?\n/)
    .find((l) => l.includes(DISTRO));
  return !!line && /Running/.test(line);
}

/** Windows 쪽 https 요청 하나 — GET 이면 머리만 받고 끊는다 */
function req(method: 'POST' | 'GET', ca: Buffer, sid: string | undefined, body?: unknown, timeoutMs = 4000) {
  return new Promise<{ status: number; sid?: string; text: string }>((resolve) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = https.request(
      {
        host: '127.0.0.1', port: MCP, path: '/mcp', method, ca, servername: 'localhost', agent: false,
        headers: {
          accept: 'application/json, text/event-stream',
          ...(data ? { 'content-type': 'application/json' } : {}),
          ...(sid ? { 'mcp-session-id': sid } : {}),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const got = res.headers['mcp-session-id'] as string | undefined;
        if (method === 'GET' && status === 200) {
          res.destroy(); // 스트림은 열린 것만 보면 된다
          resolve({ status, text: '' });
          return;
        }
        let t = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (t += c));
        res.on('end', () => resolve({ status, sid: got, text: t }));
      },
    );
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 0, text: e.message }));
    if (data) r.write(data);
    r.end();
  });
}

interface RunResult {
  keepAliveMs: number;
  opened: boolean;
  closedAfterS: number | null;
  closeReason: string | null;
  first200AfterS: number | null;
  n409: number;
  note: string;
}

async function oneRun(keepAliveMs: number, host: string, ca: Buffer, fx: string): Promise<RunResult> {
  const dir = join(OUT, `ka-${keepAliveMs}`);
  mkdirSync(dir, { recursive: true });
  const db = join(dir, 'hub.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({
    tag: `ka${keepAliveMs}`, repoDir: REPO, dbPath: db, filesDir: join(dir, 'files'), mcpPort: MCP, apiPort: API, now: Date.now, sink,
    env: { HUB_TLS: '', HUB_TLS_DIR: fx, HUB_TCP_KEEPALIVE_MS: String(keepAliveMs) },
  });
  await hub.start();
  let curl: ChildProcess | null = null;
  const res: RunResult = { keepAliveMs, opened: false, closedAfterS: null, closeReason: null, first200AfterS: null, n409: 0, note: '' };
  try {
    const ka = sink.find((l) => l.text.includes('TCP keepalive:'));
    console.log(`  허브: ${ka?.text.trim() ?? '(keepalive 줄 없음)'}`);
    const init = await req('POST', ca, undefined, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'half-open-wsl', version: '0' } },
    });
    const sid = init.sid;
    if (!sid) throw new Error(`initialize 실패: ${init.status} ${init.text.slice(0, 200)}`);
    await req('POST', ca, sid, { jsonrpc: '2.0', method: 'notifications/initialized' });

    // ② WSL 이 GET 스트림을 연다(-k: 시험 인증서는 루프백 이름만 — 인증서 확인은 이 실험의 대상이 아니다)
    curl = spawn('wsl.exe', ['-d', DISTRO, '-u', 'root', '--', 'curl', '-skN', '-H', `mcp-session-id: ${sid}`, '-H', 'accept: text/event-stream', `https://${host}:${MCP}/mcp`], { windowsHide: true });
    const t0Open = Date.now();
    while (!sink.some((l) => l.text.includes(`GET stream opened: ${sid}`))) {
      if (Date.now() - t0Open > 20_000) throw new Error('WSL 의 GET 스트림이 20초 안에 안 열렸다(방화벽? 허브 주소?)');
      await sleep(200);
    }
    res.opened = true;
    // 스트림이 정말 잡혀 있나 — 같은 세션 GET 은 409 여야 한다(아니면 실험이 안 된다)
    const pre = await req('GET', ca, sid);
    if (pre.status !== 409) throw new Error(`blackhole 전 같은 세션 GET 이 ${pre.status} — 스트림이 안 잡혀 있다`);

    // ③ 경로를 죽인다
    const bh = wsl(`ip route add blackhole ${host}/32`);
    if (bh.code !== 0) throw new Error(`blackhole 경로를 못 넣었다: ${bh.out}`);
    const T0 = Date.now();
    console.log(`  T0 = blackhole ${host}/32 (WSL 쪽 패킷이 모두 사라진다 · FIN/RST 없음)`);

    // ④ 3초마다 같은 세션 GET
    while (Date.now() - T0 < WAIT_S * 1000) {
      // ⚠️ 409 를 받는 시도도 GET 핸들러를 지나 opened/closed(client disconnect) 한 쌍을 남긴다 — WSL 스트림의 닫힘은 소켓 오류 쪽
      // 닫힘 줄 끝에 ` · age=…` 가 붙는다(10-21) — 여는 괄호까지만 맞춘다
      const closed = sink.find((l) => l.at >= T0 && l.text.includes(`GET stream closed: ${sid}`) && !l.text.includes('(client disconnect'));
      if (closed && res.closedAfterS === null) {
        res.closedAfterS = Math.round((closed.at - T0) / 100) / 10;
        res.closeReason = closed.text.replace(/^.*GET stream closed: \S+ /, '').trim();
        console.log(`  +${res.closedAfterS}s 허브: GET stream closed ${res.closeReason}`);
      }
      const g = await req('GET', ca, sid, undefined, 2500);
      const s = Math.round((Date.now() - T0) / 100) / 10;
      if (g.status === 409) res.n409++;
      if (g.status === 200) {
        res.first200AfterS = s;
        console.log(`  +${s}s 같은 세션 GET → 200(새 스트림 받아짐)`);
        break;
      }
      if (res.n409 === 1 || res.n409 % 10 === 0) console.log(`  +${s}s 같은 세션 GET → ${g.status}`);
      await sleep(3000);
    }
    if (res.first200AfterS === null) res.note = `${WAIT_S}초 동안 내내 409 — 허브가 죽은 스트림을 쥐고 있다`;
  } catch (e) {
    res.note = `실험 실패: ${(e as Error).message}`;
    console.log(`  🔴 ${res.note}`);
  } finally {
    wsl(`ip route del blackhole ${host}/32 2>/dev/null; pkill -f 'curl -skN' 2>/dev/null; true`);
    curl?.kill();
    await hub.stop();
    writeFileSync(join(dir, 'hub-log.txt'), sink.map((l) => `${new Date(l.at).toISOString()} ${l.text}`).join('\n'));
  }
  return res;
}

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const wasRunning = distroRunning();
  // ⚠️ wsl.exe 가 셸을 한 겹 더 거친다 — 명령에 `$` 를 쓰면 그 겹에서 풀려 버린다(실측: awk '{print $3}' 가 줄 전체) → 여기서 가른다
  const gw = wsl('ip route show default');
  const host = /\bvia (\d+\.\d+\.\d+\.\d+)/.exec(gw.out)?.[1] ?? '';
  if (gw.code !== 0 || !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    console.error(`WSL(${DISTRO}) 에서 Windows 쪽 주소를 못 읽었다: ${gw.out}`);
    process.exit(1);
  }
  console.log(`WSL ${DISTRO} · Windows 쪽 주소 ${host} · 기다림 ${WAIT_S}초 · 처음 상태 ${wasRunning ? '켜짐' : '꺼짐'}`);
  const fx = join(OUT, 'tls').replace(/\\/g, '/');
  const tls = makeTestTls(fx, API);
  const results: RunResult[] = [];
  try {
    for (const ka of [0, 30_000]) {
      console.log(`\n=== keepalive ${ka ? `${ka}ms` : '끔'}`);
      results.push(await oneRun(ka, host, tls.ca, fx));
    }
  } finally {
    if (!wasRunning) spawnSync('wsl.exe', ['--terminate', DISTRO], { windowsHide: true });
  }
  console.log('\n| keepalive | 허브가 닫음(T0 뒤) | 까닭 | 같은 세션 GET 200(T0 뒤) | 그 전 409 | 비고 |');
  console.log('|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(
      `| ${r.keepAliveMs ? `${r.keepAliveMs / 1000}초` : '끔'} | ${r.closedAfterS ?? '—'}${r.closedAfterS !== null ? '초' : ''} | ${r.closeReason ?? '—'} | ` +
        `${r.first200AfterS ?? '—'}${r.first200AfterS !== null ? '초' : ''} | ${r.n409} | ${r.note} |`,
    );
  }
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  const [off, on] = results;
  // 닫힘 줄은 b75dd50 부터 코드만 적는다(`reset — ECONNRESET · age=…` · src/mcp/session-log.ts streamCloseReason) — 옛 기대
  // `peer gone` 은 그 뒤 늘 🔴 였다(10-27 점검). Windows 허브에선 keepalive 가 끊으면 ECONNRESET(10-20 실측).
  const ok = !!off && !!on && off.opened && on.opened && off.first200AfterS === null && off.closedAfterS === null &&
    on.first200AfterS !== null && !!on.closeReason?.includes('ECONNRESET');
  console.log(ok ? '\n✅ 끔 = 내내 409 · 켬 = 커널이 끊고 같은 세션 GET 이 다시 받아진다' : '\n🔴 기대와 다르다 — 위 표와 results/half-open-wsl/*/hub-log.txt');
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
