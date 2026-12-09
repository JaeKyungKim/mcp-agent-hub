// 2a-1 ③ MCP 로그인 승인 화면(docs/DESIGN-auth-2a-1.md 5 절 · src/auth/oauth/{approve,new-browser}.ts) — 시험 test/auth-approve.test.ts.
// 지키는 것: 양식 = Origin + 1회용 토큰(그 진행) · 허용은 세션 + 승인된 기기 · 새 브라우저는 번호(틀리면 끝 · 그 세션만 받아 감 · 다른 사람 거절) ·
//   첫 기기 코드는 한 번 · 늦춤 · 거절은 코드 없이 · 이름 이스케이프 · 머리(Referrer-Policy · 허용 화면 form-action) · 자동 다시 그림은 세션을 안 늘린다 ·
//   늦은 승인 안내(11-10 — 번호 대기 = 늘 · 3분부터 경고 꼴 · 허용 화면 = 3분부터만) ·
//   허용 화면의 이름 · 종류(11-14 — 알려진 다리 이름 = 알아볼 이름 + 자기신고 이름 · ko · en · 루프백 콜백 = 로컬 앱 · 저장 · 기록 갈래 값 그대로).
// 돌리기 = npm run mutate -- approve-page
import type { MutationBundle } from './types';

const APPROVE = 'src/auth/oauth/approve.ts';
const NEW_BROWSER = 'src/auth/oauth/new-browser.ts';
const T = ['test/auth-approve.test.ts'];

export default {
  about: '2a-1 ③ 승인 화면 — 양식 지키기 · 세션 + 기기 · 번호 맞추기 · 첫 기기 코드 · 거절 · 이스케이프 · 머리 · 배경 GET',
  tests: T,
  mutations: [
    {
      id: 'AP1',
      name: '양식 Origin 을 안 본다',
      edits: [{ file: APPROVE, from: "  return typeof origin === 'string' && !!ctx && origin.toLowerCase() === ctx.origin.toLowerCase();", to: '  return !!ctx;' }],
      expect: [/Origin 없거나 다르면 403/],
    },
    {
      id: 'AP2',
      name: '양식 토큰을 쓰고도 안 지운다(두 번 받는다)',
      edits: [{ file: APPROVE, from: '  const v = formTokens.get(t);\n  formTokens.delete(t);\n', to: '  const v = formTokens.get(t);\n' }],
      expect: [/같은 양식 토큰 두 번/],
    },
    {
      id: 'AP3',
      name: '양식 토큰이 진행에 안 묶인다',
      edits: [{ file: APPROVE, from: ' && v.exp > now && v.pendingId === pendingId;', to: ' && v.exp > now;' }],
      expect: [/다른 진행의 토큰/],
    },
    {
      id: 'AP4',
      name: '새 브라우저도 곧바로 허용 화면(번호 맞추기 없음)',
      edits: [{ file: APPROVE, from: '    if (device) return send(res, 200, consentPage(p, now, live, lang), formActionFor(p.redirectUri));', to: '    if (device || live) return send(res, 200, consentPage(p, now, live, lang), formActionFor(p.redirectUri));' }],
      expect: [/두 자리 번호 대기/],
    },
    {
      id: 'AP5',
      name: '허용 POST 가 기기를 안 본다',
      edits: [{ file: APPROVE, from: '    if (!device) return seeOther(res, p);\n', to: '' }],
      expect: [/기기 쿠키 없이 허용/],
    },
    {
      id: 'AP6',
      name: '허용 POST 가 세션을 안 본다',
      edits: [{ file: APPROVE, from: '    if (!live) return seeOther(res, p);\n', to: '' }],
      expect: [/세션 없이도/],
    },
    {
      id: 'AP7',
      name: '틀린 번호도 허용(P8)',
      // 번호 맞추기 규칙은 짝짓기와 같은 함수 하나(number-match.ts · 묶음 G3) — 새 브라우저 길의 시험이 잡는다
      edits: [{ file: 'src/auth/oauth/number-match.ts', from: "  if (typeof d.number !== 'string' || d.number.trim() !== r.number) {", to: "  if (typeof d.number !== 'string') {" }],
      expect: [/번호가 틀리면/],
    },
    {
      id: 'AP8',
      name: '다른 사람이 허용할 수 있다',
      edits: [{ file: NEW_BROWSER, from: "  if (r.userId !== d.userId) return 'not_yours';\n", to: '' }],
      expect: [/다른 사람은 못 허용/],
    },
    {
      id: 'AP9',
      name: '같은 진행을 연 다른 세션이 남의 허용을 받아 간다',
      edits: [{ file: NEW_BROWSER, from: '  for (const r of requests.values()) if (r.pendingId === n.pendingId && r.sessionId === n.sessionId) return r;', to: '  for (const r of requests.values()) if (r.pendingId === n.pendingId) return r;' }],
      expect: [/그 세션의 브라우저만/],
    },
    {
      id: 'AP10',
      name: '거절된 번호 요청을 다시 대기로 그린다',
      edits: [{ file: APPROVE, from: "    if (br.state === 'denied') {", to: '    if (false) {' }],
      expect: [/번호가 틀리면/],
    },
    {
      id: 'AP11',
      name: '첫 기기 코드를 써도 안 바꾼다(한 번이 아니다)',
      edits: [{ file: APPROVE, from: '    rotateDeviceCode(); // 한 번 쓰면 새로(P3)\n', to: '' }],
      expect: [/코드는 새로/],
    },
    {
      id: 'AP12',
      name: '첫 기기 코드 늦춤이 없다',
      edits: [{ file: APPROVE, from: '    const wait = authSlowdown.waitMs(ip, now, direct);', to: '    const wait = 0;' }],
      expect: [/늦춘다/],
    },
    {
      id: 'AP13',
      name: '거절인데 코드를 준다',
      edits: [{ file: APPROVE, from: "      to = denyRedirect(p, 'access_denied', 'the user denied the request');", to: '      to = issueCode(p, { userId: live.user.id, deviceId: device.id }, now).redirectTo;' }],
      expect: [/거절 → error=access_denied/],
    },
    {
      id: 'AP14',
      name: '등록 이름을 이스케이프하지 않는다',
      edits: [{ file: APPROVE, from: ' : p.clientName ? esc(p.clientName) : T.noName;', to: ' : p.clientName ? p.clientName : T.noName;' }],
      expect: [/이름은 이스케이프/],
    },
    {
      id: 'AP15',
      name: '허용 화면 form-action 에 돌아갈 곳이 없다(크롬이 302 를 막는다)',
      edits: [{ file: APPROVE, from: '    if (device) return send(res, 200, consentPage(p, now, live, lang), formActionFor(p.redirectUri));', to: '    if (device) return send(res, 200, consentPage(p, now, live, lang));' }],
      expect: [/form-action 에 돌아갈 곳/],
    },
    {
      id: 'AP16',
      name: 'Referrer-Policy no-referrer(크롬이 Origin 을 null 로)',
      edits: [{ file: APPROVE, from: "    'referrer-policy': 'same-origin',\n    'x-content-type-options': 'nosniff',", to: "    'referrer-policy': 'no-referrer',\n    'x-content-type-options': 'nosniff'," }],
      expect: [/meta refresh 0/],
    },
    {
      id: 'AP17',
      name: '저절로 다시 그리는 GET 이 세션을 늘린다',
      edits: [
        {
          file: APPROVE,
          from: "    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now), { touch: false });\n    if (!live) return send(res, 200, loginPage(p, now, lang));",
          to: '    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now));\n    if (!live) return send(res, 200, loginPage(p, now, lang));',
        },
      ],
      expect: [/마지막 사용을 안 고친다/],
    },
    {
      id: 'AP18',
      name: '살아 있는 대시보드 로그인이면 6자리 없이 허용 화면(다시 승인 = 클릭만)',
      edits: [{ file: APPROVE, from: '    if (!sixDigitsOk(p, live, now)) return send(res, 200, sixDigitsPage(p, now, live, lang));\n', to: '' }],
      expect: [/6자리만 다시/],
    },
    {
      id: 'AP19',
      name: '허용이 6자리를 안 본다(6자리 화면의 양식으로 허용)',
      edits: [{ file: APPROVE, from: "    if (decision === 'allow' && !sixDigitsOk(p, live, now)) return seeOther(res, p);", to: '' }],
      expect: [/5분이 지나면 다시 묻는다/],
    },
    {
      id: 'AP20',
      name: '승인 화면의 로그인이 6자리를 진행에 안 적는다(로그인 뒤 또 묻는다)',
      edits: [{ file: APPROVE, from: '    if (reply.sessionId) markSixDigits(p.id, reply.sessionId);', to: '' }],
      expect: [/첫 기기 코드\(키 폴더\)/],
    },
    {
      id: 'AP21',
      name: '틀린 6자리도 통과',
      edits: [{ file: APPROVE, from: "    const reply = stepUpRequest(req, { code: field(req.body, 'code') }, mode, now, lang);\n    if (reply.status !== 200) {", to: "    const reply = stepUpRequest(req, { code: field(req.body, 'code') }, mode, now, lang);\n    if (false) {" }],
      expect: [/틀린 6자리 = 그 화면에 이유/],
    },
    {
      id: 'AP22',
      name: '6자리 다시가 진행에 안 적힌다(5분 창만 — 번호 대기가 길면 또 묻는다)',
      edits: [{ file: APPROVE, from: '    markSixDigits(p.id, live.session.id);\n    return seeOther(res, p);', to: '    return seeOther(res, p);' }],
      expect: [/진행 안에서 받은 6자리는 그 진행 동안 산다/],
    },
    {
      id: 'AP23',
      name: '첫 기기 코드가 6자리를 안 본다',
      edits: [{ file: APPROVE, from: '    if (!sixDigitsOk(p, live, now)) return seeOther(res, p); // 6자리 다시가 먼저(GET 이 그 화면)\n', to: '' }],
      expect: [/기기를 모두 회수하면 다시 코드 칸/],
    },
    {
      id: 'AP24',
      name: '늦음 판정이 늘 거짓(3분이 지나도 경고 없음 · 11-10)',
      edits: [{ file: APPROVE, from: 'const isLate = (p: PendingAuth, now: number) => now - p.createdAt >= LATE_LOGIN_MS;', to: 'const isLate = (p: PendingAuth, now: number) => false;' }],
      expect: [/늦은 승인 안내/],
    },
    {
      id: 'AP25',
      name: '늦음 판정이 늘 참(곧바로 온 허용 화면도 경고)',
      edits: [{ file: APPROVE, from: 'const isLate = (p: PendingAuth, now: number) => now - p.createdAt >= LATE_LOGIN_MS;', to: 'const isLate = (p: PendingAuth, now: number) => true;' }],
      expect: [/늦은 승인 안내/],
    },
    {
      id: 'AP26',
      name: '번호 대기 화면이 시작한 지 몇 분인지 · 경고 꼴을 안 말한다',
      edits: [
        { file: APPROVE, from: "<p class=\"${isLate(p, now) ? 'warn' : 'note'}\">", to: '<p class="note">' },
        { file: APPROVE, from: '`${since} · 로그인을 연 프로그램(Claude Code 등)은', to: '`로그인을 연 프로그램(Claude Code 등)은' },
      ],
      expect: [/늦은 승인 안내/],
    },
    {
      id: 'AP27',
      name: '허용 화면이 늦음을 안 알린다',
      edits: [{ file: APPROVE, from: '  const late = isLate(p, now)\n    ? ', to: '  const late = false\n    ? ' }],
      expect: [/늦은 승인 안내/],
    },
    // ── 11-14 작은 고침 ② — 허용 화면의 이름 · 종류(알려진 다리 이름 = 알아볼 이름 + 자기신고 이름 · 루프백 콜백 = 로컬 앱) ──
    {
      id: 'AP28',
      name: '옛 판 — 허용 화면 이름이 알려진 다리 표를 안 본다("MCP CLI Proxy" 그대로)',
      edits: [{ file: APPROVE, from: '  const name = known ? esc(known[lang]) : p.clientName ? esc(p.clientName) : T.noName;', to: '  const name = p.clientName ? esc(p.clientName) : T.noName;' }],
      expect: [/허용 화면의 이름/],
    },
    {
      id: 'AP29',
      name: '알아볼 이름 뒤에 등록한 이름(자기신고)이 빠진다',
      edits: [{ file: APPROVE, from: '  const kind = known && p.clientName ? `${T.kind(p.clientKind)} · ${T.selfName(esc(p.clientName))}` : T.kind(p.clientKind);', to: '  const kind = T.kind(p.clientKind);' }],
      expect: [/허용 화면의 이름/],
    },
    {
      id: 'AP30',
      name: '모르는 이름에도 자기신고 표시를 붙인다',
      edits: [{ file: APPROVE, from: '  const kind = known && p.clientName ? `', to: '  const kind = p.clientName ? `' }],
      expect: [/이름은 이스케이프/],
    },
    {
      id: 'AP31',
      name: '영어 허용 화면에 한국어 알아볼 이름',
      edits: [{ file: APPROVE, from: 'esc(known[lang])', to: 'esc(known.ko)' }],
      expect: [/허용 화면의 이름/],
    },
    {
      id: 'AP32',
      name: '루프백 콜백 꼬리가 다시 터미널이라 단정한다(ko — 옛 글)',
      edits: [{ file: APPROVE, from: "k === 'cli' ? '로컬 앱(터미널 · 데스크톱 다리)'", to: "k === 'cli' ? 'CLI(터미널)'" }],
      expect: [/허용 화면의 이름/, /이름은 이스케이프/],
    },
    {
      id: 'AP33',
      name: '루프백 콜백 꼬리가 다시 터미널이라 단정한다(en — 옛 글)',
      edits: [{ file: APPROVE, from: "k === 'cli' ? 'local app (terminal · desktop bridge)'", to: "k === 'cli' ? 'CLI (terminal)'" }],
      expect: [/허용 화면의 이름/],
    },
  ],
} satisfies MutationBundle;
