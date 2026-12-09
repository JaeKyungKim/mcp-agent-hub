// WAL 체크포인트 루프 — **파일 하나만 복사한 사본이 조용히 낡는 것**을 막는다.
//
// ── 왜 종료 훅이 아니라 주기 루프인가 (2026-08-14 실측) ──────────────────────
// 처음엔 "SIGINT/SIGTERM 에서 체크포인트하고 닫으면 된다"고 설계했다. **Windows 에서는
// 그게 아예 안 뜬다.** 직접 재봤다:
//   process.kill(pid,'SIGTERM')  → 프로세스는 죽지만 핸들러 미호출(TerminateProcess 로 매핑)
//   process.kill(pid,'SIGINT')   → 동일. 핸들러 미호출
// 즉 pm2 restart/stop 이 프로세스를 어떻게 끝내든 **정리 코드가 돌 보장이 없다**. 종료 훅에만
// 의존하는 설계는 이 플랫폼에서 "있는데 안 도는 코드"가 된다.
//
// ── 왜 autocheckpoint 로는 부족한가 (실측) ─────────────────────────────────
// SQLite 기본 wal_autocheckpoint = 1000 페이지(약 4MB)이고 켜져 있다. 그런데 라이브 WAL 은
// **6.8MB** 였다 — 임계를 넘겨도 안 접힌 것이다. autocheckpoint 는 커밋 시점에 PASSIVE 로만
// 시도하므로 리더가 걸쳐 있으면 그냥 넘어간다. 그래서 "언젠간 접히겠지"가 성립하지 않는다.
//
// ── 비용 (실측) ──────────────────────────────────────────────────────────────
// 4MB WAL 기준 wal_checkpoint(TRUNCATE) = **19ms**, 결과 WAL 0B. 5분 주기면 무시할 수준이다.
//
// ── 기다리지 않는다 (2026-11-13 · 리포트 #2211 중-12) ─────────────────────────
// TRUNCATE(= RESTART)는 WAL 을 읽는 다른 연결이 끝나기를 busy handler 로 기다린다 — 기본 busy_timeout(5초 · src/db/index.ts)이면
// 다른 프로세스(배포 전 VACUUM INTO 백업 · apply-sql · 검증 · bench)가 DB 를 읽는 동안 걸린 회차가 허브 이벤트 루프를 **동기로 약 5초**
// 막았다(격리 실측 5,845ms · test/wal-checkpoint-busy.test.ts 5,386ms). 그래서 이 호출만 busy_timeout 0 — 걸리면 기다리지 않고
// 옮길 수 있는 만큼만 옮긴 뒤(SQLite: "busy-handler 가 0 을 돌려주면 그 자리부터 PASSIVE 처럼") busy=1 로 돌아온다 → 루프가 알리고
// 다음 회차(5분 뒤)에 접는다. 읽는 쪽이 없으면 예전처럼 끝까지 옮기고 WAL 0B. 종료 훅(src/index.ts)은 그대로 기다린다(끝나는 길이라).
// ⚠️ "PASSIVE 먼저 · 다 옮겼을 때만 TRUNCATE" 로는 모자라다 — 읽는 쪽이 WAL 스냅샷을 쥐고 있으면 PASSIVE 가 다 옮겨도(20/20) TRUNCATE 는
//    WAL 을 되감으려고 그 읽기가 끝나기를 또 기다렸다(실측 5,533ms · busy_timeout 0 이면 0.1ms).
//
// ⚠️ 종료 훅(src/index.ts)도 여전히 둔다 — POSIX 나 실제 콘솔 Ctrl+C 에서는 동작하고,
//    비용이 0 이며, 마지막 순간의 쓰기까지 접어주기 때문이다. 다만 **그건 보너스이고
//    보장은 이 루프가 한다.**
import { sqlite } from './index';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

/** 체크포인트 주기. 짧을수록 사본이 덜 낡지만 그만큼 자주 19ms 를 쓴다. */
export const CHECKPOINT_INTERVAL_MS = Number(process.env.WAL_CHECKPOINT_MS) || 5 * 60 * 1000;

export interface CheckpointResult {
  /** SQLite 가 리더 때문에 완주하지 못했으면 1 */
  busy: number;
  /** 체크포인트 후 WAL 에 남은 페이지 수(TRUNCATE 성공이면 0) */
  log: number;
  /** 본 파일로 옮겨진 페이지 수 */
  checkpointed: number;
}

/** checkpointOnce 가 필요로 하는 최소 모양 — 테스트가 자기 핸들을 넣을 수 있게 한다. */
export interface CheckpointableDb {
  pragma(source: string, options?: { simple?: boolean }): unknown;
}

/**
 * 한 번 체크포인트한다. 루프와 분리해 **타이머 없이** 테스트할 수 있다.
 * 실패해도 throw 하지 않는다 — 체크포인트는 최선노력이고, 이것 때문에 서버가 죽으면 안 된다.
 *
 * ⚠️ `handle` 인자는 **테스트가 이 함수를 실제로 밟게 하려고** 있다. 인자가 없던 판에서는
 * 테스트가 pragma 를 지역에서 재구현했고, 그래서 이 함수를 통째로 no-op 으로 바꿔도
 * 5/5 초록이었다(고장 주입으로 발각). 기본값은 프로덕션 싱글턴이라 호출부는 그대로다.
 */
export function checkpointOnce(handle: CheckpointableDb = sqlite): CheckpointResult | null {
  let saved: unknown = null;
  try {
    // 이 호출만 기다리지 않는다(위 "기다리지 않는다") — better-sqlite3 는 동기라 되돌리기 전에 이 연결로 다른 문장이 끼지 않는다
    saved = handle.pragma('busy_timeout', { simple: true });
    handle.pragma('busy_timeout = 0');
    const rows = handle.pragma('wal_checkpoint(TRUNCATE)') as CheckpointResult[];
    return rows[0] ?? null;
  } catch (err) {
    log(EV.wal.checkpointFailed, { message: errorMessage(err) }, { err });
    return null;
  } finally {
    if (typeof saved === 'number') {
      try {
        handle.pragma(`busy_timeout = ${saved}`);
      } catch (err) {
        log(
          EV.wal.checkpointFailed,
          { message: `busy_timeout 되돌리기 — ${errorMessage(err)}` },
          { err },
        );
      }
    }
  }
}

/**
 * 주기 체크포인트 시작. 부팅 시 1회 호출.
 *
 * busy 인 경우에만 로그를 남긴다 — 정상 동작은 조용해야 하고, **완주 못 한 것은 보여야** 한다
 * (그게 "사본이 낡고 있다"는 유일한 신호다).
 */
export function startWalCheckpointLoop(): void {
  setInterval(() => {
    const r = checkpointOnce();
    if (r && r.busy) {
      log(EV.wal.checkpointBusy, { pages: r.log });
    }
  }, CHECKPOINT_INTERVAL_MS).unref?.();
  log(EV.wal.loopStarted, { intervalS: CHECKPOINT_INTERVAL_MS / 1000 });
}
