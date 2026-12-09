// 2a-1 ⑥ 짝짓기(docs/DESIGN-auth-2a-1.md 7 · 9 절 · src/auth/oauth/{pairing,pair-api}.ts · 설정 스크립트 --pair) —
// 시험 test/auth-pairing.test.ts · test/setup-hub-tls-pair.test.ts · hub-ui/test/auth-view.test.ts.
// 지키는 것: 비밀 · 요청한 주소에서만 받아 감 · 토큰은 한 번 · 틀린 번호 = 끝 · 상한(한 주소 열린 3 · 한 주소 1시간 20 · 열린 = 기다림 · 허용됨) ·
//   10분 = expired · 계정 0 = 409 · 목록에 번호 없음 · 스크립트의 headersHelper(같은 도우미 아니면 넣는다 · 옛 인증 머리 빼기 — 파이썬 · node) ·
//   출력에 토큰 0 · 대시보드 줄 머리 · 보낼 곳.
// 돌리기 = npm run mutate -- pairing (스크립트 시험은 한 번에 1분 남짓)
import type { MutationBundle } from './types';

const PAIRING = 'src/auth/oauth/pairing.ts';
const API = 'src/auth/oauth/pair-api.ts';
const SH = 'src/agent-scripts/setup-hub-tls.sh';
const VIEW = 'hub-ui/src/components/devices/authView.ts';
const T = ['test/auth-pairing.test.ts'];
const S = ['test/setup-hub-tls-pair.test.ts'];
const U = ['hub-ui/test/auth-view.test.ts'];

export default {
  about: '2a-1 ⑥ 짝짓기 — 비밀 · 요청한 주소 · 한 번 · 번호 · 상한 · 시간 · 계정 · 목록 · 스크립트 headersHelper · 출력 위생 · 대시보드 줄',
  tests: T,
  mutations: [
    {
      id: 'P1',
      name: '비밀 없이 · 틀린 비밀로도 받아 간다',
      edits: [{ file: PAIRING, from: "  if (!r || !secretOk(r, secret)) return { kind: 'not_found' };", to: "  if (!r) return { kind: 'not_found' };" }],
      expect: [/비밀 없음 · 틀림 · 모르는 id = 404/],
    },
    {
      id: 'P2',
      name: '요청하지 않은 주소에서도 받아 간다',
      edits: [{ file: PAIRING, from: "  if (normalizeIp(ip) !== r.ip) return { kind: 'other_ip', req: r };\n", to: '' }],
      expect: [/다른 주소 = 403/],
    },
    {
      id: 'P3',
      name: '토큰을 두 번 준다',
      edits: [{ file: PAIRING, from: "  r.state = 'delivered';\n", to: '' }],
      expect: [/두 번째는 delivered/],
    },
    {
      id: 'P4',
      name: '틀린 번호도 허용(P8)',
      // 번호 맞추기 규칙은 새 브라우저와 같은 함수 하나(number-match.ts · 묶음 G3) — 짝짓기 길의 시험이 잡는다
      edits: [{ file: 'src/auth/oauth/number-match.ts', from: "  if (typeof d.number !== 'string' || d.number.trim() !== r.number) {", to: "  if (typeof d.number !== 'string') {" }],
      expect: [/틀린 번호 = 409/],
    },
    {
      id: 'P5',
      name: '한 주소의 열린 요청 상한이 없다',
      edits: [{ file: PAIRING, from: "  if (fromIp >= MAX_PAIR_PER_IP) return { ok: false, reason: 'too_many_from_ip' };\n", to: '' }],
      expect: [/한 주소에 열린 요청 셋/],
    },
    {
      id: 'P6',
      name: '1시간 상한이 허브 전체(도는 스크립트 하나가 다른 머신을 막는다)',
      edits: [{ file: PAIRING, from: '  if (history.filter((h) => h.ip === ip).length >= MAX_PAIR_PER_HOUR)', to: '  if (history.length >= MAX_PAIR_PER_HOUR)' }],
      expect: [/한 주소 1시간 상한/],
    },
    {
      id: 'P7',
      name: '끝난(거절 · 받아 감) 요청도 열린 수에 센다',
      edits: [{ file: PAIRING, from: "    if (r.state !== 'waiting' && r.state !== 'approved') continue;\n", to: '' }],
      expect: [/한 주소 1시간 상한/],
    },
    {
      id: 'P8',
      name: '10분이 지나도 expired 라고 안 한다(그 머신이 "모름"만 받는다)',
      edits: [{ file: PAIRING, from: '  if (raw && now - raw.createdAt >= PAIR_MS && secretOk(raw, secret)) {', to: '  if (false) {' }],
      expect: [/10분이 지나면/],
    },
    {
      id: 'P9',
      name: '계정이 0개여도 짝짓기를 받는다(허용할 사람이 없다)',
      edits: [{ file: API, from: '  if (accountCount() === 0) return err(409,', to: '  if (accountCount() < 0) return err(409,' }],
      expect: [/계정이 0개면 409/],
    },
    {
      id: 'P10',
      name: '기다리는 짝짓기 목록에 번호가 실린다',
      edits: [{ file: PAIRING, from: '    const { number: _n, secretHash: _s, ...rest } = r;', to: '    const { secretHash: _s, ...rest } = r;' }],
      expect: [/목록엔 번호 · 비밀이 없다/],
    },
    {
      id: 'S1',
      name: '스크립트가 같은 주소면 headersHelper 를 안 넣는다(파이썬)',
      edits: [
        {
          file: SH,
          from: '      same=same and obj(v,"headers")==want(obj(v,"headers")) and (v.get("headersHelper")==hh if mode=="helper" else (mode!="oauth" or "headersHelper" not in v))',
          to: '      same=same and obj(v,"headers")==want(obj(v,"headers"))',
        },
      ],
      tests: S,
      expect: [/이미 같은 도우미면/],
    },
    {
      id: 'S2',
      name: '스크립트가 옛 Authorization · X-Hub-Auth 머리를 그대로 둔다(파이썬)',
      edits: [{ file: SH, from: '  strip=lambda h: {k:x for k,x in h.items() if k.lower() not in drop}', to: '  strip=lambda h: h' }],
      tests: S,
      expect: [/sh --pair — 번호 → 허용/],
    },
    {
      id: 'S3',
      name: '스크립트가 옛 인증 머리를 그대로 둔다(node)',
      edits: [{ file: SH, from: '  const strip=(h)=>Object.fromEntries(Object.entries(h).filter(([k])=>!drop.includes(k.toLowerCase())));', to: '  const strip=(h)=>h;' }],
      tests: S,
      expect: [/sh --pair — 번호 → 허용/],
    },
    {
      id: 'S4',
      name: '스크립트가 받은 토큰을 찍는다',
      edits: [{ file: SH, from: '(umask 077 && printf \'%s\\n\' "$TOKEN" > "$TOKF") || {', to: 'echo "$TOKEN"; (umask 077 && printf \'%s\\n\' "$TOKEN" > "$TOKF") || {' }],
      tests: S,
      expect: [/sh --pair — 번호 → 허용/],
    },
    {
      id: 'U1',
      name: '대시보드 줄이 짝짓기를 새 브라우저처럼 보인다',
      edits: [{ file: VIEW, from: "  if (w.kind === 'pair') return L.pairTitle(", to: "  if (w.kind === ('never' as string)) return L.pairTitle(" }],
      tests: U,
      expect: [/기다리는 요청 머리 · 보낼 곳/],
    },
    {
      id: 'U2',
      name: '짝짓기 허용을 새 브라우저 길로 보낸다',
      edits: [{ file: VIEW, from: "  return w.kind === 'pair' ? `/auth/pairings/${w.id}` : `/auth/approvals/${w.id}`;", to: '  return `/auth/approvals/${w.id}`;' }],
      tests: U,
      expect: [/기다리는 요청 머리 · 보낼 곳/],
    },
  ],
} satisfies MutationBundle;
