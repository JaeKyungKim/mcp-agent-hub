// 2a-0 K1(docs/DESIGN-auth-2a.md 4 절) — 데스크톱 앱 Code 탭의 MCP OAuth 를 사람이 직접 해 보는 자리.
// 격리 허브(4150) + 실험 OAuth 앞단(oauth-front.mjs · 4152 · 자동 승인 끔 → 브라우저에 "승인" 링크) 을 띄우고, 세션 폴더에 .mcp.json 을 쓴다.
// 사람이 할 일: 데스크톱 앱에서 그 폴더로 새 Code 세션 → (물으면 프로젝트 MCP 허용) → `/mcp` → hubk1 → 로그인 → 브라우저의 "승인".
// 설정에 머리 `X-Hub-Auth: oauth` 를 넣는다 — 머리가 있어도 401 이면 OAuth 로 가는지(2-5 스위치의 전제).
// 라이브 무관 · 끝 = 이 프로세스를 끄면 둘 다 내려간다(K1_MINUTES 뒤 저절로) · 실험 토큰은 그 세션에서 `/mcp` → 지우기 또는 다음 정리 때.
//   npx tsx test/auth-client/k1-serve.ts <세션 폴더>      # T_ACCESS=120 T_ABS=600 K1_MINUTES=60
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'k1');
const FOLDER = process.argv[2] ? resolve(process.argv[2]) : '';
if (!FOLDER) throw new Error('세션 폴더를 주라 — npx tsx test/auth-client/k1-serve.ts <폴더>');
const ACCESS_TTL_S = Number(process.env.T_ACCESS ?? 120);
const REFRESH_ABS_S = Number(process.env.T_ABS ?? 600);
const MINUTES = Number(process.env.K1_MINUTES ?? 60);
// K1_LAN=<허브 LAN 주소> — 다른 머신(예: 데스크톱 앱 SSH 로 띄운 우분투 Claude Code)이 닿게 앞단을 LAN 에 연다(11-03 K4 우분투)
//   그때 .mcp.json 은 <폴더>에 쓰고 내용을 찍는다(그 머신에 사람이 옮긴다) · 서버 이름 = K1_NAME(기본 hubk1)
const LAN = process.env.K1_LAN ?? '';
const NAME = process.env.K1_NAME ?? 'hubk1';
const PUBLIC = LAN || '127.0.0.1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jl = (f: string): any[] => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  mkdirSync(FOLDER, { recursive: true });
  const db = join(OUT, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({ tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: 4150, apiPort: 4151, now: Date.now, sink });
  await hub.start();
  const olog = join(OUT, 'oauth.jsonl');
  // 데스크톱 앱은 http 로그인 주소를 안 연다(11-03 "https여야 합니다") → 허브 인증서(SAN 에 127.0.0.1)로 https.
  //   Code 탭의 Claude Code 는 settings env 의 허브 CA 를 믿는다 · 브라우저가 믿는지는 이 시험이 본다(③).
  const tlsDir = process.env.K1_TLS_DIR ?? join(REPO, '..', 'mcphub-tls');
  const front: ChildProcess = spawn(process.execPath, [join(WORK, 'oauth-front.mjs')], {
    env: {
      ...process.env, EXP_PORT: '4152', EXP_TARGET: '4150', EXP_LOG: olog, EXP_ACCESS_TTL_S: String(ACCESS_TTL_S), EXP_REFRESH_ABS_S: String(REFRESH_ABS_S), EXP_AUTO_APPROVE: '0',
      EXP_TLS_CERT: join(tlsDir, 'hub.pem'), EXP_TLS_KEY: join(tlsDir, 'hub.key'),
      ...(LAN ? { EXP_HOST: '0.0.0.0', EXP_PUBLIC_HOST: LAN } : {}),
    },
    stdio: 'inherit',
  });
  const end = async () => {
    front.kill();
    await hub.stop();
    process.exit(0);
  };
  process.on('SIGINT', end);
  process.on('SIGTERM', end);
  for (let i = 0; i < 50 && !jl(olog).some((l) => l.ev === 'listen'); i++) await sleep(200);
  const mcpJson = JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url: `https://${PUBLIC}:4152/mcp`, headers: { 'X-Hub-Auth': 'oauth' } } } }, null, 2) + '\n';
  writeFileSync(join(FOLDER, '.mcp.json'), mcpJson);
  console.log(`K1 준비 — 앞단 https://${PUBLIC}:4152(허브 인증서${LAN ? ' · LAN 에 열림' : ''}) · 허브 4150 · 세션 폴더 ${FOLDER} · access ${ACCESS_TTL_S}s · 가족 ${REFRESH_ABS_S}s · ${MINUTES}분 뒤 끝`);
  if (LAN) console.log(`그 머신의 세션 폴더에 둘 .mcp.json:\n${mcpJson}`);
  console.log(`기록 = ${olog}`);
  await sleep(MINUTES * 60_000);
  await end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
