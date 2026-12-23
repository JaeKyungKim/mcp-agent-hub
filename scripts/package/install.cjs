// 설치 꾸러미의 설치 — 꾸러미 뿌리에 install.cjs 로 실린다(ADR-005 #3171 D9 · D10 · D11 · 만드는 곳 = scripts/build-package.ts).
// bash · git · tsx · npm 없이 node 하나로 첫 설치를 한다(소스 설치 init.sh 의 꾸러미 판). **다시 돌려도 된다** — 된 단계는 알아보고 그대로 둔다.
//
//   ⓪ 꾸러미 확인   도장(stamp.json) · 이 PC 의 Node 판(지원 목록 · 옛 도장은 ABI) · OS(start.cjs 와 같은 검사) · 파일마다 sha256 이 도장과 같나
//   ① 자리 셋       자료 HUB_DATA_DIR · 키 HUB_KEYS_DIR(자료와 다른 자리) · 로그 LOG_DIR — 셋 다 꾸러미 밖(D10 · 꾸러미는 판마다 바뀐다)
//                   + 받는 주소(127.0.0.1 = 이 PC 만 · --lan = 0.0.0.0) · 포트 · 언어 — 인자 › 지난 .env › 기본
//                   인증서가 아직 없으면 openssl 이 있어야 한다(앞 조건 · D9) — 없으면 아무것도 쓰기 전에 멈춘다(Git for Windows 를 가리킨다)
//   ② 환경 파일     이 폴더의 .env(꾸러미 ecosystem.config.js 가 읽어 pm2 에 넘긴다) — 바뀐 것만 쓴다
//   ③ DB 표         <자료>/hub.db 가 없으면 tools/apply-sql.cjs --create drizzle/*.sql(빈 DB 에 스키마만 · 복사 아님 · 파일마다 트랜잭션 + 원장)
//                   있으면 원장(_migrations)과 견줘 모두 들었으면 그대로 · 빠진 것이 있으면 **멈춘다**(새 판 — 글이 --upgrade-from 을 가리킨다 · 아래 ■)
//   ④ 인증서        <자료>/tls 에 없으면 tools/make-hub-tls.cjs(127.0.0.1 이면 --loopback-only · LAN 이면 이 PC 주소) · 있으면 그대로
//   ⑤ pm2           허브(mcp-hub) → REST 포트가 열렸나 → 대시보드(hub-ui) → 포트 → pm2 save(D11)
//                   ⛔ pm2 restart 를 쓰지 않는다 — env 는 pm2 delete + start 로만 바뀐다(.env 가 바뀌었거나 --relaunch 면 그렇게)
//                   ⛔ 다른 폴더의 mcp-hub · hub-ui 는 덮지 않는다(3) · 띄울 포트에서 무엇이 받으면 띄우지 않는다(3)
//                   앱의 node = 이 설치기의 node(HUB_INSTALL_NODE → ecosystem 이 링크를 풀어 interpreter — fnm 임시 링크가 dump 에 안 남게)
//   끝 안내         주소 · 계정(DB 의 계정 수로 — 0 이면 첫 계정 · 있으면 "이미 있다") · 클라이언트 CA · pm2 규칙
//                   · 로그온 띄우기(Windows = 사용자 Run 키를 읽어 · Linux = pm2 startup 의 systemd 단위 pm2-<사용자>.service 를 읽어 —
//                     있으면 그 이름 · 없으면 ⚠️ 거는 법) · 방화벽(Windows = node.exe 허용 · Linux = ufw) · 화면 없는 Linux 의 첫 계정 = SSH 터널(12-05 · #3452 P7)
//
// ■ 판 올리기 = 새 꾸러미 폴더에서 node install.cjs --upgrade-from <옛 꾸러미 폴더>(D10 · 11-27 소유자 정함)
//   검사(아무것도 바꾸기 전 · 하나라도 아니면 2 · 3 · 4): 옛 폴더가 있다 · 꾸러미 도장 · 같은 이름 · 이 폴더와 다르다(같거나 서로 안도 아님) · .env 가 있다
//     · 설정 = 옛 .env 그대로(자리 · 포트 · 받는 주소 · 언어 — 인자가 옛 값과 다르면 3 · 묻지 않는다 · 자리가 옛 폴더 안이면 3)
//     · pm2 의 mcp-hub · hub-ui = 옛 폴더의 것이거나 없다(셋째 폴더 · 이 폴더의 것 = 3) · DB 가 있다 · 원장 · 원장에 이 꾸러미 drizzle 에 없는
//       이름(옛 판이 더 새것 = 내리기) = 3 · 백업 이름이 비었다 · 옛 앱이 쥔 것 말고 포트가 비었다(--skip-pm2 면 셋 다)
//   차례: ② .env(옛 값 · 손으로 넣은 칸까지) → ③ 옛 앱 pm2 delete(hub-ui → mcp-hub · 포트가 놓일 때까지) → 백업 tools/backup-db.cjs
//     <자료>/backups/hub.db.pre-<판>-<짧은 커밋>(VACUUM INTO · ⛔ 파일 복사 금지 · 같은 이름이면 위에서 3) → 빠진 SQL 만 tools/apply-sql.cjs → 원장이
//     다 찼나 → ④ 인증서(있으면 그대로) → ⑤ pm2(이 폴더로 · mcp-hub → 포트 → hub-ui → save) · --skip-pm2 면 pm2 만 건너뛴다(손 확인용)
//   옛 앱을 내린 뒤 멈추면 되돌리는 손 절차를 붙인다(rollbackNotes · 옛 폴더에서 node install.cjs --relaunch · SQL 이 들어갔으면 "DB 를 백업으로
//     되돌릴지는 사람이 정한다") · 옛 폴더 · 백업은 자동으로 지우지 않는다. 자리 옮기기 · 판 내리기는 이 기능 밖.
//
// 쓰는 법: node install.cjs [--data <폴더>] [--keys <폴더>] [--logs <폴더>] [--lan | --local] [--port-mcp N] [--port-api N] [--port-ui N]
//                          [--lang ko|en] [--yes] [--skip-pm2] [--relaunch] [--wait-secs N] [--upgrade-from <옛 꾸러미 폴더>]
//   터미널이면 자리 · 받는 주소를 묻는다(엔터 = 기본) · --yes 이거나 터미널이 아니거나 판 올리기면 묻지 않는다.
// 종료: 0 끝 · 1 단계 실패 · 2 사용법 · 꾸러미가 온전하지 않다 · 옛 꾸러미 폴더가 아니다 · 3 거절(자리 규칙 · 겹치는 pm2 · 포트 · 판 올리기가 필요 ·
//       판 올리기 조건) · 4 앞 조건 없음(Node · OS · openssl · pm2)
// ⛔ 도구(tools/*.cjs) · pm2 start 에 주는 env 는 셸 env 에서 허브 자리 · 동작 값(start.cjs SHELL_DROP)을 걷고 이 .env 값만(toolEnv) — 셸의
//   DB_PATH · HUB_* 가 섞여 다른 허브의 DB 에 표를 깔거나 · 허브 앱 env 와 pm2 dump 에 남지 않게(12-08 리뷰 I1).
// ⛔ Node 기본 모듈과 이 꾸러미 파일만.
// ■ 글 언어(12-05 · 공개 계획 #3466 1c) = HUB_SCRIPT_LANG(내비게이터가 넘긴다) › --lang › .env 의 HUB_LANG › 이 PC 표시 언어 — start.cjs 의 T · setLang.
//   허브 언어(P3): 새 설치(.env 없음)면 그 언어를 .env 의 HUB_LANG 에 쓴다 · 다시 돌리기 · 판 올리기는 있는 값 그대로(--lang 을 주면 그것).
//   도구 출력(tools/*.cjs)은 한국어 그대로 — 영어면 인증서 만들기는 출력을 받아 이 설치기가 영어로 줄인다.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const S = require('./start.cjs');

const PKG = __dirname;
const ENV_FILE = path.join(PKG, '.env');
const EXIT = Object.freeze({ OK: 0, STEP: 1, USAGE: 2, REFUSE: 3, PRE: 4 });
const APPS = Object.freeze({ hub: 'mcp-hub', ui: 'hub-ui' });
const TLS_FILES = ['ca.pem', 'hub.pem', 'hub.key'];
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

const T = S.T;
class Stop extends Error {
  /** usage = 실패 글 뒤에 쓰는 법을 붙인다(인자 문제) */
  constructor(code, msg, usage = false) {
    super(msg);
    this.code = code;
    this.usage = usage;
  }
}
const say = (s = '') => console.log(s);

// ─── 인자 ─────────────────────────────────────────────
const usageText = () =>
  T(
    'usage: node install.cjs [--data <폴더>] [--keys <폴더>] [--logs <폴더>] [--lan | --local] [--port-mcp N] [--port-api N] [--port-ui N] [--lang ko|en] [--yes] [--skip-pm2] [--relaunch] [--wait-secs N] [--upgrade-from <옛 꾸러미 폴더>]',
    'usage: node install.cjs [--data <dir>] [--keys <dir>] [--logs <dir>] [--lan | --local] [--port-mcp N] [--port-api N] [--port-ui N] [--lang ko|en] [--yes] [--skip-pm2] [--relaunch] [--wait-secs N] [--upgrade-from <old package dir>]',
  );

/**
 * 첫 줄을 쓰기 전에 글 언어를 정한다 — HUB_SCRIPT_LANG › --lang(ko · en 일 때) › 이 폴더 .env 의 HUB_LANG › (판 올리기) 옛 폴더 .env 의 HUB_LANG ·
 * 아무것도 없으면 정하지 않는다(start.cjs 의 차례 = HUB_LANG env › 이 PC 표시 언어). 인자 검사 전이라 값이 이상해도 던지지 않는다.
 */
function earlyLang(argv, env = process.env) {
  const arg = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const envLang = (dir) => S.langOf((S.loadEnv(path.join(dir, '.env')) || {}).HUB_LANG);
  const from = arg('--upgrade-from');
  S.setLang(S.langOf(env.HUB_SCRIPT_LANG) || S.langOf(arg('--lang')) || envLang(PKG) || (from ? envLang(path.resolve(from)) : ''));
}

function parseArgs(argv) {
  const o = { yes: false, skipPm2: false, relaunch: false, waitSecs: 60 };
  const port = (k, v) => {
    if (!/^\d+$/.test(v || '') || Number(v) < 1 || Number(v) > 65535) throw new Stop(EXIT.USAGE, T(`${k} 는 1 ~ 65535`, `${k} must be 1 ~ 65535`), true);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined || x.startsWith('--')) throw new Stop(EXIT.USAGE, T(`${a} 에 값이 없다`, `${a} needs a value`), true);
      return x;
    };
    if (a === '--data') o.data = v();
    else if (a === '--keys') o.keys = v();
    else if (a === '--logs') o.logs = v();
    else if (a === '--lan') o.host = '0.0.0.0';
    else if (a === '--local') o.host = '127.0.0.1';
    else if (a === '--port-mcp') o.portMcp = port(a, v());
    else if (a === '--port-api') o.portApi = port(a, v());
    else if (a === '--port-ui') o.portUi = port(a, v());
    else if (a === '--lang') {
      o.lang = v();
      if (!['ko', 'en'].includes(o.lang)) throw new Stop(EXIT.USAGE, T('--lang 은 ko | en', '--lang is ko | en'), true);
    } else if (a === '--yes' || a === '-y') o.yes = true;
    else if (a === '--skip-pm2') o.skipPm2 = true;
    else if (a === '--relaunch') o.relaunch = true;
    else if (a === '--wait-secs') {
      const x = v();
      if (!/^\d+$/.test(x)) throw new Stop(EXIT.USAGE, T('--wait-secs 는 0 이상 정수', '--wait-secs is an integer 0 or more'), true);
      o.waitSecs = Number(x);
    } else if (a === '--upgrade-from') o.upgradeFrom = v();
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Stop(EXIT.USAGE, T(`모르는 인자: ${a}`, `Unknown argument: ${a}`), true);
  }
  return o;
}

// ─── ⓪ 꾸러미 ─────────────────────────────────────────
/** 도장의 파일마다 sha256 — 빠지거나 다른 것(꾸러미 기준 상대 경로) */
function verifyFiles(dir, stamp) {
  const bad = [];
  for (const [f, want] of Object.entries(stamp.files)) {
    let got;
    try {
      got = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex');
    } catch {
      bad.push(T(`${f} — 없다`, `${f} — missing`));
      continue;
    }
    if (got !== want) bad.push(T(`${f} — 내용이 도장과 다르다`, `${f} — differs from the stamp`));
  }
  return bad;
}

// ─── ① 자리 ───────────────────────────────────────────
/** 기본 자리 — 꾸러미 밖 · 이 사용자의 앱 자료 폴더(Windows = %LOCALAPPDATA%\mcphub) */
function defaultPlaces(env = process.env, platform = process.platform, home = os.homedir()) {
  const base =
    platform === 'win32'
      ? path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'mcphub')
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support', 'mcphub')
        : path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'mcphub');
  return { data: path.join(base, 'data'), keys: path.join(base, 'keys'), logs: path.join(base, 'logs') };
}

async function ask(rl, q, def) {
  const a = (await rl.question(`${q} [${def}] `)).trim();
  return a || def;
}

/** 인자 › 지난 .env › 기본(묻기 전) · fresh = .env 가 없는 첫 설치 — 허브 언어 = 이 설치기의 글 언어(P3) */
function baseChoice(o, prev, fresh = false) {
  const d = defaultPlaces();
  return {
    data: o.data || prev.HUB_DATA_DIR || d.data,
    keys: o.keys || prev.HUB_KEYS_DIR || d.keys,
    logs: o.logs || prev.LOG_DIR || d.logs,
    host: o.host || prev.HUB_HOST || '127.0.0.1',
    portMcp: o.portMcp || prev.PORT_MCP || '4000',
    portApi: o.portApi || prev.PORT_API || '4001',
    portUi: o.portUi || prev.PORT_UI || '5173',
    lang: o.lang || prev.HUB_LANG || (fresh ? S.msgLang() : ''),
  };
}

/** 인자 › 지난 .env › 기본 — 터미널이면 묻는다 */
async function choose(o, prev, fresh = false) {
  const c = baseChoice(o, prev, fresh);
  if (process.stdin.isTTY && !o.yes) {
    const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!o.data) c.data = await ask(rl, T('  자료 폴더(DB · 인증서 · 파일 · 백업)', '  Data folder (DB · certificates · files · backups)'), c.data);
      if (!o.keys) c.keys = await ask(rl, T('  키 폴더(로그인 키 · 일회용 코드 — 자료와 다른 자리)', '  Key folder (sign-in keys · one-time codes — not inside the data folder)'), c.keys);
      if (!o.logs) c.logs = await ask(rl, T('  로그 폴더(pm2 로그)', '  Log folder (pm2 logs)'), c.logs);
      if (!o.host) {
        const lan = await ask(
          rl,
          T('  다른 PC 에서도 붙나요? y = 0.0.0.0(LAN · 인증서에 이 PC 주소) · n = 127.0.0.1(이 PC 만)', '  Will other PCs connect? y = 0.0.0.0 (LAN · this PC address in the certificate) · n = 127.0.0.1 (this PC only)'),
          LOOPBACK.has(c.host) ? 'n' : 'y',
        );
        c.host = /^y(es)?$/i.test(lan) ? '0.0.0.0' : '127.0.0.1';
      }
    } finally {
      rl.close();
    }
  }
  for (const k of ['data', 'keys', 'logs']) c[k] = path.resolve(c[k]);
  return c;
}

// ─── ② .env ───────────────────────────────────────────
/** 이 설치가 쓰는 칸 — 그 밖의 칸(손으로 넣은 값)은 그대로 둔다 */
const OURS = ['HUB_DATA_DIR', 'HUB_KEYS_DIR', 'LOG_DIR', 'HUB_HOST', 'PORT_MCP', 'PORT_API', 'PORT_UI', 'HUB_LANG'];
const fwd = (p) => p.split(path.sep).join('/');
function envText(c, prev) {
  const v = {
    HUB_DATA_DIR: fwd(c.data),
    HUB_KEYS_DIR: fwd(c.keys),
    LOG_DIR: fwd(c.logs),
    HUB_HOST: c.host,
    PORT_MCP: c.portMcp,
    PORT_API: c.portApi,
    PORT_UI: c.portUi,
    ...(c.lang ? { HUB_LANG: c.lang } : {}),
  };
  // 주석 언어 = 허브 언어(HUB_LANG) — 글 언어가 아니라서 다른 언어로 다시 돌려도 .env 가 바뀐 것으로 보이지 않는다(바뀌면 pm2 delete + start 다) · 없으면 한국어(옛 꼴)
  const en = c.lang === 'en';
  const lines = [
    en
      ? '# MCP Agent Hub package settings — written by node install.cjs (running it again updates these keys · the "other" block below is kept)'
      : '# MCP Agent Hub 꾸러미 설정 — node install.cjs 가 쓴다(다시 돌리면 이 칸들을 고친다 · 아래 "그 밖" 은 그대로 둔다)',
    en ? '# After a change run node install.cjs again (pm2 delete + start · ⛔ pm2 restart keeps the old env)' : '# 바꾼 뒤엔 node install.cjs 다시(pm2 delete + start · ⛔ pm2 restart 는 옛 env 그대로)',
    ...Object.entries(v).map(([k, x]) => `${k}=${x}`),
  ];
  const rest = Object.entries(prev).filter(([k]) => !OURS.includes(k));
  if (rest.length) lines.push(en ? '# Other (values added by hand)' : '# 그 밖(손으로 넣은 값)', ...rest.map(([k, x]) => `${k}=${x}`));
  return `${lines.join('\n')}\n`;
}

/**
 * 자리 폴더를 이 사용자만 — 없으면 0700 으로 만들고 · 있으면(POSIX) 그룹 · 남 권한을 걷는다. 그 안에 DB · 백업 · TLS 개인 키(ca.key · hub.key) ·
 * 로그가 산다 — 내비게이터 sh 의 umask 022 · systemd 의 pm2 띄우기(기본 umask 022) 아래에선 그 파일들이 0644 로 생겼다(12-08 리뷰 I2 · 폴더가
 * 막으면 안 파일의 권한과 상관없다). 걷었으면 true. Windows = 만들기만(기본 자리 %LOCALAPPDATA% 는 이 사용자만 · ACL 은 바꾸지 않는다).
 */
function ownOnly(dir, platform = process.platform) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (platform === 'win32') return false;
  if ((fs.statSync(dir).mode & 0o077) === 0) return false;
  fs.chmodSync(dir, 0o700);
  return true;
}

// ─── 도구 · 명령 ──────────────────────────────────────
/** 도구 · pm2 start 에 줄 env — 셸의 허브 자리 · 동작 값(start.cjs SHELL_DROP)을 걷고 이 .env 값만(다른 허브의 DB · 인증서를 건드리지 않게 · 12-08 I1) */
function toolEnv(envVals, base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) if (!S.shellDropped(k)) env[k] = v;
  for (const [k, v] of Object.entries(envVals)) if (v !== '') env[k] = v;
  return env;
}
function runTool(name, args, env, { capture = false } = {}) {
  const r = spawnSync(process.execPath, [path.join(PKG, 'tools', `${name}.cjs`), ...args], {
    cwd: PKG,
    env,
    encoding: 'utf8',
    windowsHide: true,
    stdio: capture ? 'pipe' : ['ignore', 'inherit', 'inherit'],
  });
  return { status: r.status === null ? 1 : r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

/** WSL 인가(Linux 인데 Windows 위) — 내비게이터 install-hub.sh 의 IS_WSL 과 같은 규칙 */
function isWsl(env = process.env, platform = process.platform) {
  if (platform !== 'linux') return false;
  if (env.WSL_DISTRO_NAME) return true;
  try {
    return /microsoft/i.test(fs.readFileSync('/proc/sys/kernel/osrelease', 'utf8'));
  } catch {
    return false;
  }
}
/**
 * 명령을 찾을 PATH 폴더(차례대로) — WSL 이면 /mnt/… 를 건너뛴다(Windows 의 npm · pm2 shim 이 Linux 것인 척 잡힌다 · 그 pm2 는 이 PC 의
 * Windows 데몬(라이브일 수 있다)에 붙는다 · 내비게이터 sh find_cmd 와 같은 규칙 · 12-08 리뷰 I3)
 */
function pathDirs(env = process.env, platform = process.platform, wsl = isWsl(env, platform)) {
  const dirs = (env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
  return wsl ? dirs.filter((d) => !d.startsWith('/mnt/')) : dirs;
}
/** PATH 에서 명령 찾기(Windows = .cmd · .exe · .bat · WSL 은 /mnt/… 빼고 — pathDirs) */
function onPath(name, env = process.env) {
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.bat'] : [''];
  for (const d of pathDirs(env))
    for (const e of exts) {
      const p = path.join(d, `${name}${e}`);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch {
        // 다음
      }
    }
  return null;
}
const cmdQuote = (a) => (/[\s"&|<>^()%!,;=]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
/** 명령 하나(셸 없이 · Windows 의 .cmd 는 cmd.exe /d /s /c 로만 돈다) */
function run(cmd, args, opts = {}) {
  const base = { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...opts };
  const r =
    process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd)
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map(cmdQuote).join(' ')}"`], { ...base, windowsVerbatimArguments: true })
      : spawnSync(cmd, args, base);
  return { status: r.status === null ? 1 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// ─── 포트 ────────────────────────────────────────────
function portOpen(port, host) {
  return new Promise((ok) => {
    const s = net.connect(Number(port), host);
    s.setTimeout(1500, () => {
      s.destroy();
      ok(false);
    });
    s.on('connect', () => {
      s.destroy();
      ok(true);
    });
    s.on('error', () => ok(false));
  });
}
const portBusy = async (port) => (await portOpen(port, '127.0.0.1')) || (await portOpen(port, '::1'));
async function waitPort(port, secs, want = true) {
  const end = Date.now() + secs * 1000;
  for (;;) {
    if ((await portBusy(port)) === want) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 400));
  }
}

// ─── ⑤ pm2 ───────────────────────────────────────────
const samePath = (a, b) => (process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
/** pm2 jlist → 앱 이름마다 none | here:<상태> | old:<상태>(oldDir 를 주면 · 판 올리기) | other:<상태> + cwd(앱마다 pm2 의 pm_cwd) */
/**
 * pm2 jlist 출력 → 앱 배열 · 못 읽으면 null. 데몬이 없을 때 첫 pm2 명령은 JSON 앞에 "[PM2] Spawning PM2 daemon …" · "[PM2] PM2 Successfully
 * daemonized" 줄을 찍는다 — 그 줄도 '[' 로 시작해 첫 '[' 부터 읽으면 깨졌다(12-05 WSL 첫 설치 · 내비게이터는 ping 을 먼저 해 안 보였다).
 * jlist 는 한 줄 JSON → 뒤에서부터 배열로 읽히는 첫 줄 · 그래도 없으면 첫 '[' 부터(여러 줄 JSON).
 */
function parseJlist(out) {
  const text = String(out || '');
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l.startsWith('[')) continue;
    try {
      const v = JSON.parse(l);
      if (Array.isArray(v)) return v;
    } catch {
      // 다음 줄
    }
  }
  try {
    const v = JSON.parse(text.slice(text.indexOf('[')));
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function pm2States(pm2, oldDir) {
  const r = run(pm2, ['jlist']);
  if (r.status !== 0) throw new Stop(EXIT.REFUSE, T(`pm2 목록(pm2 jlist)을 못 읽었다(종료 ${r.status}) — 덮지 않는다`, `Could not read the pm2 list (pm2 jlist) (exit ${r.status}) — not overwriting anything`));
  const list = parseJlist(r.stdout);
  if (!list) throw new Stop(EXIT.REFUSE, T('pm2 목록(pm2 jlist)을 못 읽었다(JSON 아님) — 덮지 않는다', 'Could not read the pm2 list (pm2 jlist) (not JSON) — not overwriting anything'));
  const app = (name) => (Array.isArray(list) ? list.find((x) => x && x.name === name) : null);
  const one = (name) => {
    const a = app(name);
    if (!a) return 'none';
    const env = a.pm2_env || {};
    const cwd = env.pm_cwd || '';
    return `${cwd && samePath(cwd, PKG) ? 'here' : cwd && oldDir && samePath(cwd, oldDir) ? 'old' : 'other'}:${env.status || '?'}`;
  };
  const cwd = (name) => ((app(name) || {}).pm2_env || {}).pm_cwd || '';
  // 앱이 받은 설정 — OURS 칸만(자리 · 주소 · 포트 · 언어 · 비밀 없음). pm2 는 앱 env 를 pm2_env 에 펼치고 pm2_env.env 에도 둔다.
  //   옛 꾸러미 폴더가 지워져 .env 가 없을 때 내비게이터가 지난 설정으로 다시 돌릴 줄을 만든다(12-01 ④ 실기기)
  const settings = (name) => {
    const e = (app(name) || {}).pm2_env || {};
    const o = {};
    for (const k of OURS) {
      const v = e[k] !== undefined ? e[k] : (e.env || {})[k];
      if (v !== undefined && v !== null && String(v) !== '') o[k] = String(v);
    }
    return o;
  };
  return { hub: one(APPS.hub), ui: one(APPS.ui), cwd: { hub: cwd(APPS.hub), ui: cwd(APPS.ui) }, env: { hub: settings(APPS.hub), ui: settings(APPS.ui) } };
}
/** 앱마다 받는 포트 */
const appPorts = (c) => ({ hub: [c.portMcp, c.portApi], ui: [c.portUi] });

async function pm2Step(o, c, envChanged) {
  const eco = path.join(PKG, 'ecosystem.config.js');
  const manual = [
    T(`pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub}(있으면)`, `pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} (if present)`),
    T(`pm2 start "${eco}" --only ${APPS.hub}   → REST 포트 ${c.portApi} 가 열린 뒤`, `pm2 start "${eco}" --only ${APPS.hub}   → after REST port ${c.portApi} opens`),
    `pm2 start "${eco}" --only ${APPS.ui}`,
    'pm2 save',
  ];
  if (o.skipPm2) {
    say(T('⑤ pm2 — 건너뜀(--skip-pm2) · 띄우려면:', '⑤ pm2 — skipped (--skip-pm2) · to start it:'));
    for (const l of manual) say(`    ${l}`);
    return { up: false };
  }
  const pm2 = onPath('pm2');
  if (!pm2)
    throw new Stop(
      EXIT.PRE,
      T('pm2 가 없다 — npm install -g pm2 뒤 다시 node install.cjs(앞 단계는 다시 돌려도 그대로 둔다)', 'pm2 is not installed — npm install -g pm2, then run node install.cjs again (done steps are kept)'),
    );
  const st = pm2States(pm2);
  for (const [k, s] of [['hub', st.hub], ['ui', st.ui]])
    if (s.startsWith('other:'))
      throw new Stop(
        EXIT.REFUSE,
        T(
          `pm2 의 ${APPS[k]} 은 다른 폴더의 것이다(${st.cwd[k] || '?'}) — 다른 허브를 덮지 않는다(그 폴더가 옛 꾸러미면 판 올리기 = 이 폴더에서 node install.cjs --upgrade-from <그 폴더> · 지우려면 pm2 delete ${APPS[k]})`,
          `pm2's ${APPS[k]} belongs to another folder (${st.cwd[k] || '?'}) — not overwriting another hub (if that folder is an old package, upgrade = node install.cjs --upgrade-from <that folder> in this folder · to remove it: pm2 delete ${APPS[k]})`,
        ),
      );
  const relaunch = o.relaunch || envChanged;
  const keep = { hub: st.hub === 'here:online' && !relaunch, ui: st.ui === 'here:online' && !relaunch };
  const ports = { hub: [c.portMcp, c.portApi], ui: [c.portUi] };
  let changed = false;
  for (const k of ['ui', 'hub'])
    if (!keep[k] && st[k] !== 'none') {
      const r = run(pm2, ['delete', APPS[k]]);
      if (r.status !== 0) throw new Stop(EXIT.STEP, T(`pm2 delete ${APPS[k]} 실패(종료 ${r.status})`, `pm2 delete ${APPS[k]} failed (exit ${r.status})`));
      changed = true;
      for (const p of ports[k])
        if (!(await waitPort(p, 30, false))) throw new Stop(EXIT.STEP, T(`옛 ${APPS[k]} 이 30초 안에 포트 ${p} 를 놓지 않았다`, `The old ${APPS[k]} did not release port ${p} within 30 seconds`));
    }
  for (const k of ['hub', 'ui'])
    if (!keep[k])
      for (const p of ports[k])
        if (await portBusy(p))
          throw new Stop(
            EXIT.REFUSE,
            T(
              `포트 ${p} 에서 무엇이 받고 있다 — 다른 허브와 겹쳐 띄우지 않는다(--port-* 로 바꾸거나 그것을 내리고 다시)`,
              `Something is listening on port ${p} — not starting on top of another hub (change it with --port-* or stop that and run again)`,
            ),
          );
  for (const [k, port] of [['hub', c.portApi], ['ui', c.portUi]]) {
    if (keep[k]) {
      say(T(`  ${APPS[k]} — 이미 떠 있다(그대로 · .env 무변화)`, `  ${APPS[k]} — already running (kept · .env unchanged)`));
      continue;
    }
    // 앱의 node = 이 설치기의 node(도장의 Node 판 검사를 지난 것) — 꾸러미 ecosystem 이 링크를 풀어 interpreter 로 적는다(fnm 임시 링크 · 12-01 ④ 실기기)
    // env = 셸의 허브 자리 · 동작 값을 걷은 것(toolEnv) — pm2 는 이 env 를 앱 env 아래에 깔고 pm2 save 로 dump 에 남긴다(12-08 리뷰 I1 · 꾸러미 ecosystem 의 filter_env 도)
    const r = run(pm2, ['start', eco, '--only', APPS[k]], { env: toolEnv({ HUB_INSTALL_NODE: process.execPath }) });
    if (r.status !== 0)
      throw new Stop(EXIT.STEP, T(`pm2 start ${APPS[k]} 실패(종료 ${r.status}): `, `pm2 start ${APPS[k]} failed (exit ${r.status}): `) + (r.stderr || r.stdout).trim().split('\n').slice(-3).join(' / '));
    changed = true;
    if (o.waitSecs > 0 && !(await waitPort(port, o.waitSecs)))
      throw new Stop(
        EXIT.STEP,
        T(
          `${APPS[k]} 이 ${o.waitSecs}초 안에 포트 ${port} 를 열지 않았다 — pm2 logs ${APPS[k]} 로 까닭을 본다(로그 = ${c.logs})`,
          `${APPS[k]} did not open port ${port} within ${o.waitSecs} seconds — see why with pm2 logs ${APPS[k]} (logs = ${c.logs})`,
        ),
      );
    const shown = k === 'hub' ? `${c.portMcp} · ${c.portApi}` : c.portUi;
    say(T(`  ${APPS[k]} 떴다(포트 ${shown})`, `  ${APPS[k]} is up (port ${shown})`));
  }
  if (changed) {
    const r = run(pm2, ['save']);
    if (r.status !== 0) throw new Stop(EXIT.STEP, T(`pm2 save 실패(종료 ${r.status}) — 다시 뜰 때 옛 목록이 돌아온다`, `pm2 save failed (exit ${r.status}) — the old list comes back on the next start`));
    say(T('  pm2 save — 저장했다(pm2 resurrect 가 이 목록 · env 로 다시 띄운다)', '  pm2 save — saved (pm2 resurrect starts this list · env again)'));
  }
  return { up: true };
}

// ─── 큰 흐름 ─────────────────────────────────────────
async function main(argv) {
  earlyLang(argv);
  const o = parseArgs(argv);
  if (o.help) {
    say(usageText());
    return EXIT.OK;
  }
  say(T(`MCP Agent Hub 꾸러미 ${o.upgradeFrom ? '판 올리기' : '설치'} — ${PKG} · node ${process.version}`, `MCP Agent Hub package ${o.upgradeFrom ? 'upgrade' : 'install'} — ${PKG} · node ${process.version}`));

  // ⓪
  const rs = S.readStamp(PKG);
  if (rs.problem) throw new Stop(EXIT.USAGE, rs.problem);
  const stamp = rs.stamp;
  const mis = S.machineProblem(stamp);
  if (mis) throw new Stop(EXIT.PRE, `${mis} · ${S.rerunHint(stamp)}`); // 손으로 돌린 설치 — 그 큰 판으로 같은 명령(start.cjs rerunHint · 12-03)
  const bad = verifyFiles(PKG, stamp);
  if (bad.length) {
    const list = `${bad.slice(0, 5).join(' · ')}${bad.length > 5 ? ' …' : ''}`;
    throw new Stop(EXIT.USAGE, T(`꾸러미 파일 ${bad.length}개가 도장과 다르다 — 받은 압축을 새 폴더에 다시 풀 것: ${list}`, `${bad.length} package file(s) differ from the stamp — unpack the zip again into a new folder: ${list}`));
  }
  // Node = 받는 판(지원 목록 · 12-05) · 목록이 없는 옛 도장은 만든 판의 ABI
  const majors = S.supportedMajors(stamp);
  const nodeLine = majors ? T(`Node ${S.majorList(majors)}(만든 판 ${stamp.node.version})`, `Node ${S.majorList(majors)} (built with ${stamp.node.version})`) : `Node ABI ${stamp.node.abi}`;
  const nFiles = Object.keys(stamp.files).length;
  say(T(`⓪ 꾸러미 ${stamp.name} ${stamp.version} · ${stamp.commit.slice(0, 7)} · ${stamp.os} · 파일 ${nFiles} sha256 같음 · ${nodeLine}`, `⓪ Package ${stamp.name} ${stamp.version} · ${stamp.commit.slice(0, 7)} · ${stamp.os} · ${nFiles} files match sha256 · ${nodeLine}`));
  const prior = o.upgradeFrom ? upgradeSource(o.upgradeFrom, stamp) : null;
  if (prior) {
    const what = `${prior.stamp.name} ${prior.stamp.version} · ${prior.stamp.commit.slice(0, 7)}${prior.stamp.dirty ? ' · dirty' : ''} · ${prior.dir}`;
    say(T(`⓪ 옛 꾸러미 ${what}`, `⓪ Old package ${what}`));
  }

  // ① — 판 올리기면 옛 .env 그대로(묻지 않는다 · 인자가 다르면 거절)
  const had = prior ? prior.env : S.loadEnv(ENV_FILE);
  const prev = had || {};
  const c = prior ? upgradeChoice(o, prev) : await choose(o, prev, had === null);
  const place = S.settingsProblem({ HUB_DATA_DIR: c.data, HUB_KEYS_DIR: c.keys, LOG_DIR: c.logs }, PKG, { fix: false });
  if (place) throw new Stop(EXIT.REFUSE, place);
  if (c.logs && (S.inside(c.logs, c.keys) || S.inside(c.keys, c.logs)))
    throw new Stop(EXIT.REFUSE, T('로그 자리(LOG_DIR)는 키 자리 안팎이 아니어야 한다', 'The log place (LOG_DIR) must not be inside or around the key place'));
  if (prior)
    for (const [k, v] of [['HUB_DATA_DIR', c.data], ['HUB_KEYS_DIR', c.keys], ['LOG_DIR', c.logs]])
      if (S.inside(v, prior.dir))
        throw new Stop(
          EXIT.REFUSE,
          T(
            `${k}(${v})가 옛 꾸러미 폴더 안이다 — 옛 폴더를 지우면 함께 사라진다(자리 옮기기는 판 올리기 밖 · 손으로 옮긴 뒤 · 아무것도 바꾸지 않았다)`,
            `${k} (${v}) is inside the old package folder — it would vanish with the old folder (moving places is outside an upgrade · move it by hand first · nothing was changed)`,
          ),
        );
  const tlsDir = prev.HUB_TLS_DIR ? path.resolve(prev.HUB_TLS_DIR) : path.join(c.data, 'tls');
  const vals = { HUB_DATA_DIR: c.data, HUB_KEYS_DIR: c.keys, LOG_DIR: c.logs, HUB_HOST: c.host, PORT_MCP: c.portMcp, PORT_API: c.portApi, PORT_UI: c.portUi, HUB_LANG: c.lang, ...(prev.HUB_TLS_DIR ? { HUB_TLS_DIR: tlsDir } : {}), ...(prev.DB_PATH ? { DB_PATH: path.resolve(prev.DB_PATH) } : {}) };
  const env = toolEnv(vals);
  const tlsHave = TLS_FILES.filter((f) => fs.existsSync(path.join(tlsDir, f)));
  if (tlsHave.length > 0 && tlsHave.length < TLS_FILES.length)
    throw new Stop(
      EXIT.REFUSE,
      T(
        `${tlsDir} 에 인증서가 일부만 있다(${tlsHave.join(' · ')}) — 손으로 본다: node tools/make-hub-tls.cjs --renew-server | --force`,
        `${tlsDir} has only some certificate files (${tlsHave.join(' · ')}) — check by hand: node tools/make-hub-tls.cjs --renew-server | --force`,
      ),
    );
  if (tlsHave.length === 0) {
    const chk = runTool('make-hub-tls', ['--check-openssl'], env, { capture: true });
    if (chk.status === 2)
      throw new Stop(
        EXIT.PRE,
        T(
          'openssl 이 없다 — 허브 인증서(HTTPS)를 만들려면 있어야 한다(앞 조건 · D9). Windows = Git for Windows(https://git-scm.com/download/win)를 깔면 그 안의 openssl 을 찾는다 · 또는 PATH 에 openssl. 깐 뒤 다시 node install.cjs(아직 아무것도 쓰지 않았다)',
          'openssl is not available — it is needed to create the hub certificates (HTTPS) (prerequisite · D9). Windows = install Git for Windows (https://git-scm.com/download/win) and its openssl is found · or put openssl on PATH. Then run node install.cjs again (nothing was written yet)',
        ),
      );
    if (chk.status !== 0) throw new Stop(EXIT.STEP, T(`openssl 확인 실패(종료 ${chk.status}): `, `openssl check failed (exit ${chk.status}): `) + chk.out.trim().split('\n').slice(-2).join(' / '));
  }
  const dbPath = vals.DB_PATH || path.join(c.data, 'hub.db');
  const sqls = fs
    .readdirSync(path.join(PKG, 'drizzle'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  if (sqls.length === 0) throw new Stop(EXIT.USAGE, T('drizzle/*.sql 이 없다 — 꾸러미가 온전하지 않다', 'drizzle/*.sql is missing — the package is incomplete'));
  const ledger = () => {
    const db = openPkgDb(dbPath);
    try {
      const n = (t) => db.prepare("select count(*) n from sqlite_master where type = ? and name not like 'sqlite_%'").get(t).n;
      const has = db.prepare("select 1 from sqlite_master where type = 'table' and name = '_migrations'").get();
      const done = has ? new Set(db.prepare('select name from _migrations').all().map((r) => r.name)) : null;
      return { done, tables: n('table'), triggers: n('trigger'), indexes: n('index') };
    } finally {
      db.close();
    }
  };
  const missing = (l) => sqls.filter((f) => !l.done.has(f.replace(/\.sql$/i, '')));
  const db = { dbPath, sqls, ledger, missing };
  const up = prior ? await upgradeCheck(o, c, prior, stamp, db) : null;
  const narrowed = [c.data, c.keys, c.logs].filter((d) => ownOnly(d));
  say(
    T(
      `① 자리 — ${prior ? '옛 .env 그대로 · ' : ''}자료 ${c.data} · 키 ${c.keys} · 로그 ${c.logs} · 받는 주소 ${c.host} · 포트 ${c.portMcp} · ${c.portApi} · ${c.portUi}${c.lang ? ` · 언어 ${c.lang}` : ''}`,
      `① Places — ${prior ? 'the old .env as is · ' : ''}data ${c.data} · keys ${c.keys} · logs ${c.logs} · listen ${c.host} · ports ${c.portMcp} · ${c.portApi} · ${c.portUi}${c.lang ? ` · language ${c.lang}` : ''}`,
    ),
  );
  if (narrowed.length) say(T(`  권한을 이 사용자만(0700)으로 좁혔다 — ${narrowed.join(' · ')}`, `  Narrowed the permissions to this user only (0700) — ${narrowed.join(' · ')}`));

  // ②
  const text = envText(c, prev);
  let old = null;
  try {
    old = fs.readFileSync(ENV_FILE, 'utf8');
  } catch {
    // 처음
  }
  const envChanged = old !== null && old !== text;
  if (old !== text) {
    fs.writeFileSync(ENV_FILE, text);
    const from = prior ? path.join(prior.dir, '.env') : '';
    say(
      T(
        `② 환경 파일 — ${old === null ? '만들었다' : '고쳤다'} ${ENV_FILE}${prior ? `(옛 ${from} 의 값)` : ''}`,
        `② Environment file — ${old === null ? 'created' : 'updated'} ${ENV_FILE}${prior ? ` (values of the old ${from})` : ''}`,
      ),
    );
  } else say(T(`② 환경 파일 — 그대로 ${ENV_FILE}`, `② Environment file — unchanged ${ENV_FILE}`));

  // ③ — 판 올리기면 여기부터 옛 허브를 내린다: 멈추면 되돌리는 손 절차를 실패 글에 붙인다(맨 아래 rollbackNotes)
  if (up) {
    upgradeFailNotes = () => rollbackNotes({ from: prior.dir, backup: up.backup, backupMade: fs.existsSync(up.backup), applied: appliedOf(up.left, ledger) });
    await upgradeDb(o, c, up, { ...db, env });
  } else if (!fs.existsSync(dbPath)) {
    const r = runTool('apply-sql', ['--create', ...sqls.map((f) => path.join(PKG, 'drizzle', f))], env, { capture: true });
    if (r.status !== 0) throw new Stop(EXIT.STEP, T(`DB 표 만들기 실패(tools/apply-sql.cjs 종료 ${r.status}): `, `Creating the DB tables failed (tools/apply-sql.cjs exit ${r.status}): `) + r.out.trim().split('\n').slice(-3).join(' / '));
    const l = ledger();
    const left = missing(l);
    if (left.length) throw new Stop(EXIT.STEP, T(`DB 표를 만들었는데 원장에 빠진 것이 있다: ${left.join(' · ')}`, `The DB tables were created but the ledger lacks: ${left.join(' · ')}`));
    say(T(`③ DB 표 — 만들었다 ${dbPath} · 표 ${l.tables} · 트리거 ${l.triggers} · 색인 ${l.indexes} · 적용 ${sqls.length}/${sqls.length}`, `③ DB tables — created ${dbPath} · tables ${l.tables} · triggers ${l.triggers} · indexes ${l.indexes} · applied ${sqls.length}/${sqls.length}`));
  } else {
    const l = ledger();
    if (!l.done) throw new Stop(EXIT.REFUSE, T(`${dbPath} 에 적용 원장(_migrations)이 없다 — 이 설치로 만든 DB 가 아니라 손대지 않는다`, `${dbPath} has no migration ledger (_migrations) — not a DB made by this installer, so it is left alone`));
    const left = missing(l);
    if (left.length)
      throw new Stop(
        EXIT.REFUSE,
        T(
          `${dbPath} 에 아직 안 들어간 SQL ${left.length}개(${left.join(' · ')}) — 새 판으로 올리는 중이다. ` +
            '판 올리기 = 이 폴더에서 node install.cjs --upgrade-from <옛 꾸러미 폴더>(옛 앱 내리기 → 백업 → 빠진 SQL → 이 폴더로 띄우기 · DB 는 그대로다). ' +
            `옛 폴더가 없으면 손 절차: pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} → node tools/backup-db.cjs <자료>/backups/hub.db.pre-<판>(VACUUM INTO · ⛔ 파일 복사 금지) → ` +
            'node tools/apply-sql.cjs <빠진 drizzle 파일…> → node install.cjs',
          `${dbPath} lacks ${left.length} SQL file(s) (${left.join(' · ')}) — this is a newer version. ` +
            'Upgrade = node install.cjs --upgrade-from <old package dir> in this folder (old apps down → backup → missing SQL → start from this folder · the DB stays). ' +
            `Without the old folder, by hand: pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} → node tools/backup-db.cjs <data>/backups/hub.db.pre-<version> (VACUUM INTO · ⛔ never copy the file) → ` +
            'node tools/apply-sql.cjs <missing drizzle files…> → node install.cjs',
        ),
      );
    say(T(`③ DB 표 — 그대로 ${dbPath} · 표 ${l.tables} · 트리거 ${l.triggers} · 색인 ${l.indexes} · 적용 ${sqls.length}/${sqls.length}`, `③ DB tables — unchanged ${dbPath} · tables ${l.tables} · triggers ${l.triggers} · indexes ${l.indexes} · applied ${sqls.length}/${sqls.length}`));
  }

  // ④
  const loopback = LOOPBACK.has(c.host);
  if (tlsHave.length === TLS_FILES.length) {
    let note = '';
    try {
      const san = new crypto.X509Certificate(fs.readFileSync(path.join(tlsDir, 'hub.pem'))).subjectAltName || '';
      const lanIp = /IP Address:(?!127\.0\.0\.1\b)(?!0:0:0:0:0:0:0:1\b)\d+\.\d+\.\d+\.\d+/.test(san);
      if (!loopback && !lanIp)
        note = T(
          ' · ⚠️ 서버 인증서에 이 PC 의 LAN 주소가 없다 — 다른 PC 가 붙으려면 node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch(CA 그대로 · 클라이언트 무변화)',
          " · ⚠️ the server certificate lacks this PC's LAN address — for other PCs: node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch (same CA · clients unchanged)",
        );
    } catch {
      note = T(' · ⚠️ hub.pem 을 못 읽었다', ' · ⚠️ could not read hub.pem');
    }
    say(T(`④ 인증서 — 그대로 ${tlsDir}${note}`, `④ Certificates — unchanged ${tlsDir}${note}`));
  } else {
    say(T(`④ 인증서 — 만든다 ${tlsDir}${loopback ? '(127.0.0.1 · localhost 만)' : '(이 PC 의 LAN 주소 · 이름)'}`, `④ Certificates — creating ${tlsDir}${loopback ? ' (127.0.0.1 · localhost only)' : " (this PC's LAN address · name)"}`));
    // 도구 출력은 한국어다 — 영어면 받아 두고 이 설치기가 줄인다(실패면 그 끝 줄을 그대로 붙인다)
    const en = S.msgLang() === 'en';
    const r = runTool('make-hub-tls', [...(loopback ? ['--loopback-only'] : []), '--crl-port', c.portApi], env, { capture: en });
    if (r.status !== 0)
      throw new Stop(EXIT.STEP, T(`인증서 만들기 실패(tools/make-hub-tls.cjs 종료 ${r.status})`, `Creating the certificates failed (tools/make-hub-tls.cjs exit ${r.status})`) + (en ? `: ${r.out.trim().split('\n').slice(-3).join(' / ')}` : ''));
    if (en) for (const line of certSummary(tlsDir)) say(line);
  }

  // ⑤
  const p = await pm2Step(o, c, envChanged);

  // 끝 안내
  say('');
  say(
    T(
      `끝 — ${up ? '판을 올렸다 · ' : ''}${p.up ? 'pm2 로 떴다' : '설치만 했다(pm2 로 띄우기 = 위 ⑤)'}`,
      `Done — ${up ? 'upgraded · ' : ''}${p.up ? 'running under pm2' : 'installed only (to start under pm2 = ⑤ above)'}`,
    ),
  );
  upgradeFailNotes = null;
  const upgraded = up ? { from: prior.dir, backup: up.backup, applied: up.left.length } : null;
  const accounts = loopback ? null : accountsIn(dbPath);
  const logon = logonNow();
  for (const line of finishNotes({ loopback, ...c, tlsDir, upgraded, accounts, logon })) say(line);
  return EXIT.OK;
}

// ─── 판 올리기(--upgrade-from) ───────────────────────
/** 옛 앱을 내린 뒤(③ 부터) 멈추면 실패 글에 붙일 되돌리는 손 절차 — main 이 그 자리에서 건다 · 끝나면 걷는다 */
let upgradeFailNotes = null;

/** 옛 꾸러미 — 있다 · 꾸러미 도장 · 같은 이름 · 이 폴더와 다르다(같거나 서로 안이면 옛 폴더를 지울 때 함께 사라진다) · .env(설치된 적) */
function upgradeSource(from, stamp) {
  const dir = path.resolve(from);
  let st = null;
  try {
    st = fs.statSync(dir);
  } catch {
    // 없다
  }
  if (!st || !st.isDirectory()) throw new Stop(EXIT.USAGE, T(`--upgrade-from 의 옛 꾸러미 폴더가 없다: ${dir}`, `The old package folder of --upgrade-from does not exist: ${dir}`));
  if (S.inside(dir, PKG) || S.inside(PKG, dir))
    throw new Stop(
      EXIT.USAGE,
      T(
        `--upgrade-from 은 이 꾸러미(${PKG})와 다른 폴더여야 한다(같거나 서로 안이면 옛 폴더를 지울 때 함께 사라진다) — 새 꾸러미는 옛 폴더 밖에 풀고 그 폴더에서: ${dir}`,
        `--upgrade-from must be a folder other than this package (${PKG}) (the same or nested would vanish with the old folder) — unpack the new package outside the old folder and run there: ${dir}`,
      ),
    );
  const rs = S.readStamp(dir);
  if (rs.problem) throw new Stop(EXIT.USAGE, T(`--upgrade-from ${dir} 는 꾸러미 폴더가 아니다(도장 ${S.STAMP_FILE} 를 못 읽었다)`, `--upgrade-from ${dir} is not a package folder (could not read the stamp ${S.STAMP_FILE})`));
  if (rs.stamp.name !== stamp.name)
    throw new Stop(EXIT.USAGE, T(`--upgrade-from ${dir} 는 다른 꾸러미다(${rs.stamp.name} · 이 꾸러미 = ${stamp.name})`, `--upgrade-from ${dir} is a different package (${rs.stamp.name} · this package = ${stamp.name})`));
  const env = S.loadEnv(path.join(dir, '.env'));
  if (env === null)
    throw new Stop(
      EXIT.REFUSE,
      T(
        `옛 꾸러미 ${dir} 에 .env 가 없다 — 설치된 적이 없는 폴더다(첫 설치 = --upgrade-from 없이 node install.cjs · 아무것도 바꾸지 않았다)`,
        `The old package ${dir} has no .env — it was never installed (first install = node install.cjs without --upgrade-from · nothing was changed)`,
      ),
    );
  for (const k of ['HUB_DATA_DIR', 'HUB_KEYS_DIR', 'LOG_DIR'])
    if (!(env[k] || '').trim())
      throw new Stop(
        EXIT.REFUSE,
        T(
          `옛 꾸러미의 .env 에 ${k} 가 없다 — 이을 자리를 모른다(옛 폴더에서 node install.cjs 로 먼저 맞춘다 · 아무것도 바꾸지 않았다)`,
          `The old package's .env has no ${k} — the place to carry over is unknown (fix it first with node install.cjs in the old folder · nothing was changed)`,
        ),
      );
  return { dir, stamp: rs.stamp, env };
}

const FLAG = Object.freeze({ data: '--data', keys: '--keys', logs: '--logs', host: '--lan | --local', portMcp: '--port-mcp', portApi: '--port-api', portUi: '--port-ui', lang: '--lang' });
/**
 * 판 올리기의 설정 = 옛 .env 그대로(묻지 않는다). 인자가 옛 값과 다르면 거절한다 — 판 올리기는 판만 바꾼다
 * (자리 옮기기는 이 기능 밖 · 포트 · 받는 주소 · 언어는 올린 뒤 이 폴더에서 다시 node install.cjs — 되돌리기가 늘 옛 .env 그대로 되게).
 */
function upgradeChoice(o, prev) {
  const c = baseChoice({}, prev);
  for (const k of ['data', 'keys', 'logs']) c[k] = path.resolve(c[k]);
  const differs = Object.keys(FLAG).filter((k) => o[k] !== undefined && (['data', 'keys', 'logs'].includes(k) ? !samePath(o[k], c[k]) : String(o[k]) !== String(c[k])));
  if (differs.length) {
    const list = differs.map((k) => T(`${FLAG[k]} ${o[k]}(옛 값 ${c[k] || '없음'})`, `${FLAG[k]} ${o[k]} (old value ${c[k] || 'none'})`)).join(' · ');
    throw new Stop(
      EXIT.REFUSE,
      T(
        `판 올리기는 옛 .env 의 설정을 그대로 잇는다 — ${list}. 자리 옮기기는 이 기능 밖 · 포트 · 받는 주소 · 언어는 올린 뒤 이 폴더에서 node install.cjs --port-… 로(아무것도 바꾸지 않았다)`,
        `An upgrade carries over the old .env settings as they are — ${list}. Moving places is outside an upgrade · change ports · listen address · language after the upgrade with node install.cjs --port-… in this folder (nothing was changed)`,
      ),
    );
  }
  return c;
}

/** 판 올리기의 검사 — 아무것도 바꾸기 전(pm2 · DB · 백업 이름 · 포트). 거절 3 · pm2 없음 4 */
async function upgradeCheck(o, c, prior, stamp, t) {
  const nothing = T('(아무것도 바꾸지 않았다)', ' (nothing was changed)');
  // pm2 — 옛 폴더의 앱이거나 없어야 한다
  let pm2 = null;
  let st = { hub: 'none', ui: 'none', cwd: {} };
  if (!o.skipPm2) {
    pm2 = onPath('pm2');
    if (!pm2)
      throw new Stop(
        EXIT.PRE,
        T('pm2 가 없다 — 판 올리기는 옛 앱을 pm2 로 내리고 새 앱을 띄운다(npm install -g pm2 · 손으로 하려면 --skip-pm2)', 'pm2 is not installed — an upgrade stops the old apps and starts the new ones with pm2 (npm install -g pm2 · by hand: --skip-pm2)') + nothing,
      );
    st = pm2States(pm2, prior.dir);
    for (const k of ['hub', 'ui']) {
      const where = st[k].split(':')[0];
      if (where === 'other')
        throw new Stop(
          EXIT.REFUSE,
          T(
            `pm2 의 ${APPS[k]} 은 셋째 폴더(${st.cwd[k] || '?'})의 것이다 — 옛 꾸러미(${prior.dir})의 것도 이 꾸러미의 것도 아니라 덮지 않는다`,
            `pm2's ${APPS[k]} belongs to a third folder (${st.cwd[k] || '?'}) — neither the old package (${prior.dir}) nor this one, so it is not overwritten`,
          ) + nothing,
        );
      if (where === 'here')
        throw new Stop(
          EXIT.REFUSE,
          T(
            `pm2 의 ${APPS[k]} 은 이미 이 폴더의 것이다 — 판 올리기가 끝났거나 중간에 멈췄다(빠진 SQL 이 없으면 --upgrade-from 없이 node install.cjs)`,
            `pm2's ${APPS[k]} already belongs to this folder — the upgrade finished or stopped midway (if no SQL is missing: node install.cjs without --upgrade-from)`,
          ) + nothing,
        );
    }
  }
  // DB — 있다 · 원장 · 이 꾸러미보다 새 판이 아니다
  if (!fs.existsSync(t.dbPath))
    throw new Stop(
      EXIT.REFUSE,
      T(`옛 설치의 DB 가 없다(${t.dbPath}) — 옛 .env 의 자료 자리를 본다(판 올리기는 빈 DB 를 만들지 않는다)`, `The old install's DB is missing (${t.dbPath}) — check the data place in the old .env (an upgrade does not create an empty DB)`) + nothing,
    );
  const l = t.ledger();
  if (!l.done)
    throw new Stop(
      EXIT.REFUSE,
      T(`${t.dbPath} 에 적용 원장(_migrations)이 없다 — 이 설치로 만든 DB 가 아니라 손대지 않는다`, `${t.dbPath} has no migration ledger (_migrations) — not a DB made by this installer, so it is left alone`) + nothing,
    );
  const known = new Set(t.sqls.map((f) => f.replace(/\.sql$/i, '')));
  const ahead = [...l.done].filter((n) => !known.has(n)).sort();
  if (ahead.length) {
    const list = `${ahead.slice(0, 5).join(' · ')}${ahead.length > 5 ? ' …' : ''}`;
    throw new Stop(
      EXIT.REFUSE,
      T(
        `DB 가 이 꾸러미보다 새 판이다 — 원장에 이 꾸러미의 drizzle 에 없는 것 ${ahead.length}개(${list}) · 판 내리기는 이 기능 밖`,
        `The DB is newer than this package — the ledger has ${ahead.length} name(s) not in this package's drizzle (${list}) · downgrading is outside this tool`,
      ) + nothing,
    );
  }
  const left = t.missing(l);
  // 백업 이름 — 같은 이름이 있으면 덮지 않는다(그 판으로 올린 적이 있다)
  const backup = path.join(c.data, 'backups', `hub.db.pre-${stamp.version}-${stamp.commit.slice(0, 7)}${stamp.dirty ? '-dirty' : ''}`);
  if (fs.existsSync(backup))
    throw new Stop(
      EXIT.REFUSE,
      T(
        `백업 ${backup} 가 이미 있다 — 이 판으로 올린 적이 있다(덮지 않는다). 다시 올리려면 그 파일을 다른 이름으로 옮긴 뒤(지우지 말 것)`,
        `The backup ${backup} already exists — this version was upgraded to before (not overwriting). To upgrade again, rename that file first (do not delete it)`,
      ) + nothing,
    );
  // 포트 — 옛 앱이 쥔 포트는 내린 뒤에 본다(③) · 그 밖은 지금 비어 있어야(허브가 떠 있는 채로 DB 를 백업 · 고치지 않는다)
  const ports = appPorts(c);
  const busy = [];
  for (const k of ['hub', 'ui']) if (!st[k].startsWith('old:')) for (const p of ports[k]) if (await portBusy(p)) busy.push(p);
  if (busy.length)
    throw new Stop(
      EXIT.REFUSE,
      T(
        `포트 ${busy.join(' · ')} 에서 무엇이 받고 있다 — 허브가 떠 있는 채로 DB 를 백업 · 고치지 않는다` +
          `(${o.skipPm2 ? `--skip-pm2 면 옛 앱을 먼저 손으로 내린다: pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub}` : 'pm2 의 옛 앱이 아니다 — 무엇인지 보고 내린 뒤 다시'})`,
        `Something is listening on port ${busy.join(' · ')} — the DB is not backed up · changed while a hub runs` +
          ` (${o.skipPm2 ? `with --skip-pm2 stop the old apps by hand first: pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub}` : "it is not pm2's old app — find out what it is, stop it and run again"})`,
      ) + nothing,
    );
  const pm2Part = o.skipPm2 ? T('건너뜀(--skip-pm2)', 'skipped (--skip-pm2)') : `${APPS.hub} ${st.hub} · ${APPS.ui} ${st.ui}`;
  say(
    T(
      `⓪ 판 올리기 검사 — pm2 ${pm2Part} · DB 원장 ${l.done.size} · 빠진 SQL ${left.length} · 백업 이름 비었다 · 포트`,
      `⓪ Upgrade checks — pm2 ${pm2Part} · DB ledger ${l.done.size} · missing SQL ${left.length} · backup name free · ports`,
    ),
  );
  return { pm2, st, left, backup };
}

/** 판 올리기 ③ — 옛 앱 내리기(hub-ui → mcp-hub · 포트가 놓일 때까지) → 백업(VACUUM INTO) → 빠진 SQL → 원장이 다 찼나 */
async function upgradeDb(o, c, up, t) {
  const tail = (s) => s.trim().split('\n').slice(-3).join(' / ');
  if (o.skipPm2) say(T('③ 옛 앱 내리기 — 건너뜀(--skip-pm2 · 포트가 비었음은 보았다)', '③ Stopping the old apps — skipped (--skip-pm2 · the ports were seen free)'));
  else {
    const gone = [];
    const ports = appPorts(c);
    for (const k of ['ui', 'hub'])
      if (up.st[k].startsWith('old:')) {
        const r = run(up.pm2, ['delete', APPS[k]]);
        if (r.status !== 0) throw new Stop(EXIT.STEP, T(`옛 ${APPS[k]} 내리기(pm2 delete ${APPS[k]}) 실패(종료 ${r.status})`, `Stopping the old ${APPS[k]} (pm2 delete ${APPS[k]}) failed (exit ${r.status})`));
        gone.push(APPS[k]);
        for (const p of ports[k])
          if (!(await waitPort(p, 30, false))) throw new Stop(EXIT.STEP, T(`옛 ${APPS[k]} 이 30초 안에 포트 ${p} 를 놓지 않았다`, `The old ${APPS[k]} did not release port ${p} within 30 seconds`));
      }
    say(
      gone.length
        ? T(`③ 옛 앱 내리기 — pm2 delete ${gone.join(' · ')}(옛 폴더) · 포트 놓임`, `③ Stopping the old apps — pm2 delete ${gone.join(' · ')} (old folder) · ports released`)
        : T('③ 옛 앱 내리기 — pm2 에 옛 앱이 없다', '③ Stopping the old apps — pm2 has no old apps'),
    );
  }
  fs.mkdirSync(path.dirname(up.backup), { recursive: true });
  const b = runTool('backup-db', [up.backup], t.env, { capture: true });
  if (b.status !== 0) throw new Stop(EXIT.STEP, T(`DB 백업 실패(tools/backup-db.cjs 종료 ${b.status}): `, `DB backup failed (tools/backup-db.cjs exit ${b.status}): `) + tail(b.out));
  const size = fs.statSync(up.backup).size.toLocaleString('en-US');
  say(T(`③ DB 백업 — ${up.backup}(VACUUM INTO · 행 수 · integrity_check 통과 · ${size} 바이트)`, `③ DB backup — ${up.backup} (VACUUM INTO · row counts · integrity_check passed · ${size} bytes)`));
  if (up.left.length) {
    const r = runTool('apply-sql', up.left.map((f) => path.join(PKG, 'drizzle', f)), t.env, { capture: true });
    if (r.status !== 0) throw new Stop(EXIT.STEP, T(`빠진 SQL 적용 실패(tools/apply-sql.cjs 종료 ${r.status}): `, `Applying the missing SQL failed (tools/apply-sql.cjs exit ${r.status}): `) + tail(r.out));
  }
  const l = t.ledger();
  const still = t.missing(l);
  if (still.length) throw new Stop(EXIT.STEP, T(`빠진 SQL 을 적용했는데 원장에 아직 없다: ${still.join(' · ')}`, `The missing SQL was applied but the ledger still lacks: ${still.join(' · ')}`));
  const what = up.left.length
    ? T(`빠진 SQL ${up.left.length}개 적용(${up.left.join(' · ')})`, `applied ${up.left.length} missing SQL file(s) (${up.left.join(' · ')})`)
    : T('빠진 SQL 없음 · 그대로', 'no missing SQL · unchanged');
  say(
    T(
      `③ DB 표 — ${what} ${t.dbPath} · 표 ${l.tables} · 트리거 ${l.triggers} · 색인 ${l.indexes} · 적용 ${t.sqls.length}/${t.sqls.length}`,
      `③ DB tables — ${what} ${t.dbPath} · tables ${l.tables} · triggers ${l.triggers} · indexes ${l.indexes} · applied ${t.sqls.length}/${t.sqls.length}`,
    ),
  );
}

/** 빠진 SQL 중 지금 원장에 든 것(실패 뒤 — 되돌리기 글이 "DB 를 백업으로 되돌릴지"를 묻게) · 원장을 못 읽으면 ['?'] */
function appliedOf(left, ledger) {
  try {
    const l = ledger();
    return left.filter((f) => l.done && l.done.has(f.replace(/\.sql$/i, '')));
  } catch {
    return [T('?(원장을 못 읽었다 — 손으로 본다)', '? (could not read the ledger — check by hand)')];
  }
}

/** 판 올리기가 옛 앱을 내린 뒤 멈췄을 때 — 되돌리는 손 절차(⛔ 옛 폴더 · 백업은 자동으로 지우지 않는다) */
function rollbackNotes({ from, backup, backupMade, applied }) {
  return [
    T('  되돌리기(옛 판으로 · 손으로):', '  Roll back (to the old version · by hand):'),
    T(
      `    pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub}(이 폴더의 것이 있으면) → 옛 폴더 ${from} 에서 node install.cjs --relaunch`,
      `    pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} (if this folder's apps exist) → in the old folder ${from}: node install.cjs --relaunch`,
    ),
    applied.length
      ? T(
          `    ⚠️ DB 에 새 SQL 이 이미 들어갔다(${applied.join(' · ')}) — 옛 판은 모르는 표 · 칸을 둔 채 돈다. DB 를 백업(${backup})으로 되돌릴지는 사람이 정한다(백업 뒤에 쓴 것은 백업에 없다)`,
          `    ⚠️ new SQL is already in the DB (${applied.join(' · ')}) — the old version runs with tables · columns it does not know. Whether to restore the DB from the backup (${backup}) is a human decision (anything written after the backup is not in it)`,
        )
      : T(`    DB 는 그대로다(새 SQL 0${backupMade ? ` · 백업 = ${backup}` : ' · 백업 전에 멈췄다'})`, `    The DB is unchanged (no new SQL${backupMade ? ` · backup = ${backup}` : ' · stopped before the backup'})`),
    T(
      `    옛 폴더 · 백업은 지우지 않았다 · 다시 올리려면 까닭을 고친 뒤 ${backupMade ? '백업을 다른 이름으로 옮기고(지우지 말 것) ' : ''}같은 명령`,
      `    The old folder · backup were not deleted · to upgrade again fix the cause, ${backupMade ? 'rename the backup (do not delete it), ' : ''}then run the same command`,
    ),
  ];
}

// ─── 끝 안내가 읽는 지금 상태(계정 수 · 로그온 띄우기) ───────────────
// 12-02 실기기: 판 올리기 끝 안내가 계정이 있는데 "첫 계정 · 0 인 동안은 인증이 없다" · Run 키가 있는데 "로그온 띄우기는 따로 건다"를 냈다
// → 고정 글 대신 지금 상태를 읽어 고른다. 못 읽으면(null) 옛 글 그대로(틀린 확신보다 일반 안내).

/** 로그온 때 pm2 를 다시 띄우는 값의 꼴 — 내비게이터 9(install-hub.ps1 `$runHave`)와 같은 규칙(test/package-install.test.ts ⑨ 가 둘을 맞춘다) */
const LOGON_PM2 = /pm2/i;
const LOGON_START = /resurrect|pm2_startup|pm2-startup|pm2-windows-startup/i;
/** Run 키 값들({이름: 명령}) 중 로그온 때 pm2 를 띄우는 첫 이름 · 없으면 '' */
function logonStartOf(runs) {
  for (const [name, v] of Object.entries(runs || {})) if (LOGON_PM2.test(String(v)) && LOGON_START.test(String(v))) return name;
  return '';
}
/** `reg query <Run 키>` 출력 → {이름: 값} (줄 꼴 = 네 칸 · 이름 · 네 칸 · REG_* · 네 칸 · 값) */
function parseRegRun(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^ {4}(.+?) {4}REG_[A-Z_]+ {4}(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
/**
 * 사용자 Run 키(HKCU\…\Run)를 읽는다 · `HUB_NAV_RUN_FILE`(JSON · 내비게이터 · 시험과 같은 자리)이 있으면 그 파일(없으면 빈 것) ·
 * Windows 가 아니거나 못 읽으면 null(모른다). reg.exe 는 SystemRoot 에서(PATH 를 좁힌 셸 · 시험에서도).
 */
function readRunKey(env = process.env, platform = process.platform) {
  if (env.HUB_NAV_RUN_FILE) {
    try {
      return fs.existsSync(env.HUB_NAV_RUN_FILE) ? JSON.parse(fs.readFileSync(env.HUB_NAV_RUN_FILE, 'utf8').replace(/^\uFEFF/, '')) || {} : {};
    } catch {
      return null;
    }
  }
  if (platform !== 'win32') return null;
  const reg = path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'reg.exe');
  const r = spawnSync(reg, ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  return r.status === 0 ? parseRegRun(r.stdout) : null;
}
/** pm2 startup(systemd)이 만드는 단위 이름 — `pm2-<사용자>.service`(pm2 의 규칙 · 사용자 = 이 설치를 돌린 사람) */
function bootUnitName(user = userName()) {
  return `pm2-${user}.service`;
}
function userName() {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER || process.env.LOGNAME || 'user';
  }
}
/** `systemctl is-enabled` 의 답 → 켜짐(true) · 없음 · 꺼짐(false) · 모름(null) */
const BOOT_ON = new Set(['enabled', 'enabled-runtime', 'alias']);
const BOOT_OFF = new Set(['disabled', 'not-found', 'masked', 'masked-runtime', 'static', 'indirect', 'linked', 'linked-runtime', 'bad']);
/**
 * Linux 부팅 띄우기 — pm2 startup(systemd · P7)이 만든 단위가 켜져 있나. 단위 이름(켜짐) · ''(없음 · 꺼짐) · null(모름).
 * `HUB_NAV_SYSTEMD_FILE`(JSON {단위: is-enabled 답} · 내비게이터 · 시험 — 없으면 빈 것)이 있으면 그 파일 · Linux 가 아니면 null ·
 * systemctl 이 없거나(컨테이너) systemd 가 아니면(옛 WSL) null. systemctl 은 env 의 PATH 로 찾는다(시험의 가짜).
 */
function bootUnit(env = process.env, platform = process.platform, user = userName()) {
  const unit = bootUnitName(user);
  let state;
  if (env.HUB_NAV_SYSTEMD_FILE) {
    try {
      const m = fs.existsSync(env.HUB_NAV_SYSTEMD_FILE) ? JSON.parse(fs.readFileSync(env.HUB_NAV_SYSTEMD_FILE, 'utf8').replace(/^\uFEFF/, '')) || {} : {};
      state = m[unit] === undefined ? 'not-found' : String(m[unit]);
    } catch {
      return null;
    }
  } else {
    if (platform !== 'linux') return null;
    const r = spawnSync('systemctl', ['is-enabled', unit], { encoding: 'utf8', env, timeout: 15_000 });
    if (r.error) return null;
    state = String(r.stdout || '').trim().split('\n')[0];
    // 옛 systemd: 단위가 없으면 stdout 은 비고 stderr 에 "No such file"
    if (!state && /No such file|not found/i.test(String(r.stderr || ''))) state = 'not-found';
  }
  return BOOT_ON.has(state) ? unit : BOOT_OFF.has(state) ? '' : null;
}
/** 지금 이 PC 의 로그온 · 부팅 띄우기 — Windows = Run 키 이름 · 그 밖 = systemd 단위 이름 · '' 없음 · null 모름 */
function logonNow(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    const runs = readRunKey(env, platform);
    return runs ? logonStartOf(runs) : null;
  }
  return bootUnit(env, platform);
}
/** 새로 만든 인증서 요약(영어 설치 — 도구 make-hub-tls 의 한국어 출력 대신) · 지문 = 클라이언트가 받은 ca.pem 과 맞춰 볼 값 */
function certSummary(tlsDir) {
  try {
    const ca = new crypto.X509Certificate(fs.readFileSync(path.join(tlsDir, 'ca.pem')));
    const hub = new crypto.X509Certificate(fs.readFileSync(path.join(tlsDir, 'hub.pem')));
    return [
      `    ✅ ${tlsDir}`,
      `       CA fingerprint (SHA-256) ${ca.fingerprint256}   ← compare with the ca.pem a client receives`,
      `       Server SAN  ${hub.subjectAltName || '?'}`,
      `       Expires     server ${hub.validTo} · CA ${ca.validTo}`,
      '       Keep the private keys (ca.key · hub.key) on this PC',
    ];
  } catch (e) {
    return [`    ✅ ${tlsDir} (could not read the certificates for a summary: ${e && e.message ? e.message : e})`];
  }
}
/** 꾸러미의 DB 를 읽기만으로 연다 — better-sqlite3 13.x 의 이 OS prebuild 를 바로 준다(src/db/sqlite-open.ts packageNativeBinding 과 같은 자리 ·
 *  꾸러미엔 그 판 하나만 싣는다 — scripts/export-manifest.ts) */
function openPkgDb(dbPath) {
  const Database = require(path.join(PKG, 'node_modules', 'better-sqlite3'));
  const binding = path.join(PKG, 'node_modules', 'better-sqlite3', 'prebuilds', `${process.platform}-${process.arch}.node`);
  return new Database(dbPath, { readonly: true, fileMustExist: true, nativeBinding: binding });
}
/** 계정 수(src/auth/users.ts accountCount 와 같은 셈 — hub_users 행 · 표가 없으면 0) · 못 읽으면 null */
function accountsIn(dbPath) {
  try {
    const db = openPkgDb(dbPath);
    try {
      const has = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'hub_users'").get();
      return has ? Number(db.prepare('select count(*) n from hub_users').get().n) : 0;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/**
 * 끝 안내 줄 — 받는 주소에 따라 다르다. 로그인은 "LAN + HTTPS 면 켜진다"(src/auth/mode.ts) — 이 PC 안(127.0.0.1)에서만 받는 설치는
 * 로그인이 꺼져 `/setup` 이 404 다(src/auth/setup.ts setupGate · 11-26 메인 손 확인) → 계정 줄은 LAN 일 때만.
 * accounts = 계정 수(0 → 첫 계정 · 1+ → 이미 있다 · null/없음 → 모른다 = 첫 계정 글 + "없을 때만").
 * logon = 로그온 · 부팅 때 pm2 를 띄우는 것의 이름 — Windows = Run 키 이름 · 그 밖 = systemd 단위(`bootUnit`) · '' → 없다 · null/없음 → 모른다 = 일반 안내.
 * platform = 이 PC(Windows = Run 키 · node.exe 방화벽 · 메모리 상한 줄 / 그 밖 = pm2 startup · ufw · Linux 면 화면 없는 PC 의 SSH 터널 줄).
 * 판 올리기(upgraded)면 옛 폴더 · 백업 · 되돌리기 줄을 더한다.
 */
function finishNotes({ loopback, portMcp, portApi, portUi, keys, tlsDir, upgraded, accounts = null, logon = null, platform = process.platform }) {
  const win = platform === 'win32';
  // 이 PC 의 주소 이름 = 127.0.0.1 — 내비게이터 둘(첫 계정 · 대시보드 · 설정 스크립트)과 같은 이름이라야 승인 기기 쿠키가 같이 간다(쿠키 = 주소 이름마다 · 12-05 실기기)
  const host = loopback ? '127.0.0.1' : T('<이 PC 주소>', '<this PC address>');
  const ca = path.join(tlsDir, 'ca.pem');
  const code = path.join(keys, 'setup-code.txt');
  const firstAccount = T(
    `이 PC 브라우저 https://127.0.0.1:${portApi}/setup · 일회용 코드 = ${code}(허브 기동 로그 "계정이 아직 없다" 줄)`,
    `browser on this PC https://127.0.0.1:${portApi}/setup · one-time code = ${code} (the hub start log line about no account yet)`,
  );
  const account = loopback
    ? T(
        '  로그인: 이 PC 안에서만 받는 설치(127.0.0.1)라 로그인이 꺼져 있다 — 계정이 필요 없다(다른 PC 가 붙게 하려면 node install.cjs --lan · 그때 첫 계정 = 이 PC 브라우저의 /setup)',
        '  Sign-in: this install listens on this PC only (127.0.0.1), so sign-in is off — no account needed (to let other PCs connect: node install.cjs --lan · then the first account = /setup in a browser on this PC)',
      )
    : accounts > 0
      ? T(
          `  계정: 이미 있다(${accounts}) — 첫 등록(/setup)은 닫혔다 · 로그인은 그 계정으로 · 비밀번호나 TOTP 를 잃었으면 다시 정하기(https://127.0.0.1:${portApi}/help/login)`,
          `  Account: already exists (${accounts}) — first registration (/setup) is closed · sign in with that account · lost the password or TOTP: reset (https://127.0.0.1:${portApi}/help/login)`,
        )
      : accounts === 0
        ? T(`  첫 계정: ${firstAccount} — 계정이 0 인 동안은 인증이 없다 · 곧바로`, `  First account: ${firstAccount} — while there are 0 accounts there is no authentication · do it right away`)
        : T(
            `  첫 계정(계정이 아직 없을 때만 — 계정 수를 못 읽었다): ${firstAccount} — 계정이 0 인 동안은 인증이 없다`,
            `  First account (only if there is none yet — could not read the account count): ${firstAccount} — while there are 0 accounts there is no authentication`,
          );
  // 터널의 그 PC 쪽 포트 = 허브 포트와 다른 번호 — 그 PC 에도 허브가 떠 있으면 같은 번호는 겹친다(12-05 실기기 · 허브 PC 에서 터널) · /setup 은 Host 의 이름만 본다(포트 무관)
  const lp = Number(portApi) < 55536 ? Number(portApi) + 10000 : Number(portApi) - 10000;
  const tunnel =
    !loopback && platform === 'linux' && !(accounts > 0)
      ? [
          T(
            `  화면이 없는 PC 면: 다른 PC 에서 ssh -L ${lp}:127.0.0.1:${portApi} <사용자>@<이 PC 주소> → 그 PC 브라우저 https://localhost:${lp}/setup(인증서 경고 = 이 허브 CA · ${lp} = 그 PC 의 빈 포트 아무거나 — 그 PC 에도 허브가 있으면 같은 번호는 겹친다) · 코드 = ssh 로 cat ${code}`,
            `  No screen on this PC: from another PC ssh -L ${lp}:127.0.0.1:${portApi} <user>@<this PC address> → in that PC's browser https://localhost:${lp}/setup (certificate warning = this hub's CA · ${lp} = any free port on that PC — the same number clashes if that PC runs a hub too) · code = cat ${code} over ssh`,
          ),
        ]
      : [];
  const logonLine = !win
    ? logon
      ? T(
          `  부팅: systemd 단위 ${logon} 가 pm2 resurrect 를 건다 — PC 를 다시 시작하면 로그온 없이 허브가 다시 뜬다`,
          `  Boot: the systemd unit ${logon} runs pm2 resurrect — after a restart the hub comes back without a logon`,
        )
      : logon === ''
        ? T(
            `  ⚠️ 부팅 때 띄우기가 없다(${bootUnitName()} 없음 · 꺼짐) — PC 를 다시 시작하면 허브가 없다. pm2 startup 이 찍는 sudo 명령을 한 번 돌리고 pm2 save`,
            `  ⚠️ Nothing starts the hub at boot (${bootUnitName()} missing · disabled) — after a restart the hub is gone. Run the sudo command that pm2 startup prints, once, then pm2 save`,
          )
        : T(
            '  ⚠️ 부팅 때 띄우기를 확인 못 했다(systemd · systemctl 을 못 읽음) — 다시 시작해도 허브가 뜨게 하려면 pm2 startup 이 찍는 sudo 명령 → pm2 save',
            '  ⚠️ Could not check starting at boot (no systemd · systemctl unreadable) — to bring the hub back after a restart, run the sudo command that pm2 startup prints → pm2 save',
          )
    : logon
      ? T(
          `  로그온: 사용자 Run 키 ${logon} 가 pm2 resurrect 를 건다 — PC 를 다시 시작하면 로그온 뒤 허브가 다시 뜬다(로그온 전엔 없다)`,
          `  Logon: the user Run key ${logon} runs pm2 resurrect — after a restart the hub comes back at logon (not before logon)`,
        )
      : logon === ''
        ? T(
            '  ⚠️ 로그온 띄우기가 없다 — PC 를 다시 시작하면 로그온 뒤에도 허브가 없다. 로그온 때 pm2 resurrect 를 건다(내비게이터 install-hub.ps1 9 = 사용자 Run 키 · 또는 pm2-windows-startup)',
            '  ⚠️ Nothing starts the hub at logon — after a restart the hub is gone even after logon. Run pm2 resurrect at logon (navigator install-hub.ps1 step 9 = user Run key · or pm2-windows-startup)',
          )
        : T(
            '  ⚠️ pm2 는 로그온 때 다시 뜬다 — PC 를 다시 시작하면 로그온 전엔 허브가 없다. 로그온 때 띄우기는 따로 건다(pm2 resurrect 를 로그온 때 — 예: pm2-windows-startup)',
            '  ⚠️ pm2 comes back at logon — after a restart there is no hub before logon. Set up starting at logon separately (pm2 resurrect at logon — e.g. pm2-windows-startup)',
          );
  return [
    T(`  MCP https://${host}:${portMcp}/mcp · REST https://127.0.0.1:${portApi}/health · 대시보드 https://127.0.0.1:${portUi}`, `  MCP https://${host}:${portMcp}/mcp · REST https://127.0.0.1:${portApi}/health · dashboard https://127.0.0.1:${portUi}`),
    account,
    ...tunnel,
    loopback
      ? T(`  클라이언트: 이 PC 의 Claude 만 붙는다 · 허브 CA = ${ca}(NODE_EXTRA_CA_CERTS)`, `  Clients: only Claude on this PC connects · hub CA = ${ca} (NODE_EXTRA_CA_CERTS)`)
      : T(
          `  클라이언트: 허브 CA = ${ca} — 다른 PC 는 설정 스크립트(https://${host}:${portApi}/scripts …)로 받아 지문을 맞춘다`,
          `  Clients: hub CA = ${ca} — other PCs get it with the setup script (https://${host}:${portApi}/scripts …) and match the fingerprint`,
        ),
    T('  pm2: ⛔ pm2 restart 를 쓰지 않는다 — .env 를 바꾸면 node install.cjs 다시(delete + start · save)', '  pm2: ⛔ do not use pm2 restart — after changing .env run node install.cjs again (delete + start · save)') +
      (win ? T(' · 메모리 상한(max_memory_restart)에 기대지 않는다(Windows 에서 안 돈다)', ' · do not rely on the memory limit (max_memory_restart) (it does not work on Windows)') : ''),
    logonLine,
    ...(loopback || !(win || platform === 'linux')
      ? []
      : [
          win
            ? T(
                '  ⚠️ 처음 뜰 때 Windows 방화벽이 node.exe 를 물으면 "개인 네트워크" 를 허용한다(포트 규칙을 따로 넣지 않는다)',
                '  ⚠️ If Windows Firewall asks about node.exe on the first start, allow "Private networks" (no separate port rules)',
              )
            : T(
                `  ⚠️ 방화벽(ufw)을 켰으면 포트를 연다: sudo ufw allow ${portMcp},${portApi},${portUi}/tcp(LAN 대역만 = sudo ufw allow from <대역> to any port ${portMcp},${portApi},${portUi} proto tcp)`,
                `  ⚠️ If the firewall (ufw) is on, open the ports: sudo ufw allow ${portMcp},${portApi},${portUi}/tcp (LAN range only = sudo ufw allow from <range> to any port ${portMcp},${portApi},${portUi} proto tcp)`,
              ),
        ]),
    ...(upgraded
      ? [
          T(
            `  판 올리기: 옛 폴더 ${upgraded.from} 는 지우지 않았다 — 새 판을 확인한 뒤 지워도 된다(자료 · 키 · 로그는 그 밖이다) · DB 백업 = ${upgraded.backup}`,
            `  Upgrade: the old folder ${upgraded.from} was not deleted — delete it after checking the new version (data · keys · logs live outside it) · DB backup = ${upgraded.backup}`,
          ),
          T(
            `  되돌리기(옛 판으로): pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} → 옛 폴더에서 node install.cjs --relaunch${upgraded.applied ? ' · 새 SQL 이 들어간 DB 그대로 돈다(백업으로 되돌릴지는 사람이 정한다)' : ''}`,
            `  Roll back (to the old version): pm2 delete ${APPS.ui} · pm2 delete ${APPS.hub} → node install.cjs --relaunch in the old folder${upgraded.applied ? ' · it runs on the DB with the new SQL (restoring from the backup is a human decision)' : ''}`,
          ),
        ]
      : []),
  ];
}

module.exports = { EXIT, APPS, OURS, parseArgs, earlyLang, defaultPlaces, envText, verifyFiles, toolEnv, ownOnly, isWsl, pathDirs, onPath, cmdQuote, pm2States, parseJlist, finishNotes, rollbackNotes, LOGON_PM2, LOGON_START, logonStartOf, parseRegRun, readRunKey, bootUnitName, bootUnit, logonNow, accountsIn };

if (require.main === module)
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      let notes;
      try {
        notes = upgradeFailNotes ? upgradeFailNotes() : [];
      } catch {
        notes = [
          T(
            '  되돌리기 안내를 만들지 못했다 — 옛 폴더에서 node install.cjs --relaunch · 옛 폴더 · 백업은 지우지 않았다',
            '  Could not build the roll-back notes — node install.cjs --relaunch in the old folder · the old folder · backup were not deleted',
          ),
        ];
      }
      if (e instanceof Stop) {
        console.error(`✗ ${e.message}`);
        for (const l of notes) console.error(l);
        if (e.usage) console.error(usageText());
        process.exit(e.code);
      }
      console.error(`✗ ${e && e.stack ? e.stack : e}`);
      for (const l of notes) console.error(l);
      process.exit(EXIT.STEP);
    },
  );
