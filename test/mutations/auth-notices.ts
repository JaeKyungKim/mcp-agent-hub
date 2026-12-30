// 2a-2 ⑤ 경고판 · 에이전트를 거치는 알림(docs/DESIGN-auth-2a-2.md 10 절 · Q7 · 2a 9-2).
// 지키는 것: 표 = 같은 종류 · 대상은 열린 것 하나(충돌은 조용히) · 글(제어 문자 · 300 코드포인트 · 서로게이트) · 풀림은 그 종류 × 대상의 열린 것만 ·
//   확인은 열린 것만(누가 앞 12자) · 경고판 하루 · 던지지 않는다 /
//   싣기 = 인증된 세션(OAuth · 기기 토큰)만 · high 만 · 세션당 한 번 · 오래된 것부터 · 실패 응답(err · isError) 제외 · 한도 · 둘째 덩어리 ·
//   extra 자리 · 사슬 맨 안쪽 · 세션 정리 · 던지지 않는다 /
//   싣는 대상(P · 11-24 소유자 "네, 표대로" · DELIVER_RULE) = 끝 임박은 그 로그인(client · device)만 · 끝남 · 안 돌아옴 · 막힌 연결은 아무도 ·
//   보안 셋 · 새 기기 요청은 모두 · 표에 없는 종류는 아무도 /
//   쓸기 = 끝 1시간 · 끝 시각으로 끝난 것만 · 다시 로그인 = 풀림 · 임박 → 끝 잇기 · 기기 토큰 기한 · 회수 = 풀림 · 새 기기 요청 풀림 ·
//   기동 10분 뒤 · 기동 뒤 부름 = 아님 · 풀림 · 클라이언트를 가린다 · 시작 /
//   생기는 자리 = 새 브라우저 · S1(주소 끝자리) · 스크립트 · 짝짓기 · 받는 표(가족) · 재사용 · 기기 토큰 다른 주소 · 문이 클라이언트를 넘김 /
//   REST = 개요 notices · open 판정 · 확인 기록 · 409 · TOTP 다시 없음 /
//   11-07 F2(W14 ~ W16) 끝 임박 글이 상한 · 쉬는 끝을 가린다 · 연장 안내 · 쉬어서 끝난 것도 고른다.
// 돌리기 = npm run mutate -- auth-notices
import type { MutationBundle } from './types';

const N = 'src/auth/notices.ts';
const L = 'src/tools/notice-layer.ts';
const SW = 'src/auth/notice-sweep.ts';
const REG = 'src/tools/registry.ts';
const INDEX = 'src/index.ts';
const NB = 'src/auth/oauth/new-browser.ts';
const S1 = 'src/auth/agent-two-devices.ts';
const WARN = 'src/auth/script-warn.ts';
const PAIR = 'src/auth/oauth/pair-api.ts';
const PICKAPI = 'src/auth/oauth/script-pickup-api.ts';
const PICK = 'src/auth/oauth/script-pickup.ts';
const PROV = 'src/auth/oauth/provider.ts';
const GATE = 'src/auth/mcp-gate.ts';
const DASH = 'src/auth/oauth/dashboard.ts';
const ACCESS = 'src/auth/access.ts';
const T = ['test/auth-notices.test.ts'];

const DELIVER_TO = "const DELIVER_TO: ReadonlySet<string> = new Set(['oauth', 'device']);";
const PICK_FILTER = "return openNotices().filter((n) => n.severity === 'high' && !seen?.has(n.id) && ruleAllows(n, login) && !signedInAgain(n));";
const OVERVIEW = 'notices: boardNotices(t).map((n): NoticeView => {';
const BOARD_OPEN = '      const open = !n.resolvedAt && !n.ackedAt;';

export default {
  about: '2a-2 ⑤ 경고판 · 알림(표 하나씩 · 풀림 · 확인 · 싣기 = 인증된 세션 · 둘째 덩어리 · 한 번 · 한도 · 쓸기 · 생기는 자리 · REST)',
  tests: T,
  mutations: [
    // ── 표 ─────────────────────────────────────────
    { id: 'N1', name: '충돌을 조용히 넘기지 않는다(되풀이가 실패 줄이 된다)', edits: [{ file: N, from: '.values(row).onConflictDoNothing().run();', to: '.values(row).run();' }] },
    { id: 'N2', name: '글 상한 300 → 3000', edits: [{ file: N, from: 'export const NOTICE_TEXT_MAX = 300;', to: 'export const NOTICE_TEXT_MAX = 3000;' }] },
    {
      id: 'N3',
      name: '제어 문자를 그대로 둔다',
      edits: [{ file: N, from: "  const t = String(s ?? '')\n    .replace(/\\p{Cc}+/gu, ' ')\n    .trim();", to: "  const t = String(s ?? '')\n    .trim();" }],
    },
    { id: 'N4', name: '코드 단위로 자른다(서로게이트를 가른다)', edits: [{ file: N, from: '  const cps = Array.from(t);', to: "  const cps = t.split('');" }] },
    {
      id: 'N5',
      name: '풀기가 확인한 것도 푼다',
      edits: [
        {
          file: N,
          from: '          isNull(hubNotices.resolvedAt),\n          isNull(hubNotices.ackedAt),\n        ),\n      )\n      .run();',
          to: '          isNull(hubNotices.resolvedAt),\n        ),\n      )\n      .run();',
        },
      ],
    },
    { id: 'N6', name: '풀기가 대상을 안 가린다', edits: [{ file: N, from: '          eq(hubNotices.targetRef, ref),\n', to: '' }] },
    {
      id: 'N7',
      name: '확인이 풀린 것도 확인한다',
      edits: [
        {
          file: N,
          from: '.where(and(eq(hubNotices.id, id), isNull(hubNotices.resolvedAt), isNull(hubNotices.ackedAt)))',
          to: '.where(and(eq(hubNotices.id, id), isNull(hubNotices.ackedAt)))',
        },
      ],
    },
    { id: 'N8', name: '확인한 세션 id 를 안 줄인다', edits: [{ file: N, from: 'ackedBy: by.slice(0, 12) })', to: 'ackedBy: by })' }] },
    { id: 'N9', name: '경고판의 닫힌 것 = 이레', edits: [{ file: N, from: 'export const BOARD_CLOSED_MS = 24 * 60 * 60 * 1000;', to: 'export const BOARD_CLOSED_MS = 7 * 24 * 60 * 60 * 1000;' }] },
    { id: 'N10', name: '열린 것 고르기가 새것부터', edits: [{ file: N, from: '.orderBy(hubNotices.createdAt, hubNotices.id)', to: '.orderBy(desc(hubNotices.createdAt), hubNotices.id)' }] },
    {
      id: 'N11',
      name: '열기가 던진다(삼키지 않음)',
      edits: [
        {
          file: N,
          from: '  } catch (e) {\n    log(EV.auth.noticeFailed, { what: `raise ${n.kind}`, message: errorMessage(e) });\n    return null;\n  }',
          to: '  } finally {\n    // 돌연변이 — 삼키지 않음\n  }',
        },
      ],
    },
    // ── 싣기 고르기 ─────────────────────────────────
    { id: 'D1', name: '스크립트 세션에도 싣는다', edits: [{ file: N, from: DELIVER_TO, to: "const DELIVER_TO: ReadonlySet<string> = new Set(['oauth', 'device', 'script']);" }] },
    { id: 'D2', name: '기기 토큰 세션에는 안 싣는다', edits: [{ file: N, from: DELIVER_TO, to: "const DELIVER_TO: ReadonlySet<string> = new Set(['oauth']);" }] },
    { id: 'D3', name: 'info 도 싣는다', edits: [{ file: N, from: PICK_FILTER, to: 'return openNotices().filter((n) => !seen?.has(n.id) && ruleAllows(n, login) && !signedInAgain(n));' }] },
    { id: 'D4', name: '세션당 한 번을 안 본다', edits: [{ file: N, from: PICK_FILTER, to: "return openNotices().filter((n) => n.severity === 'high' && ruleAllows(n, login) && !signedInAgain(n));" }] },
    // ── 싣는 대상 — 종류마다(11-24 소유자 "네, 표대로" · DELIVER_RULE) ──
    {
      id: 'P1',
      name: '대상 규칙을 안 본다(옛 동작 — 인증된 세션 모두에 모든 종류)',
      edits: [{ file: N, from: PICK_FILTER, to: "return openNotices().filter((n) => n.severity === 'high' && !seen?.has(n.id));" }],
      expect: [/끝 임박 · 대상 client/, /끝 임박 · 대상 device/, /아무에게도 안 싣는다/],
    },
    {
      id: 'P2',
      name: '당사자 판정의 client 와 device 를 바꾼다',
      edits: [
        {
          file: N,
          from: "  if (n.targetKind === 'client') return login.kind === 'oauth' && login.clientId === n.targetRef;\n  if (n.targetKind === 'device') return login.kind === 'device' && login.deviceTokenId === n.targetRef;",
          to: "  if (n.targetKind === 'client') return login.kind === 'device' && login.deviceTokenId === n.targetRef;\n  if (n.targetKind === 'device') return login.kind === 'oauth' && login.clientId === n.targetRef;",
        },
      ],
      expect: [/끝 임박 · 대상 client/, /끝 임박 · 대상 device/],
    },
    {
      id: 'P3',
      name: "'none' 종류를 싣는다(규칙 함수의 끝이 true)",
      edits: [{ file: N, from: "  if (rule === 'party') return partyOf(n, login);\n  return false;", to: "  if (rule === 'party') return partyOf(n, login);\n  return true;" }],
      expect: [/아무에게도 안 싣는다/, /표에 없는 종류/],
    },
    {
      id: 'P4',
      name: '보안 종류(재사용 · 다른 주소 · S1)를 당사자만으로',
      edits: [{ file: N, from: "  reuse: 'all',\n  other_ip: 'all',\n  agent_two_devices: 'all',", to: "  reuse: 'party',\n  other_ip: 'party',\n  agent_two_devices: 'party'," }],
      expect: [/재사용 · 다른 주소 · S1 · 새 기기 요청 = 인증된 세션 모두/],
    },
    {
      id: 'P5',
      name: '끝 임박을 모두에게(11-24 전 혼란)',
      edits: [{ file: N, from: "  ending_soon: 'party',", to: "  ending_soon: 'all'," }],
      expect: [/끝 임박 · 대상 client/, /끝 임박 · 대상 device/],
    },
    { id: 'P6', name: '로그인 끝을 모두에게', edits: [{ file: N, from: "  login_ended: 'none',", to: "  login_ended: 'all'," }], expect: [/아무에게도 안 싣는다/] },
    { id: 'P7', name: '로그인 끝을 당사자에게(이미 닫힌 세션 대신 같은 클라이언트의 새 세션)', edits: [{ file: N, from: "  login_ended: 'none',", to: "  login_ended: 'party'," }], expect: [/아무에게도 안 싣는다/] },
    { id: 'P8', name: '기동 뒤 안 돌아옴을 모두에게', edits: [{ file: N, from: "  not_returned: 'none',", to: "  not_returned: 'all'," }], expect: [/아무에게도 안 싣는다/] },
    { id: 'P9', name: '막힌 연결을 모두에게', edits: [{ file: N, from: "  blocked_conn: 'none',", to: "  blocked_conn: 'all'," }], expect: [/아무에게도 안 싣는다/] },
    { id: 'P10', name: '새 기기 요청을 당사자만으로(대상 all = 아무도)', edits: [{ file: N, from: "  new_device: 'all',", to: "  new_device: 'party'," }], expect: [/새 기기 요청 = 인증된 세션 모두/] },
    {
      id: 'P11',
      name: '표에 없는 종류를 모두에게',
      edits: [{ file: N, from: "DELIVER_RULE[n.kind as NoticeKind] : 'none';", to: "DELIVER_RULE[n.kind as NoticeKind] : 'all';" }],
      expect: [/표에 없는 종류/],
    },
    {
      id: 'P12',
      name: 'every agent goes on hearing of a token used twice after that device has signed in again',
      edits: [{ file: N, from: PICK_FILTER, to: PICK_FILTER.replace(' && !signedInAgain(n)', '') }],
      expect: [/until that device has signed in again/],
    },
    {
      id: 'P13',
      name: 'a login from before the notice counts as signing in again',
      edits: [{ file: N, from: 'newest.startedAt > n.createdAt && ', to: '' }],
      expect: [/until that device has signed in again/],
    },
    {
      id: 'P14',
      name: 'nobody hears that the new token was used twice as well',
      edits: [{ file: N, from: " && newest.endReason !== 'reuse'", to: '' }],
      expect: [/until that device has signed in again/],
    },
    // ── 싣기 층 ─────────────────────────────────────
    { id: 'L1', name: '툴 오류 봉투에도 싣는다', edits: [{ file: L, from: '    if (toolErrorCode(r) !== null) return res;\n', to: '' }] },
    { id: 'L2', name: 'isError 에도 싣는다', edits: [{ file: L, from: 'r.isError === true || ', to: '' }] },
    { id: 'L3', name: '한도를 안 본다', edits: [{ file: L, from: '      if (size + noticeBlock([...chosen, n]).length > limit) break;\n', to: '' }] },
    {
      id: 'L4',
      name: '첫 덩어리에 붙인다(둘째 덩어리 아님)',
      edits: [
        {
          file: L,
          from: "    return { ...r, content: [...r.content, { type: 'text', text: noticeBlock(chosen) }] };",
          to: "    return { ...r, content: [{ type: 'text', text: `${r.content[0]?.text ?? ''}\\n${noticeBlock(chosen)}` }] };",
        },
      ],
    },
    { id: 'L5', name: '실은 것을 안 적는다', edits: [{ file: L, from: '    markNoticesDelivered(sid, ids);\n', to: '' }] },
    { id: 'L6', name: 'extra 를 첫 인자에서 읽는다', edits: [{ file: L, from: 'const extra = (hasArgs ? a[1] : a[0]) as', to: 'const extra = a[0] as' }] },
    {
      id: 'L7',
      name: '싣기가 던진다(삼키지 않음)',
      edits: [
        {
          file: L,
          from: "  } catch (e) {\n    log(EV.auth.noticeFailed, { what: 'deliver', message: errorMessage(e) });\n    return res;\n  }",
          to: '  } finally {\n    // 돌연변이 — 삼키지 않음\n  }',
        },
      ],
    },
    { id: 'L8', name: '등록 사슬에서 층이 빠진다', edits: [{ file: REG, from: 'withStrictArgs(withHubNotices(withAgentReads(capture)))', to: 'withStrictArgs(withAgentReads(capture))' }] },
    {
      id: 'L9',
      name: '세션 정리에서 실은 기억을 안 지운다',
      edits: [{ file: INDEX, from: '  forgetSessionNotices(sid); // 그 세션에 실은 허브 알림', to: '  // 돌연변이 — 빠짐 · 그 세션에 실은 허브 알림' }],
    },
    // ── 쓸기 ────────────────────────────────────────
    { id: 'W1', name: '쓸기를 시작하지 않는다', edits: [{ file: INDEX, from: '  startNoticeSweeper();\n', to: '' }] },
    { id: 'W2', name: '끝 임박 문턱 2시간', edits: [{ file: SW, from: 'if (end - now <= FAMILY_WARN_MS)', to: 'if (end - now <= 2 * FAMILY_WARN_MS)' }] },
    { id: 'W3', name: '회수 · 재사용으로 끝난 것도 login_ended', edits: [{ file: SW, from: 'if (!last.endedAt && now - end <= LOGIN_ENDED_LOOKBACK_MS)', to: 'if (now - end <= LOGIN_ENDED_LOOKBACK_MS)' }] },
    {
      id: 'W4',
      name: '다시 로그인해도 login_ended 를 안 푼다',
      edits: [{ file: SW, from: "      clear(c, ['login_ended'], target);\n      const top = latest(live);", to: '      const top = latest(live);' }],
    },
    { id: 'W5', name: '다시 로그인해도 ending_soon 을 안 푼다', edits: [{ file: SW, from: "      else clear(c, ['ending_soon'], target);\n      continue;", to: '      continue;' }] },
    { id: 'W6', name: '끝나도 ending_soon 을 안 푼다', edits: [{ file: SW, from: "    clear(c, ['ending_soon', 'not_returned'], target);\n    const last", to: '    const last' }] },
    {
      id: 'W7',
      name: '기기 토큰 기한이 지나도 안 낸다',
      edits: [{ file: SW, from: "      if (now - exp <= LOGIN_ENDED_LOOKBACK_MS) ensure(c, 'login_ended', target, { createdFrom: exp }, () => noticeText.deviceEnded(deviceLabel(t.id), exp));\n", to: '' }],
    },
    {
      id: 'W8',
      name: '기기 토큰 회수를 안 푼다',
      edits: [{ file: SW, from: "    if (t.revokedAt) {\n      clear(c, ['ending_soon', 'login_ended', 'not_returned'], target);\n      continue;\n    }", to: '    if (t.revokedAt) {\n      continue;\n    }' }],
    },
    { id: 'W9', name: '새 기기 요청이 없어도 안 푼다', edits: [{ file: SW, from: "  else clear(c, ['new_device'], ALL);", to: '' }] },
    { id: 'W10', name: '기동 뒤 부른 것도 not_returned', edits: [{ file: SW, from: 'if (before && !after && live)', to: 'if (before && live)' }] },
    { id: 'W11', name: '기동 10분을 안 기다린다', edits: [{ file: SW, from: '  if (notReturnedDone || now - bootAt < BOOT_RETURN_DELAY_MS) return;', to: '  if (notReturnedDone) return;' }] },
    {
      id: 'W12',
      name: '기동 뒤 불러도 not_returned 를 안 푼다',
      edits: [{ file: SW, from: "    if (c.open.has(keyOf('not_returned', target)) && calledSinceBoot(target, boot)) clear(c, ['not_returned'], target);\n", to: '' }],
    },
    {
      id: 'W13',
      name: '기동 뒤 부름이 클라이언트를 안 가린다',
      edits: [{ file: SW, from: '.where(and(eq(oauthFamilies.clientId, target.ref), gte(oauthFamilies.lastCallAt, boot)))', to: '.where(gte(oauthFamilies.lastCallAt, boot))' }],
    },
    // ── 생기는 자리 ─────────────────────────────────
    {
      id: 'R1',
      name: '새 브라우저 요청이 바로 안 연다',
      edits: [{ file: NB, from: "  if (!raiseNotice({ kind: 'new_device', target: ALL, text: noticeText.newDevice() }, new Date(now))) notifyAuthChanged();\n", to: '  notifyAuthChanged();\n' }],
    },
    {
      id: 'R2',
      name: 'S1 알림을 안 연다',
      edits: [
        {
          file: S1,
          from: "    raiseNotice({ kind: 'agent_two_devices', target: { kind: 'agent', ref: agent }, text: noticeText.agentTwoDevices(agent, nowText, shortBefore) }, now);\n",
          to: '',
        },
      ],
    },
    { id: 'R3', name: 'S1 글에 전체 주소', edits: [{ file: S1, from: "const shortBefore = beforeTexts.join(', ');", to: 'const shortBefore = before;' }] },
    {
      id: 'R4',
      name: '스크립트 토큰 다른 주소 알림을 안 연다',
      edits: [
        {
          file: WARN,
          from: "    raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: t.clientId }, text: noticeText.scriptOtherIp(clientLabel(t.clientId), t.issuedIp, ip) }, now);",
          to: '    void 0;',
        },
      ],
    },
    {
      id: 'R5',
      name: '짝짓기 다른 주소 알림을 안 연다',
      edits: [{ file: PAIR, from: "      raiseNotice({ kind: 'other_ip', target: { kind: 'device', ref: p.req.id }, text: noticeText.pairOtherIp(p.req.name, p.req.ip, ip) }, new Date(now));\n", to: '' }],
    },
    {
      id: 'R6',
      name: '받는 표 다른 주소 알림을 안 연다',
      edits: [
        {
          file: PICKAPI,
          from: "        raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: clientId }, text: noticeText.pickupOtherIp(clientLabel(clientId), c.boundIp, ip) }, now);",
          to: '        void 0;',
        },
      ],
    },
    { id: 'R7', name: '받는 표 거절이 가족을 안 넘긴다', edits: [{ file: PICK, from: 'boundIp: p.ip, familyId: p.familyId }', to: "boundIp: p.ip, familyId: '' }" }] },
    {
      id: 'R8',
      name: '재사용 알림을 안 연다',
      edits: [{ file: PROV, from: "      raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: client.client_id }, text: noticeText.reuse(clientLabel(client.client_id)) }, new Date(now));\n", to: '' }],
    },
    {
      id: 'R9',
      name: '기기 토큰 다른 주소 알림을 안 연다',
      edits: [
        {
          file: GATE,
          from: "    raiseNotice({ kind: 'other_ip', target: { kind: 'device', ref: tok }, text: noticeText.deviceOtherIp(deviceLabel(tok), v.otherIp.boundIp, ip) }, now);",
          to: '    void tok;',
        },
      ],
    },
    {
      id: 'R10',
      name: '문이 스크립트 토큰의 클라이언트를 안 넘긴다',
      edits: [
        {
          file: GATE,
          from: 'noteScriptOtherIp({ tokenId: v.auth.tokenId, issuedIp: v.auth.issuedIp, clientId: v.auth.clientId }',
          to: 'noteScriptOtherIp({ tokenId: v.auth.tokenId, issuedIp: v.auth.issuedIp }',
        },
      ],
    },
    // ── REST ────────────────────────────────────────
    { id: 'E1', name: '개요에 notices 가 비었다', edits: [{ file: DASH, from: OVERVIEW, to: 'notices: boardNotices(t).slice(0, 0).map((n): NoticeView => {' }] },
    { id: 'E2', name: '개요의 open 이 풀림을 안 본다', edits: [{ file: DASH, from: BOARD_OPEN, to: '      const open = !n.ackedAt;' }] },
    {
      id: 'E6',
      name: 'the board says that agents hear of every open notice',
      edits: [{ file: DASH, from: 'toAgents: open && goesToAgents(n)', to: 'toAgents: open' }],
      expect: [/whether agents are to hear of it/],
    },
    {
      id: 'E7',
      name: 'the board says that agents hear of one that is over',
      edits: [{ file: DASH, from: 'toAgents: open && goesToAgents(n)', to: 'toAgents: goesToAgents(n)' }],
      expect: [/whether agents are to hear of it/],
    },
    { id: 'E3', name: '확인 기록(auth_events)을 안 남긴다', edits: [{ file: DASH, from: "  note(live, req, 'notice_acked', `${id} kind=${r.notice.kind}`, now);\n", to: '' }] },
    { id: 'E4', name: '닫힌 알림 확인이 404', edits: [{ file: DASH, from: "err(409, 'already_closed'", to: "err(404, 'already_closed'" }] },
    {
      id: 'E5',
      name: '확인에 TOTP 다시를 요구한다',
      edits: [{ file: ACCESS, from: "    today: ['session'],\n    note: '경고판 알림 확인", to: "    today: ['session', 'step_up'],\n    note: '경고판 알림 확인" }],
    },
    {
      id: 'W14',
      name: '끝 임박 글이 상한을 못 가린다(늘 연장 안내)',
      edits: [{ file: SW, from: 'noticeText.endingSoon(clientLabel(clientId), end, familyAtCap(top))', to: 'noticeText.endingSoon(clientLabel(clientId), end, false)' }],
      expect: [/11-07 F2 — 끝 임박은 새 끝을 따른다/],
    },
    {
      id: 'W15',
      name: '쉬어서 끝나는 끝 임박 글에 [연장] 안내가 없다',
      edits: [{ file: N, from: '이으려면 사람이 대시보드 접속 기기 탭에서 [연장]합니다', to: '미리 다시 로그인하려면 사람이 그 기기에서 /mcp' }],
      expect: [/11-07 F2 — 끝 임박은 새 끝을 따른다/],
    },
    {
      id: 'W16',
      name: '쉬어서 끝난 로그인을 못 고른다(끝 칸으로만 고름)',
      edits: [{ file: SW, from: '.where(or(gte(oauthFamilies.absoluteAt, since), gte(oauthFamilies.endedAt, since)))', to: '.where(gte(oauthFamilies.endedAt, since))' }],
      expect: [/쉬어서 끝난 로그인도 login_ended/],
    },
  ],
} satisfies MutationBundle;
