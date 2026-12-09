// 2a-2 ④ 파일 1회용 주소 = 로그인에 묶기 · S1(에이전트 ID ↔ 기기 경고) · callerOf 의 거르기 칸 · register_agent 속도 제한
//   (docs/DESIGN-auth-2a-2.md 7 · 8 · 9 절 · Q5 · Q6).
// 지키는 것: 주는 곳 셋이 세션의 로그인을 적는다(OAuth · 스크립트 = 가족 · 기기 = 그 토큰 · 인증 없음 · 운영 = 없음) · 쓰는 곳(이어받기 포함)이
//   끝난 로그인을 **만료와 같은 응답**으로 거절하고 까닭은 로그에만 · 가족 · 기기 토큰 각각의 끝 판정 /
//   S1 = 다른 기기 키만 경고(같은 클라이언트의 새 가족 0 · 인증 없음 · 운영 0 · 조용히) · 기록 + 줄 · 이름의 제어 문자 · 던지지 않는다 ·
//   세션 POST 길에서 부른다 · callerOf 가 list_reports 의 거르기 칸을 호출자로 안 읽는다 /
//   등록 제한 = 정한 수 · 키(기기 키 › 주소) · 새 ID · 다시 등록 창이 따로 · 허브 PC 직접은 세기만 · 세션 없는 부름은 대상 아님 ·
//   지운 ID 는 안 센다 · 올림 · 오류 코드 · 경고 줄.
// 돌리기 = npm run mutate -- file-bind-s1-limit
import type { MutationBundle } from './types';

const STORE = 'src/files/store.ts';
const ROUTE = 'src/api/routes/files.ts';
const TOOL = 'src/tools/files.ts';
const SAUTH = 'src/mcp/session-auth.ts';
const S1 = 'src/auth/agent-two-devices.ts';
const INDEX = 'src/index.ts';
const IDENT = 'src/mcp/session-identity.ts';
const LIMIT = 'src/auth/register-limit.ts';
const REG = 'src/tools/register-agent.ts';
const FB = ['test/auth-file-bind.test.ts'];
const S = ['test/auth-s1.test.ts'];
const RL = ['test/register-limit.test.ts'];

export default {
  about: '2a-2 ④ 파일 주소 로그인 묶기(만료와 같은 응답) · S1 경고(다른 기기만 · 조용히 · 던지지 않음) · callerOf 거르기 칸 · register_agent 속도 제한(기기 키 › 주소 · 허브 PC 세기만)',
  tests: [...FB, ...S, ...RL],
  mutations: [
    // ── 파일 주소 묶기 ─────────────────────────────
    {
      id: 'B1',
      name: '새 파일 올리기 주소에 로그인을 안 적는다',
      edits: [
        {
          file: STORE,
          from: "          ...boundTo(opts.login),\n        })\n        .run();\n    },\n    { behavior: 'immediate' },\n  );\n  return {\n    file: getFile",
          to: "        })\n        .run();\n    },\n    { behavior: 'immediate' },\n  );\n  return {\n    file: getFile",
        },
      ],
      tests: FB,
      expect: [/OAuth 세션이 받은 올리기 주소/],
    },
    {
      id: 'B2',
      name: '새 판 올리기 주소에 로그인을 안 적는다',
      edits: [
        {
          file: STORE,
          from: "          ...boundTo(opts.login),\n        })\n        .run();\n    },\n    { behavior: 'immediate' },\n  );\n  return {\n    version: db",
          to: "        })\n        .run();\n    },\n    { behavior: 'immediate' },\n  );\n  return {\n    version: db",
        },
      ],
      tests: FB,
      expect: [/새 판\(request_file_update\)도 묶인다/],
    },
    {
      id: 'B3',
      name: '받기 주소에 로그인을 안 적는다',
      edits: [{ file: STORE, from: '      expiresAt,\n      ...boundTo(login),\n', to: '      expiresAt,\n' }],
      tests: FB,
      expect: [/기기 토큰 세션이 받은 받기 주소/, /이어받기도/],
    },
    {
      id: 'B4',
      name: '쓸 때 로그인을 안 본다(첫 사용)',
      edits: [{ file: STORE, from: '      const ended = issuedLoginEnded(t, now);\n', to: "      const ended = '';\n" }],
      tests: FB,
      expect: [/가족이 끝나면 이미 나간 올리기 주소도 거절/, /기기 토큰 세션이 받은 받기 주소/],
    },
    {
      id: 'B5',
      name: '이어받기는 로그인을 안 본다',
      edits: [{ file: STORE, from: '  if (bound && issuedLoginEnded(bound, now)) return', to: '  if (false && bound && issuedLoginEnded(bound, now)) return' }],
      tests: FB,
      expect: [/이어받기도/],
    },
    {
      id: 'B6',
      name: '가족 끝을 안 본다(줄이 있기만 하면 산 것으로)',
      edits: [{ file: STORE, from: '    if (!f || !familyLive(f, new Date(now))) return t.familyId;', to: '    if (!f) return t.familyId;' }],
      tests: FB,
      expect: [/가족이 끝나면 이미 나간 올리기 주소도 거절/, /이어받기도/],
    },
    {
      id: 'B7',
      name: '기기 토큰 회수 · 만료를 안 본다',
      edits: [{ file: STORE, from: '    if (!d || deviceTokenEnded(d, new Date(now))) return t.deviceTokenId;', to: '    if (!d) return t.deviceTokenId;' }],
      tests: FB,
      expect: [/기기 토큰 세션이 받은 받기 주소/],
    },
    {
      id: 'B8',
      name: '끝난 로그인을 만료와 다른 응답으로(까닭이 클라이언트에 샌다)',
      edits: [
        {
          file: STORE,
          from: "        return { ...expiredRefusal(), why: 'login_ended', versionId: t.versionId,",
          to: "        return { ...refuse(401, 'login_ended', '로그인이 끝났습니다 — 다시 로그인하세요.'), why: 'login_ended', versionId: t.versionId,",
        },
      ],
      tests: FB,
      expect: [/가족이 끝나면 이미 나간 올리기 주소도 거절/],
    },
    {
      id: 'B9',
      name: '올리기 거절의 까닭을 로그에 안 남긴다',
      edits: [{ file: ROUTE, from: '      if (t.why) log(EV.files.uploadRefused,', to: '      if (false) log(EV.files.uploadRefused,' }],
      tests: FB,
      expect: [/가족이 끝나면 이미 나간 올리기 주소도 거절/],
    },
    {
      id: 'B10',
      name: '끝난 로그인 거절에 까닭(why)을 안 싣는다',
      edits: [
        {
          file: STORE,
          from: "why: 'login_ended', versionId: t.versionId, ...(v ? { fileId: v.fileId } : {}) };",
          to: 'versionId: t.versionId, ...(v ? { fileId: v.fileId } : {}) };',
        },
      ],
      tests: FB,
      expect: [/가족이 끝나면 이미 나간 올리기 주소도 거절/, /기기 토큰 세션이 받은 받기 주소/],
    },
    {
      id: 'B11',
      name: '스크립트 토큰 세션을 묶지 않는다(OAuth 만 가족)',
      edits: [
        {
          file: SAUTH,
          from: "const family = (a?.kind === 'oauth' || a?.kind === 'script') && a.familyId ? a.familyId : null;",
          to: "const family = a?.kind === 'oauth' && a.familyId ? a.familyId : null;",
        },
      ],
      tests: FB,
      expect: [/loginRefOf/, /스크립트 토큰 세션 = 그 가족/],
    },
    {
      id: 'B12',
      name: '툴이 세션의 로그인을 안 읽는다',
      edits: [{ file: TOOL, from: '  return loginRefOf(resolvePrincipal({ sessionId: extra?.sessionId }).login);', to: '  return loginRefOf(undefined);' }],
      tests: FB,
      expect: [/OAuth 세션이 받은 올리기 주소/],
    },
    // ── S1 ─────────────────────────────
    {
      id: 'S1',
      name: '다른 기기가 없어도 깨어나면 경고',
      edits: [{ file: S1, from: '    if (!seen.woke || seen.others.length === 0) return false;', to: '    if (!seen.woke) return false;' }],
      tests: S,
      expect: [/같은 클라이언트의 새 가족/],
    },
    {
      id: 'S2',
      name: '기기 키가 없는 세션(인증 없음 · 운영)도 센다',
      edits: [{ file: S1, from: '    if (!login || !key) return false;', to: '    if (!login) return false;' }],
      tests: S,
      expect: [/인증 없음 · 운영/],
    },
    {
      id: 'S3',
      name: 'auth_events 에 안 남긴다',
      edits: [{ file: S1, from: '    recordAuthEvent(\n', to: '    ((..._a: unknown[]) => undefined)(\n' }],
      tests: S,
      expect: [/다른 클라이언트 = 기록 하나/],
    },
    {
      id: 'S4',
      name: '경고 줄을 안 찍는다',
      edits: [{ file: S1, from: '    log(EV.auth.agentTwoDevices,', to: '    void (EV.auth.agentTwoDevices,' }],
      tests: S,
      expect: [/다른 클라이언트 = 기록 하나/],
    },
    {
      id: 'S5',
      name: '자기신고 이름의 제어 문자를 그대로 싣는다',
      edits: [{ file: S1, from: "s.replace(/\\p{Cc}+/gu, ' ').slice(0, max)", to: 's.slice(0, max)' }],
      tests: S,
      expect: [/제어 문자/],
    },
    {
      id: 'S6',
      name: '기록이 실패하면 던진다(툴 호출이 깨진다)',
      edits: [
        {
          file: S1,
          from: '    log(EV.auth.agentSeenFailed, { agent: oneLine(agentId, 200), message: errorMessage(e) });\n    return false;',
          to: '    throw e;',
        },
      ],
      tests: S,
      expect: [/던지지 않는다/],
    },
    {
      id: 'S7',
      name: '세션 POST 길이 S1 을 안 부른다',
      edits: [{ file: INDEX, from: '        noteAgentCaller(sessionId, callerOf(msg)); //', to: '        //' }],
      tests: S,
      expect: [/세션 POST 길이 부른다/],
    },
    {
      id: 'S8',
      name: 'initialize 때 허브 PC 직접을 안 적는다',
      edits: [{ file: INDEX, from: 'sessionAuthFrom(auth, ip, hubPcDirect(req), clientPeek.name)', to: 'sessionAuthFrom(auth, ip, false, clientPeek.name)' }],
      tests: S,
      expect: [/세션 POST 길이 부른다/],
    },
    {
      id: 'C1',
      name: 'callerOf 가 list_reports 의 거르기 칸을 호출자로 읽는다(옛 동작)',
      edits: [{ file: IDENT, from: "  if (typeof params?.name === 'string' && FILTER_ONLY_TOOLS.has(params.name)) return undefined;\n", to: '' }],
      tests: S,
      expect: [/list_reports 의 from_agent_id = 거르기/, /남의 리포트를 걸러도/],
    },
    // ── register_agent 속도 제한 ─────────────────────────────
    {
      id: 'L1',
      name: '새 ID 상한 10 → 11',
      edits: [{ file: LIMIT, from: 'export const REGISTER_NEW_PER_HOUR = 10;', to: 'export const REGISTER_NEW_PER_HOUR = 11;' }],
      tests: RL,
      expect: [/정한 수/],
    },
    {
      id: 'L2',
      name: '다시 등록 상한 30 → 60',
      edits: [{ file: LIMIT, from: 'export const REGISTER_AGAIN_PER_HOUR = 30;', to: 'export const REGISTER_AGAIN_PER_HOUR = 60;' }],
      tests: RL,
      expect: [/정한 수/],
    },
    {
      id: 'L3',
      name: '키가 늘 주소(기기 키를 안 본다 — .115 NAT 뒤 머신들이 한 창을 나눈다)',
      edits: [{ file: LIMIT, from: '  return k ? `${k.kind}:${k.ref}` : `ip:${login.ip}`;', to: '  return `ip:${login.ip}`;' }],
      tests: RL,
      expect: [/기기 키가 먼저/, /키 = 기기 키/],
    },
    {
      id: 'L4',
      name: '허브 PC 직접도 막는다',
      edits: [{ file: LIMIT, from: '  if (login.hubPc) {', to: '  if (false) {' }],
      tests: RL,
      expect: [/허브 PC 직접은 세기만/],
    },
    {
      id: 'L5',
      name: '넘어도 통과(제한 없음)',
      edits: [{ file: LIMIT, from: '  return { ok: false, kind, limit, retryAfterS };', to: '  return { ok: true };' }],
      tests: RL,
      expect: [/11번째는 register_rate_limited/, /31번째는/],
    },
    {
      id: 'L6',
      name: '세션 없는 부름도 센다',
      edits: [{ file: LIMIT, from: '  if (!login) return { ok: true };', to: "  if (!login) login = { kind: 'none', ip: 'no-session' };" }],
      tests: RL,
      expect: [/세션 없는 부름/],
    },
    {
      id: 'L7',
      name: '지운 ID 의 거절도 센다',
      edits: [{ file: REG, from: "      if (existingAgent?.status !== 'deleted') {", to: '      if (true) {' }],
      tests: RL,
      expect: [/지운 ID 는 세지 않는다/],
    },
    {
      id: 'L8',
      name: '다시 등록도 새 ID 창으로 센다',
      edits: [{ file: REG, from: "existingAgent ? 'again' : 'new'", to: "'new'" }],
      tests: RL,
      expect: [/이미 받은 ID/],
    },
    {
      id: 'L9',
      name: 'retry_after_s 를 내림(너무 일찍 다시 부르게)',
      edits: [{ file: LIMIT, from: 'Math.max(1, Math.ceil(r.retryAfterMs / 1000))', to: 'Math.max(1, Math.floor(r.retryAfterMs / 1000))' }],
      tests: RL,
      expect: [/retry_after_s = 가장 이른 것이/],
    },
    {
      id: 'L10',
      name: '오류 코드가 다르다',
      edits: [{ file: REG, from: "            'register_rate_limited',", to: "            'unauthorized'," }],
      tests: RL,
      expect: [/11번째는 register_rate_limited/],
    },
    {
      id: 'L11',
      name: '막을 때 경고 줄을 안 찍는다',
      edits: [{ file: LIMIT, from: '  log(EV.agents.registerLimited,', to: '  void (EV.agents.registerLimited,' }],
      tests: RL,
      expect: [/11번째는 register_rate_limited/],
    },
    {
      id: 'L12',
      name: 'sessionAuthFrom 이 허브 PC 직접을 버린다',
      edits: [{ file: SAUTH, from: '  const at = { ip, ...(hubPc ? { hubPc: true as const } : {}), ...(client ? { client } : {}) };', to: '  const at = { ip, ...(client ? { client } : {}) };' }],
      tests: RL,
      expect: [/허브 PC 직접은 세기만/, /sessionAuthFrom — 허브 PC 직접이면/],
    },
  ],
} satisfies MutationBundle;
