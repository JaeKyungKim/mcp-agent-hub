// 3차 코드 점검 묶음 C "M1 잠금 신호"(리포트 #2211 13 절 · 11-12) — 생존 신호 넘김(src/machines/signals.ts 신호 자리 1c)의 판정을 하나씩 되돌린다.
//   넘김 = 결속 뒤 곧(HANDOVER_FRESH_MS) 스트림이 끊긴 세션 X 의 ID 를 같은 클라이언트(HANDOVER_KEY = 주소 · clientInfo 이름 · 판 · 로그인 신원(ⓑ 11-20))로 그 끊김
//   ± HANDOVER_WINDOW_MS 안에 스트림을 연 세션 Y 에 맡긴다(Y 가 먼저든 나중이든) · 이미 남으로 일하는 Y 는 빼고 · Y 가 처음 밝힌 신원으로 확정/거둠.
//   시험 = test/machines-handover.test.ts(진짜 src/index.ts 를 자식 프로세스에 띄워 진짜 HTTP · 머신 시계를 밀며 잠금이 사나 죽나) +
//   test/machines-handover-signals.test.ts(ms 경계 · 맡김 확정/거둠 · 여러 X · 끝난 세션).
//   배선(I1 ~ I4)은 index.ts · streamPeerOf 를 바꾸고 e2e 가 잡는다 — 옛 정적 게이트(machines-stage2)는 호출 = 스트림 세션만 봤다.
//   ⓑ(K5 · K6 · I7 · I8 · L3 · 11-20) = 로그인 신원 — 시험 허브는 로그인 꺼짐이라(모든 세션 none) e2e 가 못 보고 단위 시험 · 배선 게이트가 잡는다.
// 돌리기 = npm run mutate -- audit3-c
import type { MutationBundle } from './types';

const SIG = 'src/machines/signals.ts';
const IDX = 'src/index.ts';
const EVF = 'src/util/log-events.ts';

const E2E = 'test/machines-handover.test.ts';
const UNIT = 'test/machines-handover-signals.test.ts';

export default {
  about:
    '3차 점검 묶음 C — 머신 잠금 생존 신호 넘김(재접속 직후 툴 호출 세션 ≠ 스트림 세션 · 열쇠(+ 로그인 신원 ⓑ) · 창 · 문턱 · 확정/거둠 · index.ts 배선)',
  tests: [E2E, UNIT],
  mutations: [
    // ── 넘김 자체 ──
    {
      id: 'C1',
      name: '넘김 빼기 — 맡기지 않는다(옛 동작 = 살아 있는 창의 잠금이 임대 끝에 풀림)',
      edits: [
        {
          file: SIG,
          from: 'function entrust(o: Orphan, to: string, yOpenedAt: number): void {\n  if (o.to.has(to)) return;',
          to: 'function entrust(o: Orphan, to: string, yOpenedAt: number): void {\n  return;\n  if (o.to.has(to)) return;',
        },
      ],
      expect: [/M1 재현 — X 가 잡고/, /M1 재현 — 기동 유예/],
    },
    {
      id: 'C2',
      name: '맡은 묶음이 신호가 아니다(맡기만 하고 Y 의 스트림이 그 ID 에 신호를 안 낸다)',
      edits: [
        {
          file: SIG,
          from: '  if (held) for (const e of held) for (const id of e.ids) noteSignal(id, at);\n',
          to: '',
        },
      ],
      expect: [/M1 재현 — X 가 잡고/, /맡은 묶음은 Y 의 열린 스트림 신호/],
    },
    // ── 열쇠 ──
    {
      id: 'K1',
      name: '열쇠에서 주소를 뺀다(다른 기계의 같은 클라이언트에도 맡김)',
      edits: [
        {
          file: SIG,
          from: "export const HANDOVER_KEY = ['ip', 'name', 'version', 'login'] as const;",
          to: "export const HANDOVER_KEY = ['name', 'version', 'login'] as const;",
        },
      ],
      expect: [/^다른 주소$/, /열쇠 = 접속 주소/],
    },
    {
      id: 'K2',
      name: '열쇠에서 clientInfo 판을 뺀다',
      edits: [
        {
          file: SIG,
          from: "export const HANDOVER_KEY = ['ip', 'name', 'version', 'login'] as const;",
          to: "export const HANDOVER_KEY = ['ip', 'name', 'login'] as const;",
        },
      ],
      expect: [/다른 clientInfo 판/, /열쇠 = 접속 주소/],
    },
    {
      id: 'K3',
      name: '열쇠에서 clientInfo 이름을 뺀다',
      edits: [
        {
          file: SIG,
          from: "export const HANDOVER_KEY = ['ip', 'name', 'version', 'login'] as const;",
          to: "export const HANDOVER_KEY = ['ip', 'version', 'login'] as const;",
        },
      ],
      expect: [/다른 clientInfo 이름/, /열쇠 = 접속 주소/],
    },
    {
      id: 'K4',
      name: 'clientInfo 이름이 없어도 맡긴다(이름 없는 세션끼리 섞임)',
      edits: [{ file: SIG, from: 'if (!p?.name) return null;', to: 'if (!p) return null;' }],
      expect: [
        /clientInfo 이름이 없다\(가를 열쇠가 없다\)/,
        /clientInfo 이름이 없으면 열쇠가 없다/,
      ],
    },
    // ── 창 ──
    {
      id: 'W1',
      name: '창 넓히기(±5초 → ±7초)',
      edits: [
        {
          file: SIG,
          from: 'export const HANDOVER_WINDOW_MS = 5_000;',
          to: 'export const HANDOVER_WINDOW_MS = 7_000;',
        },
      ],
      expect: [/창 밖 — X 닫힘 6초 뒤에/, /창 밖 — Y 가 X 닫힘 6초 전에/, /1ms 늦으면 안 맡는다/],
    },
    {
      id: 'W2',
      name: '창 없애기(언제 열었든 맡김 · 목록이 상한까지 남음)',
      edits: [
        {
          file: SIG,
          from: 'const inWindow = (a: number, b: number) => Math.abs(a - b) <= HANDOVER_WINDOW_MS;',
          to: 'const inWindow = (_a: number, _b: number) => true;',
        },
      ],
      expect: [/창 밖 — X 닫힘 6초 뒤에/, /창 밖 — Y 가 X 닫힘 6초 전에/],
    },
    {
      id: 'W3',
      name: '창 끝을 뺀다(<= → <)',
      edits: [
        {
          file: SIG,
          from: 'Math.abs(a - b) <= HANDOVER_WINDOW_MS',
          to: 'Math.abs(a - b) < HANDOVER_WINDOW_MS',
        },
      ],
      tests: [UNIT],
      expect: [/정확히 창 끝에 열면 맡는다/, /정확히 창 끝만큼 먼저 열었으면 맡는다/],
    },
    {
      id: 'W4',
      name: '한쪽 순서만 — Y 가 X 끊김보다 먼저 연 것을 안 본다',
      edits: [
        {
          file: SIG,
          from: '  for (const r of recentOpens) if (r.key === key && r.sid !== sid) entrust(o, r.sid, r.at);\n',
          to: '',
        },
      ],
      expect: [/Y 가 X 보다 먼저 열었어도/, /정확히 창 끝만큼 먼저 열었으면 맡는다/],
    },
    {
      id: 'W5',
      name: '한쪽 순서만 — Y 가 X 끊김 뒤에 연 것을 안 본다(11-07 의 꼴)',
      edits: [
        {
          file: SIG,
          from: '  for (const o of orphans) if (o.key === key && o.sid !== sid) entrust(o, sid, now);\n',
          to: '',
        },
      ],
      expect: [/M1 재현 — X 가 잡고/, /Y 가 X 닫힘 2초 뒤에 열어도/],
    },
    {
      id: 'W6',
      name: 'X 가 제 스트림을 다시 열어도 넘김으로 센다',
      edits: [
        {
          file: SIG,
          from: 'for (const o of orphans) if (o.key === key && o.sid !== sid) entrust(o, sid, now);',
          to: 'for (const o of orphans) if (o.key === key) entrust(o, sid, now);',
        },
      ],
      tests: [UNIT],
      expect: [/X 자신이 다시 열어도 넘김이 아니다/],
    },
    // ── X 의 꼴(문턱) ──
    {
      id: 'F1',
      name: '문턱 넓히기(5초 → 2분 — 정상 끊김도 넘김)',
      edits: [
        {
          file: SIG,
          from: 'export const HANDOVER_FRESH_MS = 5_000;',
          to: 'export const HANDOVER_FRESH_MS = 120_000;',
        },
      ],
      expect: [/오래 산 스트림이 끊김/, /결속이 오래전/],
    },
    {
      id: 'F2',
      name: '오래 산 스트림의 끊김도 넘김(스트림 나이를 안 본다)',
      edits: [
        {
          file: SIG,
          from: 'if (now - openedAt > HANDOVER_FRESH_MS || now - bound > HANDOVER_FRESH_MS) return;',
          to: 'if (now - bound > HANDOVER_FRESH_MS) return;',
        },
      ],
      expect: [/오래 산 스트림이 끊김/, /스트림 나이가 정확히 문턱이면/],
    },
    {
      id: 'F3',
      name: '오래전 결속도 넘김(결속 뒤를 안 본다)',
      edits: [
        {
          file: SIG,
          from: 'if (now - openedAt > HANDOVER_FRESH_MS || now - bound > HANDOVER_FRESH_MS) return;',
          to: 'if (now - openedAt > HANDOVER_FRESH_MS) return;',
        },
      ],
      expect: [/결속이 오래전/, /결속 뒤 정확히 문턱이면/],
    },
    // ── 맡김 · 확정 · 거둠 ──
    {
      id: 'G1',
      name: '이미 남으로 일하는 Y 에도 맡긴다',
      edits: [
        {
          file: SIG,
          from: '  if (own && [...own].some((id) => !o.ids.includes(id))) return; // 이미 남으로 일한다 — 같은 창이 아니다\n',
          to: '',
        },
      ],
      expect: [/Y 가 이미 남\(B\)으로 일한다/, /이미 남으로 일하는 Y 에는 맡기지 않는다/],
    },
    {
      id: 'G2',
      name: '거둠 빼기 — Y 가 남으로 밝혀도 맡긴 것을 확정',
      edits: [
        { file: SIG, from: 'if (e.ids.has(caller)) {', to: 'if (e.ids.has(caller) || caller) {' },
      ],
      expect: [/처음 밝힌 신원이 넘겨받은 목록 밖\(B\)이면 거둔다/, /묶음 밖이면 거둔다/],
    },
    {
      id: 'G3',
      name: '거둠이 지나침 — Y 가 맡은 ID 로 밝혀도 거둔다',
      edits: [{ file: SIG, from: 'if (e.ids.has(caller)) {', to: 'if (!caller) {' }],
      expect: [/처음 밝힌 신원이 넘겨받은 것\(A\)이면 그대로/, /묶음 안이면 확정/],
    },
    {
      id: 'G4',
      name: '확정 때 묶음을 버린다(Y 가 부른 ID 만 남음 — 파생 역할 잠금이 신호를 잃음)',
      edits: [
        {
          file: SIG,
          from: '      for (const id of e.ids) if (ids.size < MAX_IDS_PER_SESSION) ids.add(id);\n',
          to: '      void 0;\n',
        },
      ],
      tests: [UNIT],
      expect: [/묶음 안이면 확정/],
    },
    {
      id: 'G5',
      name: '여러 X 에서 맡았을 때 하나만 맞아도 다 확정',
      edits: [
        {
          file: SIG,
          from: 'if (e.ids.has(caller)) {',
          to: 'if (held.some((x) => x.ids.has(caller))) {',
        },
      ],
      tests: [UNIT],
      expect: [/두 X 에서 맡았으면/],
    },
    {
      id: 'G6',
      name: '같은 Y 에 두 번 맡긴다(줄도 두 번)',
      edits: [{ file: SIG, from: '  if (o.to.has(to)) return;\n', to: '' }],
      tests: [UNIT],
      expect: [/같은 Y 에 두 번 맡기지 않는다/],
    },
    {
      id: 'G7',
      name: '끝난 세션의 맡김을 안 지운다',
      edits: [
        {
          file: SIG,
          from: '  entrusted.delete(sid);\n  recentOpens = recentOpens.filter',
          to: '  recentOpens = recentOpens.filter',
        },
      ],
      tests: [UNIT],
      expect: [/끝난 세션 — 맡은 것도 지운다/],
    },
    {
      id: 'G8',
      name: '끝난 세션이 맡는다(열림 목록에서 안 뺀다)',
      edits: [
        {
          file: SIG,
          from: 'recentOpens = recentOpens.filter((r) => r.sid !== sid);',
          to: 'void recentOpens;',
        },
      ],
      tests: [UNIT],
      expect: [/끝난 세션 — 맡은 것도 지운다/],
    },
    // ── index.ts 배선 ──
    {
      id: 'I1',
      name: '배선 빼기 — GET 열림을 신호 모듈에 안 알린다(주소 · clientInfo 없이)',
      edits: [
        {
          file: IDX,
          from: 'noteStreamOpened(sessionId, peer)',
          to: 'noteStreamOpened(sessionId, null)',
        },
      ],
      tests: [E2E],
      expect: [/M1 재현 — X 가 잡고/],
    },
    {
      id: 'I5',
      name: '배선 — 남은 스트림이 있어도(409 로 곧 닫힌 두 번째 GET) 끊김으로 알린다',
      edits: [
        {
          file: IDX,
          from: 'if (m?.openStreams === 0) noteStreamClosed(sessionId, peer, signalOpenedAt);',
          to: 'noteStreamClosed(sessionId, peer, signalOpenedAt);',
        },
      ],
      tests: [E2E],
      expect: [/두 번째 GET 이 거절돼 곧 닫혀도/],
    },
    {
      id: 'I2',
      name: '배선 빼기 — GET 끊김을 신호 모듈에 안 알린다',
      edits: [
        {
          file: IDX,
          from: 'noteStreamClosed(sessionId, peer, signalOpenedAt);',
          to: 'void signalOpenedAt;',
        },
      ],
      tests: [E2E],
      expect: [/M1 재현 — X 가 잡고/, /Y 가 X 보다 먼저 열었어도/],
    },
    {
      id: 'I3',
      name: '배선의 열쇠 — 주소를 안 넘긴다',
      edits: [
        {
          file: SIG,
          from: 'return { ip: m.clientIp, name: m.client?.name, version: m.client?.version, login: loginKeyOf(m.auth) };',
          to: "return { ip: '', name: m.client?.name, version: m.client?.version, login: loginKeyOf(m.auth) };",
        },
      ],
      tests: [E2E],
      expect: [/^다른 주소$/],
    },
    {
      id: 'I4',
      name: '배선의 열쇠 — clientInfo 판을 안 넘긴다',
      edits: [
        {
          file: SIG,
          from: 'return { ip: m.clientIp, name: m.client?.name, version: m.client?.version, login: loginKeyOf(m.auth) };',
          to: 'return { ip: m.clientIp, name: m.client?.name, version: undefined, login: loginKeyOf(m.auth) };',
        },
      ],
      tests: [E2E],
      expect: [/다른 clientInfo 판/],
    },
    // ── ⓑ 로그인 신원(11-20 · 시험 허브는 로그인 꺼짐 → 단위 시험 · 배선 게이트) ──
    {
      id: 'K5',
      name: '열쇠에서 로그인 신원을 뺀다(한 주소 뒤 다른 기기 · 다른 로그인에도 맡김 — ⓑ 전 꼴)',
      edits: [{ file: SIG, from: "export const HANDOVER_KEY = ['ip', 'name', 'version', 'login'] as const;", to: "export const HANDOVER_KEY = ['ip', 'name', 'version'] as const;" }],
      tests: [UNIT],
      expect: [/로그인이 다르면 맡기지 않는다/, /열쇠 = 접속 주소/],
    },
    {
      id: 'K6',
      name: '로그인 열쇠가 갈래만 본다(다른 가족 · 다른 토큰끼리 같은 열쇠)',
      edits: [{ file: SIG, from: "  return `${auth.kind}:${auth.ref ?? ''}`;", to: '  return `${auth.kind}:`;' }],
      tests: [UNIT],
      expect: [/로그인이 다르면 맡기지 않는다/, /loginKeyOf · streamPeerOf/],
    },
    {
      id: 'I7',
      name: '세션 칸 → 쪽이 로그인을 안 싣는다',
      edits: [{ file: SIG, from: "login: loginKeyOf(m.auth) };", to: "login: '' };" }],
      tests: [UNIT],
      expect: [/loginKeyOf · streamPeerOf/],
    },
    {
      id: 'I8',
      name: 'index.ts 가 옛 꼴로 쪽을 만든다(로그인 없이 · streamPeerOf 를 안 지남)',
      edits: [
        {
          file: IDX,
          from: '  const peer = streamPeerOf(meta);',
          to: '  const peer = meta ? { ip: meta.clientIp, name: meta.client?.name, version: meta.client?.version } : null;',
        },
      ],
      tests: [UNIT],
      expect: [/배선 — index.ts 의 넘김 쪽은 streamPeerOf/],
    },
    {
      id: 'L3',
      name: '넘김 줄이 로그인 참조(가족 · 토큰 id)까지 싣는다',
      edits: [{ file: SIG, from: "(p.login ? p.login.split(':')[0] : '없음')", to: "(p.login ? p.login : '없음')" }],
      tests: [UNIT],
      expect: [/같은 로그인이면 맡긴다/],
    },
    // ── 넘김 줄 ──
    {
      id: 'L1',
      name: '넘김 줄이 경고(code= · 5분 Issues 에 셈) — 사건 기록이지 고장이 아니다',
      edits: [
        {
          file: EVF,
          from: "'machines.handover',\n      'info',",
          to: "'machines.handover',\n      'warn',",
        },
      ],
      tests: [E2E],
      expect: [/\[Machines\] 신호 넘김: X → Y/],
    },
    {
      id: 'L2',
      name: '넘김 줄의 시차 부호가 뒤집힌다(Y 가 먼저 연 것을 + 로)',
      edits: [{ file: SIG, from: "${skew < 0 ? '-' : '+'}", to: "${skew < 0 ? '+' : '-'}" }],
      expect: [/\[Machines\] 신호 넘김: X → Y/, /정확히 창 끝에 열면 맡는다/],
    },
  ],
} satisfies MutationBundle;
