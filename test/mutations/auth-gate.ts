// 사람 로그인 문(1단계 ⑤ ~ ⑦ · 11-02 소유자 "사람 로그인을 작업을 승인 합니다" · 리포트 #1890 §08b)
// 지키는 것: 첫 등록은 허브 PC 직접 + localhost 이름 + Origin + 일회용 코드일 때만 · 첫 계정 뒤 닫힘 · 코드는 한 번 · 루프백 전용 = 꺼짐 ·
//   등록 화면은 캐시하지 않는다 · 관문 = 계정이 생기면 열린 목록 밖 401 · 쓰기 CSRF · 영향 큰 동작 TOTP 다시 · LAN 평문 안내 · 열린 목록은 계획 그대로 ·
//   로그인 = 같은 칸 두 번 거절 · 실패가 이어지면 늦춤(허브 PC 직접 면제) · 로그아웃 · 다시 정하기가 세션을 끊는다 ·
//   다시 정하기 --all(11-07) = MCP 로그인 · 스크립트 토큰 · 기기 토큰 · 승인된 브라우저까지(그 사람 것만 · 시간으로 끝난 기록은 그대로 · 기본은 세션만)
// 돌리기 = npm run mutate -- auth-gate
import type { MutationBundle } from './types';

export default {
  about: '사람 로그인 문 — 첫 등록 게이트(일회용 코드 · 허브 PC 직접 · Origin) · REST 관문 훅 · 로그인 · 다시 정하기',
  tests: ['test/auth-setup.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: '첫 등록이 허브 PC 직접인지 안 본다',
      edits: [{ file: 'src/auth/setup.ts', from: '  if (!hubPcDirect(req) || !LOOPBACK_NAMES.has(', to: '  if (!LOOPBACK_NAMES.has(' }],
      expect: [/남의 Host 는 안내만/],
    },
    {
      id: 'G2',
      name: '첫 등록이 Host 이름(localhost)을 안 본다',
      edits: [{ file: 'src/auth/setup.ts', from: '  if (!hubPcDirect(req) || !LOOPBACK_NAMES.has(hostName(req.headers.host as string | undefined)))', to: '  if (!hubPcDirect(req))' }],
      expect: [/남의 Host 는 안내만/],
    },
    {
      id: 'G3',
      name: '일회용 코드를 안 본다',
      edits: [{ file: 'src/auth/setup.ts', from: "  if (code !== 'ok') {", to: "  if (code !== 'ok' && code === 'never') {" }],
      expect: [/틀린 코드는 거절/],
    },
    {
      id: 'G4',
      name: '양식의 Origin 을 안 본다',
      edits: [{ file: 'src/auth/setup.ts', from: 'function originOk(req: Req): boolean {\n', to: 'function originOk(req: Req): boolean {\n  if (req) return true;\n' }],
      expect: [/Origin 없음/],
    },
    {
      id: 'G5',
      name: '첫 계정 뒤에도 등록 화면이 열린다',
      edits: [{ file: 'src/auth/setup.ts', from: '  if (!open) return { ok: false, status: 409,', to: '  if (open === null) return { ok: false, status: 409,' }],
      expect: [/첫 계정 뒤 닫힌다/],
    },
    {
      id: 'G6',
      name: '일회용 코드를 다 쓴 뒤에도 남긴다',
      edits: [{ file: 'src/auth/setup.ts', from: '    pendings.delete(form.pending);\n    clearSetupCode();\n', to: '    pendings.delete(form.pending);\n' }],
      expect: [/코드 파일 지움/],
    },
    {
      id: 'G7',
      name: '루프백 전용 허브도 등록 화면을 연다',
      edits: [{ file: 'src/auth/setup.ts', from: "  if (mode === 'off')\n", to: "  if (mode === ('never' as LoginMode))\n" }],
      expect: [/루프백 전용 = 꺼짐/],
    },
    {
      id: 'G8',
      name: '등록 화면(TOTP 비밀)이 캐시된다',
      edits: [{ file: 'src/auth/setup.ts', from: "  'cache-control': 'no-store',", to: "  'cache-control': 'private'," }],
      expect: [/no-store/],
    },
    // ── 관문 훅 · 로그인 · 다시 정하기(⑥ ⑦) ──
    {
      id: 'G29',
      name: '등록 화면이 no-referrer 라 브라우저가 Origin: null 을 보낸다(늘 막힘)',
      edits: [{ file: 'src/auth/setup.ts', from: "  'referrer-policy': 'same-origin',", to: "  'referrer-policy': 'no-referrer'," }],
      expect: [/no-store/],
    },
    {
      id: 'G9',
      name: '계정이 0개여도 막는다(D3 어김)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/gate.ts', from: "  if (accounts === 0) return { pass: true, why: 'no_account' };\n", to: '' }],
      expect: [/계정 0개 = 아무것도 안 막는다/],
    },
    {
      id: 'G10',
      name: '쓰기에 CSRF 머리를 안 본다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/gate.ts', from: "  if (UNSAFE.has(req.method) && !csrfOk(live.token, req.headers['x-csrf-token']))", to: '  if (UNSAFE.has(req.method) && !live)' }],
      expect: [/쓰기는 CSRF 머리/],
    },
    {
      id: 'G11',
      name: '영향 큰 동작에 TOTP 다시를 안 본다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/gate.ts', from: "  if (a?.today.includes('step_up') && !stepUpFresh(live.session, now))", to: "  if (a?.today.includes('never' as 'step_up') && !stepUpFresh(live.session, now))" }],
      expect: [/TOTP 다시\(5분\)/, /step_up 줄은 403/],
    },
    {
      id: 'G12',
      name: 'LAN 평문 허브가 계정이 있어도 열려 있다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/gate.ts', from: '  if (closedForHttps(mode, accounts)) return { pass: false, status: 401, ...httpsRequiredBody() };', to: "  if (closedForHttps(mode, accounts)) return { pass: true, why: 'open' };" }],
      expect: [/LAN 평문 \+ 계정/],
    },
    {
      id: 'G13',
      name: '관문 훅을 안 건다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/api/index.ts', from: '  installAuthGate(app, mode);', to: '  void installAuthGate;' }],
      expect: [/계정이 생기면/, /끝 기준/],
    },
    {
      id: 'G14',
      name: '열린 목록이 넓어진다(메시지 읽기를 세션 없이)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/access.ts', from: "  'GET /messages': { ...ms, read: true },", to: "  'GET /messages': { ...m, read: true }," }],
      expect: [/열린 목록 = 계획/],
    },
    {
      id: 'G15',
      name: '로그인이 받은 TOTP 칸을 안 본다(같은 칸 두 번)',
      tests: ['test/auth-gate.test.ts'],
      edits: [
        {
          file: 'src/auth/login.ts',
          from: '  const step = verifyTotp(secret, code, now, user.totpLastStep);\n  if (step === null || !acceptTotpStep(user.id, step)) {',
          to: '  const step = verifyTotp(secret, code, now, null);\n  if (step === null) {',
        },
      ],
      expect: [/같은 6자리를 다시 내면 거절/],
    },
    {
      id: 'G16',
      name: '로그인이 늦춤을 안 본다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/login.ts', from: "  const slowed = slowedReply(req, 'POST /auth/login', now, lang);\n  if (slowed) return slowed;\n", to: '' }],
      expect: [/그 주소를 늦춘다/],
    },
    {
      id: 'G17',
      name: '허브 PC 직접도 늦춘다(면제는 기록 · 판정 두 곳 — 한쪽만 빼면 같은 동작이라 둘 다)',
      tests: ['test/auth-gate.test.ts'],
      edits: [
        { file: 'src/auth/login.ts', from: '  const fails = authSlowdown.fail(ip, now, hubPcDirect(req));', to: '  const fails = authSlowdown.fail(ip, now, false);' },
        { file: 'src/auth/login.ts', from: '  const wait = authSlowdown.waitMs(ip, now, hubPcDirect(req));', to: '  const wait = authSlowdown.waitMs(ip, now, false);' },
      ],
      expect: [/허브 PC 직접은 면제/],
    },
    {
      id: 'G18',
      name: '로그아웃이 세션을 안 끊는다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/login.ts', from: "  revokeSession(live.session.id, 'logout', new Date(now));\n", to: '' }],
      expect: [/로그아웃/],
    },
    {
      id: 'G19',
      name: '다시 정하기가 상태를 안 바꾼다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: "      tx.update(hubUsers).set({ state: 'reset', updatedAt: iso })", to: '      tx.update(hubUsers).set({ updatedAt: iso })' }],
      expect: [/다시 정하기 명령/],
    },
    {
      id: 'G20',
      name: '다시 정하기가 세션을 안 끊는다',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: '        .where(and(eq(hubSessions.userId, u.id), isNull(hubSessions.revokedAt)))', to: "        .where(and(eq(hubSessions.userId, 'nobody'), isNull(hubSessions.revokedAt)))" }],
      expect: [/다시 정하기 명령/],
    },
    // ── 다시 정하기 --all(11-07 · 휴대폰 바뀜 · 분실 뒤 · test/auth-reset.test.ts) ──
    {
      id: 'G32',
      name: '다시 정하기 --all 이 아무것도 안 끝낸다',
      tests: ['test/auth-reset.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: '      const all = opts.all ? endEverythingOf(u.id, now) : undefined;', to: '      const all = opts.all ? { families: 0, scriptTokens: 0, deviceTokens: 0, browsers: 0 } : undefined;' }],
      expect: [/--all = /],
    },
    {
      id: 'G33',
      name: '다시 정하기 기본도 MCP 로그인 · 기기까지 끝낸다(휴대폰이 바뀌면 머신이 멈춘다)',
      tests: ['test/auth-reset.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: '      const all = opts.all ? endEverythingOf(u.id, now) : undefined;', to: '      const all = endEverythingOf(u.id, now);' }],
      expect: [/기본 = 대시보드 세션만/],
    },
    {
      id: 'G34',
      name: '다시 정하기 --all 이 남의 기기 토큰까지 끝낸다(사람을 안 본다)',
      tests: ['test/auth-reset.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: '.where(and(eq(deviceTokens.userId, userId), isNull(deviceTokens.revokedAt)))', to: '.where(isNull(deviceTokens.revokedAt))' }],
      expect: [/--all = /],
    },
    {
      id: 'G35',
      name: '다시 정하기 --all 이 시간으로 끝난 로그인 기록까지 reset 으로 고친다',
      tests: ['test/auth-reset.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: '    .filter((f) => familyLive(f, now));', to: '    .filter(() => true);' }],
      expect: [/--all = /],
    },
    {
      id: 'G36',
      name: '다시 정하기 --all 이 승인된 브라우저를 안 끝낸다',
      tests: ['test/auth-reset.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: "    browsers: brs.filter((b) => revokeDevice(b.id, 'reset', now)).length,", to: '    browsers: 0,' }],
      expect: [/--all = /],
    },
    {
      id: 'G37',
      name: '/help/login 8 절(휴대폰 바뀜 · 분실)이 빠진다',
      tests: ['test/help-login.test.ts'],
      edits: [{ file: 'src/auth/help-login.ts', from: '<h2 id="phone">8. 휴대폰(인증 앱)을 바꾸거나 잃었을 때</h2>\n', to: '' }],
      expect: [/8 절 휴대폰/],
    },
    {
      id: 'G38',
      name: '승인 화면 로그인 칸에 휴대폰 안내가 빠진다',
      tests: ['test/auth-approve.test.ts'],
      edits: [{ file: 'src/auth/oauth/approve.ts', from: "phoneNote: '휴대폰(인증 앱)을 바꾸거나 잃었으면", to: "phoneNote: '" }],
      expect: [/세션 없음 = 로그인 양식/],
    },
    // ── 운영 예외(⑧) ──
    {
      id: 'G21',
      name: '운영 토큰을 허브 PC 직접이 아니어도 받는다',
      tests: ['test/auth-ops.test.ts'],
      edits: [{ file: 'src/auth/gate.ts', from: '  if (hubPcDirect(req) && opsTokenOk(req.headers[OPS_HEADER]))', to: '  if (opsTokenOk(req.headers[OPS_HEADER]))' }],
      expect: [/허브 PC 직접 \+ 맞는 토큰/],
    },
    {
      id: 'G22',
      name: '/health 가 허브 PC 직접에도 상태만',
      tests: ['test/auth-ops.test.ts'],
      edits: [{ file: 'src/auth/health-view.ts', from: "  if (mode === 'off' || hubPcDirect(req)) return true;", to: "  if (mode === 'off') return true;" }],
      expect: [/허브 PC 직접 = 전부/],
    },
    {
      id: 'G23',
      name: '/health 가 계정이 있어도 LAN 에 전부',
      tests: ['test/auth-ops.test.ts'],
      edits: [{ file: 'src/auth/health-view.ts', from: '  if (accountCount() === 0) return true;', to: '  if (accountCount() >= 0) return true;' }],
      expect: [/계정이 생기면 LAN = status/],
    },
    {
      id: 'G24',
      name: '/health 가 로그인 세션을 안 본다',
      tests: ['test/auth-ops.test.ts'],
      edits: [{ file: 'src/auth/health-view.ts', from: "  return mode === 'session' && sessionOf(req) !== null;", to: '  return false;' }],
      expect: [/로그인 세션이면 프록시 경유도 전부/],
    },
    // ── 사람 열람 기록(⑩) ──
    {
      id: 'G25',
      name: '열람 기록이 같은 대상을 매번 적는다',
      tests: ['test/auth-access-log.test.ts'],
      edits: [{ file: 'src/auth/access-log.ts', from: '      if (last !== undefined && now - last < DEDUPE_MS) return;\n', to: '' }],
      expect: [/10분에 한 번/],
    },
    {
      id: 'G26',
      name: '실패한 읽기(404)도 열람으로 적는다',
      tests: ['test/auth-access-log.test.ts'],
      edits: [{ file: 'src/auth/access-log.ts', from: "  if (req.method !== 'GET' || (status !== 200 && status !== 304)) return null;", to: "  if (req.method !== 'GET') return null;" }],
      expect: [/실패\(404\)/],
    },
    {
      id: 'G27',
      name: '열람 기록 훅을 안 건다',
      tests: ['test/auth-access-log.test.ts'],
      edits: [{ file: 'src/api/index.ts', from: '  installAccessLog(app, mode);', to: '  void installAccessLog;' }],
      expect: [/세션으로 읽으면 한 줄/],
    },
    {
      id: 'G28',
      name: '목록 줄까지 열람으로 적는다',
      tests: ['test/auth-access-log.test.ts'],
      edits: [{ file: 'src/auth/access-log.ts', from: "  if (!a || a === 'unrouted' || !a.read) return null;", to: "  if (!a || a === 'unrouted') return null;" }],
      expect: [/목록 줄은 안 적는다/],
    },
    // ── 열린 대시보드 스트림 · 계정 목록(실행 시험에서 찾음) ──
    {
      id: 'G30',
      name: '모니터 핑이 세션 끝을 안 본다(회수 뒤에도 열린 대시보드가 그대로)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/sse/monitor.ts', from: '      ok = m.alive ? m.alive() : true;', to: '      ok = true;' }],
      expect: [/회수되면 닫고/],
    },
    {
      id: 'G31',
      name: '계정 목록의 살아 있는 세션 수가 늘 0(상관 서브쿼리)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/reset.ts', from: 'WHERE s.user_id = hub_users.id AND', to: 'WHERE s.user_id = s.id AND' }],
      expect: [/다시 정하기 명령/],
    },
    // ── 세션 목록의 끝 칸(11-09 접속 기기 탭 개편 — 대시보드 로그인 줄마다 남은 시간) ──
    {
      id: 'G39',
      name: '세션 목록의 쉬는 끝이 절대 끝이다(줄마다 남은 시간이 24시간으로 보인다)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/login.ts', from: '    idleEndsAt: sessionIdleEndsAt(s),\n', to: '    idleEndsAt: s.expiresAt,\n' }],
      expect: [/세션 목록의 끝 칸/],
    },
    {
      id: 'G40',
      name: '세션 목록의 쉬는 끝이 지금 세션 것이다(다른 브라우저 줄도 이 브라우저의 끝)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/login.ts', from: '    idleEndsAt: sessionIdleEndsAt(s),\n', to: '    idleEndsAt: sessionIdleEndsAt(live.session),\n' }],
      expect: [/세션 목록의 끝 칸/],
    },
    {
      id: 'G41',
      name: '세션 목록에 허브 시각이 없다(화면이 시계 차를 못 뺀다)',
      tests: ['test/auth-gate.test.ts'],
      edits: [{ file: 'src/auth/login.ts', from: '  return { status: 200, body: { sessions: rows, now: new Date(now).toISOString() } };', to: '  return { status: 200, body: { sessions: rows } };' }],
      expect: [/세션 목록의 끝 칸/],
    },
  ],
} satisfies MutationBundle;
