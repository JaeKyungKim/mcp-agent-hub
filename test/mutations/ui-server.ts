// 대시보드 운영 서버(hub-ui/ui-server.ts · 11-26 옛 vite preview 자리 · ADR-005 #3171 D8) — 계약 다섯을 하나씩 망가뜨린다.
//   S = 서버 꼴(① 포트 · HTTPS · 실패 / ② 평문 426 가르기) · F = 정적 파일(③) · H = 머리 넷(④) · P = /api 프록시(⑤) · X = 표시(xfwd) ·
//   G = 평문 페이지의 Host 검사 · L = 뜰 때만 읽는 파일 목록(hub-ui/ui-server-files.txt — 배포 경고가 본다)이 import 닫힘과 같다
// 시험 = hub-ui/test 의 ui-server · ui-proxy · proxy-close · proxy-xfwd · setup-via-proxy · preview-dual-port · csp (진짜 소켓).
// 돌리기 = npm run mutate -- ui-server
import type { MutationBundle } from './types';

const F = 'hub-ui/ui-server.ts';
const T_STATIC = ['hub-ui/test/ui-server.test.ts'];
const T_PROXY = ['hub-ui/test/ui-proxy.test.ts'];
const T_DUAL = ['hub-ui/test/preview-dual-port.test.ts'];

export default {
  about: '대시보드 운영 서버 — HTTPS · 평문 426 · 정적 파일 · 머리 넷 · /api 프록시(SSE · 끊김 · 502 · hop-by-hop · Set-Cookie · 올리기)',
  tests: [
    'hub-ui/test/ui-server.test.ts',
    'hub-ui/test/ui-proxy.test.ts',
    'hub-ui/test/proxy-close.test.ts',
    'hub-ui/test/proxy-xfwd.test.ts',
    'hub-ui/test/setup-via-proxy.test.ts',
    'hub-ui/test/preview-dual-port.test.ts',
    'hub-ui/test/csp.test.ts',
  ],
  mutations: [
    // ── ① ② 서버 꼴 ──
    {
      id: 'S1',
      name: '포트가 차 있으면 다음 포트로 옮겨 뜬다(옛 --strictPort 를 잃음)',
      tests: T_DUAL,
      edits: [
        {
          file: F,
          from: '    const front = await listenDual({ port: o.port, host: o.host, tls: tlsServer as unknown as https.Server, plain: plainServer })',
          to: '    const front = await listenDual({ port: o.port, host: o.host, tls: tlsServer as unknown as https.Server, plain: plainServer }).catch(() => listenDual({ port: o.port + 1, host: o.host, tls: tlsServer as unknown as https.Server, plain: plainServer }))',
        },
      ],
      expect: [/^⑥ 포트가 차 있으면/],
    },
    {
      id: 'S2',
      name: '평문 갈래가 대시보드를 준다(426 안내 대신 — 같은 핸들러)',
      tests: T_DUAL,
      edits: [{ file: F, from: '    const plainServer = http.createServer(guide)', to: '    const plainServer = http.createServer(handler as RequestListener)' }],
      expect: [/^① TLS 는 대시보드로/],
    },
    {
      id: 'S3',
      name: '안내의 CA 지문을 모른다고 낸다(지문 대조를 잃음)',
      tests: T_DUAL,
      edits: [{ file: F, from: 'caFingerprint: fingerprint(o.page.ca) }, log)', to: 'caFingerprint: null }, log)' }],
      expect: [/^① TLS 는 대시보드로/],
    },
    {
      id: 'S4',
      name: '평문 접속 로그를 버린다(IP 마다 한 줄을 잃음)',
      tests: T_DUAL,
      edits: [{ file: F, from: 'caFingerprint: fingerprint(o.page.ca) }, log)', to: 'caFingerprint: fingerprint(o.page.ca) }, () => {})' }],
      expect: [/^③ 평문 접속 로그는 IP 마다 한 번/],
    },
    {
      id: 'S5',
      name: 'close() 가 연결을 남긴다(듣기만 닫는다 — 열린 SSE 가 포트를 쥔다)',
      tests: T_DUAL,
      edits: [{ file: F, from: '          front.close(() => done())\n          for (const s of sockets) s.destroy()\n', to: '          done()\n' }],
      expect: [/^④ 연 포트 = 실제로 연 소켓/],
    },
    // ── ③ 정적 파일 ──
    {
      id: 'F1',
      name: '경로 밖 판정을 뺀다(resolve 결과를 그대로 믿는다)',
      tests: T_STATIC,
      edits: [
        { file: F, from: "  if (segs.some((s) => s === '' || s.startsWith('.'))) return { status: 404 }\n", to: '' },
        { file: F, from: '  if (!inside(root, file)) return { status: 404 }\n', to: '' },
      ],
      expect: [/^⑥ 경로 밖으로 나가는 요청 거절/, /^⑥ 경로 판정\(순수\)/],
    },
    {
      id: 'F2',
      name: '역슬래시 · 콜론 · NUL 을 받는다(Windows 의 `..\\` · 드라이브 · 대체 스트림)',
      tests: T_STATIC,
      edits: [{ file: F, from: '  if (/[\\0\\\\:]/.test(p)) return { status: 400 }\n', to: '' }],
      expect: [/^⑥ 경로 판정\(순수\)/],
    },
    {
      id: 'F3',
      name: '점 파일을 내준다(점으로 시작하는 칸만 허용)',
      tests: T_STATIC,
      edits: [{ file: F, from: "segs.some((s) => s === '' || s.startsWith('.'))", to: "segs.some((s) => s === '' || s === '.' || s === '..')" }],
      expect: [/^⑥ 경로 밖으로 나가는 요청 거절/],
    },
    {
      id: 'F4',
      name: '바로가기(정션 · 심볼릭 링크)를 따라 dist 밖을 내준다',
      tests: T_STATIC,
      edits: [{ file: F, from: "  if (!inside(realRoot, real)) return plain(res, 404, 'Not Found')\n", to: '' }],
      expect: [/^⑩ 바로가기를 따라/],
    },
    {
      id: 'F5',
      name: '없는 주소에 index.html 을 준다(옛 SPA 되받기)',
      tests: T_STATIC,
      edits: [{ file: F, from: "    if (t.index) return plain(res, 503, NOT_BUILT)\n    return plain(res, 404, 'Not Found')", to: "    if (t.index) return plain(res, 503, NOT_BUILT)\n    return serveStatic(distDir, Object.assign(req, { url: '/' }), res)" }],
      expect: [/^⑦ 정적은 GET · HEAD 만/],
    },
    {
      id: 'F6',
      name: 'JS 를 모르는 형식으로 낸다(nosniff 라 모듈이 안 돈다)',
      tests: T_STATIC,
      edits: [{ file: F, from: "  '.js': 'text/javascript; charset=utf-8',\n", to: '' }],
      expect: [/^② 확장자마다 알맞은 Content-Type/],
    },
    {
      id: 'F7',
      name: '줄인 바이트를 판이 바뀌어도 그대로 쓴다(배포의 새 빌드가 옛 내용으로 나간다)',
      tests: T_STATIC,
      edits: [{ file: F, from: '  const hit = gzCache.get(file)\n  if (hit && hit.etag === etag) return hit.body', to: '  const hit = gzCache.get(file)\n  if (hit) return hit.body' }],
      expect: [/^③ ETag → 304/],
    },
    {
      id: 'F8',
      name: '줄였다고 적고 그대로 보낸다(Content-Encoding 거짓)',
      tests: T_STATIC,
      edits: [{ file: F, from: '    const body = await gzipped(t.file, etag)\n', to: '    const body = await readFile(t.file)\n' }],
      expect: [/^④ gzip/],
    },
    {
      id: 'F9',
      name: '바뀐 판에도 304(판 표시가 크기만 본다)',
      tests: T_STATIC,
      edits: [{ file: F, from: '`W/"${size}-${Math.floor(mtimeMs)}"`', to: '`W/"${size}"`' }],
      expect: [/^③ ETag → 304/],
    },
    {
      id: 'F10',
      name: '정적에 쓰기 메서드를 받는다(405 를 잃음)',
      tests: T_STATIC,
      edits: [{ file: F, from: "  if (method !== 'GET' && method !== 'HEAD') return plain(res, 405, 'Method Not Allowed', { allow: 'GET, HEAD' })\n", to: '' }],
      expect: [/^⑦ 정적은 GET · HEAD 만/],
    },
    {
      id: 'F11',
      name: 'index.html 의 no-cache 를 뺀다(새 빌드가 짐작 캐시에 묻힌다)',
      tests: T_STATIC,
      edits: [{ file: F, from: "    ...(t.index ? { 'cache-control': 'no-cache' } : {}),\n", to: '' }],
      expect: [/^① `\/` · `\/index\.html` = 기본 페이지/],
    },
    // ── ④ 머리 넷 ──
    {
      id: 'H1',
      name: '정적 응답에 머리 넷을 안 건다',
      tests: ['hub-ui/test/csp.test.ts'],
      edits: [{ file: F, from: '  for (const [k, v] of Object.entries(DASHBOARD_HEADERS)) res.setHeader(k, v)\n', to: '' }],
      expect: [/^운영 서버\(ui-server\)에 건다/],
    },
    {
      id: 'H2',
      name: '/api 응답에도 대시보드 CSP 를 건다(허브 머리를 덮는다)',
      tests: ['hub-ui/test/csp.test.ts'],
      edits: [{ file: F, from: "      ;(res as ServerResponse).writeHead(502, { 'content-type': 'text/plain' })", to: "      for (const [k, v] of Object.entries(DASHBOARD_HEADERS)) res.setHeader(k, v)\n      ;(res as ServerResponse).writeHead(502, { 'content-type': 'text/plain' })" }],
      expect: [/^운영 서버\(ui-server\)에 건다/],
    },
    // ── 평문 페이지의 Host 검사 ──
    {
      id: 'G1',
      name: '평문 페이지가 Host 를 안 본다(DNS rebinding)',
      tests: T_STATIC,
      edits: [{ file: F, from: '    if (policy && !hostAllowed(req.headers.host, policy)) {', to: '    if (false as boolean && policy && !hostAllowed(req.headers.host, policy)) {' }],
      expect: [/^⑨ 평문 페이지는 Host 를 본다/],
    },
    {
      id: 'G2',
      name: 'HTTPS 페이지도 Host 를 본다(LAN 주소 · 허브 이름으로 연 대시보드가 막힌다)',
      tests: T_STATIC,
      edits: [{ file: F, from: '  const policy = secure ? null : o.hostPolicy', to: '  const policy = secure ? hostPolicy({ tls: false, bindHost: o.host }) : o.hostPolicy' }],
      expect: [/^⑨ 평문 페이지는 Host 를 본다/],
    },
    // ── ⑤ /api 프록시 ──
    {
      id: 'P1',
      name: 'writableFinished 로 본다(HTTP/2 스트림 취소에 허브 SSE 가 쌓인다 — 10-22)',
      tests: ['hub-ui/test/proxy-close.test.ts'],
      edits: [{ file: F, from: '    if (!res.writableEnded) {\n      clientGone = true', to: '    if (!res.writableFinished) {\n      clientGone = true' }],
      expect: [/^① HTTP\/2 스트림만 취소/],
    },
    {
      id: 'P2',
      name: '브라우저가 끊어도 허브 쪽을 안 끊는다',
      tests: ['hub-ui/test/proxy-close.test.ts'],
      edits: [{ file: F, from: '      if (!up.destroyed) up.destroy()\n    }\n  })', to: '    }\n  })' }],
      expect: [/^① HTTP\/2 스트림만 취소/, /^② HTTP\/2 세션째 닫기/, /^③ HTTP\/1\.1 소켓째 끊기/],
    },
    {
      id: 'P3',
      name: '허브 응답을 모았다 한 번에 보낸다(SSE 가 안 흐른다)',
      tests: T_PROXY,
      edits: [
        {
          file: F,
          from: '    ur.pipe(res as NodeJS.WritableStream)\n',
          to: "    const acc: Buffer[] = []\n    ur.on('data', (c: Buffer) => acc.push(c))\n    ur.on('end', () => res.end(Buffer.concat(acc)))\n",
        },
      ],
      expect: [/^① SSE 는 곧바로 흘려보낸다/],
    },
    {
      id: 'P4',
      name: '허브에 못 닿으면 응답 없이 끊는다(502 를 잃음)',
      tests: T_PROXY,
      edits: [{ file: F, from: "      ;(res as ServerResponse).writeHead(502, { 'content-type': 'text/plain' }) // 옛 vite 프록시와 같은 꼴(본문 없음)\n      res.end()", to: '      res.destroy()' }],
      expect: [/^② 허브가 안 떠 있으면 502/],
    },
    {
      id: 'P5',
      name: '실패를 매번 적는다(같은 까닭 한 줄 묶기를 잃음)',
      tests: T_PROXY,
      edits: [{ file: F, from: '      if (down && down.code === code) {\n        down.n++\n        return\n      }\n', to: '' }],
      expect: [/^② 허브가 안 떠 있으면 502/],
    },
    {
      id: 'P6',
      name: '허브 인증서를 확인하지 않는다',
      tests: T_PROXY,
      edits: [{ file: F, from: '    ...(ctx.hub ? { ca: ctx.hub.ca } : {}),', to: '    ...(ctx.hub ? { ca: ctx.hub.ca, rejectUnauthorized: false } : {}),' }],
      expect: [/^③ 허브 인증서가 CA 와 안 맞으면 502/],
    },
    {
      id: 'P7',
      name: '응답의 hop-by-hop 머리를 넘긴다(HTTP/2 응답이 깨진다)',
      tests: T_PROXY,
      edits: [{ file: F, from: '    const drop = dropSet(ur.headers)\n', to: '    const drop = new Set<string>()\n' }],
      expect: [/^④ 응답의 hop-by-hop 머리를 뺀다/],
    },
    {
      id: 'P8',
      name: 'Connection 에 적힌 이름을 안 뺀다(목록에 있는 것만)',
      tests: T_PROXY,
      edits: [{ file: F, from: "  for (const t of String(headers.connection ?? '').split(',')) {", to: "  for (const t of String('').split(',')) {" }],
      expect: [/^④ 응답의 hop-by-hop 머리를 뺀다/, /^⑤ 요청의 hop-by-hop 머리를 뺀다/],
    },
    {
      id: 'P9',
      name: '요청의 hop-by-hop 머리를 허브로 넘긴다',
      tests: T_PROXY,
      edits: [{ file: F, from: "  const drop = dropSet(src, ['expect', 'host'])\n", to: "  const drop = new Set(['host'])\n" }],
      expect: [/^⑤ 요청의 hop-by-hop 머리를 뺀다/],
    },
    {
      id: 'P10',
      name: 'Set-Cookie 여럿을 한 줄로 합친다',
      tests: T_PROXY,
      edits: [{ file: F, from: '        res.setHeader(k, v) // set-cookie = 배열 그대로', to: "        res.setHeader(k, Array.isArray(v) ? v.join(', ') : v) // set-cookie = 배열 그대로" }],
      expect: [/^⑥ Set-Cookie 여럿이 그대로/],
    },
    {
      id: 'P11',
      name: '올리기를 다 모은 뒤 허브로 보낸다',
      tests: T_PROXY,
      edits: [
        {
          file: F,
          from: '  ;(req as NodeJS.ReadableStream).pipe(up)\n',
          to: "  const acc: Buffer[] = []\n  req.on('data', (c: Buffer) => acc.push(c))\n  req.on('end', () => up.end(Buffer.concat(acc)))\n",
        },
      ],
      expect: [/^⑦ 올리기는 흘려보낸다/],
    },
    {
      id: 'P12',
      name: '허브가 중간에 끊어도 브라우저 쪽을 연 채 둔다',
      tests: T_PROXY,
      edits: [{ file: F, from: "      if (!ur.complete) res.destroy(new Error('hub closed the response early'))\n", to: '' }],
      expect: [/^⑧ 내려받기는 끝까지/],
    },
    {
      id: 'P13',
      name: '허브가 중간에 끊으면 오류 없이 끊는다(HTTP/2 가 끝난 것으로 본다)',
      tests: T_PROXY,
      edits: [{ file: F, from: "      if (!ur.complete) res.destroy(new Error('hub closed the response early'))\n", to: '      if (!ur.complete) res.destroy()\n' }],
      expect: [/^⑧ 내려받기는 끝까지/],
    },
    {
      id: 'P14',
      name: '/api 를 떼지 않는다',
      tests: T_PROXY,
      edits: [{ file: F, from: '  const rest = url.slice(4)\n', to: '  const rest = url\n' }],
      expect: [/^⑩ 경로/],
    },
    {
      id: 'P15',
      name: '/apix 도 허브로(접두어만 본다)',
      tests: T_PROXY,
      edits: [{ file: F, from: "  if (url !== '/api' && !url.startsWith('/api/') && !url.startsWith('/api?')) return null", to: "  if (!url.startsWith('/api')) return null" }],
      expect: [/^⑩ 경로/],
    },
    {
      id: 'P16',
      name: '이유 문구를 버린다(HTTP/1.1)',
      tests: T_PROXY,
      edits: [{ file: F, from: '    if (req.httpVersionMajor < 2 && ur.statusMessage) (res as ServerResponse).statusMessage = ur.statusMessage\n', to: '' }],
      expect: [/^⑨ 상태 · 이유 문구/],
    },
    // ── 뜰 때만 읽는 파일 목록(11-26 · 배포 경고 · 시험 ⑬) ──
    {
      id: 'L1',
      name: '목록에서 하나를 뺀다(그 파일이 바뀌어도 배포가 경고하지 않는다)',
      tests: T_STATIC,
      edits: [{ file: 'hub-ui/ui-server-files.txt', from: 'src/util/ports.ts\n', to: '' }],
      expect: [/^⑬ 뜰 때만 읽는 파일 목록/],
    },
    {
      id: 'L2',
      name: '목록에 없는 import 를 더한다(목록을 안 고침)',
      tests: T_STATIC,
      edits: [{ file: F, from: "import { hubTlsDir } from '../src/util/data-dir'\n", to: "import { hubTlsDir } from '../src/util/data-dir'\nimport '../src/util/time-units'\n" }],
      expect: [/^⑬ 뜰 때만 읽는 파일 목록/],
    },
    {
      id: 'L3',
      name: '배포가 다른 이름의 목록을 읽는다(경고가 소리 없이 안 난다)',
      tests: T_STATIC,
      edits: [{ file: 'scripts/deploy-live.sh', from: 'UI_FILES_LIST=hub-ui/ui-server-files.txt\n', to: 'UI_FILES_LIST=hub-ui/ui-server.files\n' }],
      expect: [/^⑬ 뜰 때만 읽는 파일 목록/],
    },
    // ── xfwd(허브의 첫 계정 판정 · 자기신고가 기댄다) ──
    {
      id: 'X1',
      name: '/api 에 X-Forwarded-For 를 안 붙인다',
      tests: ['hub-ui/test/proxy-xfwd.test.ts', 'hub-ui/test/setup-via-proxy.test.ts'],
      edits: [{ file: F, from: "  append('x-forwarded-for', req.socket?.remoteAddress ?? '')\n", to: '' }],
      expect: [/^① HTTP\/2 · HTTP\/1\.1/],
    },
    {
      id: 'X2',
      name: '브라우저가 써 넣은 X-Forwarded-For 를 덮어쓴다(이어 붙이지 않는다)',
      tests: ['hub-ui/test/proxy-xfwd.test.ts'],
      edits: [{ file: F, from: '    out[k] = cur ? `${String(cur)},${v}` : v', to: '    out[k] = v' }],
      expect: [/^② 브라우저가 먼저 써 넣은 값은 앞에/],
    },
    {
      id: 'X3',
      name: '표시를 하나도 안 붙인다(허브 PC 직접으로 보인다 — 첫 등록 판정이 무너진다)',
      tests: ['hub-ui/test/setup-via-proxy.test.ts'],
      edits: [{ file: F, from: '    headers: upstreamHeaders(req, ctx.secure),', to: "    headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':') && !k.startsWith('x-forwarded') && k !== 'connection')),"
      }],
      expect: [/^① 대시보드 프록시를 거친 \/api\/setup 은 직접이 아니다/, /^② 브라우저가 표시를 지우려 해도/],
    },
    {
      id: 'X4',
      name: 'Proto 를 늘 http 로(HTTPS 페이지인데)',
      tests: ['hub-ui/test/proxy-xfwd.test.ts'],
      edits: [{ file: F, from: "  append('x-forwarded-proto', secure ? 'https' : 'http')", to: "  append('x-forwarded-proto', 'http')" }],
      expect: [/^⑤ 나머지 표시/],
    },
    {
      id: 'X5',
      name: '옛 /sse-agent 를 표시 없이 허브로 되살림',
      tests: ['hub-ui/test/proxy-xfwd.test.ts'],
      edits: [
        {
          file: F,
          from: '    const api = apiPath(req.url ?? \'/\')\n',
          to: "    const api = (req.url ?? '').startsWith('/sse-agent') ? '/sse' : apiPath(req.url ?? '/')\n",
        },
      ],
      expect: [/^③ 옛 \/sse-agent 는 허브/],
    },
  ],
} satisfies MutationBundle;
