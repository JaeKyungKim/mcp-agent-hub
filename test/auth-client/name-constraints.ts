// CA 이름 제한 격리 실측(10-20 · scripts/make-hub-tls.ts) — 실제 클라이언트가 이름 제한을 지키나:
//   같은 시험 CA(이름 제한 = 허브 이름 DNS 만 — IP 제한은 Claude Code(Bun)가 못 받는다)로 서명한 서버 인증서 둘을 격리 허브 둘에 걸고
//     GOOD = 허브 인증서(make-hub-tls 그대로 · SAN 127.0.0.1 · localhost)
//     BAD  = 같은 CA 가 서명했지만 SAN 에 www.google.com 을 섞은 것(ca.key 가 샌 경우의 흉내 · 127.0.0.1 도 들어 있다)
//   클라이언트마다 GOOD 은 붙고 BAD 는 **이름 제한 때문에** 거절하는지 본다:
//     curl.exe · Git Bash curl(둘 다 Schannel · --cacert 만) · node(NODE_EXTRA_CA_CERTS) · Claude Code(`claude mcp get` ·
//     격리 CLAUDE_CONFIG_DIR 의 settings env — 모델 호출 없음)
//   크롬은 Windows 신뢰 저장소를 쓴다 → 시험 CA 를 사용자가 직접 등록(certutil)해야 해서 --hold <초> 동안 두 허브를 띄워 둔다.
// 사용(저장소 폴더): npx tsx test/auth-client/name-constraints.ts [--hold 1800]
import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { makeTestTls } from '../tls-helper';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'name-constraints');
const EXE =
  process.env.AUTH_CC_EXE ??
  join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const GIT_CURL = 'C:/Program Files/Git/mingw64/bin/curl.exe';
const WIN_CURL = 'C:/Windows/System32/curl.exe';
const OPENSSL = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe'].find((c) => spawnSync(c, ['version']).status === 0)!;
const PORTS = { good: { mcp: 4172, api: 4173 }, bad: { mcp: 4174, api: 4175 } };
const holdArg = process.argv.indexOf('--hold');
const HOLD_S = holdArg >= 0 ? Number(process.argv[holdArg + 1]) : 0;
const posix = (p: string) => p.replace(/\\/g, '/');

function makeBad(goodDir: string, badDir: string, crlPort: number) {
  mkdirSync(badDir, { recursive: true });
  for (const f of ['ca.pem', 'ca.key', 'ca.crl']) copyFileSync(join(goodDir, f), join(badDir, f));
  writeFileSync(
    join(badDir, 'bad.cnf'),
    ['[e]', 'basicConstraints = critical,CA:FALSE', 'keyUsage = critical,digitalSignature', 'extendedKeyUsage = serverAuth',
      'subjectAltName = IP:127.0.0.1,DNS:localhost,DNS:www.google.com', `crlDistributionPoints = URI:http://127.0.0.1:${crlPort}/tls/ca.crl`, ''].join('\n'),
  );
  const run = (args: string[]) => {
    const r = spawnSync(OPENSSL, args, { cwd: badDir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`openssl ${args[0]}: ${r.stderr}`);
  };
  run(['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'hub.key', '-out', 'hub.csr', '-subj', '/CN=www.google.com']);
  run(['x509', '-req', '-in', 'hub.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'hub.pem', '-days', '1', '-extfile', 'bad.cnf', '-extensions', 'e']);
  rmSync(join(badDir, 'ca.key')); // 허브는 CA 키를 안 읽는다 — 시험 폴더에도 남기지 않는다
}

function curl(exe: string, url: string, ca: string) {
  const r = spawnSync(exe, ['-sS', '-m', '10', '--cacert', ca, url], { encoding: 'utf8' });
  return r.status === 0 ? `OK ${r.stdout.slice(0, 40)}` : `FAIL(${r.status}) ${r.stderr.trim().split('\n')[0]}`;
}
function nodeFetch(url: string, ca: string) {
  const r = spawnSync(process.execPath, ['-e', `fetch(${JSON.stringify(url)}).then(r=>r.text()).then(t=>console.log('OK '+t.slice(0,40)),e=>{console.log('FAIL '+(e.cause?.code||'')+' '+(e.cause?.message||e.message));process.exit(1)})`], {
    encoding: 'utf8',
    env: { ...process.env, NODE_EXTRA_CA_CERTS: ca },
  });
  return r.stdout.trim();
}
/** Claude Code 를 격리 설정 폴더로 — ⚠️ 이 셸에 이미 NODE_EXTRA_CA_CERTS(진짜 허브 CA)가 있으면 그것이 격리 settings env 를
 *  이긴다(10-20 첫 실행에서 GOOD 까지 실패) → 빼고 넘긴다. */
const ccEnv = (cfgDir: string) => {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: cfgDir };
  delete env.NODE_EXTRA_CA_CERTS;
  return env;
};
function claudeGet(cfgDir: string, name: string) {
  const r = spawnSync(EXE, ['mcp', 'get', name], { encoding: 'utf8', env: ccEnv(cfgDir), timeout: 90_000 });
  const status = (r.stdout + r.stderr).split('\n').find((l) => /Status:/.test(l)) ?? (r.stdout + r.stderr).trim().slice(0, 200);
  return status.trim();
}

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const goodDir = posix(join(OUT, 'tls-good'));
  const badDir = posix(join(OUT, 'tls-bad'));
  makeTestTls(goodDir, PORTS.good.api);
  makeBad(goodDir, badDir, PORTS.bad.api);
  rmSync(join(goodDir, 'ca.key')); // 둘 다 만든 뒤 CA 키는 지운다(크롬 실측 때 사용자가 이 CA 를 등록한다)
  const ca = new X509Certificate(readFileSync(join(goodDir, 'ca.pem')));
  const caPath = join(goodDir, 'ca.pem');
  console.log(`시험 CA ${ca.subject.replace(/\n/g, ' ')} · serial ${ca.serialNumber} · SHA-1 ${ca.fingerprint} · 만료 ${ca.validTo}`);
  console.log(`  BAD SAN ${new X509Certificate(readFileSync(join(badDir, 'hub.pem'))).subjectAltName}`);

  const sink: HubLine[] = [];
  const hubs: HubInstance[] = [];
  for (const k of ['good', 'bad'] as const) {
    const db = join(OUT, `${k}.db`);
    makeFreshDb(db, join(REPO, 'drizzle'));
    const h = new HubInstance({
      tag: k, repoDir: REPO, dbPath: db, filesDir: join(OUT, `files-${k}`), mcpPort: PORTS[k].mcp, apiPort: PORTS[k].api, now: Date.now, sink,
      env: { HUB_TLS: '', HUB_TLS_DIR: k === 'good' ? goodDir : badDir },
    });
    await h.start();
    hubs.push(h);
  }
  try {
    const rows: string[][] = [];
    for (const k of ['good', 'bad'] as const) {
      const url = `https://127.0.0.1:${PORTS[k].api}/health`;
      rows.push([k, 'curl.exe(Schannel)', curl(WIN_CURL, url, caPath)]);
      rows.push([k, 'Git Bash curl(Schannel)', curl(GIT_CURL, url, caPath)]);
      rows.push([k, 'node(OpenSSL)', nodeFetch(url, caPath)]);
    }
    // Claude Code — 격리 설정 폴더(settings env 에 CA · user 범위에 두 서버)
    const cfg = join(OUT, 'claude-config');
    mkdirSync(cfg, { recursive: true });
    writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ env: { NODE_EXTRA_CA_CERTS: posix(caPath) } }, null, 2));
    for (const k of ['good', 'bad'] as const) {
      spawnSync(EXE, ['mcp', 'add', '-s', 'user', '--transport', 'http', `nc-${k}`, `https://127.0.0.1:${PORTS[k].mcp}/mcp`], {
        encoding: 'utf8', env: ccEnv(cfg),
      });
    }
    for (const k of ['good', 'bad'] as const) rows.push([k, 'Claude Code(Bun) mcp get', claudeGet(cfg, `nc-${k}`)]);
    console.log('\n결과(GOOD 은 붙고 BAD 는 거절이어야):');
    for (const [k, c, v] of rows) console.log(`  ${k.padEnd(4)} · ${c.padEnd(26)} · ${v}`);
    const sessions = sink.filter((l) => /Session initialized/.test(l.text)).map((l) => `${l.hub}: ${l.text.slice(0, 90)}`);
    console.log(`\n허브 로그 Session initialized: ${sessions.length ? sessions.join(' | ') : '없음'}`);
    if (HOLD_S > 0) {
      console.log(`\n크롬 실측용으로 ${HOLD_S}초 띄워 둔다:\n  GOOD https://127.0.0.1:${PORTS.good.api}/health\n  BAD  https://127.0.0.1:${PORTS.bad.api}/health`);
      console.log(`  시험 CA 파일 ${caPath}`);
      await new Promise((r) => setTimeout(r, HOLD_S * 1000));
    }
  } finally {
    for (const h of hubs) await h.stop();
    if (existsSync(join(OUT, 'claude-config'))) rmSync(join(OUT, 'claude-config'), { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
