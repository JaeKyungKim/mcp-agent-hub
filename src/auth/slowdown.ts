// IP 별 점점 늦추기 — 로그인 · TOTP 다시 받기 · 첫 등록의 실패가 이어지면 다음 시도를 미룬다(10-30 리뷰 5 · docs/DESIGN-hub-auth.md 0-3).
//
// 왜 계정 잠금이 아닌가: 계정이 소유자 하나라 "틀리면 계정 잠금"이면 LAN 누구나 틀린 비밀번호로 소유자를 잠근다. 그래서 **보낸 주소마다**
// 늦춘다 — 실패 3번까지는 그대로 · 그 뒤 1 · 2 · 4 … 초(최대 15분) 동안 같은 주소의 시도를 429 로 돌려보낸다(요청을 붙잡아 재우지 않는다 —
// 연결이 쌓인다). 성공하면 그 주소는 처음으로. 마지막 실패에서 하루가 지나면 잊는다.
// ⛔ 허브 PC 루프백은 늦추지 않는다(소유자가 허브 PC 에서 잠기지 않게) — 단, 대시보드 프록시(5173)를 거친 요청도 소켓은 루프백이라
//    루프백 판정은 "루프백 + 프록시 표시 없음"(src/auth/hub-pc.ts 와 같은 것)으로 부른 쪽이 정해 넘긴다. 프록시를 거친 요청의 주소 =
//    프록시가 붙인 X-Forwarded-For 의 오른쪽 끝(브라우저 소켓 — 다른 PC 는 그 칸을 못 지운다 · 왼쪽은 써 넣을 수 있다).
// 메모리에만 둔다(재기동이면 처음부터 — 재기동은 드물고, 실패 · 늦춤은 auth_events 에 남는다).

export const FREE_FAILS = 3;
export const MAX_WAIT_MS = 15 * 60 * 1000;
const FORGET_MS = 24 * 60 * 60 * 1000;
/** 기억하는 주소 수 상한 — 넘으면 가장 오래된 것부터 잊는다(주소를 바꿔 가며 쏟아도 메모리가 자라지 않게) */
const MAX_ENTRIES = 10_000;

interface Entry {
  fails: number;
  lastFailAt: number;
  until: number;
}

export class Slowdown {
  private readonly map = new Map<string, Entry>();
  /** 지금 확인이 도는 주소(리포트 #2211 인증-2) — 끝나면 지운다(크기 = 동시에 도는 확인 수) */
  private readonly busy = new Set<string>();

  /**
   * 이 주소의 확인을 시작한다 — 이미 하나가 도는 중이면 false(부르는 쪽이 429). 로그인의 비밀번호 해시는 비동기라, 실패를 해시 **뒤에**
   * 세는 동안 동시에 온 시도는 waitMs 를 모두 지났다(6개를 한꺼번에 보내면 6번 다 확인 — 늦춤을 앞질러 맞혀 보기). 면제 주소는 늘 true.
   * ⛔ 성공 · 실패 · 예외 어느 길이든 end 를 부른다(try/finally — 남으면 그 주소는 영영 429).
   */
  begin(key: string, exempt: boolean): boolean {
    if (exempt) return true;
    if (this.busy.has(key)) return false;
    this.busy.add(key);
    return true;
  }

  end(key: string, exempt: boolean): void {
    if (!exempt) this.busy.delete(key);
  }

  /** 지금 이 주소가 시도해도 되나 — 안 되면 기다릴 ms */
  waitMs(key: string, now: number, exempt: boolean): number {
    if (exempt) return 0;
    const e = this.map.get(key);
    if (!e) return 0;
    if (now - e.lastFailAt > FORGET_MS) {
      this.map.delete(key);
      return 0;
    }
    return Math.max(0, e.until - now);
  }

  /** 실패 하나 — 이어진 실패 수를 돌려준다(늦춤이 시작됐으면 until 이 미래) */
  fail(key: string, now: number, exempt: boolean): number {
    if (exempt) return 0;
    const prev = this.map.get(key);
    const fails = prev && now - prev.lastFailAt <= FORGET_MS ? prev.fails + 1 : 1;
    const wait = fails <= FREE_FAILS ? 0 : Math.min(MAX_WAIT_MS, 1000 * 2 ** (fails - FREE_FAILS - 1));
    this.map.delete(key); // 다시 넣어 맨 뒤로(가장 최근)
    this.map.set(key, { fails, lastFailAt: now, until: now + wait });
    while (this.map.size > MAX_ENTRIES) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
    return fails;
  }

  success(key: string): void {
    this.map.delete(key);
  }

  /** 시험용 */
  size(): number {
    return this.map.size;
  }
}

/** 허브 하나에 하나(로그인 · TOTP 다시 · 첫 등록이 같이 쓴다 — 어느 문으로 맞히든 같은 주소의 실패) */
export const authSlowdown = new Slowdown();
