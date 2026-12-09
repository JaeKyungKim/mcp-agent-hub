// 경고판 알림 쓸기(2a-2 ⑤ · docs/DESIGN-auth-2a-2.md 10 절 · 2a 9-2 표) — 1분마다(index.ts listen 콜백 startNoticeSweeper · unref · guardJob).
// 때가 되면 생기는 알림(생기는 자리가 따로 없는 것)을 표 · 메모리에서 읽어 열고, 트리거가 풀린 알림을 닫는다:
//   ending_soon  = 그 클라이언트의 살아 있는 로그인 중 가장 늦은 끝이 1시간 안(FAMILY_WARN_MS — 대시보드 띠와 같은 값) ·
//                  기기 토큰은 7일 안(deviceTokenEndingSoon — 대시보드 배지와 같은 판정) → 풀림 = 더 늦은 끝(새 로그인 · 연장)
//   login_ended  = 그 클라이언트에 살아 있는 로그인이 없고 마지막 로그인이 **끝 시각으로** 끝난 지 24시간 안(회수 · 재사용 · 클라이언트 회수는
//                  사람이 했거나 따로 알린다 → 안 낸다) · 기기 토큰은 기한이 지난 것(회수 제외) → 풀림 = 살아 있는 로그인 · 연장
//   new_device   = 기다리는 새 브라우저 · 짝짓기 요청이 있다(대상 = 전체 하나 · 새 브라우저 요청은 만드는 자리에서도 연다) → 풀림 = 하나도 없음
//   not_returned = 기동 10분 뒤 한 번(boot-return.ts 의 [Return] 과 같은 10분) — 기동 전 1시간 안에 툴을 부른 로그인(클라이언트 · 기기 토큰)이
//                  기동 뒤 아직 안 불렀다 → 풀림 = 기동 뒤 부름 · 로그인 끝(login_ended 가 잇는다) · 회수
// 짝짓기 요청은 로그인 없는 요청(POST /pair)이 만든다 — 그래도 열린 알림은 하나라 새 행은 풀림 · 확인마다 하나뿐(짝짓기 상한 그대로 · P2 결).
// 읽기를 먼저 한 번(열린 알림) 하고 열려 있지 않으면 안 연다 · 열려 있을 때만 푼다 — 할 일이 없는 분엔 쓰기 0.
// 확인한 알림(11-14 · 작은 고침 ①): 사람이 [확인]한 알림은 같은 **사건**이 이어지는 동안 다시 열지 않는다 — 옛 판은 열린 알림만 봐서 확인한
//   다음 쓸기(1분)에 트리거가 그대로면 같은 알림을 새 줄로 열었다(라이브 11-11 login_ended 확인 26초 뒤 · 11-10 new_device 21초 뒤).
//   사건(갈래마다 · 표 칸 created_at · acked_at 으로만 가른다 — 알림 글 속 시각은 읽지 않는다):
//     login_ended  = 그 끝 시각(가족 끝 · 기기 토큰 기한) — 그 끝 뒤에 생긴 확인한 알림 = 같은 사건 · 새로 로그인했다가 다시 끝나면 새 사건
//     ending_soon  = 그 끝 시각 — 그 끝의 경고 창(클라이언트 1시간 · 기기 토큰 7일) 안에 생긴 확인한 알림 = 같은 사건 · 연장 · 새 로그인 = 새 끝 = 새 사건
//     new_device   = 기다리는 요청 — 지금 기다리는 요청이 모두 확인 전에 생겼으면 같은 사건 · 확인 뒤 생긴 요청이 있으면 새 사건
//                    (새 브라우저 요청은 만드는 자리에서 바로 연다 — oauth/new-browser.ts · 확인 뒤엔 열린 것이 없어 새로 열린다)
//     not_returned = 그 기동 — 기동마다 한 번만 연다(notReturnedDone) → 확인을 볼 일이 없다
//   확인 읽기는 열려 있지 않은데 트리거가 있을 때만 · 그 사건의 창 안만(created_at 색인) — 할 일이 없는 분엔 읽기도 쓰기도 0. 풀림(clear)은 그대로.
// ⛔ 던지지 않는다 — raise · resolve 가 이미 삼키고, 읽기 실패는 guardJob 이 error 줄 하나로(다음 차례에 다시).
import { and, eq, gte, isNotNull, or } from 'drizzle-orm';
import { db } from '../db';
import { deviceTokens, hubNotices, oauthFamilies } from '../db/schema';
import { BOOT_RETURN_DELAY_MS } from '../mcp/boot-return';
import { BOOTED_AT } from '../mcp/live-devices';
import { guardJob } from '../util/log';
import { EV } from '../util/log-events';
import { FAMILY_WARN_MS } from './oauth/dashboard';
import { DEVICE_TOKEN_WARN_MS, deviceTokenEndingSoon } from './oauth/devices';
import { waitingBrowserTimes } from './oauth/new-browser';
import { waitingPairings } from './oauth/pairing';
import { familyAtCap, familyEndsAt, familyLive, type FamilyClock } from './oauth/store';
import {
  ALL,
  clientLabel,
  deviceLabel,
  noticeText,
  openNotices,
  raiseNotice,
  resolveNotices,
  type HubNotice,
  type NoticeKind,
  type NoticeTarget,
  type NoticeTargetKind,
} from './notices';

export const NOTICE_SWEEP_MS = 60 * 1000;
/** 로그인 끝 알림을 내는 때 — 끝난 지 이만큼 안(그보다 오래된 끝은 이미 사람이 안다고 본다) */
export const LOGIN_ENDED_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/** 기동 뒤 안 돌아옴의 후보 — 기동 전 이만큼 안에 툴을 부른 로그인(밤새 꺼졌다 켠 아침엔 0 — 짧은 재기동만) */
export const NOT_RETURNED_ACTIVE_MS = 60 * 60 * 1000;

let bootAt = BOOTED_AT;
let notReturnedDone = false;

/** 시험 — 기동 시각을 바꾸고 "기동 10분 뒤 한 번"을 다시 */
export function resetNoticeSweepForTest(at: number): void {
  bootAt = at;
  notReturnedDone = false;
}

interface Ctx {
  now: Date;
  /** 쓸기 시작 때의 열린 알림 */
  rows: HubNotice[];
  open: Set<string>;
  raised: number;
  resolved: number;
}

const keyOf = (kind: string, t: NoticeTarget): string => `${kind}|${t.kind}|${t.kind === 'all' ? '' : t.ref}`;

/**
 * 같은 사건(머리 주석 "확인한 알림") — 확인한 알림이 createdFrom 뒤에 생겼으면 · ackedFrom 뒤에 확인됐으면(새 기기 요청) 같은 사건 ·
 * null = 확인을 안 본다(기동마다 한 번).
 */
type SameEvent = { createdFrom: number } | { ackedFrom: number } | null;

/** 그 종류 · 대상의 확인한 알림 중 같은 사건이 있나 — 읽기만 · 그 사건의 창 안(created_at 색인 · ackedFrom 은 지난 하루) */
function ackedSameEvent(kind: NoticeKind, target: NoticeTarget, ev: NonNullable<SameEvent>, now: number): boolean {
  const from = 'createdFrom' in ev ? ev.createdFrom : now - LOGIN_ENDED_LOOKBACK_MS;
  const where = [
    eq(hubNotices.kind, kind),
    eq(hubNotices.targetKind, target.kind),
    eq(hubNotices.targetRef, target.kind === 'all' ? '' : target.ref),
    isNotNull(hubNotices.ackedAt),
    gte(hubNotices.createdAt, new Date(from).toISOString()),
  ];
  if ('ackedFrom' in ev) where.push(gte(hubNotices.ackedAt, new Date(ev.ackedFrom).toISOString()));
  return db.select({ id: hubNotices.id }).from(hubNotices).where(and(...where)).limit(1).get() !== undefined;
}

/** 열려 있지 않고 같은 사건을 사람이 확인하지도 않았으면 연다 — 글은 열 때만 만든다(이름 읽기) */
function ensure(c: Ctx, kind: NoticeKind, target: NoticeTarget, ev: SameEvent, text: () => string): void {
  const k = keyOf(kind, target);
  if (c.open.has(k)) return;
  if (ev && ackedSameEvent(kind, target, ev, c.now.getTime())) return;
  if (raiseNotice({ kind, target, text: text() }, c.now)) {
    c.raised++;
    c.open.add(k);
  }
}

/** 열려 있는 것만 푼다 */
function clear(c: Ctx, kinds: NoticeKind[], target: NoticeTarget): void {
  const hit = kinds.filter((x) => c.open.has(keyOf(x, target)));
  if (hit.length === 0) return;
  c.resolved += resolveNotices(hit, target, c.now);
  for (const x of hit) c.open.delete(keyOf(x, target));
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const a = m.get(k);
    if (a) a.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** 끝 계산이 읽는 칸(familyEndsAt — 가족 행 일부만 읽어도 이 칸들은 같이) */
const CLOCK = {
  startedAt: oauthFamilies.startedAt,
  absoluteAt: oauthFamilies.absoluteAt,
  lastCallAt: oauthFamilies.lastCallAt,
  extendedAt: oauthFamilies.extendedAt,
  endedAt: oauthFamilies.endedAt,
};

/** 가장 늦게 끝나는 것(끝 시각은 같은 꼴의 ISO 글이라 글 비교 = 시각 비교) */
const latest = <T extends FamilyClock>(fams: T[]): T => fams.reduce((a, b) => (familyEndsAt(a) >= familyEndsAt(b) ? a : b));

/** OAuth 로그인(가족) — 클라이언트(그 머신의 Claude Code)로 묶어 끝 임박 · 끝.
 *  고르기: 상한(absolute_at)이 지난 하루 안 이후이거나 하루 안에 끝(ended_at)난 것 — 실제 끝 ≤ 상한이라 쉬어서 끝난 것도 다 든다. */
function sweepFamilies(c: Ctx): void {
  const now = c.now.getTime();
  const since = new Date(now - LOGIN_ENDED_LOOKBACK_MS).toISOString();
  const rows = db
    .select({ clientId: oauthFamilies.clientId, ...CLOCK })
    .from(oauthFamilies)
    .where(or(gte(oauthFamilies.absoluteAt, since), gte(oauthFamilies.endedAt, since)))
    .all();
  for (const [clientId, fams] of groupBy(rows, (r) => r.clientId)) {
    const target: NoticeTarget = { kind: 'client', ref: clientId };
    const live = fams.filter((f) => familyLive(f, c.now));
    if (live.length > 0) {
      clear(c, ['login_ended'], target);
      const top = latest(live);
      const end = Date.parse(familyEndsAt(top));
      if (end - now <= FAMILY_WARN_MS)
        ensure(c, 'ending_soon', target, { createdFrom: end - FAMILY_WARN_MS }, () => noticeText.endingSoon(clientLabel(clientId), end, familyAtCap(top)));
      else clear(c, ['ending_soon'], target);
      continue;
    }
    clear(c, ['ending_soon', 'not_returned'], target);
    const last = latest(fams);
    const end = Date.parse(familyEndsAt(last));
    // 끝 시각으로 끝난 것만(ended_at 이 없다) — 회수 · 재사용 · 클라이언트 회수는 ended_at 을 남긴다
    if (!last.endedAt && now - end <= LOGIN_ENDED_LOOKBACK_MS)
      ensure(c, 'login_ended', target, { createdFrom: end }, () => noticeText.loginEnded(clientLabel(clientId), end));
  }
}

/** 기기 토큰(짝지은 머신 · 30일) — 끝 임박(7일) · 끝 · 회수 */
function sweepDeviceTokens(c: Ctx): void {
  const now = c.now.getTime();
  const rows = db.select({ id: deviceTokens.id, expiresAt: deviceTokens.expiresAt, revokedAt: deviceTokens.revokedAt }).from(deviceTokens).all();
  for (const t of rows) {
    const target: NoticeTarget = { kind: 'device', ref: t.id };
    if (t.revokedAt) {
      clear(c, ['ending_soon', 'login_ended', 'not_returned'], target);
      continue;
    }
    const exp = Date.parse(t.expiresAt);
    if (now >= exp) {
      clear(c, ['ending_soon', 'not_returned'], target);
      if (now - exp <= LOGIN_ENDED_LOOKBACK_MS) ensure(c, 'login_ended', target, { createdFrom: exp }, () => noticeText.deviceEnded(deviceLabel(t.id), exp));
      continue;
    }
    clear(c, ['login_ended'], target);
    if (deviceTokenEndingSoon(t, c.now))
      ensure(c, 'ending_soon', target, { createdFrom: exp - DEVICE_TOKEN_WARN_MS }, () => noticeText.deviceEndingSoon(deviceLabel(t.id), exp));
    else clear(c, ['ending_soon'], target);
  }
}

/** 새 기기 요청(메모리 — 새 브라우저 번호 맞추기 · 짝짓기) — 사건 = 기다리는 요청(가장 늦게 생긴 요청이 확인 전이면 같은 사건) */
function sweepNewDevice(c: Ctx): void {
  const now = c.now.getTime();
  const times = [...waitingBrowserTimes(now), ...waitingPairings(now).map((p) => p.createdAt)];
  if (times.length > 0) ensure(c, 'new_device', ALL, { ackedFrom: Math.max(...times) }, () => noticeText.newDevice());
  else clear(c, ['new_device'], ALL);
}

/** 기동 뒤 툴을 불렀나 — 클라이언트 = 그 클라이언트의 가족 하나라도 · 기기 토큰 = 마지막 사용 */
function calledSinceBoot(target: NoticeTarget, boot: string): boolean {
  if (target.kind === 'client') {
    const f = db
      .select({ id: oauthFamilies.id })
      .from(oauthFamilies)
      .where(and(eq(oauthFamilies.clientId, target.ref), gte(oauthFamilies.lastCallAt, boot)))
      .limit(1)
      .get();
    return f !== undefined;
  }
  if (target.kind === 'device') {
    const t = db
      .select({ id: deviceTokens.id })
      .from(deviceTokens)
      .where(and(eq(deviceTokens.id, target.ref), gte(deviceTokens.lastUsedAt, boot)))
      .get();
    return t !== undefined;
  }
  return false;
}

/** 기동 뒤 안 돌아옴 — 풀림은 매번 · 생김은 기동 10분 뒤 한 번 */
function sweepNotReturned(c: Ctx): void {
  const now = c.now.getTime();
  const boot = new Date(bootAt).toISOString();
  for (const n of c.rows) {
    if (n.kind !== 'not_returned') continue;
    const target: NoticeTarget = { kind: n.targetKind as NoticeTargetKind, ref: n.targetRef };
    if (c.open.has(keyOf('not_returned', target)) && calledSinceBoot(target, boot)) clear(c, ['not_returned'], target);
  }
  if (notReturnedDone || now - bootAt < BOOT_RETURN_DELAY_MS) return;
  notReturnedDone = true;
  const from = new Date(bootAt - NOT_RETURNED_ACTIVE_MS).toISOString();
  const fams = db
    .select({ clientId: oauthFamilies.clientId, ...CLOCK })
    .from(oauthFamilies)
    .where(gte(oauthFamilies.lastCallAt, from))
    .all();
  for (const [clientId, fs] of groupBy(fams, (f) => f.clientId)) {
    const before = fs.some((f) => (f.lastCallAt ?? '') < boot);
    const after = fs.some((f) => (f.lastCallAt ?? '') >= boot);
    const live = fs.some((f) => familyLive(f, c.now));
    if (before && !after && live) ensure(c, 'not_returned', { kind: 'client', ref: clientId }, null, () => noticeText.notReturned(clientLabel(clientId), bootAt));
  }
  const toks = db
    .select({ id: deviceTokens.id, lastUsedAt: deviceTokens.lastUsedAt, expiresAt: deviceTokens.expiresAt, revokedAt: deviceTokens.revokedAt })
    .from(deviceTokens)
    .where(gte(deviceTokens.lastUsedAt, from))
    .all();
  for (const t of toks) {
    if ((t.lastUsedAt ?? '') >= boot || t.revokedAt || now >= Date.parse(t.expiresAt)) continue;
    ensure(c, 'not_returned', { kind: 'device', ref: t.id }, null, () => noticeText.notReturned(deviceLabel(t.id), bootAt));
  }
}

export interface SweepResult {
  raised: number;
  resolved: number;
}

/** 한 번 쓸기 — 연 수 · 푼 수(시험 · 로그는 raise · resolve 가 줄마다) */
export function sweepNotices(now = new Date()): SweepResult {
  const rows = openNotices();
  const c: Ctx = { now, rows, open: new Set(rows.map((r) => keyOf(r.kind, { kind: r.targetKind as NoticeTargetKind, ref: r.targetRef }))), raised: 0, resolved: 0 };
  sweepFamilies(c);
  sweepDeviceTokens(c);
  sweepNewDevice(c);
  sweepNotReturned(c);
  return { raised: c.raised, resolved: c.resolved };
}

/** 기동 때 한 번(index.ts listen 콜백) — 1분마다 · unref(이 타이머 때문에 종료를 못 하는 일은 없다) · 시험은 HUB_NOTICE_SWEEP_MS */
export function startNoticeSweeper(): NodeJS.Timeout {
  const t = setInterval(guardJob('auth-notices', () => sweepNotices(), EV.job.failed), Number(process.env.HUB_NOTICE_SWEEP_MS) || NOTICE_SWEEP_MS);
  t.unref();
  return t;
}
