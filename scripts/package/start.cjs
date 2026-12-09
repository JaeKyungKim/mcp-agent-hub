// 설치 꾸러미의 시작 파일 — 꾸러미 뿌리에 start.cjs 로 실린다(ADR-005 #3171 ③ · D9 · 만드는 곳 = scripts/build-package.ts).
// pm2 의 mcp-hub 입구(꾸러미 ecosystem.config.js)이고, 꾸러미의 다른 파일이 같이 쓰는 검사(도장 · 이 PC · 자리 · .env 읽기)를 내보낸다
// (install.cjs · ecosystem.config.js · tools/*.cjs 의 머리 — 같은 규칙을 두 번 짜지 않게).
//
// ■ 하는 일(이 차례 · 어느 하나라도 아니면 분명한 글 한 줄 + 종료 코드로 멈춘다 — 다른 길로 넘어가지 않는다)
//   ① 도장 stamp.json 을 읽는다 — 없거나 깨졌으면 2(꾸러미가 온전하지 않다 · 다시 풀기)
//   ② 이 PC 가 꾸러미와 맞나 — Node 큰 판이 도장의 지원 목록 안 + N-API ≥ 도장의 하한(12-05 · #3566 ② — better-sqlite3 13.x · sharp 의
//      .node 는 N-API 라 한 .node 가 24 · 26 에서 돈다 · 목록이 없는 옛 도장은 ABI(process.versions.modules)가 같아야) ·
//      OS-cpu(win32-x64 …) — 다르면 3 · 손으로 돌린 도구(guard "tool")면 그 큰 판으로 같은 명령을 다시 돌리는 줄을 덧붙인다(rerunHint · 12-03)
//      ⭐ 같은 규칙이 내비게이터(install-hub.ps1 3 NodeFits)에도 있다 — 바꾸면 둘 다
//   ③ 자리 — HUB_DATA_DIR · HUB_KEYS_DIR 가 있고 · 키가 자료와 다른 자리(같지도 · 서로 안에도 아님) · 둘 다 꾸러미 밖(D10 — 꾸러미는 판마다
//      통째로 바뀐다) — 아니면 4(install.cjs 가 .env 에 쓰고 pm2 가 넘긴다 · 손으로 띄우면 env 로)
//   ④ hub.cjs 를 바로 싣는다(소스맵 켬) — ⛔ tsx · git 으로 넘어가지 않는다(꾸러미엔 둘 다 없다 · 실행 폴더의 start-server.js 와 다르다)
// ■ 종료: 2 꾸러미가 온전하지 않다(도장 · hub.cjs) · 3 이 PC 와 안 맞는다(Node 판 · OS) · 4 자리 설정 없음 · 그 밖 = 허브가 끝낸 코드
// ■ 이 파일은 .env 를 읽지 않는다 — pm2 가 준 env 만 본다(D11: env 는 pm2 delete + start 로만 바뀐다 · 다시 뜰 때 .env 가 몰래 섞이면 그 규칙이
//   깨진다). 손으로 돌리는 tools/*.cjs 는 guard() 가 .env 의 빈 칸만 채운다(셸 env 가 이긴다).
// ■ 글 언어(12-05 · 공개 계획 #3466 1c · P3) = setLang(설치기가 고른 것) › HUB_SCRIPT_LANG(내비게이터 · 설정 스크립트와 같은 이름) › HUB_LANG(허브 언어 —
//   pm2 는 .env 에서 넘기고 · 손으로 돌린 도구는 guard 가 .env 에서 읽는다) › 이 PC 표시 언어(ko 면 ko · 아니면 en). [Boot] 로그 줄은 한국어 그대로(로그는 옮기지 않는다).
// ⛔ Node 기본 모듈만 · 꾸러미 밖 파일을 읽지 않는다 · 메시지에 비밀값을 싣지 않는다(자리 이름만).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const EXIT = Object.freeze({ BROKEN: 2, MISMATCH: 3, SETTINGS: 4 });
const STAMP_FILE = 'stamp.json';
const HUB_FILE = 'hub.cjs';

// ─── 셸 env 걷기(12-08 · 설치 꾸러미 리뷰 I1) ─────────
// 허브 앱 · 설치기 도구는 자리 · 동작 값을 꾸러미 .env 에서만 받는다 — pm2 는 `pm2 start` 를 부른 셸의 env 를 깔고 그 위에 앱 env 를 덮는다
// (pm2 lib/Common.js prepareAppConf). 그래서 셸의 DB_PATH 가 HUB_DATA_DIR 를 이기고(src/util/data-dir.ts) · HUB_TLS=off 가 LAN 허브를 평문으로
// 띄우고 · pm2 save 로 dump 에 남아 다시 켜도 그대로였다. 설치기는 pm2 start 에 이 목록을 걷은 env 를 주고(install.cjs) · 꾸러미 ecosystem 은
// pm2 filter_env 로 같은 목록을 건다(손으로 pm2 start 해도). pm2 filter_env 는 "이름에 들어 있으면" 걷는다(앞머리 아님 — GITHUB_* 도 걷힌다 ·
// 허브는 안 읽는다) · 대소문자를 가린다 — 설치기는 대소문자 없이 같은 목록으로 걷는다.
const SHELL_DROP = Object.freeze(['HUB_', 'PORT_', 'DB_PATH', 'LOG_DIR', 'FEATURE_GUIDE_', 'MCP_', 'NODE_OPTIONS', 'NODE_PATH']);
/** 셸 env 의 이 칸을 앱 · 도구에 넘기지 않는가(대소문자 무시) */
const shellDropped = (k) => SHELL_DROP.some((s) => String(k).toUpperCase().includes(s));

// ─── 글 언어 ──────────────────────────────────────────
/** 'ko' | 'en' | '' — 대소문자 · 공백 무시 · 그 밖 값은 '' */
const langOf = (v) => {
  const s = String(v || '')
    .trim()
    .toLowerCase();
  return s === 'ko' || s === 'en' ? s : '';
};
/** 이 PC 표시 언어 — Node 의 ICU 기본 지역(Windows = 사용자 표시 언어 · 그 밖 = LANG 들) */
function osLang() {
  try {
    return /^ko\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ko' : 'en';
  } catch {
    return 'ko';
  }
}
let forcedLang = '';
/** 이 프로세스의 글 언어를 정한다(설치기 · 도구) — 'ko' | 'en' 이 아니면 지운다 */
const setLang = (l) => {
  forcedLang = langOf(l);
};
/** 지금 글 언어 — setLang › HUB_SCRIPT_LANG › HUB_LANG › 이 PC 표시 언어 */
const msgLang = (env = process.env) => forcedLang || langOf(env.HUB_SCRIPT_LANG) || langOf(env.HUB_LANG) || osLang();
/** 두 언어 글 중 지금 것 */
const T = (ko, en) => (msgLang() === 'en' ? en : ko);

/** 이 PC — 도장과 견줄 값 */
const here = () => ({ abi: process.versions.modules, napi: process.versions.napi, node: process.version, os: `${process.platform}-${process.arch}` });

const majorOf = (v) => Number(String(v).replace(/^v/, '').split('.')[0]);
/** 도장이 받는 Node 큰 판(새 판 먼저) — 목록이 없거나 꼴이 틀린 옛 도장은 null(= ABI 가 같아야 · 더 엄한 쪽) */
function supportedMajors(stamp) {
  const s = stamp && stamp.node && stamp.node.supported;
  if (!Array.isArray(s) || s.length === 0 || !s.every((m) => Number.isInteger(m) && m > 0)) return null;
  return [...s].sort((a, b) => b - a);
}
const majorList = (majors) => [...majors].sort((a, b) => a - b).map((m) => `${m}.x`).join(' · ');

/** 도장 — { stamp } 또는 { problem }(글) */
function readStamp(dir = __dirname) {
  let stamp;
  try {
    stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP_FILE), 'utf8'));
  } catch (e) {
    const why = e && e.code ? e.code : T('깨짐', 'broken');
    return {
      problem: T(
        `꾸러미 도장(${STAMP_FILE})을 못 읽었다(${why}) — 꾸러미가 온전하지 않다 · 받은 압축을 새 폴더에 다시 풀 것`,
        `Could not read the package stamp (${STAMP_FILE}) (${why}) — the package is incomplete · unpack the zip again into a new folder`,
      ),
    };
  }
  const ok = stamp && typeof stamp === 'object' && /^[0-9a-f]{40}$/.test(String(stamp.commit)) && stamp.node && stamp.node.abi && stamp.os && stamp.files;
  if (!ok)
    return {
      problem: T(
        `꾸러미 도장(${STAMP_FILE})에 판 · 커밋 · Node ABI · OS · 파일 목록이 없다 — 꾸러미가 온전하지 않다`,
        `The package stamp (${STAMP_FILE}) lacks version · commit · Node ABI · OS · file list — the package is incomplete`,
      ),
    };
  return { stamp };
}

/** 이 PC 가 꾸러미와 안 맞으면 글 · 맞으면 null */
function machineProblem(stamp, now = here()) {
  const majors = supportedMajors(stamp);
  if (majors) {
    const min = Number(stamp.node.napiMin) || 0;
    if (!majors.includes(majorOf(now.node)) || !(Number(now.napi) >= min))
      return T(
        `이 꾸러미는 Node ${majorList(majors)} 에서 돈다(만든 판 ${stamp.node.version} · N-API ${min} 이상) — 지금 Node ${now.node}(N-API ${now.napi || '없음'}). ` +
          `그 큰 판의 Node 를 깔고 다시(better-sqlite3 의 .node 는 N-API ${min} 판이다)`,
        `This package runs on Node ${majorList(majors)} (built with ${stamp.node.version} · N-API ${min} or newer) — this is Node ${now.node} (N-API ${now.napi || 'none'}). ` +
          `Install one of those Node majors and run again (better-sqlite3's .node is an N-API ${min} build)`,
      );
  } else if (String(stamp.node.abi) !== String(now.abi))
    return T(
      `이 꾸러미는 Node ${stamp.node.version}(ABI ${stamp.node.abi})로 만들었다 — 지금 Node ${now.node}(ABI ${now.abi}). ` +
        `같은 큰 판(${String(stamp.node.version).split('.')[0]}.x)의 Node 를 깔고 다시(better-sqlite3 의 .node 는 Node ABI 마다 다른 판이다)`,
      `This package was built with Node ${stamp.node.version} (ABI ${stamp.node.abi}) — this is Node ${now.node} (ABI ${now.abi}). ` +
        `Install Node ${String(stamp.node.version).split('.')[0]}.x and run again (better-sqlite3's .node differs per Node ABI)`,
    );
  if (stamp.os !== now.os) return T(`이 꾸러미는 ${stamp.os} 용이다 — 이 PC = ${now.os}. 이 PC 의 꾸러미를 받을 것`, `This package is for ${stamp.os} — this PC is ${now.os}. Get the package for this PC`);
  return null;
}

/** 사람이 손으로 돌린 명령(tools/*.cjs · install.cjs)이 Node ABI 로 멈췄을 때 덧붙일 글 — 그 큰 판이 판 관리자에 이미 있는 PC 가 있다
 *  (12-03 받는 PC: 셸 PATH = 시스템 v22 · 허브 앱 = fnm v24 → "깔고 다시"만으로는 길이 안 보였다). 같은 명령을 그 판으로 다시 돌리는 줄.
 *  명령 = node + 지금 자리 기준 파일(/ 로 — Git Bash 는 \ 를 지운다) + 받은 인자 그대로. ⛔ pm2 입구(start.cjs main)엔 붙이지 않는다(앱의 node 는 pm2 가 정한다). */
function rerunHint(stamp, argv = process.argv, cwd = process.cwd()) {
  // 받는 큰 판(새 판 먼저 · 옛 도장 = 만든 판 하나) — 줄은 가장 새 판으로 · 나머지 판은 --using 만 바꿔 적는다(12-05 지원 목록)
  const majors = supportedMajors(stamp) || [majorOf(stamp.node.version)];
  const [major, ...rest] = majors;
  const alt = rest.map((m) => T(` · ${m}.x 면 --using=${m}`, ` · for ${m}.x use --using=${m}`)).join('');
  const rel = argv[1] ? path.relative(cwd, argv[1]) : '';
  const file = (rel && !path.isAbsolute(rel) ? rel : argv[1] || '').split(path.sep).join('/');
  const q = (a) => (/^[\w./:=+,-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`);
  const cmd = ['node', file, ...argv.slice(2)].filter((a) => a !== '').map(q).join(' ');
  return T(
    `이 PC 에 Node ${majorList(majors)} 가 이미 있으면(fnm · nvm 같은 판 관리자) 그 판으로 같은 명령 — fnm exec --using=${major} ${cmd}${alt} · nvm 이면 nvm use ${major} 뒤 ${cmd}`,
    `If this PC already has Node ${majorList(majors)} (a version manager such as fnm · nvm), run the same command with it — fnm exec --using=${major} ${cmd}${alt} · with nvm: nvm use ${major}, then ${cmd}`,
  );
}

const norm = (p) => path.resolve(p);
/** a 가 b 와 같거나 b 안인가(Windows 는 대소문자 무시 — path.win32.relative 가 그렇게 견준다) */
function inside(a, b) {
  const rel = path.relative(norm(b), norm(a));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** 자리 규칙(D10) — 어긋나면 글 · 맞으면 null. env = pm2 가 줄 값(또는 .env) · pkgDir = 꾸러미 폴더 · fix = 끝에 고치는 법을 붙이나(설치기는 안 붙인다) */
function settingsProblem(env, pkgDir = __dirname, { fix: withFix = true } = {}) {
  const data = (env.HUB_DATA_DIR || '').trim();
  const keys = (env.HUB_KEYS_DIR || '').trim();
  const fix = withFix ? T(' — 꾸러미 폴더에서 node install.cjs(자리를 골라 .env 에 쓰고 pm2 로 띄운다)', ' — run node install.cjs in the package folder (it picks the places, writes .env and starts pm2)') : '';
  if (!data || !keys) return T(`자리 설정이 없다(${!data ? 'HUB_DATA_DIR' : 'HUB_KEYS_DIR'})`, `No place setting (${!data ? 'HUB_DATA_DIR' : 'HUB_KEYS_DIR'})`) + fix;
  if (!path.isAbsolute(data) || !path.isAbsolute(keys)) return T('자리는 절대 경로여야 한다(HUB_DATA_DIR · HUB_KEYS_DIR)', 'Places must be absolute paths (HUB_DATA_DIR · HUB_KEYS_DIR)') + fix;
  if (inside(keys, data) || inside(data, keys))
    return (
      T(
        '키 자리(HUB_KEYS_DIR)는 자료 자리(HUB_DATA_DIR)와 다른 자리여야 한다(같거나 서로 안이면 DB · 백업과 함께 샌다)',
        'The key place (HUB_KEYS_DIR) must differ from the data place (HUB_DATA_DIR) (the same or nested would leak with the DB · backups)',
      ) + fix
    );
  for (const [k, v] of [['HUB_DATA_DIR', data], ['HUB_KEYS_DIR', keys], ['LOG_DIR', (env.LOG_DIR || '').trim()]])
    if (v && inside(v, pkgDir))
      return (
        T(
          `${k} 가 꾸러미 폴더 안이다 — 꾸러미는 판마다 통째로 바뀐다(자료 · 키 · 로그는 꾸러미 밖)`,
          `${k} is inside the package folder — the package is replaced as a whole on every version (data · keys · logs live outside it)`,
        ) + fix
      );
  return null;
}

/** .env 읽기 — 루트 ecosystem.config.js 의 loadEnv 와 같은 해석(# 줄 건너뜀 · `KEY = 값` · 앞뒤 따옴표 하나) · 파일이 없으면 null */
function loadEnv(file) {
  let txt;
  try {
    txt = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const out = {};
  for (const line of txt.split('\n')) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function stop(code, why, tag) {
  console.error(`[Boot] 🔴 ${why} code=package.${tag}`);
  process.exit(code);
}

/** 꾸러미 도구(tools/*.cjs)의 머리 — 도장 · 이 PC 를 보고 · 꾸러미 .env 로 빈 env 칸을 채운다(셸 env 가 이긴다) */
function guard(what = 'tool', dir = __dirname) {
  // 손으로 돌린 도구의 글 언어 — 셸이 고르지 않았으면 이 꾸러미 .env 의 HUB_LANG(허브 언어 · 값만 본다 · 채우기는 아래). pm2 입구는 .env 를 읽지 않는다(머리 ■)
  if (what === 'tool' && !forcedLang && !langOf(process.env.HUB_SCRIPT_LANG) && !langOf(process.env.HUB_LANG)) setLang((loadEnv(path.join(dir, '.env')) || {}).HUB_LANG);
  const r = readStamp(dir);
  if (r.problem) stop(EXIT.BROKEN, r.problem, 'stamp');
  const bad = machineProblem(r.stamp);
  if (bad) stop(EXIT.MISMATCH, what === 'tool' ? `${bad} · ${rerunHint(r.stamp)}` : bad, 'node_abi');
  if (what === 'tool') {
    const e = loadEnv(path.join(dir, '.env')) || {};
    for (const [k, v] of Object.entries(e)) if (process.env[k] === undefined && v !== '') process.env[k] = v;
  }
  return r.stamp;
}

function main() {
  const up = () => process.uptime().toFixed(2);
  const nodeStart = new Date(Date.now() - process.uptime() * 1000).toISOString();
  const stamp = guard('hub');
  const bad = settingsProblem(process.env);
  if (bad) stop(EXIT.SETTINGS, bad, 'settings');
  const file = path.join(__dirname, HUB_FILE);
  if (!fs.existsSync(file))
    stop(EXIT.BROKEN, T(`${HUB_FILE} 가 없다 — 꾸러미가 온전하지 않다 · 받은 압축을 새 폴더에 다시 풀 것`, `${HUB_FILE} is missing — the package is incomplete · unpack the zip again into a new folder`), 'no_hub');
  console.log(
    `[Boot] 꾸러미 ${stamp.commit.slice(0, 7)} · 판 ${stamp.version} · ${stamp.os} · Node ${process.version}(ABI ${process.versions.modules}) — ${HUB_FILE} · node 시작 ${nodeStart} · 여기까지 ${up()}s`,
  );
  process.setSourceMapsEnabled(true); // 오류 스택을 TS 파일 · 줄로(옆 .map)
  require(file);
  console.log(`[Boot] 적재 끝 · node 뜬 뒤 ${up()}s`);
}

module.exports = { EXIT, STAMP_FILE, HUB_FILE, SHELL_DROP, shellDropped, here, readStamp, supportedMajors, majorList, machineProblem, rerunHint, inside, settingsProblem, loadEnv, guard, langOf, osLang, setLang, msgLang, T };

if (require.main === module) main();
