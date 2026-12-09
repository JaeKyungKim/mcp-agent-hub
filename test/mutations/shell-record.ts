// 2a-2 ③ 셸 쓰기 기록(docs/DESIGN-auth-2a-2.md 6-2 · Q4) — 머리 갈래 판정(principal.ts shellAuthOf) · 다섯 경로의 기록 · 응답 그대로 ·
//   경고 · 5분 줄 · 접근 표 records ↔ 핸들러 · 감싸기 스크립트(run-on-machine.sh)의 로그인 머리.
// 지키는 것: invalid 는 none 과 섞지 않는다(끝난 · 셸에 안 맞는 갈래 · 다른 주소의 기기 토큰) · 잡기 · 이미지가 센다 · 사설망 밖은 안 센다 ·
//   응답을 안 바꾼다 · 갈래대로 센다 · invalid 경고 · 다른 주소 경고 · 5분 줄을 비우고 HTTP 요약에 싣는다 · 감싸기가 머리를 싣고 기본 자리를
//   읽고 머리 파일 자리를 지운다 · 표의 records 가 핸들러와 맞다.
// 11-17 2a-3(리포트 #2484): 경로는 noteShellAuth 대신 gateShellWrite(기록 + 로그인 모드 허브는 집행) · 표는 records → today(shell_token) — 이 묶음은 그대로
//   off 모드의 기록 · 판정을 지킨다(집행 = auth-2a3-shell). N1 · N2 · N3 · S1 · G1 을 지금 자리로(뜻 그대로).
// 돌리기 = npm run mutate -- shell-record
import type { MutationBundle } from './types';

const PRINCIPAL = 'src/auth/principal.ts';
const SHELL = 'src/auth/shell-auth.ts';
const MACH = 'src/api/routes/machines.ts';
const IMG = 'src/api/routes/images.ts';
const API = 'src/api/index.ts';
const SCRIPT = 'src/agent-scripts/run-on-machine.sh';
const ACCESS = 'src/auth/access.ts';
const R = ['test/auth-shell-record.test.ts'];
const M = ['test/machine-scripts.test.ts'];
const G = ['test/access-gate.test.ts'];

export default {
  about: '2a-2 ③ 셸 쓰기 기록 — 갈래 판정(invalid ≠ none) · 다섯 경로 기록 · 응답 그대로 · 경고 · 5분 줄 · records ↔ 핸들러 · 감싸기 스크립트 로그인 머리',
  tests: [...R, ...M, ...G],
  mutations: [
    {
      id: 'R1',
      name: '끝난 스크립트 토큰을 none 으로 섞는다',
      edits: [{ file: PRINCIPAL, from: ": { kind: 'invalid', reason: `script_${v.reason}` };", to: ": { kind: 'none' };" }],
      tests: R,
      expect: [/invalid 는 none 과 섞지 않는다/],
    },
    {
      id: 'R2',
      name: '셸에 안 맞는 허브 갈래(hubat_ · hubrt_ · hubsp_)를 other 로',
      edits: [{ file: PRINCIPAL, from: "  if (Object.values(PREFIX).some((p) => hasShape(token, p))) return { kind: 'invalid', reason: 'wrong_kind' };\n", to: '' }],
      tests: R,
      expect: [/invalid 는 none 과 섞지 않는다/],
    },
    {
      id: 'R3',
      name: '기기 토큰의 묶인 주소를 안 본다',
      edits: [
        {
          file: PRINCIPAL,
          from: "return d.ok ? { kind: 'device', tokenId: d.row.id } : { kind: 'invalid', reason: `device_${d.reason}` };",
          to: "return { kind: 'device', tokenId: d.row?.id ?? '' };",
        },
      ],
      tests: R,
      expect: [/invalid 는 none 과 섞지 않는다/],
    },
    {
      id: 'N1',
      name: '잡기가 세지 않는다',
      edits: [{ file: MACH, from: "      const refused = gateShellWrite(req, reply, 'claims', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수\n      if (refused) return refused;\n", to: '' }],
      tests: [...R, ...G],
      expect: [/잡기 · 기다림/, /검사를 부풀리지도 줄이지도/],
    },
    {
      id: 'N2',
      name: '이미지 올리기가 세지 않는다',
      edits: [{ file: IMG, from: "      const refused = gateShellWrite(req, reply, 'images', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수(src/auth/shell-auth.ts)\n      if (refused) return refused;\n", to: '' }],
      tests: [...R, ...G],
      expect: [/잡기 · 기다림/],
    },
    {
      id: 'N3',
      name: '사설망 검사 앞에서 센다(거절된 요청까지)',
      edits: [
        {
          file: MACH,
          from: "      if (!isPrivateAddress(clientIpOf(req))) {\n        reply.status(403);\n        return LAN_ONLY;\n      }\n      const refused = gateShellWrite(req, reply, 'claims', mode);",
          to: "      const refused = gateShellWrite(req, reply, 'claims', mode);\n      if (!isPrivateAddress(clientIpOf(req))) {\n        reply.status(403);\n        return LAN_ONLY;\n      }\n      ;",
        },
      ],
      tests: R,
      expect: [/사설망 밖은 지금처럼 403 이고 세지 않는다/],
    },
    {
      id: 'S1',
      name: '맞지 않는 토큰이면 401(로그인 모드가 아닌 허브인데 막는다 — 옛 이름 "2a-2 인데 막는다")',
      edits: [
        {
          file: SHELL,
          from: "  if (mode !== 'session') return null;\n",
          to: "  if (mode !== 'session' && a.kind !== 'invalid') return null;\n",
        },
      ],
      tests: R,
      expect: [/같은 상태 · 같은 본문/],
    },
    {
      id: 'C1',
      name: '갈래 없이 모두 none 으로 센다',
      edits: [{ file: SHELL, from: '    countShellAuth({ route, kind: a.kind, ip }, now);', to: "    countShellAuth({ route, kind: 'none', ip }, now);" }],
      tests: R,
      expect: [/잡기 · 기다림/],
    },
    {
      id: 'W1',
      name: 'invalid 경고 줄이 없다',
      edits: [{ file: SHELL, from: "  if (a.kind === 'invalid') log(EV.auth.shellTokenInvalid, { route, reason: a.reason, ip }, { group: ip });\n", to: '' }],
      tests: R,
      expect: [/invalid = 경고 줄/],
    },
    {
      id: 'W2',
      name: '셸 쓰기에서 받아 간 주소 밖 경고를 안 한다',
      edits: [{ file: SHELL, from: '      noteScriptOtherIp({ tokenId: a.tokenId, issuedIp: a.issuedIp, clientId: a.clientId }, ip, reqUa(req), now);\n', to: '' }],
      tests: R,
      expect: [/invalid = 경고 줄/],
    },
    {
      id: 'D1',
      name: '5분 줄을 비우지 않는다(다음 창이 거짓)',
      edits: [{ file: SHELL, from: '  counts.clear();\n', to: '' }],
      tests: R,
      expect: [/5분 줄/],
    },
    {
      id: 'D2',
      name: '5분 줄이 HTTP 요약에 안 실린다',
      edits: [{ file: API, from: '  if (shell) lines.push(shell);\n', to: '' }],
      tests: R,
      expect: [/5분 줄/],
    },
    {
      id: 'X1',
      name: '감싸기가 본문 있는 길(잡기 · 늘이기)에 머리를 안 싣는다',
      edits: [
        {
          file: SCRIPT,
          from: `\${CA:+--cacert "$CA"} \${AUTH_HDR:+-H "@$AUTH_HDR"} -X "$1" -H 'Content-Type: application/json'`,
          to: `\${CA:+--cacert "$CA"} -X "$1" -H 'Content-Type: application/json'`,
        },
      ],
      tests: M,
      expect: [/토큰 파일이 있으면/],
    },
    {
      id: 'X2',
      name: '감싸기가 기본 자리(~/.claude/hub-script-token)를 안 읽는다',
      edits: [{ file: SCRIPT, from: '"$HOME/.claude/hub-script-token" "$HOME/.claude/mcphub-device-token"', to: '"$HOME/.claude/mcphub-device-token"' }],
      tests: M,
      expect: [/기본 자리/],
    },
    {
      id: 'X3',
      name: '감싸기가 머리 파일 자리를 끝날 때 안 지운다',
      edits: [{ file: SCRIPT, from: "trap 'release; auth_cleanup' EXIT", to: "trap 'release' EXIT" }],
      tests: M,
      expect: [/토큰 파일이 있으면/],
    },
    {
      id: 'G1',
      name: '표가 셸 문을 안 적는다(대기 경로 — 옛 이름 "기록을 안 한다고")',
      edits: [{ file: ACCESS, from: "  'GET /machines/:name/wait': { ...m, today: ['lan_socket', 'shell_token'], ", to: "  'GET /machines/:name/wait': { ...m, today: ['lan_socket'], " }],
      tests: G,
      expect: [/검사를 부풀리지도 줄이지도/],
    },
  ],
} satisfies MutationBundle;
