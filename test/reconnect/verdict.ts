// 판정 — 순수 함수(소켓·타이머 없음). 시험대가 무엇을 ✅/❌ 로 부르는지가 여기 한 곳에 있다.
//
// 기준 = **사용자가 겪는 것**: 허브가 다시 닿은 뒤 정해진 시간 안에 **사람 손 없이** 다음 툴 호출이 성공하나.
//   ✅  복구 뒤 첫 호출이 성공했다(사용자는 아무것도 못 느꼈다)
//   🟡  첫 호출은 실패했지만 그 뒤의 호출이 성공했다(오류를 한 번 이상 봤다 — 모델은 보통 다시 부른다)
//   ❌  기한 안에 한 번도 성공하지 못했다(사람이 세션을 다시 붙여야 한다)
//   —   그 칸은 시험이 성립하지 않았다(준비 실패 · 장애가 실제로 걸리지 않음) — ✅ 로도 ❌ 로도 안 센다
import type { CallResult } from './drivers';

export type Mark = '✅' | '🟡' | '❌' | '—';

export interface CellInput {
  prepared: boolean;
  prepNote?: string;
  /** 장애가 이 클라이언트에 실제로 걸렸나 — 전역 장애(재기동 등)는 항상 true */
  faultApplied: boolean;
  faultNote?: string;
  restoreAt: number;
  deadlineMs: number;
  attempts: CallResult[];
  /** 클라이언트 프로세스가 죽은 시각(mcp-remote) */
  exitedAt?: number;
}

export interface CellOutcome {
  mark: Mark;
  /** 표 칸에 들어가는 짧은 말 */
  short: string;
  /** 자세히 */
  text: string;
  /** 첫 성공까지(복구 시각 기준 ms) */
  recoveredInMs?: number;
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** 오류 문구 → 짧은 이름. 모르는 문구는 앞 40자를 그대로 쓴다(뭉개서 숨기지 않는다). */
export function shortReason(error: string | undefined): string {
  const e = error ?? '';
  // 2층(Claude Code) 문구 — '종료됨'이 들어 있어 mcp-remote 보다 먼저 가른다
  const noTools = /허브 툴 없음\(허브 ([^)]+)\)/.exec(e);
  if (noTools) return `툴 없음(허브 ${noTools[1]})`;
  if (/Claude Code 가 (없다|턴 도중 끝났다|허브에 붙기 전에 끝났다)/.test(e))
    return 'Claude Code 종료';
  if (/툴을 안 불렀다/.test(e)) return '모델이 안 부름';
  if (/앞 턴이 아직 안 끝났다/.test(e)) return '앞 턴 진행 중';
  if (/종료됨|mcp-remote 가 없다/.test(e)) return 'mcp-remote 종료';
  if (/연결 없음/.test(e)) return '연결 없음(다시 안 붙음)';
  if (/\b404\b|Session not found/.test(e)) return '404 세션 없음';
  if (/\b409\b|Conflict/.test(e)) return '409';
  if (/ECONNREFUSED/.test(e)) return '거절';
  if (/ECONNRESET|terminated|other side closed|socket hang up|UND_ERR_SOCKET/.test(e))
    return '연결 끊김';
  if (/timed out|timeout/i.test(e)) return '시간 초과';
  if (/fetch failed/.test(e)) return '네트워크 오류';
  return e.slice(0, 40);
}

export function judge(c: CellInput): CellOutcome {
  if (!c.prepared) {
    const why = c.prepNote ?? '?';
    return { mark: '—', short: `준비 실패`, text: `준비 실패: ${why}` };
  }
  if (!c.faultApplied) {
    const why = c.faultNote ?? '?';
    return { mark: '—', short: '장애 안 걸림', text: `장애가 걸리지 않았다: ${why}` };
  }
  const i = c.attempts.findIndex((a) => a.ok);
  if (i >= 0) {
    const ms = c.attempts[i].endAt - c.restoreAt;
    if (i === 0)
      return {
        mark: '✅',
        short: `+${sec(ms)}`,
        text: `첫 호출 성공(+${sec(ms)})`,
        recoveredInMs: ms,
      };
    const firstErr = shortReason(c.attempts[0].error);
    return {
      mark: '🟡',
      short: `${i + 1}번째 +${sec(ms)}`,
      text: `${i + 1}번째 호출에 성공(+${sec(ms)}) · 앞의 ${i}번 실패(처음: ${firstErr})`,
      recoveredInMs: ms,
    };
  }
  const limit = sec(c.deadlineMs);
  if (c.exitedAt !== undefined) {
    const when = c.exitedAt - c.restoreAt;
    const at = when < 0 ? `복구 ${sec(-when)} 전` : `복구 +${sec(when)}`;
    return {
      mark: '❌',
      short: 'mcp-remote 종료',
      text: `${limit} 안에 성공 없음 — 클라이언트 프로세스가 죽었다(${at} · 데스크톱 앱은 되살리지 않는다)`,
    };
  }
  if (c.attempts.length === 0)
    return { mark: '❌', short: '호출 못 함', text: `${limit} 안에 호출을 한 번도 못 했다` };
  const last = shortReason(c.attempts.at(-1)!.error);
  return {
    mark: '❌',
    short: last,
    text: `${limit} 안에 성공 없음 — ${c.attempts.length}번 모두 실패(마지막: ${last})`,
  };
}

/** 같은 문구를 묶어 센다 — 클라이언트 이벤트·중계기 기록을 한 줄로 줄인다(순서 유지). */
export function tally(items: string[]): string {
  const counts = new Map<string, number>();
  for (const it of items) counts.set(it, (counts.get(it) ?? 0) + 1);
  return [...counts].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(' · ');
}
