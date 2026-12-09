// 2a-1 ⑤ 대시보드 MCP 로그인 칸(docs/DESIGN-auth-2a-1.md 8 절 · src/auth/oauth/dashboard.ts · hub-ui authView · useAuthWaiting) —
// 시험 test/auth-dashboard.test.ts · hub-ui/test/auth-view.test.ts.
// 지키는 것: 목록은 그 사람 것만 · 기다리는 요청에 번호 없음 · 열린 세션 수 · 이 브라우저 표시 · 회수 = 세션 닫기 · 남의 것 404 ·
//   새 브라우저 허용은 승인된 기기에서만 · 틀린 번호 409 · 이 브라우저 회수 = 쿠키 지움 · changed auth · 알림은 늘 때만 · 구독 effect 의존성 ·
//   11-07 F2(D13 ~ D18 · U3 · U4) MCP 로그인 연장 = 그 사람 것만 · 기록 · 알림 · 6자리 다시(표) · 목록의 상한 칸 · [연장] 끄기 · 끝 풀이.
// 그려 보기(hub-ui/test/auth-panels.test.tsx)는 JSX 라 이 실행기 밖 — 11-05 손으로(허용 단추 꺼짐 둘).
// 돌리기 = npm run mutate -- auth-overview
import type { MutationBundle } from './types';

const DASH = 'src/auth/oauth/dashboard.ts';
const STORE = 'src/auth/oauth/store.ts';
const NB = 'src/auth/oauth/new-browser.ts';
const VIEW = 'hub-ui/src/components/devices/authView.ts';
const HOOK = 'hub-ui/src/auth/useAuthWaiting.ts';
const T = ['test/auth-dashboard.test.ts'];
const U = ['hub-ui/test/auth-view.test.ts'];

export default {
  about: '2a-1 ⑤ 대시보드 MCP 로그인 칸 — 그 사람 것만 · 번호 없음 · 열린 세션 · 회수 → 세션 닫기 · 승인된 기기 · 틀린 번호 · 알림',
  tests: T,
  mutations: [
    {
      id: 'D1',
      name: 'MCP 로그인 목록이 남의 가족도 싣는다',
      edits: [{ file: STORE, from: '    .where(and(eq(oauthFamilies.userId, userId), isNull(oauthFamilies.endedAt)))', to: '    .where(isNull(oauthFamilies.endedAt))' }],
      expect: [/목록 다섯/],
    },
    {
      id: 'D2',
      name: '기다리는 요청 목록에 번호가 실린다',
      edits: [{ file: NB, from: '    const { number: _n, sessionId: _s, ...rest } = r;', to: '    const { sessionId: _s, ...rest } = r;' }],
      // REST 는 칸을 다시 골라 싣는다(dashboard.ts) — 이 함수의 계약(번호 없음)은 승인 화면 시험이 직접 본다
      tests: ['test/auth-approve.test.ts'],
      expect: [/대시보드 목록엔 번호가 없다/],
    },
    {
      id: 'D3',
      name: '열린 세션 수를 못 센다(갈래 없이 찾음)',
      edits: [{ file: DASH, from: '        openSessions: open.get(`oauth:${f.id}`) ?? 0,', to: '        openSessions: open.get(f.id) ?? 0,' }],
      expect: [/목록 다섯/],
    },
    {
      id: 'D4',
      name: '이 브라우저가 기기가 아니어도 기기라고 한다',
      edits: [{ file: DASH, from: '    thisBrowserApproved: !!thisDevice,', to: '    thisBrowserApproved: true,' }],
      expect: [/thisBrowserApproved=false/],
    },
    {
      id: 'D5',
      name: 'MCP 로그인 회수가 세션을 안 닫는다',
      edits: [{ file: DASH, from: "  const closed = closeAuthSessions({ familyId: f.id }, 'revoked');", to: '  const closed = 0;' }],
      expect: [/MCP 로그인 회수 = 가족 끝/],
    },
    {
      id: 'D6',
      name: '남의 MCP 로그인도 회수한다',
      edits: [
        {
          file: DASH,
          from: "  if (!f || f.userId !== live.user.id) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);\n  if (!endFamily(",
          to: "  if (!f) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);\n  if (!endFamily(",
        },
      ],
      expect: [/MCP 로그인 회수 = 가족 끝/],
    },
    {
      id: 'D7',
      name: 'MCP 로그인 회수가 대시보드에 안 알린다',
      edits: [{ file: DASH, from: "  note(live, req, 'oauth_revoked', `${f.id} by=dashboard sessions=${closed}`, now);\n  notifyAuthChanged();\n", to: "  note(live, req, 'oauth_revoked', `${f.id} by=dashboard sessions=${closed}`, now);\n" }],
      expect: [/MCP 로그인 회수 = 가족 끝/],
    },
    {
      id: 'D8',
      name: '기기 토큰 회수가 그 머신의 세션을 안 닫는다',
      edits: [{ file: DASH, from: "  const closed = closeAuthSessions({ deviceTokenId: ref }, 'revoked');", to: '  const closed = 0;' }],
      expect: [/기기 토큰 연장/],
    },
    {
      id: 'D9',
      name: '이 브라우저를 회수해도 기기 쿠키를 안 지운다',
      edits: [{ file: DASH, from: '    ...(self ? { setCookie:', to: '    ...(false ? { setCookie:' }],
      expect: [/이 브라우저를 회수하면/],
    },
    {
      id: 'D10',
      name: '새 브라우저 허용을 승인된 기기가 아닌 브라우저에서도 받는다',
      edits: [{ file: DASH, from: '  if (!liveDevice(parseCookies(req.headers.cookie)[DEVICE_COOKIE], live.user.id, new Date(now)))\n    return err(403,', to: '  if (false)\n    return err(403,' }],
      expect: [/기기 쿠키 없이는 403/],
    },
    {
      id: 'D11',
      name: '틀린 번호를 성공처럼 돌려준다',
      edits: [
        {
          file: DASH,
          from: "  if (r === 'wrong_number') return err(409, 'wrong_number', tr`번호가 맞지 않아 그 요청을 끝냈습니다 — 새 브라우저에서",
          to: "  if (r === ('never' as string)) return err(409, 'wrong_number', tr`번호가 맞지 않아 그 요청을 끝냈습니다 — 새 브라우저에서",
        },
      ],
      expect: [/틀린 번호 = 409/],
    },
    {
      id: 'D12',
      name: '새 브라우저 요청이 생겨도 안 알린다',
      edits: [
        {
          file: NB,
          from: "  if (!raiseNotice({ kind: 'new_device', target: ALL, text: noticeText.newDevice() }, new Date(now))) notifyAuthChanged();\n",
          to: "  raiseNotice({ kind: 'new_device', target: ALL, text: noticeText.newDevice() }, new Date(now));\n",
        },
      ],
      expect: [/changed auth 를 알린다/],
    },
    {
      id: 'U1',
      name: '브라우저 알림이 처음 읽은 값에도 울린다',
      edits: [{ file: VIEW, from: '  return prev !== null && next > prev;', to: '  return next > (prev ?? 0);' }],
      tests: U,
      expect: [/알림은 수가 늘 때만/],
    },
    {
      id: 'U2',
      name: '띠 구독 effect 가 수에도 기댄다(EventSource 가 다시 열린다)',
      edits: [{ file: HOOK, from: '  }, [s.authenticated])\n', to: '  }, [s.authenticated, count])\n' }],
      tests: U,
      expect: [/useAuthWaiting/],
    },
    {
      id: 'D13',
      name: 'MCP 로그인 연장이 남의 로그인도 늘린다',
      edits: [
        {
          file: DASH,
          from: "  if (!f || f.userId !== live.user.id) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);\n  const r = extendFamily(",
          to: "  if (!f) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);\n  const r = extendFamily(",
        },
      ],
      expect: [/MCP 로그인 연장\(11-07 F2\)/],
    },
    {
      id: 'D14',
      name: 'MCP 로그인 연장을 기록하지 않는다',
      edits: [{ file: DASH, from: "  note(live, req, 'oauth_extended', `${f.id} until=${r.endsAt}${r.atCap ? ' cap' : ''}`, now);\n", to: '' }],
      expect: [/MCP 로그인 연장\(11-07 F2\)/],
    },
    {
      id: 'D15',
      name: 'MCP 로그인 연장이 대시보드에 안 알린다',
      edits: [
        {
          file: DASH,
          from: "  note(live, req, 'oauth_extended', `${f.id} until=${r.endsAt}${r.atCap ? ' cap' : ''}`, now);\n  notifyAuthChanged();\n",
          to: "  note(live, req, 'oauth_extended', `${f.id} until=${r.endsAt}${r.atCap ? ' cap' : ''}`, now);\n",
        },
      ],
      expect: [/MCP 로그인 연장\(11-07 F2\)/],
    },
    {
      id: 'D16',
      name: 'MCP 로그인 연장이 6자리 다시 없이 된다(접근 표)',
      edits: [
        {
          file: 'src/auth/access.ts',
          from: "  'POST /auth/families/:ref/extend': { grade: 'admin', today: ['session', 'step_up'],",
          to: "  'POST /auth/families/:ref/extend': { grade: 'admin', today: ['session'],",
        },
      ],
      expect: [/바꾸기는 CSRF · TOTP 다시가 먼저/],
    },
    {
      id: 'D17',
      name: '목록의 상한 칸이 지금 끝이다(흐르는 숫자 · 상한 표시가 섞인다)',
      edits: [{ file: DASH, from: '        capAt: f.absoluteAt,\n', to: '        capAt: endsAt,\n' }],
      expect: [/MCP 로그인 연장\(11-07 F2\)/],
    },
    {
      id: 'D18',
      name: '목록이 상한 닿음을 안 알린다(화면이 [연장]을 못 끈다)',
      edits: [{ file: DASH, from: '        atCap: familyAtCap(f),\n', to: '        atCap: false,\n' }],
      expect: [/MCP 로그인 연장\(11-07 F2\)/],
    },
    {
      id: 'U3',
      name: '상한이어도 [연장] 단추가 켜진다',
      edits: [{ file: VIEW, from: '  return f.atCap ? t().devices.view.extendBlocked', to: '  return false ? t().devices.view.extendBlocked' }],
      tests: U,
      expect: [/MCP 로그인 줄\(11-07 F2\)/],
    },
    {
      id: 'U4',
      name: '끝 1시간 안 풀이가 상한과 쉬는 끝을 못 가린다',
      edits: [{ file: VIEW, from: '  return f.atCap\n    ? ', to: '  return false\n    ? ' }],
      tests: U,
      expect: [/MCP 로그인 줄\(11-07 F2\)/],
    },
    // ── 11-09 접속 기기 탭 개편(Claude Design 2차 시안)의 새 규칙 — 그려 보기(auth-panels.test.tsx)는 손으로 ──
    {
      id: 'U5',
      name: '주소 카드 배지 — 인증 없음을 노랑으로 안 한다',
      edits: [{ file: VIEW, from: "warn: k === 'none' }));", to: 'warn: false }));' }],
      tests: U,
      expect: [/주소 카드 인증 배지/],
    },
    {
      id: 'U6',
      name: '주소 카드 배지 — 모르는 갈래를 운영 토큰으로 센다(배지 글 "인증 없음"과 수가 어긋난다)',
      edits: [{ file: VIEW, from: "(s.auth as BadgeKind) : 'none';", to: "(s.auth as BadgeKind) : 'ops';" }],
      tests: U,
      expect: [/주소 카드 인증 배지/],
    },
    {
      id: 'U7',
      name: '브라우저 이름 — Edge 를 Chrome 으로 본다(꼴 순서)',
      edits: [{ file: VIEW, from: "  ['Edge', /\\bEdg(?:e|A|iOS)?\\/(\\d+)/],\n", to: '' }],
      tests: U,
      expect: [/브라우저 이름/],
    },
    {
      id: 'U8',
      name: '브라우저 이름 — Android 를 Linux 로 본다(꼴 순서)',
      edits: [{ file: VIEW, from: "  ['Android', /\\bAndroid\\b/],\n", to: '' }],
      tests: U,
      expect: [/브라우저 이름/],
    },
    {
      id: 'U9',
      name: '짝짓기 둘째 줄이 머신 이름 · 주인 대신 User-Agent 를 푼다',
      edits: [{ file: VIEW, from: "  if (w.kind === 'pair') return L.pairSub(", to: '  if (false) return L.pairSub(' }],
      tests: U,
      expect: [/기다리는 요청 둘째 줄/],
    },
    {
      id: 'U10',
      name: '할 일 수가 high 아닌 열린 알림까지 센다(띠 · 배지와 어긋난다)',
      edits: [{ file: VIEW, from: '  return waiting.length + openNoticeCount(notices);', to: '  return waiting.length + notices.filter((n) => n.open).length;' }],
      tests: U,
      expect: [/할 일 수/],
    },
    {
      id: 'U11',
      name: '경고판 — 닫힌 high 알림도 빨강(흐리게가 아니다)',
      edits: [{ file: VIEW, from: "  if (!n.open) return 'closed';\n", to: '' }],
      tests: U,
      expect: [/할 일 수/],
    },
    {
      id: 'U12',
      name: '사흘 0 — 날이 셋에 못 미쳐도 0 이면 준비',
      edits: [{ file: VIEW, from: '  return values.length >= 3 && values.every((v) => v === 0);', to: '  return values.every((v) => v === 0);' }],
      tests: U,
      expect: [/2a-3 준비/],
    },
    {
      id: 'U13',
      name: '2a-3 준비 — 셸 쓰기를 안 본다',
      edits: [{ file: VIEW, from: '  return { mcp, shell: sh, ready: mcp && sh };', to: '  return { mcp, shell: sh, ready: mcp };' }],
      tests: U,
      expect: [/2a-3 준비/],
    },
    {
      id: 'U14',
      name: '출처 막대 — 나머지를 버린다(합이 1 이 아니다)',
      edits: [{ file: VIEW, from: '  return rest > 0 ? [...head, rest / total] : head;', to: '  return head;' }],
      tests: U,
      expect: [/출처 막대/],
    },
    {
      id: 'U15',
      name: '대시보드 로그인 — 먼저 닿는 끝 풀이가 거꾸로',
      edits: [{ file: VIEW, from: "  return kind === 'idle' ? L.idleFirst(at)", to: "  return kind !== 'idle' ? L.idleFirst(at)" }],
      tests: U,
      expect: [/대시보드 로그인 — 먼저 닿는 끝/],
    },
    {
      id: 'U16',
      name: '클라이언트 칸 — 데스크톱 채팅을 이름 그대로(claude-ai) 보인다',
      edits: [{ file: 'hub-ui/src/components/devices/devicesView.ts', from: "title: c.name === 'claude-ai' ? L.desktopChat : c.name,", to: 'title: c.name,' }],
      tests: U,
      expect: [/클라이언트 칸 두 줄/],
    },
    {
      id: 'U17',
      name: '화면 SessionRow 가 서버의 쉬는 끝 칸을 모른다(키 어긋남)',
      edits: [{ file: 'hub-ui/src/auth/LoginSessions.tsx', from: '  idleEndsAt?: string\n', to: '' }],
      tests: U,
      expect: [/대시보드 로그인 줄\(GET \/auth\/sessions/],
    },
    {
      id: 'U18',
      name: '탭 구독 effect 가 새로고침 수에도 기댄다(EventSource 가 다시 열린다)',
      edits: [{ file: 'hub-ui/src/components/devices/useAuthOverview.ts', from: '  }, [s.authenticated]);\n\n  useEffect(() => {\n    if (tick > 0)', to: '  }, [s.authenticated, tick]);\n\n  useEffect(() => {\n    if (tick > 0)' }],
      tests: U,
      expect: [/useAuthOverview/],
    },
  ],
} satisfies MutationBundle;
