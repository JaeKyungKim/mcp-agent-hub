// 머신 잠금 판정 순수 함수(src/machines/rules.ts) — 배타 불변식 · 엄격한 선착순 · 기한·유예(D8) · 줄 생존 · 지문 가드 ·
// join 네 갈래. DB 없이 시각을 인자로 넣어 경계를 밟는다. 틀려도 조용한 규칙들이라(두 실행이 겹치거나 줄이 영원히 막힌다)
// 경계마다 양쪽을 다 단언한다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  EMPTY_SOURCE_FINGERPRINT,
  FINGERPRINT_PREFIX,
  BOOT_GRACE_MS,
  QUEUE_LIVENESS_MS,
  checkFingerprint,
  isValidName,
  decideJoin,
  normalizeRules,
  compatible,
  modesInUse,
  grantable,
  grantableNow,
  compatMatrix,
  waitReasons,
  positionOf,
  heldExpired,
  queueTimedOut,
  checkLease,
  checkExpected,
  expectedEnd,
  autoExtendCap,
  decideAutoExtend,
  capNoticeDue,
  CAP_NOTICE_LEAD_MIN,
  decideLostNotice,
  LOST_NOTICE_WINDOW_MS,
  type ActiveClaim,
  type Pair,
} from '../src/machines/rules';

const fp = (s: string) =>
  createHash('sha256')
    .update(FINGERPRINT_PREFIX + s, 'utf8')
    .digest('hex');
const MIN = 60_000;

describe('지문 가드 (설계 §4.3 · #6302 C6)', () => {
  test('빈 원본의 해시는 크로스 체크가 재현한 상수다', () => {
    assert.ok(EMPTY_SOURCE_FINGERPRINT.startsWith('f2bcf483d288'), EMPTY_SOURCE_FINGERPRINT);
    assert.equal(EMPTY_SOURCE_FINGERPRINT, fp(''));
  });
  test('64 hex 소문자만 받고 빈 원본 상수는 거절한다', () => {
    assert.deepEqual(checkFingerprint(fp('IOPlatformUUID-1')), { ok: true });
    assert.deepEqual(checkFingerprint(EMPTY_SOURCE_FINGERPRINT), {
      ok: false,
      reason: 'empty_source',
    });
    assert.deepEqual(checkFingerprint(fp('a').toUpperCase()), { ok: false, reason: 'shape' });
    assert.deepEqual(checkFingerprint(fp('a').slice(1)), { ok: false, reason: 'shape' });
    assert.deepEqual(checkFingerprint(fp('a') + '0'), { ok: false, reason: 'shape' });
    assert.deepEqual(checkFingerprint(undefined), { ok: false, reason: 'shape' });
  });
  test('이름 규칙 — 소문자 a-z 0-9 - _ 1~32자', () => {
    for (const ok of ['mac', 'ubuntu-rig_2', 'a', 'x'.repeat(32)]) assert.ok(isValidName(ok), ok);
    for (const bad of ['', 'Mac', 'mac mini', 'x'.repeat(33), 'mac/1', 7])
      assert.ok(!isValidName(bad), String(bad));
  });
});

describe('join_machine 네 갈래 (설계 §4.3)', () => {
  const mac = { id: 'm_1', name: 'mac' };
  test('아는 지문 + 같은 이름(또는 생략) = 등록', () => {
    assert.deepEqual(decideJoin(mac, undefined, 'mac'), { kind: 'join', machineId: 'm_1' });
    assert.deepEqual(decideJoin(mac, undefined, undefined), { kind: 'join', machineId: 'm_1' });
  });
  test('아는 지문 + 다른 이름 = name_mismatch(기존 이름을 알려 준다 — 복제 이미지일 수 있음)', () => {
    assert.deepEqual(decideJoin(mac, undefined, 'mac2'), {
      kind: 'name_mismatch',
      existingName: 'mac',
    });
  });
  test('모르는 지문 + 쓰이는 이름 = name_taken · 새 이름 = create · 이름 없음 = name_required', () => {
    assert.deepEqual(decideJoin(undefined, fp('other'), 'mac'), { kind: 'name_taken' });
    assert.deepEqual(decideJoin(undefined, undefined, 'mac'), { kind: 'create' });
    assert.deepEqual(decideJoin(undefined, undefined, undefined), { kind: 'name_required' });
  });
});

describe('규칙표 (설계 §5 · D6)', () => {
  test('맥의 첫 표 — 정규화(쌍 정렬·중복 제거)', () => {
    const r = normalizeRules(
      ['exclusive', 'dds', 'shared'],
      [
        ['dds', 'dds'],
        ['shared', 'dds'],
        ['dds', 'shared'],
      ],
    );
    assert.ok(r.ok);
    assert.deepEqual(r.rules, {
      modes: ['exclusive', 'dds', 'shared'],
      conflicts: [
        ['dds', 'dds'],
        ['dds', 'shared'],
      ],
    });
  });
  test('기본 두 모드는 지울 수 없다 · 중복·이름 규칙·없는 모드는 거절', () => {
    assert.equal(normalizeRules(['shared', 'dds'], []).ok, false);
    assert.equal(normalizeRules(['exclusive', 'dds'], []).ok, false);
    assert.equal(normalizeRules(['exclusive', 'shared', 'dds', 'dds'], []).ok, false);
    assert.equal(normalizeRules(['exclusive', 'shared', 'DDS'], []).ok, false);
    assert.equal(normalizeRules(['exclusive', 'shared'], [['shared', 'gpu']]).ok, false);
    assert.equal(normalizeRules(['exclusive', 'shared'], [['shared']]).ok, false);
    assert.equal(normalizeRules('exclusive', []).ok, false);
  });
  test('⭐ exclusive 는 충돌 쌍에 넣을 수 없다 — 배타 불변식은 표로 못 바꾼다', () => {
    const r = normalizeRules(['exclusive', 'shared'], [['exclusive', 'shared']]);
    assert.equal(r.ok, false);
  });
  test('지우려는 모드가 쓰이고 있으면 알려 준다', () => {
    assert.deepEqual(modesInUse(['exclusive', 'shared'], ['dds', 'shared', 'dds']), ['dds']);
    assert.deepEqual(modesInUse(['exclusive', 'shared', 'dds'], ['dds']), []);
  });
});

describe('겹침 판정 — 배타 불변식', () => {
  const mac: Pair[] = [['dds', 'dds']];
  test('⭐ 배타는 무엇과도(배타끼리도) 안 겹친다 — 표가 비어 있어도', () => {
    for (const m of ['exclusive', 'shared', 'dds']) {
      assert.equal(compatible('exclusive', m, []), false, `exclusive×${m}`);
      assert.equal(compatible(m, 'exclusive', []), false, `${m}×exclusive`);
    }
  });
  test('공유끼리 · dds×shared 는 같이 돈다 · dds×dds 는 맥 표로 금지(순서 무관)', () => {
    assert.equal(compatible('shared', 'shared', mac), true);
    assert.equal(compatible('dds', 'shared', mac), true);
    assert.equal(compatible('shared', 'dds', mac), true);
    assert.equal(compatible('dds', 'dds', mac), false);
    assert.equal(
      compatible('dds', 'dds', []),
      true,
      '표가 풀리면 같이 돈다(H-118 뒤 — 규칙표를 바꿀 수 있어야 하는 이유)',
    );
    assert.equal(compatible('shared', 'dds', [['dds', 'shared']]), false);
  });
});

const c = (
  id: string,
  status: 'held' | 'queued',
  mode: string,
  t: number,
  seq = 0,
): ActiveClaim => ({
  id,
  status,
  mode,
  requestedAt: t,
  seq,
});
const ids = (xs: ActiveClaim[]) => xs.map((x) => x.id);

describe('엄격한 선착순 (D7)', () => {
  const mac: Pair[] = [['dds', 'dds']];
  test('빈 머신 — 맨 앞부터 겹치지 않는 동안 잡아 준다', () => {
    const q = [
      c('a', 'queued', 'shared', 1),
      c('b', 'queued', 'shared', 2),
      c('x', 'queued', 'exclusive', 3),
    ];
    assert.deepEqual(ids(grantable(q, mac)), ['a', 'b']);
  });
  test('⭐ 앞이 막히면 뒤가 겹치지 않아도 앞지르지 못한다', () => {
    const q = [c('h', 'held', 'dds', 0), c('d', 'queued', 'dds', 1), c('s', 'queued', 'shared', 2)];
    assert.deepEqual(
      ids(grantable(q, mac)),
      [],
      'shared 는 dds 쥔 쪽과 겹치지 않지만 줄 앞의 dds 뒤에 선다',
    );
  });
  test('배타가 쥐면 아무도 못 잡는다 · 배타가 줄 맨 앞이면 쥔 것이 없을 때만', () => {
    assert.deepEqual(
      ids(grantable([c('h', 'held', 'exclusive', 0), c('s', 'queued', 'shared', 1)], mac)),
      [],
    );
    assert.deepEqual(
      ids(grantable([c('h', 'held', 'shared', 0), c('x', 'queued', 'exclusive', 1)], mac)),
      [],
    );
    assert.deepEqual(
      ids(grantable([c('x', 'queued', 'exclusive', 1), c('s', 'queued', 'shared', 2)], mac)),
      ['x'],
    );
  });
  test('방금 잡아 준 것과도 겹치면 멈춘다', () => {
    const q = [
      c('d1', 'queued', 'dds', 1),
      c('d2', 'queued', 'dds', 2),
      c('s', 'queued', 'shared', 3),
    ];
    assert.deepEqual(ids(grantable(q, mac)), ['d1']);
  });
  test('같은 시각이면 seq(먼저 들어온 행) 순서', () => {
    const q = [c('late', 'queued', 'dds', 5, 9), c('early', 'queued', 'dds', 5, 3)];
    assert.deepEqual(ids(grantable(q, mac)), ['early']);
    assert.equal(positionOf(q, 'early'), 1);
    assert.equal(positionOf(q, 'late'), 2);
    assert.equal(positionOf(q, 'nope'), 0);
  });
});

describe('기한 · 허브 기동 뒤 유예(D8) · 줄 생존', () => {
  const longAgo = 0;
  test('유예 밖 — 기한을 넘기는 순간 만료(경계 포함 여부까지)', () => {
    const now = 100 * MIN;
    assert.equal(heldExpired(now, now, longAgo), false, '기한 == 지금 은 아직 쥔 것');
    assert.equal(heldExpired(now - 1, now, longAgo), true);
  });
  test('⭐ 유예 안 — 허브가 없던 동안 기한이 지났어도 기동 + 10분까지는 쥔 것', () => {
    const boot = 1000 * MIN;
    const expiredDuringOutage = boot - 300 * MIN;
    assert.equal(heldExpired(expiredDuringOutage, boot + 1, boot), false);
    assert.equal(heldExpired(expiredDuringOutage, boot + BOOT_GRACE_MS, boot), false);
    assert.equal(heldExpired(expiredDuringOutage, boot + BOOT_GRACE_MS + 1, boot), true);
  });
  test('줄 생존 — 10분 넘게 소식이 없으면 양보 · 바닥은 기동 시각', () => {
    const now = 500 * MIN;
    assert.equal(queueTimedOut(now - QUEUE_LIVENESS_MS, now, longAgo), false);
    assert.equal(queueTimedOut(now - QUEUE_LIVENESS_MS - 1, now, longAgo), true);
    const boot = now - 2 * MIN;
    assert.equal(
      queueTimedOut(now - 600 * MIN, now, boot),
      false,
      '허브가 없던 동안의 침묵은 세지 않는다',
    );
    assert.equal(queueTimedOut(now - 600 * MIN, boot + QUEUE_LIVENESS_MS + 1, boot), true);
  });
});

describe('분 인자', () => {
  test('임대 — 정수 1~180 · 생략 10(2단계 — 허브가 늘린다) · 조용히 자르지 않는다', () => {
    assert.deepEqual(checkLease(undefined), { ok: true, minutes: 10 });
    assert.deepEqual(checkLease(1), { ok: true, minutes: 1 });
    assert.deepEqual(checkLease(180), { ok: true, minutes: 180 });
    for (const bad of [0, 181, 1.5, -3, '10']) assert.equal(checkLease(bad).ok, false, String(bad));
  });
  test('예상 — 정수 1~1440 · 생략 null', () => {
    assert.deepEqual(checkExpected(undefined), { ok: true, minutes: null });
    assert.deepEqual(checkExpected(1440), { ok: true, minutes: 1440 });
    for (const bad of [0, 1441, 2.5]) assert.equal(checkExpected(bad).ok, false, String(bad));
  });
  test('예상 끝 = max(임대 끝, 잡힌 시각 + 예상) — 예상이 없으면 임대 끝', () => {
    assert.equal(expectedEnd(0, 10 * MIN, null), 10 * MIN);
    assert.equal(expectedEnd(0, 10 * MIN, 90), 90 * MIN);
    assert.equal(expectedEnd(0, 100 * MIN, 90), 100 * MIN, '예상을 넘겨 연장 중이면 임대 끝');
  });
});

describe('보여 주기용 판정 — 상세 화면이 판정을 한 벌 더 갖지 않게 (2026-10-12)', () => {
  const MODES = ['exclusive', 'dds', 'shared'];
  const mac: Pair[] = [['dds', 'dds']];
  test('같이 돌 수 있나 — modes 순서 그대로 · exclusive 는 자기 자신과도 안 된다 · 표에 없는 쌍은 된다', () => {
    assert.deepEqual(compatMatrix(MODES, mac), [
      [false, false, false],
      [false, false, true],
      [false, true, true],
    ]);
    assert.deepEqual(compatMatrix(['shared', 'build'], []), [
      [true, true],
      [true, true],
    ]);
  });
  test('⭐ 지금 바로 잡히는 모드 — 줄이 막혀 있으면 겹치지 않는 모드라도 없다(엄격한 선착순)', () => {
    assert.deepEqual(grantableNow([], MODES, mac), MODES, '빈 머신은 무엇이든');
    assert.deepEqual(grantableNow([c('h', 'held', 'dds', 0)], MODES, mac), ['shared']);
    assert.deepEqual(
      grantableNow([c('h', 'held', 'dds', 0), c('q', 'queued', 'dds', 1)], MODES, mac),
      [],
      'shared 는 dds 쥔 쪽과 겹치지 않지만 줄 앞의 dds 뒤에 선다',
    );
    assert.deepEqual(grantableNow([c('h', 'held', 'shared', 0)], MODES, mac), ['dds', 'shared']);
  });
  test('⭐ 기다리는 이유 — 쥔 것과 겹침(그 잠금·모드) · 앞 차례 뒤(그 잠금·순번) · 판정하면 잡힘', () => {
    const r = waitReasons(
      [
        c('h', 'held', 'dds', 0),
        c('q1', 'queued', 'dds', 1),
        c('q2', 'queued', 'shared', 2),
        c('q3', 'queued', 'exclusive', 3),
      ],
      mac,
    );
    assert.deepEqual(r.get('q1'), { kind: 'conflict', claimId: 'h', mode: 'dds' });
    assert.deepEqual(r.get('q2'), { kind: 'behind', claimId: 'q1', position: 1 });
    assert.deepEqual(
      r.get('q3'),
      { kind: 'conflict', claimId: 'h', mode: 'dds' },
      '뒤에 서 있어도 쥔 것과 겹치면 그게 이유',
    );
    const ready = waitReasons(
      [c('a', 'queued', 'shared', 1), c('x', 'queued', 'exclusive', 2)],
      mac,
    );
    assert.deepEqual(ready.get('a'), { kind: 'ready' });
    assert.deepEqual(
      ready.get('x'),
      { kind: 'conflict', claimId: 'a', mode: 'shared' },
      '판정하면 먼저 잡힐 앞 요청과 겹치는 것도 겹침이다(grantable 과 같다)',
    );
  });
  test('⭐ 전수 대조 — ready = grantable · 막힌 줄이면 바로 잡히는 모드 없음 · 이유가 가리키는 잠금이 정말 그렇다', () => {
    const combos: ActiveClaim[][] = [];
    const walk = (held: number, queued: number, acc: ActiveClaim[]) => {
      if (held === 0 && queued === 0) return combos.push(acc);
      for (const m of MODES) {
        if (held > 0)
          walk(held - 1, queued, [...acc, c(`h${acc.length}`, 'held', m, 0, acc.length)]);
        else
          walk(0, queued - 1, [...acc, c(`q${acc.length}`, 'queued', m, acc.length, acc.length)]);
      }
    };
    for (let h = 0; h <= 2; h++) for (let q = 0; q <= 3; q++) walk(h, q, []);
    assert.ok(combos.length > 300, `조합이 너무 적다(${combos.length})`);
    for (const claims of combos) {
      const g = ids(grantable(claims, mac));
      const r = waitReasons(claims, mac);
      const queue = claims.filter((x) => x.status === 'queued');
      assert.deepEqual(
        queue.filter((x) => r.get(x.id)?.kind === 'ready').map((x) => x.id),
        g,
      );
      const firstBlocked = queue.findIndex((x) => r.get(x.id)?.kind !== 'ready');
      const now = grantableNow(claims, MODES, mac);
      if (firstBlocked >= 0) assert.deepEqual(now, [], JSON.stringify(claims));
      const ahead = claims.filter((x) => x.status === 'held' || g.includes(x.id));
      for (const q of queue) {
        const why = r.get(q.id);
        assert.ok(why, '줄의 모든 요청에 이유가 있다');
        if (why.kind === 'conflict') {
          const by = ahead.find((x) => x.id === why.claimId);
          assert.ok(
            by && by.mode === why.mode && !compatible(by.mode, q.mode, mac),
            JSON.stringify({ claims, q, why }),
          );
        }
        if (why.kind === 'behind') {
          assert.equal(why.claimId, queue[firstBlocked].id);
          assert.equal(why.position, firstBlocked + 1);
          assert.ok(
            ahead.every((x) => compatible(x.mode, q.mode, mac)),
            '쥔 것과 겹치면 behind 가 아니다',
          );
        }
      }
    }
  });
});

// ─── 2단계 (2026-10-13 · docs/DESIGN-machine-lock-2.md) ─────────────────────────────

describe('2단계 — 자동 연장 상한 (§2 · E3)', () => {
  const G = Date.parse('2026-10-13T00:00:00.000Z');
  test('예상이 없으면 잡힌 시각 + 60분 · 있으면 + 예상 + max(15분, 예상의 50%)', () => {
    assert.equal(autoExtendCap(G, null, null), G + 60 * MIN);
    assert.equal(autoExtendCap(G, 20, null), G + 35 * MIN, '20 + 15(여유의 바닥)');
    assert.equal(autoExtendCap(G, 30, null), G + 45 * MIN, '30 + 15 — 50% 와 같다');
    assert.equal(
      autoExtendCap(G, 45, null),
      G + 67.5 * MIN,
      '첫날 예상을 넘긴 1건(45 → 59분)도 안 걸린다',
    );
    assert.equal(autoExtendCap(G, 120, null), G + 180 * MIN);
  });
  test('직접 연장 끝이 더 늦으면 상한이 거기까지 오른다(밝힌 뜻이 우선) · 더 이르면 그대로', () => {
    assert.equal(autoExtendCap(G, 20, G + 90 * MIN), G + 90 * MIN);
    assert.equal(autoExtendCap(G, 20, G + 10 * MIN), G + 35 * MIN);
  });
});

describe('2단계 — 상한 알림 시점 (capNoticeDue · 10-13 고침)', () => {
  const N = Date.parse('2026-10-13T05:00:00.000Z');
  const lead = CAP_NOTICE_LEAD_MIN * MIN;
  test('상한에 있는 잠금이 끝나기 10분 안일 때만 — 경계 == 보냄 · +1ms == 안 보냄', () => {
    assert.equal(capNoticeDue({ expiresAt: N + lead, leaseMinutes: 150, cap: N + lead }, N), true);
    assert.equal(
      capNoticeDue({ expiresAt: N + lead + 1, leaseMinutes: 150, cap: N + lead + 1 }, N),
      false,
    );
  });
  test('⭐ 상한에 닿았어도 끝이 멀면 안 보낸다(임대 150분 핀이 한 번 연장으로 상한에 닿은 순간 — 라이브 #6876)', () => {
    assert.equal(
      capNoticeDue({ expiresAt: N + 127 * MIN, leaseMinutes: 150, cap: N + 127 * MIN }, N),
      false,
    );
  });
  test('상한 전(허브가 아직 늘린다)이면 끝이 가까워도 안 보낸다 · 2분 미만 임대는 대상이 아니다', () => {
    assert.equal(
      capNoticeDue({ expiresAt: N + 5 * MIN, leaseMinutes: 10, cap: N + 30 * MIN }, N),
      false,
    );
    assert.equal(capNoticeDue({ expiresAt: N + MIN, leaseMinutes: 1, cap: N }, N), false);
  });
  test('밝힌 임대가 상한을 넘으면(늘릴 일 없이 이미 상한 밖) 끝나기 10분 안에 보낸다', () => {
    assert.equal(
      capNoticeDue({ expiresAt: N + 9 * MIN, leaseMinutes: 150, cap: N - 90 * MIN }, N),
      true,
    );
  });
});

describe('2단계 — 늘릴까 (decideAutoExtend)', () => {
  const N = Date.parse('2026-10-13T01:00:00.000Z');
  const cap = N + 60 * MIN;
  const c = (expiresIn: number, lease = 10) => ({
    expiresAt: N + expiresIn,
    leaseMinutes: lease,
    cap,
  });
  test('남은 임대가 절반 이하일 때만 — 절반 == 늘림 · 절반 + 1ms == 안 늘림', () => {
    assert.deepEqual(decideAutoExtend(c(5 * MIN), N, N), {
      extend: true,
      expiresAt: N + 10 * MIN,
      reachedCap: false,
    });
    assert.deepEqual(decideAutoExtend(c(5 * MIN + 1), N, N), { extend: false });
  });
  test('⭐ 새 끝 = 마지막 신호 + 임대(지금 + 임대가 아니다) — 세션이 죽으면 마지막 신호에서 임대만큼 뒤에 풀린다', () => {
    const d = decideAutoExtend(c(4 * MIN), N - 3 * MIN, N);
    assert.deepEqual(d, { extend: true, expiresAt: N + 7 * MIN, reachedCap: false });
    // 마지막 신호 + 임대가 지금 끝보다 늦지 않으면 안 늘린다 — 한 번 더 늘려 2배를 남기지 않는다
    assert.deepEqual(decideAutoExtend(c(4 * MIN), N - 6 * MIN, N), { extend: false });
    assert.deepEqual(decideAutoExtend(c(4 * MIN), N - 6 * MIN + 1, N).extend, true);
  });
  test('신호가 없으면 · 임대가 2분 미만이면 안 늘린다', () => {
    assert.deepEqual(decideAutoExtend(c(MIN), undefined, N), { extend: false });
    assert.deepEqual(decideAutoExtend(c(30_000, 1), N, N), { extend: false });
    assert.equal(decideAutoExtend(c(MIN, 2), N, N).extend, true, '2분은 늘린다(경계)');
  });
  test('유예 안에서 기한이 이미 지났어도 새 신호면 잇는다 · 새 끝이 지금 이전이면 안 쓴다', () => {
    assert.deepEqual(decideAutoExtend(c(-30 * MIN), N - MIN, N), {
      extend: true,
      expiresAt: N + 9 * MIN,
      reachedCap: false,
    });
    assert.deepEqual(decideAutoExtend(c(-30 * MIN), N - 10 * MIN, N), { extend: false });
  });
  test('상한에서 자른다 — 닿는 연장이 reachedCap · 상한에 이미 있으면 안 늘린다', () => {
    const near = { expiresAt: cap - 4 * MIN, leaseMinutes: 10, cap };
    assert.deepEqual(decideAutoExtend(near, cap - 4 * MIN, cap - 4 * MIN), {
      extend: true,
      expiresAt: cap,
      reachedCap: true,
    });
    assert.deepEqual(
      decideAutoExtend({ expiresAt: cap, leaseMinutes: 10, cap }, cap - MIN, cap - MIN),
      { extend: false },
    );
  });
});

describe('2단계 — 줄 생존에 신호 (§3)', () => {
  const now = 100 * MIN;
  const boot = 0;
  test('대기 호출이 10분 넘게 없어도 신호가 10분 안이면 줄에 남는다 · 신호도 끊기면 빠진다', () => {
    assert.equal(queueTimedOut(now - 11 * MIN, now, boot), true);
    assert.equal(queueTimedOut(now - 11 * MIN, now, boot, now - 9 * MIN), false);
    assert.equal(
      queueTimedOut(now - 11 * MIN, now, boot, now - QUEUE_LIVENESS_MS),
      false,
      '경계 == 남는다',
    );
    assert.equal(queueTimedOut(now - 11 * MIN, now, boot, now - QUEUE_LIVENESS_MS - 1), true);
  });
});

describe('2단계 — 잠금을 잃은 동안의 겹침 알림 (§5 · M6)', () => {
  const mac: Pair[] = [['dds', 'dds']];
  const E = Date.parse('2026-10-13T02:00:00.000Z');
  const lost = { agentId: 'a', mode: 'dds', endedAt: E };
  const by = (
    agentId: string,
    mode: string,
    grantedIn: number | null,
    requestedIn = grantedIn ?? 0,
  ) => ({
    agentId,
    mode,
    grantedAt: grantedIn === null ? null : E + grantedIn,
    requestedAt: E + requestedIn,
  });
  test('같이 못 도는 모드가 끝난 뒤에 잡혔고 · 잃은 쪽이 그 뒤에 신호를 보내야 보낸다', () => {
    const later = [by('b', 'dds', 3 * MIN)];
    assert.deepEqual(
      decideLostNotice(lost, later, E + MIN, mac, E + 5 * MIN),
      { kind: 'wait' },
      '신호가 잡힘 전',
    );
    assert.deepEqual(
      decideLostNotice(lost, later, E + 3 * MIN, mac, E + 5 * MIN),
      { kind: 'wait' },
      '같은 순간 == 아직',
    );
    assert.deepEqual(decideLostNotice(lost, later, E + 4 * MIN, mac, E + 5 * MIN), {
      kind: 'send',
      overlaps: [0],
    });
    assert.deepEqual(decideLostNotice(lost, later, undefined, mac, E + 5 * MIN), { kind: 'wait' });
  });
  test('같이 돌아도 되는 모드만 잡았거나 · 아직 아무도 안 잡았으면 들고 있는다', () => {
    assert.deepEqual(
      decideLostNotice(lost, [by('b', 'shared', MIN)], E + 5 * MIN, mac, E + 6 * MIN),
      {
        kind: 'wait',
      },
    );
    assert.deepEqual(
      decideLostNotice(lost, [by('b', 'dds', null, MIN)], E + 5 * MIN, mac, E + 6 * MIN),
      {
        kind: 'wait',
      },
      '줄에만 섰다',
    );
    assert.deepEqual(decideLostNotice(lost, [], E + 5 * MIN, mac, E + 6 * MIN), { kind: 'wait' });
  });
  test('배타는 무엇과도 겹친다 — shared 를 잃었어도 exclusive 가 잡으면 보낸다', () => {
    const l = { ...lost, mode: 'shared' };
    assert.deepEqual(
      decideLostNotice(l, [by('b', 'exclusive', MIN)], E + 2 * MIN, [], E + 3 * MIN),
      {
        kind: 'send',
        overlaps: [0],
      },
    );
  });
  test('잃은 쪽이 그 머신을 다시 잡으면 버린다 · 24시간이 지나면 버린다', () => {
    assert.deepEqual(
      decideLostNotice(
        lost,
        [by('b', 'dds', MIN), by('a', 'dds', null, 2 * MIN)],
        E + 5 * MIN,
        mac,
        E + 6 * MIN,
      ),
      { kind: 'drop', reason: 'reclaimed' },
    );
    assert.deepEqual(
      decideLostNotice(
        lost,
        [by('b', 'dds', MIN)],
        E + LOST_NOTICE_WINDOW_MS,
        mac,
        E + LOST_NOTICE_WINDOW_MS + 1,
      ),
      { kind: 'drop', reason: 'stale' },
    );
  });
  test('⭐ 끝난 그 순간 넘겨받은 잠금도 겹침이다(만료를 정리한 판정이 같은 시각에 줄 다음을 잡는다) · 그 순간 다시 잡으면 버린다', () => {
    assert.deepEqual(
      decideLostNotice(lost, [by('b', 'dds', 0, -5 * MIN)], E + MIN, mac, E + 2 * MIN),
      {
        kind: 'send',
        overlaps: [0],
      },
    );
    assert.deepEqual(
      decideLostNotice(
        lost,
        [by('b', 'dds', MIN), by('a', 'dds', null, 0)],
        E + 2 * MIN,
        mac,
        E + 3 * MIN,
      ),
      {
        kind: 'drop',
        reason: 'reclaimed',
      },
    );
  });
  test('겹친 잠금은 잡힌 순서로 · 끝나기 전에 잡힌 것은 넣지 않는다', () => {
    const later = [
      by('c', 'exclusive', 5 * MIN),
      by('b', 'dds', 2 * MIN),
      by('d', 'dds', -MIN, -2 * MIN),
    ];
    assert.deepEqual(decideLostNotice(lost, later, E + 6 * MIN, mac, E + 7 * MIN), {
      kind: 'send',
      overlaps: [1, 0],
    });
  });
});
