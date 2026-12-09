// K6 실행 시험(e2e-k6.ts) 전용 미리 싣기 — mcp-remote 가 승인 주소를 찍은 뒤 브라우저를 여는 길만 막는다.
// mcp-remote 0.16.x 는 open 패키지로 연다(Windows = PowerShell · 맥 = open · 리눅스 = xdg-open 과 그 대안). 시험이 소유자 PC 의
// 브라우저를 격리 허브 승인 화면으로 띄우지 않게, 그 명령 대신 곧바로 종료 1 로 끝나는 node 자식을 띄운다 → mcp-remote 는
// "Could not open a browser automatically" 를 찍고 승인 주소를 기다린다(하네스가 스크립트 브라우저로 걷는다).
// 막은 횟수는 K6_OPENER_LOG 파일에 한 줄씩(명령 이름만 · 주소는 적지 않는다) — 실제로는 그 횟수만큼 허브 PC 에 브라우저가 뜬다.
// 쓰는 법: node --require <이 파일> <mcp-remote 의 dist/proxy.js> <주소> ...
'use strict';
const cp = require('node:child_process');
const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');

const realSpawn = cp.spawn;
const OPENER = /(^|[\\/])(powershell|pwsh)(\.exe)?$|(^|[\\/])(xdg-open|open|gio|x-www-browser|sensible-browser)$/i;

cp.spawn = function spawn(command, args, options) {
  if (typeof command === 'string' && OPENER.test(command)) {
    const log = process.env.K6_OPENER_LOG;
    if (log) fs.appendFileSync(log, `${new Date().toISOString()} blocked ${command.split(/[\\/]/).pop()}\n`);
    return realSpawn.call(this, process.execPath, ['-e', 'process.exit(1)'], { stdio: 'ignore', windowsHide: true });
  }
  return realSpawn.call(this, command, args, options);
};
// ESM 의 이름 가져오기(import { spawn } from "child_process")도 같은 함수를 보게
syncBuiltinESMExports();
