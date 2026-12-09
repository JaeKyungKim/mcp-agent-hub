// 사람 로그인 코어(1단계 ③ · 11-02 소유자 "사람 로그인을 작업을 승인 합니다" · 리포트 #1890 §08b)
// 지키는 것: TOTP 같은 칸 두 번 거절 · 앞뒤 한 칸만 · 비밀번호 상수 시간 비교가 실제로 대조한다 · 비밀 상자는 열 때 키를 만들지 않는다 ·
//   덧붙인 자료로 남의 행 상자를 막는다 · 늦춤은 셋 뒤부터 · 성공하면 처음으로 · 허브 PC 직접 판정은 프록시 표시를 본다
// 돌리기 = npm run mutate -- auth-core
import type { MutationBundle } from './types';

export default {
  about: '사람 로그인 코어 — TOTP · scrypt · 비밀 상자 · IP 별 늦춤 · 허브 PC 직접 판정 · 웹 세션 · 계정 저장소',
  tests: ['test/auth-core.test.ts'],
  mutations: [
    {
      id: 'A1',
      name: 'TOTP 가 받은 칸을 안 본다(같은 칸 두 번)',
      edits: [{ file: 'src/auth/totp.ts', from: '    if (lastStep !== null && step <= lastStep) continue;\n', to: '' }],
      expect: [/같은 칸 두 번 거절/],
    },
    {
      id: 'A2',
      name: 'TOTP 시계 어긋남을 두 칸까지',
      edits: [{ file: 'src/auth/totp.ts', from: 'const SKEW_STEPS = 1;', to: 'const SKEW_STEPS = 2;' }],
      expect: [/앞뒤 한 칸까지/],
    },
    {
      id: 'A3',
      name: '비밀번호 비교가 길이만 본다',
      edits: [{ file: 'src/auth/password.ts', from: '  return timingSafeEqual(got, want);', to: '  return got.length === want.length;' }],
      expect: [/맞으면 true · 틀리면 false/],
    },
    {
      id: 'A4',
      name: '상자를 열 때 키가 없으면 새로 만든다',
      edits: [{ file: 'src/auth/secret-box.ts', from: "  const key = keyOrNull(env);\n  if (!key) throw new BoxError('box_key_missing');", to: '  const key = keyForSeal(env);' }],
      expect: [/키가 없으면 box_key_missing/],
    },
    {
      id: 'A5',
      name: '상자가 덧붙인 자료(어느 행)를 안 쓴다',
      edits: [
        { file: 'src/auth/secret-box.ts', from: "  c.setAAD(Buffer.from(aad, 'utf8'));\n", to: '' },
        { file: 'src/auth/secret-box.ts', from: "    d.setAAD(Buffer.from(aad, 'utf8'));\n", to: '' },
      ],
      expect: [/다른 사람 행에 옮겨 붙인 상자/],
    },
    {
      id: 'A6',
      name: '늦춤이 시작되지 않는다',
      edits: [{ file: 'src/auth/slowdown.ts', from: '    const wait = fails <= FREE_FAILS ? 0 :', to: '    const wait = fails >= 0 ? 0 :' }],
      expect: [/번까지는 그대로/],
    },
    {
      id: 'A7',
      name: '성공해도 늦춤이 남는다',
      edits: [{ file: 'src/auth/slowdown.ts', from: '  success(key: string): void {\n    this.map.delete(key);', to: '  success(key: string): void {\n    void key;' }],
      expect: [/성공하면 처음으로/],
    },
    {
      id: 'A8',
      name: '허브 PC 직접 판정이 프록시 표시를 안 본다',
      edits: [{ file: 'src/auth/hub-pc.ts', from: '  return isLoopbackAddress(req.socket.remoteAddress) && !hasProxyMarks(req.headers);', to: '  return isLoopbackAddress(req.socket.remoteAddress);' }],
      expect: [/루프백 · 표시 없음만 참/],
    },
    {
      id: 'A9',
      name: '보낸 쪽을 X-Forwarded-For 왼쪽(써 넣을 수 있는 값)으로',
      edits: [{ file: 'src/util/client-ip.ts', from: '  const last = hops[hops.length - 1];', to: '  const last = hops[0];' }],
      expect: [/오른쪽 끝/],
    },
    // ── 웹 세션 · 계정 저장소(④) ──
    {
      id: 'A10',
      name: '세션 유휴 1시간을 안 본다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: '  if (t - Date.parse(s.lastUsedAt) >= IDLE_MS) return null;\n', to: '' }],
      expect: [/유휴 1시간/],
    },
    {
      id: 'A11',
      name: '세션 절대 24시간을 안 본다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: '  if (t >= Date.parse(s.expiresAt)) return null;\n', to: '' }],
      expect: [/절대 24시간/],
    },
    {
      id: 'A12',
      name: '다시 정하기 상태의 계정도 세션이 산다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: "  if (s.revokedAt || u.state !== 'active') return null;", to: '  if (s.revokedAt) return null;' }],
      expect: [/다시 정하기 상태면 세션이 끝난다/],
    },
    {
      id: 'A13',
      name: 'CSRF 를 길이만 본다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: '  return got.length === want.length && timingSafeEqual(got, want);', to: '  return got.length > 0;' }],
      expect: [/CSRF 는 쿠키에서/],
    },
    {
      id: 'A14',
      name: '계정이 있어도 첫 등록이 또 된다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/users.ts', from: '      if (n === 0) {', to: '      if (n >= 0) {' }],
      expect: [/만들면 닫힌다/],
    },
    {
      id: 'A15',
      name: 'TOTP 칸을 줄어도 받는다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/users.ts', from: 'or(isNull(hubUsers.totpLastStep), lt(hubUsers.totpLastStep, step))', to: 'or(isNull(hubUsers.totpLastStep), sql`1 = 1`)' }],
      expect: [/TOTP 칸은 커질 때만/],
    },
    {
      id: 'A16',
      name: 'TOTP 다시 받은 것이 끝없이 간다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: '  return !!s.stepUpAt && now.getTime() - Date.parse(s.stepUpAt) < STEP_UP_MS;', to: '  return !!s.stepUpAt;' }],
      expect: [/5분 동안만/],
    },
    // ── 비밀번호 최소 검사(11-03 소유자 "aaaaaaaaaaa 가 되는것 같던데") ──
    {
      id: 'A17',
      name: '비밀번호 되풀이를 안 본다',
      edits: [{ file: 'src/auth/password.ts', from: 'if (new Set(chars).size < MIN_DISTINCT || /^(.+?)\\1+$/su.test(password)) return', to: 'if (false) return' }],
      expect: [/되풀이는 거절/],
    },
    {
      id: 'A18',
      name: '비밀번호 되풀이를 글자 종류로만 본다(묶음 되풀이 놓침)',
      edits: [{ file: 'src/auth/password.ts', from: ' || /^(.+?)\\1+$/su.test(password)) return', to: ') return' }],
      expect: [/되풀이는 거절/],
    },
    {
      id: 'A19',
      name: '이어진 글자를 키보드 줄로만 본다(abcd 놓침)',
      edits: [{ file: 'src/auth/password.ts', from: '  if (straightRun([...lower]) || KEYBOARD_RUNS', to: '  if (KEYBOARD_RUNS' }],
      expect: [/이어진 글자/],
    },
    {
      id: 'A20',
      name: '흔한 낱말을 안 본다',
      edits: [{ file: 'src/auth/password.ts', from: '  if (COMMON_WORDS.has(letters)) return', to: '  if (false) return' }],
      expect: [/흔한 낱말/],
    },
    {
      id: 'A21',
      name: 'ID 영문 대조가 숫자만인 ID 에도 걸린다(아무 숫자 비밀번호나 거절)',
      edits: [{ file: 'src/auth/password.ts', from: '(idLetters.length >= 3 && letters === idLetters)', to: '(letters === idLetters)' }],
      expect: [/ID 가 든 비밀번호는 거절/],
    },
    {
      id: 'A22',
      name: '첫 등록이 ID 를 넘기지 않는다(ID 가 든 비밀번호를 받는다)',
      tests: ['test/auth-setup.test.ts'],
      edits: [{ file: 'src/auth/setup.ts', from: 'passwordProblem(form.password, login, lang)', to: 'passwordProblem(form.password, undefined, lang)' }],
      expect: [/ID · 비밀번호 규칙/],
    },
    // ── 배경 요청은 마지막 사용을 안 고친다(11-03 F2 최종 원칙 ② · 구멍 H3) ──
    {
      id: 'A23',
      name: '배경 요청도 마지막 사용을 적는다(touch 를 안 본다)',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/web-session.ts', from: 'if (opts.touch !== false && t - Date.parse(s.lastUsedAt) >= TOUCH_EVERY_MS)', to: 'if (t - Date.parse(s.lastUsedAt) >= TOUCH_EVERY_MS)' }],
      expect: [/배경 요청\(touch: false\)/],
    },
    {
      id: 'A24',
      name: '배경 머리를 안 본다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/mode.ts', from: "return req.headers[BACKGROUND_HEADER] === '1' || ", to: 'return ' }],
      expect: [/요청 하나의 배경 판정/],
    },
    {
      id: 'A25',
      name: '이벤트 스트림 열기를 사람 동작으로 센다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/mode.ts', from: " || (req.url ?? '').split('?')[0] === '/sse/monitor'", to: '' }],
      expect: [/요청 하나의 배경 판정/],
    },
    {
      id: 'A26',
      name: '관문의 해석기가 늘 마지막 사용을 적는다',
      tests: ['test/auth-session.test.ts'],
      edits: [{ file: 'src/auth/mode.ts', from: '{ touch: !isBackgroundRequest(req) }', to: '{ touch: true }' }],
      expect: [/요청 하나의 배경 판정/],
    },
  ],
} satisfies MutationBundle;
