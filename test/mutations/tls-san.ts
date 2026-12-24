// 이 PC 의 주소 ↔ 서버 인증서 SAN(src/util/hub-tls.ts · src/index.ts · src/api/routes/misc.ts · 12-08 실기기 — 시험 PC 가 DHCP 로 주소가 바뀌어
// SAN 에 새 주소가 없었고 아무 데도 안 나왔다)
// 지키는 것: SAN 대조 = 주소 하나씩(글자 일부 아님) · 루프백 받기는 안 본다 · 모든 주소 = 기본 경로의 주소 · 같은 주소 경고는 한 번 ·
//   경로 재기 실패는 던지지 않는다 · 기동이 잰다(경고 한 줄 code=tls.san_missing) · /health.tls_san
//   · new certificate address order (make-hub-tls): default-route address first (12-13 a tunnel address came first)
//   · a renewal leaves out this PC's name when the CA does not allow it, and only that name (12-23 a this-PC-only hub could not move to the LAN)
// 돌리기 = npm run mutate -- tls-san
import type { MutationBundle } from './types';

const TLS = 'src/util/hub-tls.ts';
const MAKE = 'scripts/make-hub-tls.ts';
export default {
  about: '이 PC 의 주소 ↔ 서버 인증서 SAN — 판정 · 다시 재기 · 기동 경고 · /health.tls_san',
  tests: ['test/hub-tls.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: 'SAN 을 글자로 찾는다(192.0.2.1 이 192.0.2.10 에 "있다")',
      edits: [{ file: TLS, from: 'in_san: sanIps(subjectAltName).includes(address) }', to: 'in_san: subjectAltName.includes(address) }' }],
      expect: [/^⑩ 주소 ↔ SAN 판정/],
    },
    {
      id: 'S2',
      name: '루프백 받기(이 PC 만)도 본다',
      edits: [{ file: TLS, from: "if (!address || isIP(address) === 0 || isLoopbackHost(address)) return null;", to: "if (!address || isIP(address) === 0) return null;" }],
      expect: [/^⑩ 주소 ↔ SAN 판정/],
    },
    {
      id: 'S3',
      name: '모든 주소(0.0.0.0)인데 기본 경로 대신 받는 주소 글자를 본다',
      edits: [{ file: TLS, from: 'const address = isAnyHost(bindHost) ? route : bindHost.trim();', to: 'const address = bindHost.trim();' }],
      expect: [/^⑩ 주소 ↔ SAN 판정/],
    },
    {
      id: 'S8',
      name: '받는 주소 :: (IPv6 모든 주소)를 모든 주소로 안 본다',
      edits: [{ file: 'src/util/bind-host.ts', from: 'if (v === 6) return /^[0:]+$/.test(h);', to: 'if (v === 6) return false;' }],
      expect: [/^⑩ 주소 ↔ SAN 판정/],
    },
    {
      id: 'S4',
      name: '같은 주소 경고를 잴 때마다 또(10분마다 같은 줄)',
      edits: [{ file: TLS, from: '  if (sanWarned === sanNow.address) return null;\n', to: '' }],
      expect: [/^⑩-b /],
    },
    {
      id: 'S5',
      name: '경로 재기 실패가 던진다',
      edits: [{ file: TLS, from: 'await probe().catch(() => null)', to: 'await probe()' }],
      expect: [/^⑩-b /],
    },
    {
      id: 'S6',
      name: '기동이 재지 않는다(10분 뒤에야 첫 경고)',
      edits: [{ file: 'src/index.ts', from: "guardJob('tls-san', checkTlsSan, EV.job.failed)();\n", to: '' }],
      expect: [/^⑪ /],
    },
    {
      id: 'S7',
      name: '/health 에 tls_san 칸이 없다(설치 내비게이터가 못 읽는다)',
      edits: [{ file: 'src/api/routes/misc.ts', from: '    ...(t && currentTlsSan() ? { tls_san: currentTlsSan() } : {}),\n', to: '' }],
      expect: [/^⑩-c /, /^⑪ /],
    },
    {
      id: 'S9',
      name: 'new certificate keeps the listed order (default-route address not moved first)',
      edits: [{ file: TLS, from: '  if (route && local.includes(route)) ips.add(route);\n', to: '' }],
      expect: [/^⑩-e /],
    },
    {
      id: 'S10',
      name: 'a renewal adds this PC name even when the CA does not allow it (0.3.0: stops with 3)',
      edits: [{ file: MAKE, from: 'const allowed = renew ? caNames() : null;', to: 'const allowed: string[] | null = null as string[] | null;' }],
      expect: [/^③-c /],
    },
    {
      id: 'S11',
      name: 'a renewal always leaves out this PC name, allowed or not',
      edits: [{ file: MAKE, from: 'if (!allowed || allowed.some((a) => name === a || name.endsWith(`.${a}`))) dns.add(hostname());', to: 'if (!allowed) dns.add(hostname());' }],
      expect: [/^③ 만들기 스크립트/],
    },
    {
      id: 'S12',
      name: 'the left-out name is not reported',
      edits: [{ file: MAKE, from: '  if (leftOut.length)\n', to: '  if (leftOut.length > 1)\n' }],
      expect: [/^③-c /],
    },
    {
      id: 'S13',
      name: 'a run that stops with 3 leaves its working folder, with a copy of the CA key',
      edits: [{ file: MAKE, from: "process.on('exit', () => rmSync(work, { recursive: true, force: true }));\n", to: '' }],
      expect: [/^③-d /],
    },
  ],
} satisfies MutationBundle;
