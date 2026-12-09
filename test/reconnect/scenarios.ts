// 장면 — 실제로 있었던 사고에서 뽑았다. 장애를 거는 법(fault)과 푸는 법(restore)만 여기 있고,
// 클라이언트 준비·시점 맞추기·관찰·판정은 run.ts 가 모든 장면에 똑같이 한다.
import type { FaultProxy } from './fault-proxy';
import type { HubInstance } from './hub';

/**
 * 장애가 걸리는 순간 클라이언트의 상태.
 *   idle     쉬는 중 — 연결·기본 호출 1회를 마치고 2.5초 뒤(GET 스트림이 열려 있다)
 *   in-call  툴 호출 도중 — 위와 같고, 막 보낸 툴 호출의 응답을 중계기가 쥐고 있다
 *   fresh    막 연결한 직후 — initialize 가 끝나자마자(기본 호출 없음 · 스트림은 열리는 중일 수 있다)
 *   start    허브에 못 닿는 채 시작(장면 C 만)
 */
export type Timing = 'idle' | 'in-call' | 'fresh' | 'start';
export const TIMINGS: Timing[] = ['idle', 'in-call', 'fresh'];

export interface PerClientFault {
  applied: boolean;
  note: string;
}

export interface FaultCtx {
  now(): number;
  sleep(ms: number): Promise<void>;
  mark(what: string): void;
  /** 이 장면의 모든 중계기(측정 대상 + 덤 클라이언트) */
  proxies: FaultProxy[];
  /** 지금 클라이언트를 받는 허브 */
  current(): HubInstance;
  /** 지금 허브를 죽인다(포트가 닫힌 것까지 확인) */
  killCurrent(): Promise<void>;
  /** 미리 띄워 둔 새 허브로 넘긴다 — 중계기의 다음 연결부터 그리로 간다 */
  promoteSpare(): HubInstance;
}

export interface Scenario {
  id: string;
  title: string;
  /** 흉내 내는 실제 사고 */
  models: string;
  timings: Timing[];
  /** 장애 시작부터 복구까지(ms) */
  outageMs: number;
  /** 새 허브를 미리 띄워 둬야 하나(재기동·재부팅) */
  spareHub?: boolean;
  /** 같은 재기동을 함께 겪는 덤 클라이언트 수(sdk-ref) — 동시 재접속 부하 */
  extras?: number;
  /** 장애가 열린 GET 스트림에 거는 것이라, 걸기 전에 모든 클라이언트의 스트림이 열리길 기다린다 */
  needsStream?: boolean;
  /** 장애가 진행 중 호출의 연결을 안 끊는 장면 — 쥔 응답을 장애 직후 흘려보낸다 */
  releaseHeld: boolean;
  /** 클라이언트가 장애가 걸린 **뒤에** 시작한다(장면 C) */
  startsUnreachable?: boolean;
  /**
   * 긴 장면 — 부재가 분 단위라 기본(전체) 실행에 안 넣는다. `--long` 이나 `--only` 로 고른다(10-27 · 배경 재시도의 끝을 보려고).
   */
  long?: boolean;
  /**
   * 끝까지 지켜보기 — 부재를 정한 길이 대신 **모든 칸이 재접속을 끝낼 때까지**(끝 포기 줄 · 프로세스 종료) 둔다. 값 = 상한(ms ·
   * `--watch-cap` 이 덮는다). 2층(Claude Code)만 — 1층은 끝을 알릴 줄이 없다.
   */
  watchCapMs?: number;
  /** 중계기가 요청을 읽어야 서는 장면 — 허브 TLS(`--tls hub`)에선 암호문이라 못 돈다(D = 세션 id · E = 열린 스트림) */
  needsPlaintext?: boolean;
  fault(ctx: FaultCtx): Promise<Map<FaultProxy, PerClientFault> | void>;
  restore(ctx: FaultCtx): Promise<void>;
}

const refuseAll = (ctx: FaultCtx) => Promise.all(ctx.proxies.map((p) => p.refuseNew()));
const acceptAll = (ctx: FaultCtx) => Promise.all(ctx.proxies.map((p) => p.acceptNew()));

const control: Scenario = {
  id: 'N0',
  title: '장애 없음(대조군)',
  models: '— 시험대가 멀쩡한 연결을 ❌ 로 판정하지 않는지 본다',
  timings: TIMINGS,
  outageMs: 0,
  releaseHeld: true,
  async fault() {},
  async restore() {},
};

function restart(gapS: number): Scenario {
  return {
    id: `A${gapS}`,
    title: `재기동 — 포트 ${gapS}초 닫힘`,
    models:
      '배포·pm2 재기동(10-07 20:39 = 약 6초) — 기존 연결은 끊기고 새 프로세스는 옛 세션을 모른다',
    timings: TIMINGS,
    outageMs: gapS * 1000,
    spareHub: true,
    releaseHeld: false,
    async fault(ctx) {
      await refuseAll(ctx);
      await ctx.killCurrent();
    },
    async restore(ctx) {
      const next = ctx.promoteSpare();
      for (const p of ctx.proxies) p.setUpstream(next.mcpPort);
      await acceptAll(ctx);
    },
  };
}

/**
 * 재기동 — 단 그동안 새 연결이 **거절되지 않고 매달린다**(LAN 의 Windows 허브). 10-08 다른 기계에서 허브 기계의 닫힌
 * 포트로 `curl -m 10` → 9.3초 매달리다 시간 초과(curl 28 · 거절이면 즉시 curl 7) = 방화벽 은신 모드가 닫힌 포트의 SYN 을
 * 버린다. 허브를 여는 규칙은 node.exe 프로그램 규칙뿐이라(4000/4001 포트 규칙 0) 허브가 꺼진 동안의 4000번도 같은 처지다.
 * 기존 연결은 죽는 허브의 OS 가 닫는다(나가는 FIN/RST 는 안 막힌다) — 그래서 A 와 같이 끊고, 새 연결만 쥔다.
 */
function restartHeld(gapS: number): Scenario {
  return {
    ...restart(gapS),
    id: `AH${gapS}`,
    title: `재기동 — 포트 ${gapS}초 침묵(새 연결이 거절 없이 매달림 · LAN)`,
    models:
      '10-07 20:39 배포 재기동의 .115 — 새 허브에 옛 세션 id 로 GET 404 ×2 뒤 침묵. LAN 에선 닫힌 포트가 거절하지 않는다(10-08 실측)',
    async fault(ctx) {
      for (const p of ctx.proxies) p.holdNew();
      await ctx.killCurrent();
    },
    async restore(ctx) {
      const next = ctx.promoteSpare();
      for (const p of ctx.proxies) {
        p.setUpstream(next.mcpPort);
        p.releaseHeldConns();
      }
    },
  };
}

function netOutage(sec: number): Scenario {
  return {
    id: `B${sec}`,
    title: `망 단절 ${sec}초(허브는 그대로)`,
    models:
      '클라이언트 쪽 와이파이·절전·망 끊김 — 그동안 바이트도 끊김 신호도 안 오고 새 연결은 실패, 허브와 세션은 살아 있다',
    timings: TIMINGS,
    outageMs: sec * 1000,
    releaseHeld: false,
    async fault(ctx) {
      await refuseAll(ctx);
      for (const p of ctx.proxies) p.silenceAll();
    },
    async restore(ctx) {
      for (const p of ctx.proxies) p.resetAll();
      await acceptAll(ctx);
    },
  };
}

function reboot(sec: number): Scenario {
  return {
    id: `BR${sec}`,
    title: `허브 기계 재부팅 ${sec}초(망 단절 + 그 사이 새 허브)`,
    models:
      '09-29 Windows 업데이트 재부팅 — 기계가 사라져 끊김 신호도 없고, 돌아오면 새 허브가 옛 세션을 모른다',
    timings: TIMINGS,
    outageMs: sec * 1000,
    spareHub: true,
    releaseHeld: false,
    async fault(ctx) {
      await refuseAll(ctx);
      for (const p of ctx.proxies) p.silenceAll();
      await ctx.killCurrent(); // 침묵 중이라 클라이언트는 이 죽음을 모른다
    },
    async restore(ctx) {
      const next = ctx.promoteSpare();
      for (const p of ctx.proxies) {
        p.setUpstream(next.mcpPort);
        p.resetAll();
      }
      await acceptAll(ctx);
    },
  };
}

/**
 * 재부팅 — LAN 판(BRH). 기계가 사라지면 기존 연결은 끊김 신호 없이 침묵하고(BR 과 같다), 새 연결은 **거절되지 않고
 * 매달린다**(응답할 기계가 없다 · 돌아오면 닿는다). BR 은 새 연결을 즉시 거절해 클라이언트의 재시도를 몇 초 만에 다 쓰게
 * 하는데(비관적), 실제 09-29 .115 클라이언트는 시도마다 연결 시간 초과(30초)·버전 탐침 시간 초과(5초)를 기다려 5회에
 * 약 4분을 썼다 — 그 차이를 이 장면이 본다. 시간 한도는 클라이언트 자신의 것이 그대로 돈다(중계기는 쥐기만 한다).
 */
function rebootHeld(sec: number): Scenario {
  return {
    ...reboot(sec),
    id: `BRH${sec}`,
    title: `허브 기계 재부팅 ${sec}초(LAN · 새 연결이 거절 없이 매달림)`,
    models:
      '09-29 Windows 업데이트 재부팅 — 기존 연결은 침묵, 새 연결은 응답 없이 매달림(클라이언트 로그: 시도마다 CONNECT_TIMEOUT 30초 · 탐침 5초)',
    async fault(ctx) {
      for (const p of ctx.proxies) {
        p.holdNew();
        p.silenceAll();
      }
      await ctx.killCurrent(); // 침묵 중이라 클라이언트는 이 죽음을 모른다
    },
    async restore(ctx) {
      const next = ctx.promoteSpare();
      for (const p of ctx.proxies) {
        p.setUpstream(next.mcpPort);
        p.resetAll(); // 옛 연결은 죽었다는 것을 이제 안다(keepalive 를 흉내 못 내므로 복구 순간 RST · 낙관적)
        p.releaseHeldConns();
      }
    },
  };
}

function startUnreachable(sec: number): Scenario {
  return {
    id: `C${sec}`,
    title: `허브에 못 닿는 채 시작 — ${sec}초 뒤 닿음`,
    models:
      '09-29 .110(허브보다 먼저 시작) · 10-08 맥 team-a EHOSTUNREACH — 세션 시작 때 허브가 안 닿았다',
    timings: ['start'],
    outageMs: sec * 1000,
    releaseHeld: false,
    startsUnreachable: true,
    async fault(ctx) {
      await refuseAll(ctx);
    },
    async restore(ctx) {
      await acceptAll(ctx);
    },
  };
}

/**
 * 허브에 못 닿는 채 시작 — LAN 판(CH). 시작 때의 연결 시도가 거절되지 않고 매달렸다가 허브가 뜨면 닿는다. C 는 즉시
 * 거절이라 Claude Code 가 첫 연결 4번(+0.7·+1.3·+2.8·+6.9초)을 7초 안에 다 쓴다(10-09 2.1.293 실측) — 매달리면 시도마다
 * 클라이언트의 시간 한도(탐침 5초 · 연결 30초)를 기다린다.
 */
function startUnreachableHeld(sec: number): Scenario {
  return {
    ...startUnreachable(sec),
    id: `CH${sec}`,
    title: `허브에 못 닿는 채 시작 — LAN · ${sec}초 뒤 닿음(새 연결이 거절 없이 매달림)`,
    models:
      '09-29 .110(허브 기계 로그온 뒤 pm2 가 허브를 띄우기까지 55~66초) — LAN 에선 닫힌 포트가 침묵한다(10-08 실측)',
    async fault(ctx) {
      for (const p of ctx.proxies) p.holdNew();
    },
    async restore(ctx) {
      for (const p of ctx.proxies) p.releaseHeldConns();
    },
  };
}

const forget: Scenario = {
  id: 'D',
  title: '허브가 세션만 잊음(프로세스 그대로)',
  models:
    '08-14 스위퍼가 살아 있는 세션을 치운 사고 — 허브가 transport 를 닫는다(스위퍼의 close() = DELETE 와 같은 경로)',
  timings: TIMINGS,
  outageMs: 0,
  releaseHeld: true,
  needsPlaintext: true,
  async fault(ctx) {
    const out = new Map<FaultProxy, PerClientFault>();
    await Promise.all(
      ctx.proxies.map(async (p) => {
        const sid = p.currentSid();
        if (!sid) {
          out.set(p, { applied: false, note: '세션 id 를 못 봤다' });
          return;
        }
        // 허브 안의 일이라 클라이언트의 중계기를 거치지 않고 허브에 바로 보낸다.
        // 허브는 평문(--tls off · proxy) — 허브 TLS 판에선 이 장면을 안 돈다(needsPlaintext)
        const r = await fetch(`http://127.0.0.1:${ctx.current().mcpPort}/mcp`, {
          method: 'DELETE',
          headers: { 'mcp-session-id': sid },
        });
        await r.text();
        out.set(p, {
          applied: r.status === 200,
          note: `세션 ${sid.slice(0, 8)} 닫음 → ${r.status}`,
        });
      }),
    );
    return out;
  },
  async restore() {},
};

const halfOpen: Scenario = {
  id: 'E',
  title: '반쯤 열린 스트림 — 허브는 옛 GET 스트림을 쥔 채',
  models:
    '09-17 좀비 스트림·409 — 클라이언트 쪽 연결만 죽고 허브는 끊김을 모른다(FIN 없는 피어 사망)',
  timings: TIMINGS,
  outageMs: 0,
  needsStream: true,
  releaseHeld: true,
  needsPlaintext: true,
  async fault(ctx) {
    const out = new Map<FaultProxy, PerClientFault>();
    for (const p of ctx.proxies) {
      const n = p.halfOpenStreams();
      out.set(p, { applied: n > 0, note: `열린 GET 스트림 ${n}개의 클라이언트 쪽만 끊음` });
    }
    return out;
  },
  async restore() {},
};

const burst: Scenario = {
  ...restart(6),
  id: 'F',
  title: '동시 재접속 — 6초 재기동 + 덤 클라이언트 40',
  models:
    '여러 기계·세션이 같은 재기동을 겪고 한꺼번에 다시 붙는다(10-08 가설 — 원시 접속 200 은 이미 통과)',
  extras: 40,
};

/** 긴 장면 — 기본 실행엔 안 넣는다(`long`) */
const long = (sc: Scenario): Scenario => ({ ...sc, long: true });

/**
 * 끝까지 지켜보기 — 2.1.299 부터의 배경 재시도가 **언제 끝나는지**(#101280 댓글의 "확인 못 한 것" ①). 부재를 고정하지 않고 모든 칸이
 * 끝 포기 줄을 쓸 때까지 둔다(상한 capMin 분). 거절(AW) · 침묵(AHW — LAN 닫힌 포트 · 잠든 PC 꼴) 두 갈래 — 10-20 현장 2.1.299 는
 * EHOSTUNREACH 에서 배경 재시도 줄 없이 포기했다(② "두 관찰이 왜 갈렸나").
 */
function watch(base: Scenario, id: string, capMin: number): Scenario {
  return {
    ...base,
    id,
    title: `${base.title.replace(/\d+초/, '끝까지')} — 클라이언트가 재접속을 끝낼 때까지(상한 ${capMin}분)`,
    timings: ['idle'],
    outageMs: capMin * 60_000,
    watchCapMs: capMin * 60_000,
    long: true,
  };
}

export const SCENARIOS: Scenario[] = [
  control,
  restart(1),
  restart(6),
  restart(15),
  // 16초 경계를 재서 본다 — 옛 2층은 A15 없이 계산값이었다(4778b26-stage2 기준표 80줄)
  restart(20),
  restart(30),
  restart(60),
  long(restart(120)),
  long(restart(300)),
  long(restart(900)),
  restartHeld(6),
  restartHeld(30),
  long(restartHeld(120)),
  long(restartHeld(300)),
  watch(restart(0), 'AW', 60),
  watch(restartHeld(0), 'AHW', 60),
  netOutage(10),
  netOutage(60),
  netOutage(300),
  reboot(60),
  reboot(300),
  rebootHeld(60),
  startUnreachable(2),
  startUnreachable(10),
  startUnreachable(30),
  startUnreachable(60),
  startUnreachableHeld(10),
  startUnreachableHeld(30),
  forget,
  halfOpen,
  burst,
];

/** 빨리 한 바퀴(약 10분) — 장면 묶음마다 하나씩 */
export const QUICK = ['N0', 'A6', 'AH6', 'B10', 'BR60', 'C10', 'D', 'E'];

/**
 * 돌 장면 고르기 — 순수(run.ts 는 import 하면 바로 돌아서 시험은 여기를 본다).
 *   --only 가 있으면 그것만(긴 장면도) · --quick · 없으면 전체(긴 장면은 `long` 일 때만).
 *   허브 TLS(tls='hub')는 중계기가 암호문이라 `needsPlaintext` 장면을 **이름을 대고** 뺀다(--only 로 골랐으면 던진다).
 *   끝까지 지켜보기(watchCapMs)는 2층만 — 1층 열은 끝을 알릴 줄이 없어 늘 상한까지 기다린다. 1층 열이 섞이면 --long 에선 이름을
 *   대고 빼고(droppedForLayer1) --only 로 골랐으면 던진다.
 */
export function selectScenarios(
  o: {
    only?: string[];
    quick: boolean;
    long: boolean;
    tls: 'off' | 'proxy' | 'hub';
    drivers: string[];
  },
  all: Scenario[] = SCENARIOS,
  quick: string[] = QUICK,
): { chosen: Scenario[]; droppedForTls: string[]; droppedForLayer1: string[] } {
  const ids = o.only ?? (o.quick ? quick : all.filter((s) => o.long || !s.long).map((s) => s.id));
  let chosen = ids.map((id) => {
    const s = all.find((x) => x.id === id);
    if (!s) throw new Error(`모르는 장면: ${id} (목록: --list)`);
    return s;
  });
  const droppedForTls: string[] = [];
  if (o.tls === 'hub') {
    const plain = chosen.filter((s) => s.needsPlaintext);
    if (plain.length && o.only)
      throw new Error(
        `--tls hub 은 ${plain.map((s) => s.id).join(' · ')} 를 못 돈다 — 중계기가 암호문만 봐서 세션 id · 스트림을 못 읽는다(--tls proxy 로)`,
      );
    droppedForTls.push(...plain.map((s) => s.id));
    chosen = chosen.filter((s) => !s.needsPlaintext);
  }
  const watched = chosen.filter((s) => s.watchCapMs);
  const layer1 = o.drivers.filter((d) => !d.startsWith('cc-'));
  const droppedForLayer1: string[] = [];
  if (watched.length && layer1.length) {
    if (o.only)
      throw new Error(
        `끝까지 지켜보기(${watched.map((s) => s.id).join(' · ')})는 2층(cc-<판>)만 — 1층 ${layer1.join(' · ')} 는 끝을 알릴 줄이 없다(--drivers 를 cc 만으로)`,
      );
    droppedForLayer1.push(...watched.map((s) => s.id));
    chosen = chosen.filter((s) => !s.watchCapMs);
  }
  return { chosen, droppedForTls, droppedForLayer1 };
}
