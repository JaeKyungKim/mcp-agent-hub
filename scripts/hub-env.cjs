#!/usr/bin/env node
// pm2 가 허브에 줄 설정 — ecosystem.config.js(+ 그 옆 .env)를 그대로 불러 읽는다(2026-11-12 · 리포트 #2211 중-7 · 중-4 · 03 절).
//
// 왜: 허브(src)는 .env 를 읽지 않는다 — pm2 설정(ecosystem.config.js)이 .env 를 읽어 허브 env 로 넘긴다. 그런데 init.sh 는 DB 자리를
//   셸 env 에서, 배포 · 쥔 잠금 확인 · 백업은 4000 · 4001 · 저장소 옆 mcphub-tls · ./hub.db 를 글자로 봤다 — .env 에 HUB_DATA_DIR ·
//   DB_PATH · PORT_* 를 두면 그쪽과 허브가 서로 다른 DB · 포트 · 인증서를 봤다(init.sh 가 ./hub.db 에 표를 깔고 pm2 허브는 빈 DB 로
//   "떴습니다"). .env 해석을 셸에서 다시 짜지 않는다 — ecosystem 을 불러 pm2 가 허브에 줄 env 를 받는다.
// 자리 규칙 = src/util/data-dir.ts 와 같다(DB = DB_PATH › HUB_DATA_DIR/hub.db › <허브 cwd>/hub.db · 인증서 = HUB_TLS_DIR ›
//   HUB_DATA_DIR/tls › <허브 폴더 옆> mcphub-tls). 이 파일은 의존성 없이(npm ci 전에도) 돌아야 해 TS 를 못 불러 같은 규칙을 한 벌 더
//   둔다 — 갈라지면 test/hub-env.test.ts 의 대조가 빨개진다.
// 쓰는 곳: init.sh(DB 자리 · 포트) · scripts/deploy-live.sh(실행 폴더 허브의 포트 · 인증서 · DB · HUB_TOKEN 여부 · 옛/새 ecosystem 대조).
//
// 사용: node scripts/hub-env.cjs <ecosystem 파일> [--shell]
//   --shell  pm2 를 지금 셸에서 부른다고 본다 — pm2 는 CLI 의 env 위에 앱 env 를 덮는다(init.sh). 없으면 앱 env 만(배포 — 라이브 허브는
//            지금 셸이 아니라 그때의 .env 로 떴다). 인증서 자리의 HUB_TLS_DIR 는 둘 다 부르는 쪽 값을 덮기로 쓴다(배포 · 예행 기동과 같다).
//   출력 = 줄마다 KEY=값(경로는 슬래시): PORT_MCP · PORT_API · PORT_UI · HUB_HOST(비면 허브 기본) · DB · DB_FROM(DB_PATH|HUB_DATA_DIR|기본) ·
//     DATA(HUB_DATA_DIR · 없으면 빈 값) · TLS · HUB_TOKEN=set|unset(⛔ 값은 내지 않는다) · --shell 이면 DB_SHELL(셸 env 만으로 정한 DB) ·
//     SHELL_DB_SET(1 = 셸이 DB_PATH · HUB_DATA_DIR 를 밝혔다) ·
//     SIBLINGS(default folders next to the clone that stay in use and already exist — siblingDirsInUse in src/util/data-dir.ts)
// 사용: node scripts/hub-env.cjs --apps <ecosystem 파일>
//   pm2 에 실릴 앱 설정 전체(module.exports)의 sha256 한 줄 — 배포가 옛 · 새 ecosystem 을 같은 .env 로 풀어 견준다(값은 내지 않는다)
// 종료: 0 · 1 사용법 · 2 ecosystem 을 못 읽었다(까닭 한 줄) · 3 mcp-hub 앱이 없다
'use strict';
const crypto = require('crypto');
const path = require('path');

const args = process.argv.slice(2);
const apps = args[0] === '--apps';
const file = apps ? args[1] : args[0];
const shell = !apps && args.includes('--shell');
if (!file || file.startsWith('--')) {
  console.error('사용: node scripts/hub-env.cjs <ecosystem 파일> [--shell] | --apps <ecosystem 파일>');
  process.exit(1);
}
const eco = path.resolve(file);
let conf;
try {
  conf = require(eco);
} catch (e) {
  console.error(`${eco} 를 못 읽었다: ${String((e && e.message) || e).split('\n')[0]}`);
  process.exit(2);
}
if (apps) {
  console.log(crypto.createHash('sha256').update(JSON.stringify(conf)).digest('hex'));
  process.exit(0);
}
const list = (conf && conf.apps) || [];
const hub = list.find((a) => a && a.name === 'mcp-hub');
const ui = list.find((a) => a && a.name === 'hub-ui');
if (!hub) {
  console.error(`${eco} 에 mcp-hub 앱이 없다`);
  process.exit(3);
}
const slash = (p) => p.replace(/\\/g, '/');
// pm2 = CLI 의 env 위에 앱 env(ecosystem 이 .env 에서 읽은 값)를 덮는다 — node_modules/pm2/lib/Common.js mergeEnvironmentVariables
const own = hub.env || {};
const env = shell ? { ...process.env, ...own } : { ...own };
// 허브 프로세스의 cwd(상대 DB_PATH · HUB_DATA_DIR 의 기준) — 앱의 cwd(이 저장소 ecosystem 은 그 폴더) · 없으면 pm2 를 부른 자리(= 지금 cwd)
const cwd = path.resolve(process.cwd(), hub.cwd || '.');
const dataOf = (e) => {
  const d = String(e.HUB_DATA_DIR || '').trim();
  return d ? path.resolve(cwd, d) : '';
};
const dbOf = (e) => {
  if (e.DB_PATH) return { db: path.resolve(cwd, e.DB_PATH), from: 'DB_PATH' };
  const d = dataOf(e);
  return d ? { db: path.join(d, 'hub.db'), from: 'HUB_DATA_DIR' } : { db: path.join(cwd, 'hub.db'), from: '기본' };
};
// HUB_TOKEN: the ecosystem no longer passes it (the hub stopped reading it), so presence is read from the .env beside the
// ecosystem itself — same parsing as the ecosystem's loadEnv. The value never leaves this function.
function tokenInDotEnv() {
  try {
    const txt = require('fs').readFileSync(path.join(path.dirname(eco), '.env'), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
      if (m && m[1] === 'HUB_TOKEN' && !line.trim().startsWith('#') && m[2].replace(/^["']|["']$/g, '').trim()) return true;
    }
  } catch {
    /* no .env */
  }
  return false;
}
const data = dataOf(env);
const { db, from } = dbOf(env);
const tlsOver = String(process.env.HUB_TLS_DIR || '').trim();
const tls = tlsOver ? path.resolve(tlsOver) : data ? path.join(data, 'tls') : path.join(path.dirname(cwd), 'mcphub-tls');
const pick = (k, dflt) => String(own[k] || (shell && process.env[k]) || dflt);
// 기본 포트 = src/util/ports.ts 와 같은 값(TS 를 못 불러 한 벌 더 — 갈라지면 test/ports.test.ts 가 빨개진다)
const out = [
  ['PORT_MCP', pick('PORT_MCP', '4000')],
  ['PORT_API', pick('PORT_API', '4001')],
  ['PORT_UI', String((ui && ui.env && ui.env.PORT_UI) || (shell && process.env.PORT_UI) || '5173')],
  ['HUB_HOST', pick('HUB_HOST', '')],
  ['DB', slash(db)],
  ['DB_FROM', from],
  ['DATA', slash(data)],
  ['TLS', slash(tls)],
  ['HUB_TOKEN', String(env.HUB_TOKEN || '').trim() || tokenInDotEnv() ? 'set' : 'unset'],
];
if (shell) {
  out.push(['DB_SHELL', slash(dbOf(process.env).db)]);
  out.push(['SHELL_DB_SET', process.env.DB_PATH || String(process.env.HUB_DATA_DIR || '').trim() ? '1' : '']);
  const SIBLINGS = { 'mcphub-tls': 'HUB_TLS_DIR', 'mcphub-keys': 'HUB_KEYS_DIR', 'mcphub-files': 'HUB_FILES_DIR', 'mcphub-repos': 'FEATURE_GUIDE_CLONES_DIR' };
  const used = Object.keys(SIBLINGS).filter((d) => !data && !env[SIBLINGS[d]] && require('fs').existsSync(path.join(path.dirname(cwd), d)));
  out.push(['SIBLINGS', used.join(' ')]);
}
for (const [k, v] of out) console.log(`${k}=${v}`);
