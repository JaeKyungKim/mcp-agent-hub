// 쓰기 때 비밀값 경고(src/util/secret-shapes.ts · 2026-10-23 · 백로그 #1435 §05 ⑦) — 막지 않고 알린다.
//   ① 모양마다 잡힌다(종류 · 위치) ② 비슷하지만 아닌 글은 안 잡힌다(짧은 sk- · kebab 이름 · base64 · 커밋 해시 · UUID · 자리표 · 머리만 적은 설명)
//   ③ 경고 · 로그에 찾은 값이 실리지 않는다 ④ 라이브 길(registerAllTools)의 여섯 툴: 없으면 예전 응답과 바이트까지 같고 · 있으면 warnings 한 줄 ·
//   쓰기는 그대로 일어난다 · 리포트는 lint 경고와 한 칸(비밀이 앞) · update_report_blocks 는 넣은 · 바꾼 블록만 ⑤ 거절한 호출엔 경고 · 로그 없음
// ⚠️ 시험의 토큰은 **실행 때 이어 붙여** 만든다 — 소스에 그대로 두면 비밀 검사기(저장소 push 보호 등)가 잡는다(test/evidence.test.ts 와 같은 결).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { sqlite } from '../src/db';
import { registerAllTools } from '../src/tools/registry';
import { lintReport } from '../src/reports/lint';
import { REPORT_SAFE_CHARS } from '../src/reports/store';
import { SNAPSHOT_KEEP } from '../src/context/snapshots';
import {
  MASKED_KEY,
  MAX_PATH_CHARS,
  SECRET_DESCRIPTION_NOTE,
  checkSecrets,
  findSecretShapes,
  scanSecretFields,
  secretWarnings,
  SECRET_REMEDY,
  SECRET_LABELS,
  type SecretKind,
} from '../src/util/secret-shapes';
import { newSecret, PREFIX } from '../src/auth/oauth/secret';

// ─── 시험 글 만들기(결정적 — 매번 같은 글) ─────────────────────
let seed = 20261023;
const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const B64URL = ALNUM + '-_';
const B64 = ALNUM + '+/';
const pick = (n: number, alphabet: string) => Array.from({ length: n }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('');
const b64url = (s: string) => Buffer.from(s).toString('base64url');

const OAI = 'T3Blbk' + 'FJ';
const pemBody = () => Array.from({ length: 4 }, () => pick(64, B64)).join('\n');
const SAMPLES: { name: string; kind: SecretKind; token: string }[] = [
  { name: 'PEM RSA', kind: 'private_key', token: '-----BEGIN RSA ' + 'PRIVATE KEY-----\n' + pemBody() + '\n-----END RSA PRIVATE KEY-----' },
  { name: 'PEM PKCS8', kind: 'private_key', token: '-----BEGIN ' + 'PRIVATE KEY-----\r\n' + pick(64, B64) + '\r\n' },
  { name: 'OpenSSH', kind: 'private_key', token: '-----BEGIN OPENSSH ' + 'PRIVATE KEY-----\n' + pick(70, B64) + '\n' },
  { name: 'PGP + 머리 줄', kind: 'private_key', token: '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----\nVersion: GnuPG v2\n\n' + pick(64, B64) + '\n' },
  { name: '암호화 PEM 머리 줄', kind: 'private_key', token: '-----BEGIN RSA ' + 'PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,' + pick(32, '0123456789ABCDEF') + '\n\n' + pick(64, B64) },
  { name: 'JSON 안의 PEM(\\n 글자)', kind: 'private_key', token: '-----BEGIN EC ' + 'PRIVATE KEY-----\\n' + pick(64, B64) + '\\n' },
  { name: 'AWS 장기', kind: 'aws_access_key', token: 'AK' + 'IA' + pick(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567') },
  { name: 'AWS 임시', kind: 'aws_access_key', token: 'AS' + 'IA' + pick(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567') },
  { name: 'GitHub ghp', kind: 'github_token', token: 'gh' + 'p_' + pick(36, ALNUM) },
  { name: 'GitHub gho', kind: 'github_token', token: 'gh' + 'o_' + pick(36, ALNUM) },
  { name: 'GitHub ghs', kind: 'github_token', token: 'gh' + 's_' + pick(36, ALNUM) },
  { name: 'GitHub ghu', kind: 'github_token', token: 'gh' + 'u_' + pick(36, ALNUM) },
  { name: 'GitHub fine-grained', kind: 'github_pat', token: 'github' + '_pat_' + pick(22, ALNUM) + '_' + pick(59, ALNUM) },
  { name: 'Anthropic api03', kind: 'anthropic_key', token: 'sk-' + 'ant-api03-' + pick(93, B64URL) + 'AA' },
  { name: 'Anthropic oat01', kind: 'anthropic_key', token: 'sk-' + 'ant-oat01-' + pick(93, B64URL) + 'AA' },
  { name: 'OpenAI 프로젝트 키', kind: 'openai_key', token: 'sk-' + 'proj-' + pick(58, B64URL) + OAI + pick(58, B64URL) },
  { name: 'OpenAI 옛 키', kind: 'openai_key', token: 'sk-' + pick(20, ALNUM) + OAI + pick(20, ALNUM) },
  { name: 'Slack 봇', kind: 'slack_token', token: 'xo' + 'xb-' + pick(12, '0123456789') + '-' + pick(13, '0123456789') + '-' + pick(24, ALNUM) },
  { name: 'Slack 사용자', kind: 'slack_token', token: 'xo' + 'xp-' + pick(12, '0123456789') + '-' + pick(12, '0123456789') + '-' + pick(13, '0123456789') + '-' + pick(32, '0123456789abcdef') },
  {
    name: 'JWT',
    kind: 'jwt',
    token: b64url('{"alg":"HS256","typ":"JWT"}') + '.' + b64url('{"sub":"agent-1","iat":1761177600}') + '.' + pick(43, B64URL),
  },
];

/** 찾은 값이 실리지 않았나 — 토큰의 어떤 12자 조각도 글에 없어야 한다(머리 `-----BEGIN` 같은 고정 글자는 조각에서 뺀다) */
function assertNoLeak(haystack: string, token: string, label: string) {
  const body = token.replace(/-----(BEGIN|END) [A-Z ]+-----/g, ' ');
  for (let k = 0; k + 12 <= body.length; k += 4) {
    const piece = body.slice(k, k + 12);
    if (/\s/.test(piece)) continue;
    assert.ok(!haystack.includes(piece), `${label}: 값 조각 "${piece.slice(0, 4)}…" 이 실렸다`);
  }
}

describe('① 모양마다 잡힌다', () => {
  for (const s of SAMPLES) {
    test(s.name, () => {
      const pre = '배포 설정을 붙입니다: ';
      const hits = findSecretShapes(pre + s.token + ' — 끝');
      assert.deepEqual(hits, [{ kind: s.kind, at: pre.length }]);
    });
  }

  test('허브 토큰(2a-2 ②) — 다섯 접두사 모두 · 허브가 실제로 만드는 꼴(newSecret)', () => {
    for (const prefix of Object.values(PREFIX)) {
      const pre = '이 머리를 붙이세요: Bearer ';
      assert.deepEqual(findSecretShapes(pre + newSecret(prefix) + ' — 끝'), [{ kind: 'hub_token', at: pre.length }], prefix);
    }
    assert.equal(SECRET_LABELS.hub_token.includes('허브'), true);
  });

  test('한 글에 여럿이면 위치 순 · 같은 칸의 같은 종류는 한 줄 + count', () => {
    const [g1, g2] = [SAMPLES[8].token, SAMPLES[9].token];
    const jwt = SAMPLES[SAMPLES.length - 1].token;
    const text = `a ${jwt} b ${g1} c ${g2}`;
    assert.deepEqual(
      findSecretShapes(text).map((h) => h.kind),
      ['jwt', 'github_token', 'github_token'],
    );
    const spots = scanSecretFields([{ path: 'content', value: text }]);
    assert.deepEqual(spots, [
      { kind: 'jwt', path: 'content', at: 2, count: 1 },
      { kind: 'github_token', path: 'content', at: text.indexOf(g1), count: 2 },
    ]);
  });

  test('JWT 비슷한 글(머리가 JSON 아님) 수백 개 뒤의 진짜 JWT 도 잡는다 — 깨진 머리 상한은 JSON 처럼 보인 것만 센다', () => {
    const jwt = SAMPLES[19].token;
    const junk = Array.from({ length: 300 }, () => 'eyJ' + pick(12, ALNUM) + '.' + pick(10, ALNUM) + '.' + pick(20, ALNUM)).join(' ');
    assert.deepEqual(findSecretShapes(`${junk} ${jwt}`), [{ kind: 'jwt', at: junk.length + 1 }]);
  });

  test('칸 훑기 — 객체 · 배열 안의 글과 객체 키(경로 = blocks[i].… 꼴 · i 유지 · 비밀 모양 키는 경로에서 가린다)', () => {
    const g = SAMPLES[8].token;
    const spots = scanSecretFields([
      { path: 'title', value: '제목' },
      { path: 'blocks[2]', i: 2, value: { type: 'list', items: [{ text: 'ok' }, { text: `x ${g}` }], [g]: '값은 평범' } },
    ]);
    assert.deepEqual(spots, [
      { kind: 'github_token', i: 2, path: 'blocks[2].items[1].text', at: 2, count: 1 },
      { kind: 'github_token', i: 2, path: `blocks[2].${MASKED_KEY}`, at: 0, count: 1 },
    ]);
  });
});

describe('② 비슷하지만 아닌 글은 안 잡힌다', () => {
  const hex = (n: number) => pick(n, '0123456789abcdef');
  const NEAR: [string, string][] = [
    ['짧은 sk-', 'sk-abc123 · sk-test · sk-' + pick(12, ALNUM)],
    ['sk- 로 시작하는 kebab 이름(브랜치 · 패키지)', 'sk-feature-secret-warn-branch-name-very-long-indeed'],
    // 일부러 뺀 모양: 표식 없는 sk- + 긴 영숫자(다른 제공자 키일 수도 있지만 kebab · 식별자 오탐을 따져 넣지 않았다)
    ['표식 없는 sk- + 48자', 'sk-' + pick(48, ALNUM)],
    ['일반 base64', Buffer.from(Array.from({ length: 300 }, () => Math.floor(rand() * 256))).toString('base64')],
    ['일반 base64url', pick(400, B64URL)],
    ['커밋 해시', `${hex(40)} · ${hex(7)} · 56ba98e`],
    ['UUID', `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`],
    ['개인 키 머리만 적은 설명', 'hub.key 는 -----BEGIN ' + 'PRIVATE KEY----- 로 시작합니다(본문은 여기 적지 않음)'],
    ['공개 인증서', '-----BEGIN CERTIFICATE-----\n' + pick(64, B64) + '\n-----END CERTIFICATE-----'],
    ['공개 키', '-----BEGIN PUBLIC KEY-----\n' + pick(64, B64) + '\n'],
    ['GitHub 자리표', 'gh' + 'p_' + 'X'.repeat(36) + ' · ' + 'gh' + 'p_' + '0'.repeat(36)],
    ['GitHub 접두어 + 짧은 글', 'gh' + 'p_' + pick(20, ALNUM)],
    // 의도: 바로 뒤가 `_` 인 식별자(…36자_old)는 끝 \b 가 없어 안 잡는다(L6 검토 ⑤ — 바꾸면 이 줄을 고친다)
    ['GitHub 토큰 꼴 뒤에 _ 로 이어진 식별자', 'gh' + 'p_' + pick(36, ALNUM) + '_old'],
    ['Anthropic 자리표', 'sk-' + 'ant-api03-' + 'X'.repeat(90) + ' · sk-' + 'ant-your-api-key-goes-here-please-replace-it'],
    ['AWS 문서 예시', 'AK' + 'IA' + 'IOSFODNN7' + 'EXAMPLE'],
    ['AWS 접두어 + 15자', 'AK' + 'IA' + pick(15, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')],
    ['Slack 자리표', 'xo' + 'xb-your-token-here · ' + 'xo' + 'xb-0000-' + 'x'.repeat(24)],
    ['JWT 처럼 보이지만 머리가 JSON 이 아님', 'eyJ' + pick(20, B64URL) + '.' + pick(30, B64URL) + '.' + pick(43, B64URL)],
    ['JWT 머리에 alg 없음', b64url('{"typ":"JWT"}') + '.' + b64url('{"sub":"1"}') + '.' + pick(43, B64URL)],
    ['JWT 머리에 "alg" 가 값으로만(키 아님)', b64url('{"typ":"JWT","kid":"alg"}') + '.' + b64url('{"sub":"1"}') + '.' + pick(43, B64URL)],
    ['한글 · 경로 · 버전', '허브 키(HUB_TOKEN)는 꺼져 있다 · C:/Users/example/mcphub-tls/hub.key · v2.1.287 · node@20.18.0'],
    // 허브 토큰(2a-2 ②) — 정확히 43자 · 무작위 · 앞이 낱말 경계일 때만
    ['허브 토큰 자리표', 'hub' + 'st_' + 'x'.repeat(43) + ' · hub' + 'at_' + '0'.repeat(43)],
    ['허브 접두사 + 42자', 'hub' + 'st_' + pick(42, B64URL)],
    ['허브 접두사 + 44자(더 긴 식별자)', 'hub' + 'dev_' + pick(44, B64URL)],
    ['허브 접두사가 낱말 안에', 'myhub' + 'st_' + pick(43, B64URL)],
    ['모르는 허브 접두사', 'hub' + 'xx_' + pick(43, B64URL) + ' · hub_' + pick(43, B64URL)],
    ['허브 접두사 이야기(본문 없음)', '스크립트 토큰은 hubst_ 로 시작하고 받는 표는 hubsp_ 로 시작한다'],
  ];
  for (const [name, text] of NEAR) {
    test(name, () => assert.deepEqual(findSecretShapes(text), []));
  }
});

describe('③ 경고 · 로그에 값이 실리지 않는다', () => {
  test('경고 글(모든 모양)', () => {
    for (const s of SAMPLES) {
      const ws = secretWarnings(scanSecretFields([{ path: 'content', value: `x ${s.token}` }]), SECRET_REMEDY.message);
      assert.equal(ws.length, 1, s.name);
      assert.deepEqual(Object.keys(ws[0]).sort(), ['at', 'code', 'kind', 'message', 'path'], s.name);
      assertNoLeak(JSON.stringify(ws), s.token, s.name);
    }
  });
});

// ─── 라이브 길(registerAllTools — 모르는 인자 거절 + 응답 예산 가드) ─────────────────────
type H = (a: unknown, e: unknown) => Promise<{ content: { text: string }[] }>;
const hs: Record<string, H> = {};
const descs: Record<string, string> = {};
registerAllTools({
  registerTool: (n: string, c: { description?: string }, h: H) => {
    hs[n] = h;
    descs[n] = c.description ?? '';
  },
} as unknown as McpServer);
const raw = async (name: string, args: Record<string, unknown>) => (await hs[name](args, {})).content[0].text;
const call = async (name: string, args: Record<string, unknown>) => JSON.parse(await raw(name, args));

/** console.log 를 잡아 둔다(허브 로그 한 줄 확인 · 값 없음) */
async function withLogs<T>(fn: () => Promise<T>): Promise<{ r: T; lines: string[] }> {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
  try {
    return { r: await fn(), lines };
  } finally {
    console.log = orig;
  }
}
const secretLines = (lines: string[]) => lines.filter((l) => l.startsWith('[Secrets]'));
const same = (text: string, legacy: unknown, label: string) => assert.equal(text, JSON.stringify(legacy, null, 2), label);

const WS = 'sw';
const WS2 = 'sw2';
const A = 'sw-p-a';
const B = 'sw-p-b';
const C = 'sw2-q-c';
const GH = SAMPLES[8].token;
const PEM_JSON = SAMPLES[5].token;
const CLEAN_BLOCKS = [{ type: 'callout', kind: 'info', text: '깨끗한 글' }];

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: WS2, project: 'q', laptop: 'c' });
});

const msgContent = (id: number) => (sqlite.prepare('SELECT content FROM messages WHERE id = ?').get(id) as { content: string }).content;

describe('④ 메시지 세 툴', () => {
  /** 옛 구현(2026-10-23 전)의 응답 — 바꾸지 말 것 */
  const legacySend = (r: { msg_id: number }) => ({ msg_id: r.msg_id, from: A, target_count: 1, type: 'notify', workspace: WS });

  test('send_message — 없으면 예전 응답(바이트) · 로그 없음', async () => {
    const { r: t, lines } = await withLogs(() => raw('send_message', { from_agent_id: A, targets: [B], content: '배포 끝 · 커밋 56ba98e', type: 'notify', workspace: WS }));
    same(t, legacySend(JSON.parse(t)), 'send_message');
    assert.deepEqual(secretLines(lines), []);
  });

  test('send_message — 있으면 warnings 한 줄 · 쓰기는 그대로 · 로그 한 줄(값 없음)', async () => {
    const content = `토큰: ${GH}`;
    const { r, lines } = await withLogs(() => call('send_message', { from_agent_id: A, targets: [B], content, type: 'notify', workspace: WS }));
    assert.equal(msgContent(r.msg_id), content, '막지 않는다 — 본문 그대로 저장');
    const { warnings, ...rest } = r;
    assert.deepEqual(rest, legacySend(r), '나머지 칸은 예전 그대로');
    assert.equal(warnings.length, 1);
    assert.deepEqual({ ...warnings[0], message: undefined }, { code: 'secret_shape', kind: 'github_token', path: 'content', at: 4, message: undefined });
    assert.match(warnings[0].message, /GitHub 토큰/);
    assert.match(warnings[0].message, /이미 저장됐습니다/);
    assert.match(warnings[0].message, /지울 길이 없습니다/);
    assert.match(warnings[0].message, /폐기 · 재발급/);
    assertNoLeak(JSON.stringify(r), GH, '응답');
    assert.deepEqual(secretLines(lines), [`[Secrets] tool=send_message kinds=github_token fields=content ref=msg#${r.msg_id} agent=${A} · code=secrets.found`]);
    assertNoLeak(lines.join('\n'), GH, '로그');
  });

  test('send_direct_message — 없으면 예전 응답 · 있으면 warnings', async () => {
    const legacy = (r: Record<string, unknown>) => ({
      msg_id: r.msg_id,
      from: C,
      from_workspace: WS2,
      target_count: 1,
      targets: r.targets,
      type: 'notify',
      is_direct: true,
      cross_workspace: true,
      note: 'DM은 flow 그래프에 표시되지 않습니다. 수신측은 read_messages로 확인합니다.',
    });
    const t = await raw('send_direct_message', { from_agent_id: C, targets: [A], content: '안녕하세요', type: 'notify' });
    same(t, legacy(JSON.parse(t)), 'send_direct_message');

    const content = 'AWS: ' + SAMPLES[6].token;
    const r = await call('send_direct_message', { from_agent_id: C, targets: [A], content, type: 'notify' });
    const { warnings, ...rest } = r;
    assert.deepEqual(rest, legacy(r));
    assert.deepEqual(warnings.map((w: { kind: string; at: number }) => [w.kind, w.at]), [['aws_access_key', 5]]);
    assert.equal(msgContent(r.msg_id), content);
  });

  test('reply_message — 같은 워크스페이스 답장 · DM 답장 둘 다', async () => {
    const orig = await call('send_message', { from_agent_id: A, targets: [B], content: '질문', type: 'question', workspace: WS });
    const legacy = (r: { msg_id: number }) => ({ msg_id: r.msg_id, ref_msg_id: orig.msg_id, from: B, target_count: 1, type: 'answer', workspace: WS });
    const t = await raw('reply_message', { ref_msg_id: orig.msg_id, from_agent_id: B, targets: [A], content: '답', type: 'answer' });
    same(t, legacy(JSON.parse(t)), 'reply_message');
    const r = await call('reply_message', { ref_msg_id: orig.msg_id, from_agent_id: B, targets: [A], content: `키 ${SAMPLES[13].token}`, type: 'answer' });
    const { warnings, ...rest } = r;
    assert.deepEqual(rest, legacy(r));
    assert.deepEqual(warnings.map((w: { kind: string }) => w.kind), ['anthropic_key']);

    const dm = await call('send_direct_message', { from_agent_id: C, targets: [A], content: 'DM 질문', type: 'question' });
    const legacyDm = (x: Record<string, unknown>) => ({
      msg_id: x.msg_id,
      ref_msg_id: dm.msg_id,
      from: A,
      target_count: 1,
      type: 'answer',
      workspace: WS,
      is_direct: true,
      cross_workspace: true,
      note: 'DM(또는 다른 워크스페이스의 메시지)에 답해 DM 으로 보냈습니다(flow 그래프 비표시 · 받는 쪽은 read_messages 로 받습니다).',
    });
    const t2 = await raw('reply_message', { ref_msg_id: dm.msg_id, from_agent_id: A, targets: [C], content: 'DM 답', type: 'answer' });
    same(t2, legacyDm(JSON.parse(t2)), 'reply_message DM');
    const r2 = await call('reply_message', { ref_msg_id: dm.msg_id, from_agent_id: A, targets: [C], content: SAMPLES[19].token, type: 'answer' });
    const { warnings: w2, ...rest2 } = r2;
    assert.deepEqual(rest2, legacyDm(r2));
    assert.deepEqual(w2.map((w: { kind: string; at: number }) => [w.kind, w.at]), [['jwt', 0]]);
  });

  test('⑤ 거절한 호출엔 경고 · 로그 없음(아무것도 안 썼다)', async () => {
    const { r, lines } = await withLogs(() => call('send_message', { from_agent_id: A, targets: ['nobody'], content: GH, type: 'notify', workspace: WS }));
    assert.ok(r.error, JSON.stringify(r));
    assert.equal(r.warnings, undefined);
    assert.deepEqual(secretLines(lines), []);
  });
});

describe('④ set_context', () => {
  /** 옛 구현의 응답 — 바꾸지 말 것(크기 warning 은 2만 자 넘을 때만) */
  const legacy = (r: Record<string, unknown>, key: string, action: string, size: number) => ({ key, workspace: WS, updated_at: r.updated_at, action, size });

  test('없으면 예전 응답(바이트) — 새로 · 덮어쓰기', async () => {
    for (const action of ['created', 'updated']) {
      const value = '{"api":"v2","note":"키는 대시보드에서"}';
      const t = await raw('set_context', { key: 'clean', value, workspace: WS, owner_id: A, summary: '요약' });
      same(t, legacy(JSON.parse(t), 'clean', action, value.length), action);
    }
  });

  test('값(JSON 안의 PEM) · 요약 — 칸마다 한 줄 · 스냅샷 안내 · 크기 warning 과 함께', async () => {
    const value = '{"tls":{"key":"' + PEM_JSON + '"},"pad":"' + 'x'.repeat(20_001) + '"}';
    const summary = `배포 토큰 ${GH}`;
    const { r, lines } = await withLogs(() => call('set_context', { key: 'leaky', value, workspace: WS, owner_id: A, summary }));
    const stored = sqlite.prepare('SELECT value, summary FROM shared_context WHERE workspace_id = ? AND key = ?').get(WS, 'leaky') as { value: string; summary: string };
    assert.deepEqual(stored, { value, summary }, '막지 않는다');
    assert.ok(typeof r.warning === 'string', '크기 warning 은 그대로');
    assert.deepEqual(
      r.warnings.map((w: { kind: string; path: string; at: number }) => [w.kind, w.path, w.at]),
      [
        ['private_key', 'value', value.indexOf('-----BEGIN')],
        ['github_token', 'summary', summary.indexOf(GH)],
      ],
    );
    assert.ok(r.warnings[0].message.includes(`스냅샷(키당 최근 ${SNAPSHOT_KEEP}개)`));
    assertNoLeak(JSON.stringify(r), PEM_JSON, '응답');
    assertNoLeak(JSON.stringify(r), GH, '응답');
    assert.deepEqual(secretLines(lines), [`[Secrets] tool=set_context kinds=private_key,github_token fields=value,summary ref=${WS}/leaky agent=${A} · code=secrets.found`]);
  });

  test('⑤ 값 계약 위반으로 거절하면 경고 없음', async () => {
    const r = await call('set_context', { key: 'bad', value: '{ ' + GH, workspace: WS });
    assert.equal(r.error, 'value_contract_violation');
    assert.equal(r.warnings, undefined);
  });
});

describe('④ register_report · update_report_blocks — lint 경고와 한 칸', () => {
  /** 옛 warningsField 의 몸(2026-10-23 전) — 바꾸지 말 것 */
  const legacyWarnings = (lint: ReturnType<typeof lintReport>) =>
    lint.total ? { warnings: lint.warnings, ...(lint.total > lint.warnings.length ? { warnings_total: lint.total } : {}) } : {};
  const legacyRegister = (id: number, title: string, name: string, version: number, blocks: unknown[]) => ({
    id,
    title,
    template: 'design-report',
    name,
    version,
    path: `/reports/${id}`,
    note: `고칠 때는 바꾼 블록만 update_report_blocks(workspace="${WS}", name="${name}", base_id=${id}, ops=[...]) 로 보내면 됩니다(통째로 다시 보내려면 같은 name 으로 register_report — 어느 쪽이든 새 판이 최신본이 됨). 나중에 찾기=list_reports(workspace="${WS}", from_agent_id="${A}") · 기존 내용 읽어 수정=get_report(workspace="${WS}", name="${name}"). 대시보드 Reports 탭에서도 열람·다운로드.`,
    ...legacyWarnings(lintReport({ title, blocks, readLimit: REPORT_SAFE_CHARS })),
  });
  const CLEAN = [{ type: 'callout', kind: 'info', text: '깨끗한 글' }];
  const LINTY = [{ type: 'callout', kind: 'info', text: '| a | b |\n| --- | --- |\n| 1 | 2 |' }];

  test('register_report — 없으면 예전 응답(바이트 · lint 경고만 있는 판도)', async () => {
    for (const [name, blocks] of [['r-clean', CLEAN], ['r-linty', LINTY]] as const) {
      const t = await raw('register_report', { workspace: WS, from_agent_id: A, name, title: '제목', blocks });
      same(t, legacyRegister(JSON.parse(t).id, '제목', name, 1, [...blocks]), name);
      assert.equal(JSON.parse(t).warnings?.[0]?.code, name === 'r-linty' ? 'markdown_table_in_text' : undefined, `${name} — lint 경고가 정말 실린 판도 대조한다`);
    }
  });

  test('register_report — 제목 · code 블록 · meta 의 비밀 + lint 경고: 비밀이 앞 · 판은 들어간다', async () => {
    const title = `릴리스 ${SAMPLES[16].token}`;
    const blocks = [...LINTY, { type: 'code', lang: 'bash', content: `export GITHUB_TOKEN=${GH}` }];
    const meta = { footer: `slack ${SAMPLES[17].token}` };
    const { r, lines } = await withLogs(() => call('register_report', { workspace: WS, from_agent_id: A, name: 'r-leak', title, blocks, meta }));
    const data = (sqlite.prepare('SELECT data FROM reports WHERE id = ?').get(r.id) as { data: string }).data;
    assert.ok(data.includes(GH), '막지 않는다');
    const kinds = r.warnings.map((w: { code: string; kind?: string; path: string; i?: number }) => [w.code, w.kind ?? null, w.path, w.i ?? null]);
    assert.deepEqual(kinds, [
      ['secret_shape', 'openai_key', 'title', null],
      ['secret_shape', 'github_token', 'blocks[1].content', 1],
      ['secret_shape', 'slack_token', 'meta.footer', null],
      ['markdown_table_in_text', null, 'blocks[0].text', 0],
    ]);
    assert.equal(r.warnings_total, undefined);
    assert.match(r.warnings[0].message, /지울 수 없습니다\(append-only\)/);
    for (const s of [SAMPLES[16], SAMPLES[8], SAMPLES[17]]) assertNoLeak(JSON.stringify(r.warnings), s.token, s.name);
    assert.deepEqual(secretLines(lines), [
      `[Secrets] tool=register_report kinds=openai_key,github_token,slack_token fields=title,blocks[1].content,meta.footer ref=report#${r.id} agent=${A} · code=secrets.found`,
    ]);
  });

  test('register_report — lint 경고가 상한을 채워도 비밀 경고는 앞에 남고 warnings_total 은 합', async () => {
    const many = Array.from({ length: 25 }, () => LINTY[0]);
    const blocks = [...many, { type: 'callout', kind: 'warn', text: GH }];
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'r-many', title: '많은 경고', blocks });
    const lint = lintReport({ title: '많은 경고', blocks, readLimit: REPORT_SAFE_CHARS });
    assert.equal(r.warnings.length, 20);
    assert.equal(r.warnings[0].code, 'secret_shape');
    assert.equal(r.warnings[0].i, 25);
    assert.equal(r.warnings_total, lint.total + 1);
  });

  test('update_report_blocks — 없으면 예전 응답 · 넣은 · 바꾼 블록만 본다(옮긴 블록의 옛 비밀은 되풀이하지 않는다)', async () => {
    const base = await call('register_report', { workspace: WS, from_agent_id: A, name: 'u', title: '고칠 판', blocks: [{ type: 'callout', kind: 'info', text: `옛 ${GH}` }, ...CLEAN] });
    assert.equal(base.warnings.length, 1);
    const legacy = (r: Record<string, unknown>, base_id: number) => ({
      id: r.id,
      path: `/reports/${r.id}`,
      name: 'u',
      version: r.version,
      base_id,
      applied: r.applied,
      blocks: r.blocks,
      rendered_size: r.rendered_size,
      readable_whole: true,
      note: `판 #${r.id} 가 최신본입니다 — 다음에 고칠 때는 base_id=${r.id}. get_report(workspace="${WS}", name="u") 로 통째로 읽힙니다.`,
    });
    // 깨끗한 블록만 바꿨다 — 옮긴 블록 0 의 비밀은 이번 판에서 다시 알리지 않는다(lint 와 같은 규칙)
    const t = await raw('update_report_blocks', { workspace: WS, name: 'u', from_agent_id: A, base_id: base.id, ops: [{ op: 'replace', i: 1, block: { type: 'callout', kind: 'info', text: '고친 글' } }] });
    same(t, legacy(JSON.parse(t), base.id), 'update_report_blocks');

    const v2 = JSON.parse(t).id as number;
    const jwt = SAMPLES[19].token;
    const r = await call('update_report_blocks', {
      workspace: WS,
      name: 'u',
      from_agent_id: A,
      base_id: v2,
      ops: [{ op: 'insert', before: 2, block: { type: 'callout', kind: 'info', text: `새 ${jwt}` } }],
      title: `제목 ${SAMPLES[6].token}`,
      meta: { tag: 'ok' },
    });
    const { warnings, ...rest } = r;
    assert.deepEqual(rest, legacy(r, v2));
    assert.deepEqual(
      warnings.map((w: { kind: string; path: string; i?: number; at: number }) => [w.kind, w.path, w.i ?? null, w.at]),
      [
        ['aws_access_key', 'title', null, 3],
        ['jwt', 'blocks[2].text', 2, 2],
      ],
    );

    // edit_text 로 고친 블록은 다시 본다 — 그 판에도 비밀이 남아 있으면 알린다
    const r3 = await call('update_report_blocks', { workspace: WS, name: 'u', from_agent_id: A, base_id: r.id, ops: [{ op: 'edit_text', i: 0, field: 'text', offset: 0, expect: '옛', insert: '예전' }] });
    assert.deepEqual(r3.warnings.map((w: { kind: string; path: string; at: number }) => [w.kind, w.path, w.at]), [['github_token', 'blocks[0].text', 3]]);
  });
});

// ⑥ 병적 입력(L6 검토 10-23 ①) — 검사는 쓰기가 커밋된 뒤 허브 이벤트 루프에서 돈다. 되돌아가기가 지수 · 2차면 허브 전체가 멈춘다.
//    크기를 단계로 키우며 잰다 — 퇴행하면 예산을 처음 넘는 단계에서 바로 멈춰(지수면 n=28 근처 · 수백 ms) 시험이 끝없이 걸리지 않는다.
//    예산은 넉넉히(다른 시험과 동시 부하) — 선형이면 가장 큰 단계도 수 ms, 첫 판은 같은 단계에서 초 단위였다.
describe('⑥ 병적 입력 — 글 길이에 선형', () => {
  const BUDGET_MS = 250;
  const EXP = [10, 14, 18, 20, 22, 24, 26, 28, 30, 32, 40, 10_000];
  const QUAD = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000];
  const HEAD = '-----BEGIN RSA ' + 'PRIVATE KEY-----\n';
  const CASES: [string, (n: number) => string, number[]][] = [
    ['개인 키 · 머리 줄 꼴 되풀이(첫 판 지수)', (n) => HEAD + 'Note: '.repeat(n) + '.', EXP],
    ['개인 키 · 머리 줄 뒤 공백(첫 판 2차)', (n) => HEAD + 'a:' + ' '.repeat(n), QUAD],
    ['개인 키 · 머리 되풀이', (n) => ('-----BEGIN ' + 'PRIVATE KEY-----\n').repeat(n), QUAD],
    ['개인 키 · 머리 이름 칸 되풀이', (n) => '-----BEGIN ' + 'AB '.repeat(n) + 'X PRIVATE KEY', QUAD],
    ['AWS', (n) => ' AKIA'.repeat(n) + ' AS' + 'IA' + 'A'.repeat(n), QUAD],
    ['GitHub · 끝 \\b 에서 되돌아가기', (n) => (' gh' + 'p_' + 'a'.repeat(40) + '_').repeat(n / 10) + ' gh' + 'p_' + 'a'.repeat(n) + '_', QUAD],
    ['GitHub fine-grained', (n) => ('-github' + '_pat_' + 'a'.repeat(10)).repeat(n), QUAD],
    ['Anthropic · 되풀이', (n) => '-sk-ant-'.repeat(n), QUAD],
    ['Anthropic · 이름표 자리 긴 소문자', (n) => ' sk-ant-' + 'a'.repeat(n * 4), QUAD],
    ['OpenAI · sk- 되풀이(첫 판 2차)', (n) => '-sk-'.repeat(n) + OAI, QUAD],
    ['OpenAI · 표식 되풀이', (n) => ('-sk-' + 'a'.repeat(16) + OAI).repeat(n), QUAD],
    // 퇴행(표식을 글 끝까지 찾기)은 문자열 검색이 빨라 3만 단계에서는 예산 근처다 — 12.8만까지 키운다(선형이면 수 ms)
    ['OpenAI · 짧은 sk- 토막 되풀이', (n) => '-sk-x '.repeat(n) + OAI, [...QUAD, 64_000, 128_000]],
    ['Slack', (n) => '-xoxb-1'.repeat(n) + ' xoxb-' + '1'.repeat(n * 4), QUAD],
    ['JWT · eyJ 되풀이(첫 판 2차)', (n) => '-eyJ'.repeat(n), QUAD],
    ['JWT · 토막 되풀이', (n) => ('.eyJ' + 'a'.repeat(10)).repeat(n), QUAD],
    ['JWT · 세 토막 꼴 되풀이(머리가 JSON 아님)', (n) => ('-eyJaaaaaaaa.aaaaaaaa.' + 'a'.repeat(16)).repeat(n), QUAD],
    // 꾸민 글: 머리가 "alg" 가 들고 } 로 끝나지만 깨진 JSON — 하나마다 JSON.parse 가 던진다
    ['JWT · 깨진 JSON 머리 되풀이(꾸민 글)', (n) => ('-' + b64url('{"alg"}') + '.aaaaaaaa.' + 'a'.repeat(16)).repeat(n), QUAD],
    ['허브 토큰 · 접두사 되풀이', (n) => ' hub' + 'st_'.repeat(n) + 'a'.repeat(n), QUAD],
    ['허브 토큰 · 43자 + 꼬리 되풀이', (n) => (' hub' + 'sp_' + 'a'.repeat(44)).repeat(n), QUAD],
  ];
  for (const [name, gen, sizes] of CASES) {
    test(name, () => {
      for (const n of sizes) {
        const text = gen(n);
        const t0 = performance.now();
        findSecretShapes(text);
        const ms = performance.now() - t0;
        assert.ok(ms < BUDGET_MS, `${name}: n=${n} (${text.length.toLocaleString()}자) ${ms.toFixed(0)}ms ≥ ${BUDGET_MS}ms — 되돌아가기가 선형이 아니다`);
      }
    });
  }

  test('라이브 길 send_message — 첫 판 지수 입력도 바로 끝난다(단계로 키워 1만 번까지) · 쓰기는 그대로', async () => {
    for (const n of [20, 22, 24, 26, 28, 30, 32, 10_000]) {
      const content = HEAD + 'Note: '.repeat(n) + '.';
      const t0 = performance.now();
      const r = await call('send_message', { from_agent_id: A, targets: [B], content, type: 'notify', workspace: WS });
      const ms = performance.now() - t0;
      assert.ok(ms < BUDGET_MS * 2, `n=${n} ${ms.toFixed(0)}ms`);
      assert.equal(msgContent(r.msg_id), content);
      assert.equal(r.warnings, undefined, '본문 없는 머리는 키가 아니다');
    }
  });
});

// ⑦ 검사가 던지면 "저장은 됐는데 오류"가 된다(L6 검토 ②) — 되부름 없이 돌고 · 그래도 던지면 삼키고 error 로그 한 줄
describe('⑦ 깊은 값 · 검사 실패', () => {
  const nest = (depth: number, leaf: unknown) => {
    let v = leaf;
    for (let k = 0; k < depth; k++) v = [v];
    return v;
  };

  test('register_report — meta 3,000 겹 안의 비밀: 오류가 아니고 · 판은 하나 · 경고 경로는 줄여 싣는다', async () => {
    const before = (sqlite.prepare('SELECT COUNT(*) c FROM reports').get() as { c: number }).c;
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'r-deep', title: '깊은 meta', blocks: CLEAN_BLOCKS, meta: { deep: nest(3_000, GH) } });
    assert.equal(r.error, undefined, JSON.stringify(r).slice(0, 300));
    assert.equal((sqlite.prepare('SELECT COUNT(*) c FROM reports').get() as { c: number }).c, before + 1);
    assert.equal(r.warnings.length, 1);
    assert.equal(r.warnings[0].kind, 'github_token');
    assert.ok(r.warnings[0].path.startsWith('meta.deep[0][0]') && r.warnings[0].path.includes('…'), r.warnings[0].path.slice(0, 40));
    assert.ok(r.warnings[0].path.length <= MAX_PATH_CHARS + 1);
    assertNoLeak(JSON.stringify(r.warnings), GH, '응답');
  });

  test('되부름이 없다 — 20만 겹도 스택을 넘기지 않고 찾는다', () => {
    const spots = scanSecretFields([{ path: 'meta', value: nest(200_000, `x ${GH}`) }]);
    assert.deepEqual(
      spots.map((s) => [s.kind, s.at]),
      [['github_token', 2]],
    );
  });

  test('검사가 던져도 checkSecrets 는 던지지 않는다 — 빈 경고 · error 로그 한 줄(오류 이름만 · 값 없음)', () => {
    const evil = {};
    Object.defineProperty(evil, 'x', {
      enumerable: true,
      get() {
        throw new TypeError(`boom ${GH}`);
      },
    });
    const errs: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void errs.push(a.map(String).join(' '));
    try {
      assert.deepEqual(checkSecrets('t', [{ path: 'meta', value: evil }], SECRET_REMEDY.report, 'report#1', 'a'), []);
    } finally {
      console.error = orig;
    }
    assert.equal(errs.length, 1);
    assert.ok(errs[0].startsWith('[Secrets] scan failed: tool=t ref=report#1 error=TypeError'), errs[0]);
    assertNoLeak(errs.join('\n'), GH, 'error 로그');
  });
});

// ⑧ 키도 사용자가 쓴 글이다(L6 검토 ④) — 객체 키 · 컨텍스트 키가 비밀이면 경로 · 로그 ref 에서 가린다(그리고 키 자체도 알린다)
describe('⑧ 키 가리기', () => {
  test('register_report — meta 의 키가 토큰 · 값도 토큰: 경고 · 로그 어디에도 둘 다 없다', async () => {
    const [ka, vb] = [SAMPLES[9].token, SAMPLES[17].token];
    const longKey = 'k'.repeat(300);
    const { r, lines } = await withLogs(() =>
      call('register_report', { workspace: WS, from_agent_id: A, name: 'r-keys', title: '키', blocks: CLEAN_BLOCKS, meta: { [ka]: vb, 설정: { [longKey]: GH } } }),
    );
    assert.deepEqual(
      r.warnings.map((w: { kind: string; path: string; at: number }) => [w.kind, w.path, w.at]),
      [
        ['github_token', `meta.${MASKED_KEY}`, 0],
        ['slack_token', `meta.${MASKED_KEY}`, 0],
        ['github_token', `meta.설정.${MASKED_KEY}`, 0],
      ],
    );
    for (const t of [ka, vb, GH]) {
      assertNoLeak(JSON.stringify(r.warnings), t, '응답 warnings');
      assertNoLeak(lines.join('\n'), t, '로그');
    }
    assert.ok(!JSON.stringify(r.warnings).includes(longKey.slice(0, 80)), '긴 키는 경로에 싣지 않는다');
  });

  test('set_context — 키가 토큰: path=key 로 알리고 로그 ref 는 가린 이름', async () => {
    const key = SAMPLES[10].token;
    const { r, lines } = await withLogs(() => call('set_context', { key, value: '평범한 값', workspace: WS, owner_id: A }));
    assert.deepEqual(r.warnings.map((w: { kind: string; path: string }) => [w.kind, w.path]), [['github_token', 'key']]);
    assert.deepEqual(secretLines(lines), [`[Secrets] tool=set_context kinds=github_token fields=key ref=${WS}/${MASKED_KEY} agent=${A} · code=secrets.found`]);
  });
});

describe('툴 설명', () => {
  test('여섯 쓰기 툴 설명에 같은 한 문장 · NFKC 로 바뀌지 않는다', () => {
    for (const t of ['send_message', 'send_direct_message', 'reply_message', 'set_context', 'register_report', 'update_report_blocks']) {
      assert.ok(descs[t].endsWith(SECRET_DESCRIPTION_NOTE), t);
      assert.equal(descs[t].normalize('NFKC'), descs[t], t);
    }
  });
});
