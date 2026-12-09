// 대시보드 운영 서버의 /api 프록시(../ui-server.ts · 11-26 옛 vite 프록시 http-proxy-3 자리) — 손으로 짠 프록시의 위험마다 진짜 소켓으로.
// 가짜 허브 = https(시험 인증서) · 프록시는 CA 로 확인 · 브라우저 흉내 = HTTP/2 와 HTTP/1.1 둘 다.
// (브라우저 끊김 → 허브 쪽 끊김 = proxy-close.test.ts · xfwd = proxy-xfwd.test.ts · 첫 등록 판정 = setup-via-proxy.test.ts)
//   ① SSE 는 곧바로 흘려보낸다 — 허브가 끝내지 않아도 첫 이벤트가 온다(모았다 보내지 않는다) · 형식 그대로 · 줄이지 않는다
//   ② 허브가 안 떠 있으면(연결 거절) 502 text/plain · 같은 까닭은 한 줄만 · 다시 닿으면 한 줄
//   ③ 허브 인증서가 CA 와 안 맞으면 502(확인을 끄지 않는다)
//   ④ 응답의 hop-by-hop 머리(Connection 과 거기 적힌 이름 · Keep-Alive · Proxy-Connection · Upgrade · Transfer-Encoding)를 뺀다 —
//      HTTP/2 는 그것이 있으면 응답을 못 낸다 · 나머지 머리는 그대로
//   ⑤ 요청의 hop-by-hop 머리를 뺀다 · 나머지(쿠키 · CSRF · 언어 …)는 그대로
//   ⑥ Set-Cookie 여럿이 그대로(합치지 않는다 · 속성 그대로) — 사람 로그인 쿠키(__Host-)
//   ⑦ 올리기는 흘려보낸다 — 브라우저가 다 보내기 전에 허브가 앞부분을 받는다 · 바이트 그대로
//   ⑧ 내려받기는 끝까지 · 허브가 중간에 끊으면 브라우저 쪽도 끊긴다(끝난 것처럼 보이지 않는다)
//   ⑨ 상태 · 이유 문구(HTTP/1.1) · 304 · 본문 없는 응답 그대로 · 메서드 · 질의 그대로
//   ⑩ 경로 — /api → / · /api?x → /?x · /apix 는 허브로 안 간다
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import http2 from 'node:http2'
import { createHash, randomBytes } from 'node:crypto'
import { files, freePort, h1, h2, startUi, waitFor, within, type Started } from './ui-test-kit'
import { HOP_BY_HOP } from '../ui-server'

/** 시험 하나의 상한 — 프록시 · 서버 결함은 멈춤으로 나기 쉽다(돌연변이 P7 이 300초 시간 초과로만 잡혔다 → 곧바로 실패하게) */
const CAP = { timeout: 20_000 }
const BIG = randomBytes(3 * 1024 * 1024)
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

interface Seen {
  method?: string
  url?: string
  headers: http.IncomingHttpHeaders
  len?: number
  sha?: string
}
let upstream: https.Server
let UP = 0
let S: Started
const seen: Seen[] = []
let sseOpen = 0
/** 올리기 — 허브가 첫 조각을 받으면 풀린다 */
let firstChunk: () => void = () => {}

before(async () => {
  upstream = https.createServer({ cert: files.cert, key: files.key }, (req, res) => {
    const url = req.url ?? '/'
    const rec: Seen = { method: req.method, url, headers: req.headers }
    seen.push(rec)
    if (url.startsWith('/sse')) {
      sseOpen++
      res.on('close', () => sseOpen--)
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write('event: changed\ndata: {"tables":["workspaces"]}\n\n')
      return // 끝내지 않는다
    }
    if (url === '/hop') {
      res.writeHead(200, {
        connection: 'keep-alive, X-Hop-Custom',
        'x-hop-custom': 'drop-me',
        'keep-alive': 'timeout=5',
        'proxy-connection': 'keep-alive',
        upgrade: 'h2c',
        'x-keep': 'yes',
        'content-type': 'application/json',
      })
      res.write('{"ok":')
      res.end('true}') // 길이 없이 = transfer-encoding: chunked
      return
    }
    if (url === '/cookies') {
      res.setHeader('set-cookie', ['__Host-hub_session=abc; Path=/; Secure; HttpOnly; SameSite=Lax', 'hub_csrf=x1, y2; Path=/; Secure; SameSite=Strict'])
      res.end('{}')
      return
    }
    if (url === '/big') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': BIG.length })
      res.end(BIG)
      return
    }
    if (url === '/abort') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': BIG.length })
      res.write(BIG.subarray(0, 256 * 1024), () => setTimeout(() => res.socket?.destroy(), 50))
      return
    }
    if (url === '/teapot') {
      res.writeHead(418, 'Short And Stout', { 'content-type': 'text/plain' })
      res.end('tea')
      return
    }
    if (url === '/304') {
      res.writeHead(304, { etag: '"v1"' })
      res.end()
      return
    }
    if (url.startsWith('/upload')) {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => {
        if (chunks.length === 0) firstChunk()
        chunks.push(c)
      })
      req.on('end', () => {
        const body = Buffer.concat(chunks)
        rec.len = body.length
        rec.sha = sha(body)
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ len: body.length, sha: rec.sha }))
      })
      return
    }
    // 그 밖 = 받은 것을 돌려준다
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ method: req.method, url, headers: req.headers, body: Buffer.concat(chunks).toString() }))
    })
  })
  UP = await freePort()
  await new Promise<void>((r) => upstream.listen(UP, '127.0.0.1', r))
  S = await startUi({ apiPort: UP })
})
after(async () => {
  await S?.ui.close()
  upstream?.closeAllConnections()
  upstream?.close()
})

test('① SSE 는 곧바로 흘려보낸다 — 허브가 끝내지 않아도 첫 이벤트가 온다 · 형식 그대로 · 줄이지 않는다(HTTP/1.1 · HTTP/2)', CAP, async () => {
  // HTTP/1.1
  const h1First = await within(
    new Promise<{ type: string; enc?: string; text: string; req: http.ClientRequest }>((resolve, reject) => {
      const req = https.get(
        { host: '127.0.0.1', port: S.port, path: '/api/sse/monitor', ca: files.ca, servername: 'localhost', agent: false, headers: { 'accept-encoding': 'gzip', accept: 'text/event-stream' } },
        (res) => res.once('data', (c: Buffer) => resolve({ type: String(res.headers['content-type']), enc: res.headers['content-encoding'], text: c.toString(), req })),
      )
      req.on('error', reject)
    }),
    3000,
    'HTTP/1.1 SSE 첫 이벤트',
  )
  try {
    assert.equal(h1First.type, 'text/event-stream')
    assert.equal(h1First.enc, undefined, 'SSE 를 줄였다(모았다 보낸다)')
    assert.match(h1First.text, /^event: changed\ndata: \{"tables":\["workspaces"\]\}\n\n/)
  } finally {
    h1First.req.destroy()
  }
  // HTTP/2(라이브 대시보드의 모양)
  const s = http2.connect(`https://localhost:${S.port}`, { ca: files.ca })
  try {
    const st = s.request({ ':path': '/api/sse/monitor', 'accept-encoding': 'gzip' })
    const [head, text] = await within(
      new Promise<[http2.IncomingHttpHeaders, string]>((resolve, reject) => {
        let h: http2.IncomingHttpHeaders = {}
        st.on('response', (x) => (h = x))
        st.once('data', (c: Buffer) => resolve([h, c.toString()]))
        st.on('error', reject)
      }),
      3000,
      'HTTP/2 SSE 첫 이벤트',
    )
    assert.equal(head[':status'], 200)
    assert.equal(head['content-type'], 'text/event-stream')
    assert.match(text, /^event: changed/)
  } finally {
    s.destroy()
  }
  assert.ok(await waitFor(() => sseOpen === 0), `닫은 뒤에도 허브 SSE 가 남았다(${sseOpen})`)
})

test('② 허브가 안 떠 있으면 502 text/plain · 같은 까닭은 한 줄만 · 다시 닿으면 한 줄(HTTP/1.1 · HTTP/2)', CAP, async () => {
  const dead = await freePort()
  const s = await startUi({ apiPort: dead })
  try {
    for (const get of [h1, h2, h1]) {
      const r = await get(s.port, '/api/workspaces')
      assert.equal(r.status, 502)
      assert.match(String(r.headers['content-type']), /^text\/plain/)
    }
    assert.equal(s.warns.length, 1, s.warns.join('\n'))
    assert.match(s.warns[0], /허브 REST\(https:\/\/localhost:\d+\)에 못 닿음 → 502 \(code=ECONNREFUSED · GET \/workspaces\)/)
    // 허브가 뜬다(같은 포트) → 다시 닿음 한 줄
    const back = https.createServer({ cert: files.cert, key: files.key }, (_q, r) => r.end('{"ok":1}'))
    await new Promise<void>((r) => back.listen(dead, '127.0.0.1', r))
    try {
      const ok = await h1(s.port, '/api/workspaces')
      assert.equal(ok.status, 200)
      assert.ok(s.logs.some((l) => /허브 REST 에 다시 닿음 — 그동안 502 3번\(code=ECONNREFUSED\)/.test(l)), s.logs.join('\n'))
      // 다시 끊기면 다시 한 줄
      back.closeAllConnections()
      await new Promise<void>((r) => back.close(() => r()))
      assert.equal((await h1(s.port, '/api/workspaces')).status, 502)
      assert.equal(s.warns.length, 2)
    } finally {
      back.closeAllConnections()
      back.close()
    }
  } finally {
    await s.ui.close()
  }
})

test('③ 허브 인증서가 CA 와 안 맞으면 502 — 확인을 끄지 않는다', CAP, async () => {
  // CA 자리에 서버 인증서(잎)를 준다 → 그 CA 로는 허브 인증서를 못 믿는다
  const s = await startUi({ apiPort: UP, hub: { ...files, ca: files.cert } })
  try {
    const r = await h1(s.port, '/api/echo')
    assert.equal(r.status, 502)
    assert.match(s.warns.join('\n'), /code=(UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)/)
  } finally {
    await s.ui.close()
  }
})

test('④ 응답의 hop-by-hop 머리를 뺀다 — HTTP/2 도 응답이 난다 · 나머지 머리 · 본문 그대로', CAP, async () => {
  for (const [name, get] of [
    ['HTTP/1.1', h1],
    ['HTTP/2', h2],
  ] as const) {
    const r = await within(get(S.port, '/api/hop'), 5000, `${name}: 응답이 안 났다(못 싣는 머리에 멈춤)`)
    assert.equal(r.status, 200, name)
    assert.equal(r.body.toString(), '{"ok":true}', name)
    assert.equal(r.headers['x-keep'], 'yes', `${name}: 보통 머리가 빠졌다`)
    for (const h of ['x-hop-custom', 'keep-alive', 'proxy-connection', 'upgrade'])
      assert.equal(r.headers[h], undefined, `${name}: ${h} 가 브라우저까지 왔다`)
    if (name === 'HTTP/2') for (const h of ['connection', 'transfer-encoding']) assert.equal(r.headers[h], undefined, `${name}: ${h}`)
    else assert.notEqual(r.headers.connection, 'keep-alive, X-Hop-Custom', `${name}: 허브의 Connection 을 그대로 넘겼다`)
  }
})

test('⑤ 요청의 hop-by-hop 머리를 뺀다 · 나머지(쿠키 · CSRF · 언어 · 내용 형식)는 그대로', CAP, async () => {
  const r = await h1(S.port, '/api/echo', {
    method: 'POST',
    body: '{"a":1}',
    headers: {
      connection: 'keep-alive, X-Secret-Hop',
      'x-secret-hop': 'drop-me',
      'keep-alive': '300',
      'proxy-connection': 'keep-alive',
      'proxy-authorization': 'Basic Zm9vOmJhcg==',
      te: 'trailers',
      cookie: '__Host-hub_session=abc; hub_csrf=t',
      'x-csrf-token': 't',
      'accept-language': 'en-US,en;q=0.9',
      'content-type': 'application/json',
    },
  })
  const echo = JSON.parse(r.body.toString()) as { method: string; headers: http.IncomingHttpHeaders; body: string }
  assert.equal(echo.method, 'POST')
  assert.equal(echo.body, '{"a":1}')
  for (const h of ['x-secret-hop', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'te'])
    assert.equal(echo.headers[h], undefined, `${h} 가 허브까지 갔다`)
  assert.notEqual(echo.headers.connection, 'keep-alive, X-Secret-Hop')
  assert.equal(echo.headers.cookie, '__Host-hub_session=abc; hub_csrf=t')
  assert.equal(echo.headers['x-csrf-token'], 't')
  assert.equal(echo.headers['accept-language'], 'en-US,en;q=0.9')
  assert.equal(echo.headers['content-type'], 'application/json')
  // HTTP/2 의 가짜 머리(:path · :method · :authority · :scheme)는 머리로 안 간다
  const e2 = JSON.parse((await h2(S.port, '/api/echo', { headers: { 'x-normal': 'v' } })).body.toString()) as { headers: http.IncomingHttpHeaders }
  assert.deepEqual(Object.keys(e2.headers).filter((k) => k.startsWith(':')), [])
  assert.equal(e2.headers['x-normal'], 'v')
  assert.equal(e2.headers.host, `localhost:${S.port}`)
  assert.ok(HOP_BY_HOP.includes('transfer-encoding') && HOP_BY_HOP.includes('connection'))
})

test('⑥ Set-Cookie 여럿이 그대로 — 합치지 않는다 · 속성 · 쉼표 든 값 그대로(HTTP/1.1 · HTTP/2)', CAP, async () => {
  for (const [name, get] of [
    ['HTTP/1.1', h1],
    ['HTTP/2', h2],
  ] as const) {
    const r = await get(S.port, '/api/cookies')
    assert.deepEqual(
      r.headers['set-cookie'],
      ['__Host-hub_session=abc; Path=/; Secure; HttpOnly; SameSite=Lax', 'hub_csrf=x1, y2; Path=/; Secure; SameSite=Strict'],
      name,
    )
  }
})

test('⑦ 올리기는 흘려보낸다 — 다 보내기 전에 허브가 앞부분을 받는다 · 바이트 그대로(HTTP/1.1 chunked · HTTP/2)', CAP, async () => {
  const first = BIG.subarray(0, 64 * 1024)
  const rest = BIG.subarray(64 * 1024)
  // HTTP/1.1 — 길이 없이(chunked)
  {
    const gotFirst = new Promise<void>((r) => (firstChunk = r))
    const done = new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = https.request(
        { host: '127.0.0.1', port: S.port, path: '/api/upload', method: 'POST', ca: files.ca, servername: 'localhost', agent: false, headers: { 'content-type': 'application/octet-stream' } },
        (res) => {
          let b = ''
          res.on('data', (c: Buffer) => (b += c))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: b }))
        },
      )
      req.on('error', reject)
      req.write(first)
      // 허브가 첫 조각을 받기 전엔 나머지를 안 보낸다 — 프록시가 모으면 여기서 멈춘다(within 이 실패로 바꾼다)
      within(gotFirst, 3000, 'HTTP/1.1: 허브가 첫 조각을 못 받았다(프록시가 올리기를 모은다)').then(() => req.end(rest), reject)
    })
    const r = await done
    assert.equal(r.status, 201)
    assert.deepEqual(JSON.parse(r.body), { len: BIG.length, sha: sha(BIG) })
  }
  // HTTP/2
  {
    const gotFirst = new Promise<void>((r) => (firstChunk = r))
    const s = http2.connect(`https://localhost:${S.port}`, { ca: files.ca })
    try {
      const st = s.request({ ':path': '/api/upload', ':method': 'POST', 'content-type': 'application/octet-stream' })
      st.write(first)
      await within(gotFirst, 3000, 'HTTP/2: 허브가 첫 조각을 못 받았다(프록시가 올리기를 모은다)')
      st.end(rest)
      const body = await new Promise<string>((resolve, reject) => {
        let b = ''
        st.on('data', (c: Buffer) => (b += c))
        st.on('end', () => resolve(b))
        st.on('error', reject)
      })
      assert.deepEqual(JSON.parse(body), { len: BIG.length, sha: sha(BIG) })
    } finally {
      s.destroy()
    }
  }
})

test('⑧ 내려받기는 끝까지 · 허브가 중간에 끊으면 브라우저 쪽도 끊긴다(끝난 것처럼 보이지 않는다)', CAP, async () => {
  for (const get of [h1, h2]) {
    const r = await get(S.port, '/api/big')
    assert.equal(r.body.length, BIG.length)
    assert.equal(sha(r.body), sha(BIG))
  }
  // HTTP/1.1 — 응답이 'aborted'/'error' 로 끝나거나 · 끝(end)이 와도 바이트가 모자라면 안 된다(=끝난 것처럼 보임)
  const h1End = await within(
    new Promise<string>((resolve) => {
      const req = https.get({ host: '127.0.0.1', port: S.port, path: '/api/abort', ca: files.ca, servername: 'localhost', agent: false }, (res) => {
        let n = 0
        res.on('data', (c: Buffer) => (n += c.length))
        res.on('end', () => resolve(n === BIG.length ? 'complete' : 'ended-short'))
        res.on('aborted', () => resolve('aborted'))
        res.on('error', () => resolve('error'))
        res.on('close', () => resolve(res.complete ? 'complete' : 'closed-incomplete'))
      })
      req.on('error', () => resolve('error'))
    }),
    5000,
    'HTTP/1.1: 허브가 끊었는데 브라우저 쪽이 열린 채',
  )
  assert.ok(['aborted', 'error', 'closed-incomplete'].includes(h1End), `HTTP/1.1: ${h1End}`)
  // HTTP/2 — 스트림이 오류(RST)로 끝나야 한다
  const s = http2.connect(`https://localhost:${S.port}`, { ca: files.ca })
  try {
    const h2End = await within(
      new Promise<string>((resolve) => {
        const st = s.request({ ':path': '/api/abort' })
        let n = 0
        st.on('data', (c: Buffer) => (n += c.length))
        st.on('error', () => resolve('error'))
        st.on('close', () => resolve(st.rstCode && st.rstCode !== http2.constants.NGHTTP2_NO_ERROR ? 'reset' : n === BIG.length ? 'complete' : 'ended-short'))
      }),
      5000,
      'HTTP/2: 허브가 끊었는데 스트림이 열린 채',
    )
    assert.ok(['error', 'reset'].includes(h2End), `HTTP/2: ${h2End}`)
  } finally {
    s.destroy()
  }
})

test('⑨ 상태 · 이유 문구(HTTP/1.1) · 304 · 메서드 · 질의 그대로', CAP, async () => {
  const t1 = await h1(S.port, '/api/teapot')
  assert.equal(t1.status, 418)
  assert.equal(t1.message, 'Short And Stout')
  assert.equal(t1.body.toString(), 'tea')
  assert.equal((await h2(S.port, '/api/teapot')).status, 418)
  const n = await h1(S.port, '/api/304')
  assert.equal(n.status, 304)
  assert.equal(n.headers.etag, '"v1"')
  assert.equal(n.body.length, 0)
  for (const m of ['PUT', 'DELETE', 'PATCH']) {
    const e = JSON.parse((await h1(S.port, '/api/echo?a=1&b=%20x', { method: m, body: m === 'DELETE' ? undefined : 'b' })).body.toString()) as { method: string; url: string }
    assert.equal(e.method, m)
    assert.equal(e.url, '/echo?a=1&b=%20x')
  }
})

test('⑩ 경로 — /api → / · /api?x → /?x · /api/a/b?c → /a/b?c · /apix 는 허브로 안 간다', CAP, async () => {
  const url = async (p: string) => (JSON.parse((await h1(S.port, p)).body.toString()) as { url: string }).url
  assert.equal(await url('/api'), '/')
  assert.equal(await url('/api?x=1'), '/?x=1')
  assert.equal(await url('/api/a/b?c=d'), '/a/b?c=d')
  const before = seen.length
  const r = await h1(S.port, '/apix/echo')
  assert.equal(r.status, 404)
  assert.equal(seen.length, before, '/apix 가 허브로 갔다')
})
