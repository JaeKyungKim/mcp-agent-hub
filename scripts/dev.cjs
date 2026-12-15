// npm run dev — 허브와 대시보드를 앞에서 같이 띄운다(2026-10-29 소유자 "git 에서 받아 init.sh 뒤 npm run dev 하면 되나요?" → "만들기").
//
// 순서 = 허브(`node start-server.js` — pm2 가 띄우는 것과 같은 입구 · 개발 복제본은 늘 tsx) → REST 포트(PORT_API)가 열렸나 →
//   대시보드(hub-ui 의 vite dev · PORT_UI). Ctrl+C(또는 둘 중 하나가 끝나면) 둘 다 내린다(Windows = 나무째 taskkill).
// 자리 · 포트는 허브와 같은 규칙: DB = DB_PATH › HUB_DATA_DIR/hub.db › ./hub.db(src/util/data-dir.ts) · PORT_MCP · PORT_API · PORT_UI.
// 평문으로 띄우려면 HUB_TLS=off(인증서 자리에 인증서가 있으면 같은 포트가 HTTPS 다).
//
// 거절(종료 3) — 띄우기 전에:
//   · .env 에 HUB_LIVE_DATA 값이 있고 DB_PATH · HUB_DATA_DIR 를 안 줌 = 이 폴더의 hub.db 는 다른 폴더에서 도는 허브의 라이브 DB — 그대로
//     띄우면 그것을 연다(the operator's mark, also read by init.sh — audit #3780 A-5)
//   · 세 포트 중 하나라도 무엇이 받고 있음(떠 있는 허브와 겹쳐 띄우지 않는다)
// 실패(종료 1): 의존성 없음(bash init.sh ① ②) · DB 에 표가 없음(bash init.sh ③) · 허브가 60초 안에 포트를 안 엶.
// 시험(test/dev-launcher.test.ts)용: DEV_ENV_FILE(.env 대신) · DEV_STOP_ON_STDIN_END=1(입력이 닫히면 내린다 — Windows 에서 시험이
//   Ctrl+C 를 보낼 수 없어서).
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const UI = path.join(ROOT, 'hub-ui');
// 기본 포트 = src/util/ports.ts 와 같은 값(이 파일은 CommonJS 라 TS 를 못 부른다 — 갈라지면 test/ports.test.ts 가 빨개진다)
const PORT_MCP = Number(process.env.PORT_MCP) || 4000;
const PORT_API = Number(process.env.PORT_API) || 4001;
const PORT_UI = Number(process.env.PORT_UI) || 5173;

const say = (s) => console.log(`[dev] ${s}`);
const stop = (code, why) => {
  say(why);
  process.exit(code);
};

function portBusyOn(port, host) {
  return new Promise((ok) => {
    const s = net.connect(port, host);
    s.setTimeout(2000, () => (s.destroy(), ok(false)));
    s.on('connect', () => (s.destroy(), ok(true)));
    s.on('error', () => ok(false));
  });
}
// vite dev 는 localhost 를 IPv6(::1)로만 열 때가 있다(10-29 실측 — 127.0.0.1 로는 안 붙었다) → 둘 다 본다
const portBusy = async (port) => (await portBusyOn(port, '127.0.0.1')) || (await portBusyOn(port, '::1'));
async function waitPort(port, secs, alive) {
  const end = Date.now() + secs * 1000;
  while (Date.now() < end) {
    if (!alive()) return false;
    if (await portBusy(port)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

(async () => {
  for (const [p, what] of [
    [path.join(ROOT, 'node_modules', 'tsx'), '서버 의존성'],
    [path.join(UI, 'node_modules', 'vite'), '대시보드 의존성'],
  ])
    if (!fs.existsSync(p)) stop(1, `✗ ${what}이 없습니다 — bash init.sh(① ②) 를 먼저`);

  const envFile = process.env.DEV_ENV_FILE || path.join(ROOT, '.env');
  const placed = Boolean(process.env.DB_PATH || process.env.HUB_DATA_DIR?.trim());
  if (!placed && fs.existsSync(envFile) && /^[ \t]*HUB_LIVE_DATA[ \t]*=[ \t]*[^\s#]/m.test(fs.readFileSync(envFile, 'utf8')))
    stop(3, `✗ ${envFile} 에 HUB_LIVE_DATA 가 있습니다(라이브 자료가 있는 폴더) — 그대로 띄우면 라이브 DB 를 엽니다. 임시 HUB_DATA_DIR 나 DB_PATH 를 주세요`);

  // 포트를 DB 보다 먼저 — 떠 있는 허브가 있으면 그 DB 를 열어 보기도 전에 멈춘다
  for (const p of [PORT_MCP, PORT_API, PORT_UI])
    if (await portBusy(p)) stop(3, `✗ 포트 ${p} 에서 무엇이 받고 있습니다 — 떠 있는 허브와 겹쳐 띄우지 않습니다(PORT_MCP · PORT_API · PORT_UI 로 바꾸세요)`);

  // 자리는 허브와 같은 함수로(src/util/data-dir.ts) — tsx 의 require 훅으로 TS 를 그대로 읽는다(start-server.js 와 같은 길)
  require('tsx/cjs');
  const { hubDbPath, siblingDirsInUse } = require('../src/util/data-dir.ts');
  const siblings = siblingDirsInUse();
  if (siblings.length)
    say(`⚠️ 이 클론 옆의 폴더를 씁니다: ${siblings.join(' ')} — 같은 상위 폴더에 다른 허브가 있으면 함께 쓰게 됩니다(따로 두려면 HUB_DATA_DIR)`);
  const db = hubDbPath(process.env, ROOT);
  let tables = 0;
  if (fs.existsSync(db)) {
    const d = new (require('better-sqlite3'))(db, { readonly: true, fileMustExist: true });
    tables = d.prepare('select count(*) n from sqlite_master where type = ? and name not like ?').get('table', 'sqlite_%').n;
    d.close();
  }
  if (tables === 0) stop(1, `✗ ${db} 에 표가 없습니다 — bash init.sh(③ DB 표 만들기) 를 먼저`);

  const kids = [];
  let closing = false;
  const killAll = () => {
    for (const k of kids) {
      if (k.exitCode !== null || k.signalCode !== null) continue;
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else k.kill('SIGTERM');
    }
  };
  const shutdown = (code, why) => {
    if (closing) return;
    closing = true;
    say(`${why} — 둘 다 내립니다`);
    killAll();
    process.exitCode = code;
  };
  const run = (name, args, cwd, env) => {
    // stdin 은 주지 않는다 — 이 실행기가 stdin 을 읽는 동안(DEV_STOP_ON_STDIN_END) 같은 파이프를 물려받은 vite 가 뜨다 멈췄다
    // (10-29 Windows 실측 · 혼자 띄운 vite 는 파이프로도 떴다). Ctrl+C 는 콘솔 신호라 stdin 없이도 둘 다 받는다.
    const k = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
    k.on('exit', (code, sig) => shutdown(code ?? 1, `${name} 끝남(${sig ?? code})`));
    kids.push(k);
    return k;
  };
  process.on('SIGINT', () => shutdown(130, 'Ctrl+C'));
  process.on('SIGTERM', () => shutdown(143, 'SIGTERM'));
  if (process.env.DEV_STOP_ON_STDIN_END === '1') {
    process.stdin.on('end', () => shutdown(0, '입력 닫힘'));
    process.stdin.resume();
  }

  say(`허브 띄움 — DB ${db} · MCP :${PORT_MCP} · REST :${PORT_API}`);
  const hub = run('허브', [path.join(ROOT, 'start-server.js')], ROOT, process.env);
  if (!(await waitPort(PORT_API, 60, () => hub.exitCode === null && !closing))) {
    if (!closing) shutdown(1, `허브가 60초 안에 포트 ${PORT_API} 를 열지 않았습니다`);
    return;
  }
  say('허브 떴음 — 대시보드 띄움');
  // vite 는 bin 을 exports 에 안 싣는다 → package.json 의 bin 칸(옛 운영 입구 start-ui.cjs 와 같은 길 · 11-26 운영은 ui-server.ts)
  const vitePkg = require.resolve('vite/package.json', { paths: [UI] });
  const viteBin = path.join(path.dirname(vitePkg), require(vitePkg).bin.vite);
  run('대시보드', [viteBin, '--strictPort', '--configLoader', 'bundle'], UI, { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' });
  if (await waitPort(PORT_UI, 60, () => !closing)) say(`떴습니다 — 대시보드 127.0.0.1:${PORT_UI} · Ctrl+C 로 둘 다 내립니다`);
})().catch((e) => {
  console.error('[dev] 실패:', e);
  process.exit(1);
});
