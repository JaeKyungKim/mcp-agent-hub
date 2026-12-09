// 머신 잠금 MCP 툴 7종 (2026-10-11) — 공용 머신(맥·우분투 리그 등)의 사용 순서를 잠금으로.
// 설계: docs/DESIGN-machine-lock.md(리포트 #933) · 로직은 전부 src/machines/store.ts(REST 와 **같은 서비스**).
// 여기는 신원 확인 · 인자 이름(snake_case) · 대기 주소 채우기만 한다.
//
// ⛔ **강제 해제 툴은 없다** — 사용자만, 대시보드에서(설계 §6.3 · 에이전트가 남의 잠금을 푸는 것은 "중단은 내 PID 만"과
//    같은 이유로 반대). 끝난 잠금에는 조용히 새로 잡지 않고 claim_expired / claim_forced 로 답한다.
// ⚠️ 신원·지문 모두 자기신고 — 협조 규약이지 막는 장치가 아니다(인증 일괄 작업 때 강화).
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { touchAgent } from '../agents/liveness';
import { noteSignal } from '../machines/signals';
import { filesConfig, restBase } from '../files/store';
import {
  joinMachine,
  leaveMachine,
  listMachines,
  machineDetail,
  machineHistory,
  setMachineModes,
  claimMachine,
  extendClaim,
  releaseClaim,
  waitUrlOf,
  type ClaimView,
  type Refusal,
} from '../machines/store';
import {
  LEASE_DEFAULT_MIN,
  LEASE_MAX_MIN,
  EXPECTED_MAX_MIN,
  AUTO_CAP_MARGIN_MIN,
  AUTO_CAP_NO_EXPECTED_MIN,
} from '../machines/rules';
import { MACHINES_SENDER } from '../messaging/system';
import { MACHINE_ID_SCRIPT, RUN_ON_MACHINE_SCRIPT } from '../agent-scripts/catalog';
import { snakeKeys } from '../util/snake-keys';
import { REPORT_SAFE_CHARS } from '../reports/store';
import { fitHistory } from '../machines/history';
import { ok, err } from './_response';
import { callerRefusal } from './caller-check';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;
type ToolResult = ReturnType<typeof ok>;

const FROM_AGENT =
  '**자기** 에이전트 ID(register_agent 가 준 것). 다른 에이전트의 ID 를 적으면 거부되고 기록됩니다';
const COOP_NOTE =
  '⚠️ 협조 규약 — 신원·지문은 자기신고라 막는 장치가 아닙니다. 머신을 쓰는 에이전트가 모두 이 잠금을 따를 때 뜻이 있습니다.';

/**
 * 신원 확인 — 실재하는(지워지지 않은) 에이전트이고 · 이 MCP 세션이 처음 밝힌 신원과 같다(또는 그 파생 역할).
 * 판정 · 문구 = 파일 · 리포트 툴과 같은 감싸기(src/tools/caller-check.ts) — 머신 쪽만의 것(생존 기록 · 생존 신호)은 여기서.
 */
function checkCaller(agentId: string | undefined, extra: Extra, tool: string): ToolResult | null {
  const bad = callerRefusal('machines', { tool, agentId, extra });
  if (bad || !agentId) return bad; // 빈 ID 는 감싸기가 이미 거절했다(여기선 형 좁히기)
  touchAgent(agentId);
  // 머신 툴 호출은 그 자체가 생존 신호다(세션 길 — index.ts — 을 안 거치는 시험 하네스에서도 · 메모리만).
  noteSignal(agentId);
  return null;
}

const refused = (r: Refusal) =>
  err(r.error, r.message, r.extra ? snakeKeys<Record<string, unknown>>(r.extra) : undefined);

/** 성공 결과의 `ok` 칸은 MCP 응답에 싣지 않는다(다른 툴들과 같은 모양 — 실패만 `error` 를 갖는다). */
function body(r: object): Record<string, unknown> {
  const out = snakeKeys<Record<string, unknown>>(r);
  delete out.ok;
  return out;
}

/** 쥐었거나 줄에 선 잠금이면 대기 주소(완성된 주소)를 붙인다 — 클라이언트가 MCP 에 붙은 호스트 + REST 포트. */
function withWaitUrl(v: ClaimView, extra: Extra): Record<string, unknown> {
  const out = body(v);
  const url = waitUrlOf(restBase(filesConfig(), extra?.requestInfo?.url), v);
  if (url) out.wait_url = url;
  return out;
}

/**
 * wait_url 의 계약 — **사실만**(2026-11-14 · 리포트 #2201 ② · 옛 판 = "GET 하세요(curl 로 충분) · 토큰을 붙이세요").
 * 쓰는 법(셸 루프 · 토큰 머리)은 설정 플러그인 스킬 · `GET /scripts` 의 run-on-machine.sh 가 맡는다(test/tool-directives.test.ts).
 */
const WAIT_URL_NOTE =
  'wait_url 은 REST 긴 대기(GET)입니다 — 상태나 순번이 바뀌면 바로, 아니면 timeout 초(쿼리 · 기본 60 · 최대 300) 뒤 답하고, 받은 status·position 을 known·position 으로 넘기면 그 값에서 바뀔 때를 기다립니다. ' +
  '**이 호출이 줄의 생존 신호입니다** — 줄에 선 잠금은 10분 넘게 소식이 없으면 줄에서 빠집니다' +
  '(MCP 툴로 줄을 섰으면 이 에이전트가 허브를 부르는 동안에도 줄에 남고, 차례가 오면 허브 알림이 옵니다). ' +
  '404 = 없는 머신·잠금 · 연결 실패·5xx = 일시 오류. ' +
  '셸에서 오는 호출은 머리 Authorization: Bearer 의 스크립트 토큰(issue_script_token 이 ~/.claude/hub-script-token 에 둔 것 · 허브 여럿에 붙은 기기에 나중에 더한 허브면 ~/.claude/mcphub-ca.d/<이름표>.script-token)을 받습니다 — 로그인이 켜진 허브(HTTPS · 계정)는 그 머리가 없으면 401 입니다. ';

export function registerJoinMachine(server: McpServer) {
  server.registerTool(
    'join_machine',
    {
      title: 'Join Machine — register this computer (machine lock)',
      description:
        '이 컴퓨터를 허브의 **머신**(여러 워크스페이스가 같이 쓰는 공용 자산)에 등록합니다 — 처음 보는 컴퓨터면 만들고 등록합니다. ' +
        `fingerprint 는 ${MACHINE_ID_SCRIPT} 가 내는 64자 16진 지문입니다 — OS 머신 ID 를 그 기계 안에서 해시한 값이라 원본은 밖으로 안 나갑니다` +
        '(스크립트는 허브가 권하는 스크립트 목록 GET <허브 REST>/scripts 에 있습니다). 같은 컴퓨터는 두 번 만들어지지 않습니다: ' +
        '아는 지문이면 그 머신에 등록되고(name 생략 가능), 아는 지문에 다른 이름을 주면 machine_name_mismatch(복제한 VM 일 수 있음), ' +
        '처음 보는 지문에 쓰이는 이름을 주면 machine_name_taken 입니다. 빈 값의 해시(머신 ID 를 못 읽음)는 거절됩니다. ' +
        '잠금(claim_machine)은 그 머신에 등록된 에이전트만 잡습니다. 머신이 다르면(맥·우분투 리그) 각각 등록합니다. ' +
        COOP_NOTE,
      inputSchema: {
        fingerprint: z.string().describe(`${MACHINE_ID_SCRIPT} 가 낸 64자 16진 값`),
        name: z
          .string()
          .optional()
          .describe(
            '머신 이름(소문자 a-z 0-9 - _ 1~32자 · 예: mac) — 처음 만들 때 필수, 이미 있으면 생략 가능',
          ),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ fingerprint, name, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'join_machine');
      if (bad) return bad;
      const r = joinMachine({ agentId: from_agent_id, fingerprint, name });
      if (!r.ok) return refused(r);
      log(EV.machines.joined, {
        machine: r.machine.name,
        created: r.created,
        already: r.already,
        agent: from_agent_id,
      });
      return ok({
        ...body(r),
        next: tr`잠그려면 claim_machine(machines=["${r.machine.name}"], mode=…) — 모드는 ${r.machine.modes.join(' · ')}`,
      });
    },
  );
}

export function registerLeaveMachine(server: McpServer) {
  server.registerTool(
    'leave_machine',
    {
      title: 'Leave Machine (machine lock)',
      description:
        '머신에서 탈퇴합니다(이 에이전트가 더는 그 컴퓨터를 쓰지 않을 때). 쥐었거나 줄에 선 잠금이 있으면 has_active_claim 으로 거절됩니다 — ' +
        '먼저 release_machine 으로 푸세요. 탈퇴 이력은 머신 기록에 남습니다.',
      inputSchema: {
        machine: z.string().describe('머신 이름'),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ machine, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'leave_machine');
      if (bad) return bad;
      const r = leaveMachine({ agentId: from_agent_id, machine });
      if (!r.ok) return refused(r);
      log(EV.machines.left, { machine: r.machine, agent: from_agent_id });
      return ok(body(r));
    },
  );
}

export function registerGetMachines(server: McpServer) {
  server.registerTool(
    'get_machines',
    {
      title: 'Get Machines (machine lock)',
      description:
        '머신 조회 — machine 을 주면 한 대의 상세(등록 에이전트와 온라인 여부 · 모드·규칙표와 rules_version · 지금 쥔 쪽 · 줄 · 최근 끝난 잠금(만료 포함) · ' +
        '규칙 변경 기록 · 사용 기록), 안 주면 전체 목록(이름 · 지문 앞 12자 · 등록 수 · 쥔 쪽 · 줄 길이). 읽기 전용입니다. ' +
        '시각 칸에는 *_local(허브 현지 시각 · 오프셋 포함)이 함께 있습니다. ' +
        '⚠️ 상세의 끝난 잠금은 최근 20건 · 사용 기록은 50건뿐입니다 — 하루 치처럼 **기간의 잠금을 전부** 보려면 machine 과 함께 ' +
        'since(YYYY-MM-DD = 허브 현지 자정 · 또는 ISO 시각)와 선택 until(생략 = 지금)을 주세요: 그 기간에 요청된 잠금을 옛것부터 전부 ' +
        '(누가 · 모드 · 잡은 길 mcp/rest · 임대 · 예상 · 쥔 시간 · 줄 대기 · 연장 직접/자동 · 끝 상태) 돌려줍니다. include_events=true 면 그 기간의 사건도. ' +
        '응답이 허브 응답 한도를 넘으면 사건부터 빼고, 그래도 넘으면 잠금을 잘라 truncated + next_since(이어 받을 since)를 줍니다.',
      inputSchema: {
        machine: z.string().optional().describe('머신 이름 — 생략하면 전체 목록'),
        since: z
          .string()
          .optional()
          .describe(
            '기간 이력의 시작 — YYYY-MM-DD(허브 현지 자정) 또는 ISO 시각 · 주면 상세 대신 그 기간의 잠금 전부',
          ),
        until: z.string().optional().describe('기간 이력의 끝(그 시각 전까지) — 생략 = 지금'),
        include_events: z
          .boolean()
          .optional()
          .describe('기간 이력에 사건(요청·잡힘·연장·풀림·만료 등)도 싣기 · 기본 false'),
      },
    },
    async ({ machine, since, until, include_events }) => {
      if (since !== undefined || until !== undefined || include_events !== undefined) {
        if (machine === undefined)
          return err(
            'machine_required',
            tr`기간 이력(since·until·include_events)은 machine 과 함께 주세요.`,
          );
        if (since === undefined)
          return err('since_required', tr`기간 이력에는 since 가 필요합니다(예: 2026-10-14).`);
        const h = machineHistory(machine, { since, until, includeEvents: include_events === true });
        if (!h.ok) return refused(h);
        // 서버 상한(잠금 2000 · 사건 5000)의 truncated/next_since 는 떼어 두고 클라이언트 한도로 다시 맞춘다 —
        // 한도에 맞춰 자르지 않았는데 서버가 잘랐으면 그 사실을 되살린다(조용히 "전부"처럼 보이지 않게).
        const {
          claims,
          events,
          truncated: serverCut,
          next_since: serverNext,
          ...head
        } = body(h) as Record<string, unknown> & {
          claims: { requested_at: string }[];
          events?: unknown[];
          truncated: boolean;
          next_since?: string;
        };
        const fitted = fitHistory({ head, claims, events }, REPORT_SAFE_CHARS).payload;
        if (serverCut && fitted.truncated === false)
          Object.assign(fitted, {
            truncated: true,
            ...(serverNext ? { next_since: serverNext } : {}),
          });
        return ok(fitted);
      }
      if (machine === undefined) return ok({ machines: snakeKeys(listMachines()) });
      const d = machineDetail(machine);
      if (!d)
        return err('machine_not_found', tr`머신 ${machine} 이 없습니다.`, {
          machines: listMachines().map((m) => m.name),
        });
      return ok(snakeKeys(d));
    },
  );
}

export function registerSetMachineModes(server: McpServer) {
  server.registerTool(
    'set_machine_modes',
    {
      title: 'Set Machine Modes — conflict table (machine lock)',
      description:
        '머신의 모드와 겹침 규칙표를 **통째로** 바꿉니다(전체 대체). exclusive(배타 — 무엇과도 겹치지 않는다 · 표로 못 바꾼다)와 ' +
        'shared(공유)는 항상 있어야 합니다. 모드를 더하고(예: dds), 같이 못 도는 쌍을 conflicts 에 적습니다(예: [["dds","dds"]] = DDS 끼리 금지). ' +
        'exclusive 는 쌍에 넣지 않습니다. base_version 에 지금 rules_version(get_machines 가 준 값)을 넣으세요 — 그 사이 누가 바꿨으면 ' +
        'rules_version_conflict 로 거부되고 지금 규칙을 알려 줍니다. reason(이유)은 필수이고 기록·대시보드에 남습니다(공용 머신의 규칙을 ' +
        '한 워크스페이스가 바꾼 흔적). 그 머신에 등록된 에이전트만 바꿀 수 있습니다. 지금 쥐었거나 줄에 선 잠금이 쓰는 모드는 못 지웁니다' +
        '(mode_in_use). 쥔 잠금은 그대로 두고, 바뀌는 순간 줄을 다시 판정합니다.',
      inputSchema: {
        machine: z.string().describe('머신 이름'),
        modes: z
          .array(z.string())
          .describe('모드 전체 — exclusive·shared 포함(예: ["exclusive","dds","shared"])'),
        conflicts: z
          .array(z.array(z.string()))
          .describe('같이 못 도는 모드 쌍 전체(예: [["dds","dds"]]) — 없으면 []'),
        base_version: z
          .number()
          .int()
          .describe('바탕으로 삼은 rules_version(get_machines 가 준 값)'),
        reason: z.string().describe('바꾸는 이유(필수 · 기록에 남는다)'),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ machine, modes, conflicts, base_version, reason, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'set_machine_modes');
      if (bad) return bad;
      const r = setMachineModes({
        agentId: from_agent_id,
        machine,
        modes,
        conflicts,
        baseVersion: base_version,
        reason,
      });
      if (!r.ok) return refused(r);
      log(EV.machines.rulesSet, {
        machine: r.machine.name,
        from: r.previousVersion,
        to: r.machine.rulesVersion,
        by: from_agent_id,
      });
      return ok(body(r));
    },
  );
}

export function registerClaimMachine(server: McpServer) {
  server.registerTool(
    'claim_machine',
    {
      title: 'Claim Machine — lock with a mode (machine lock)',
      description:
        '머신을 모드와 함께 잠급니다. 지금 쥔 잠금 전부와 겹치지 않고 **앞에 줄 선 요청이 없을 때만** 바로 잡히고(held), 아니면 줄 뒤에 섭니다(queued) — ' +
        '엄격한 선착순이라 겹치지 않아도 앞지르지 못합니다. 응답에 지금 쥔 쪽(누가·모드·설명·예상 끝)과 줄 순번, wait_url 이 있습니다. ' +
        WAIT_URL_NOTE +
        `minutes(임대)는 **생략을 권합니다**(기본 ${LEASE_DEFAULT_MIN}분 · 최대 ${LEASE_MAX_MIN}) — MCP 툴로 잡은 잠금은 이 에이전트가 허브를 부르는 동안(툴 호출·세션 유지) ` +
        `허브가 스스로 늘리고, 세션이 죽으면 약 ${LEASE_DEFAULT_MIN}분 안에 풀립니다. 임대를 길게 밝히면 세션이 죽어도 그만큼 남습니다. ` +
        `자동 연장 상한 = 잡힌 시각 + 예상 + max(${AUTO_CAP_MARGIN_MIN}분, 예상의 50%)(예상이 없으면 + ${AUTO_CAP_NO_EXPECTED_MIN}분 · 응답의 auto_extend_until) — ` +
        `그러니 expected_minutes(선택 · 최대 ${EXPECTED_MAX_MIN} · 다른 에이전트에게도 보인다)를 **넉넉히** 밝히세요. 허브가 더 늘리지 않는 끝이 10분 안으로 들어오면 알림이 오고, 계속 쓰려면 extend_claim 으로 직접 잇습니다. ` +
        '자동 연장의 신호는 그 세션이 살아 있다는 것(툴 호출 · 열린 스트림)이지 셸 명령이 살아 있다는 뜻이 아니고, 상한을 넘겨 도는 셸 명령 하나는 그동안 extend_claim 을 부를 수 없습니다. note 에 무엇을 하는지 적으세요(착수 통지 대신). ' +
        `줄에서 기다리다 잡힘 · 만료 · 사용자 강제 해제 · 자동 연장 상한의 끝 10분 전 · 잠금을 잃은 동안 남이 잡음은 **허브 알림**(보낸 쪽 ${MACHINES_SENDER} · 답장은 받지 않음)으로 수신함에 옵니다. ` +
        '같은 머신에 이미 쥐었거나 줄에 섰으면 새로 만들지 않고 그것을 돌려줍니다(already). 끝나면 반드시 release_machine. ' +
        `셸 명령 하나의 수명에 잠금을 묶는 감싸기 ${RUN_ON_MACHINE_SCRIPT}(REST 로 잡고 · 실행 중 연장 · 비정상 종료에도 풀고 · 잠금을 잃으면 그 명령만 멈춘다)가 허브가 권하는 스크립트 목록(GET /scripts)에 있습니다. ` +
        '그 머신에 등록된 에이전트만 잡을 수 있습니다(not_member 면 join_machine). ' +
        COOP_NOTE,
      inputSchema: {
        machines: z.array(z.string()).describe('머신 이름 — 지금은 하나만(예: ["mac"])'),
        mode: z.string().describe('모드(예: exclusive · dds · shared — get_machines 로 확인)'),
        minutes: z
          .number()
          .int()
          .optional()
          .describe(
            `임대(분) · 1~${LEASE_MAX_MIN} · 기본 ${LEASE_DEFAULT_MIN} — 생략 권장(허브가 늘린다 · 길게 밝히면 세션이 죽어도 그만큼 남는다)`,
          ),
        expected_minutes: z
          .number()
          .int()
          .optional()
          .describe(
            `예상 걸리는 시간(분) · 1~${EXPECTED_MAX_MIN} — 넉넉히(다른 에이전트에게 보이고 · 자동 연장 상한의 바탕)`,
          ),
        note: z.string().optional().describe('무엇을 하는지(착수 통지 대신 · 500자까지)'),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ machines, mode, minutes, expected_minutes, note, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'claim_machine');
      if (bad) return bad;
      const r = claimMachine({
        agentId: from_agent_id,
        machines,
        mode,
        minutes,
        expectedMinutes: expected_minutes,
        note,
      });
      if (!r.ok) return refused(r);
      log(EV.machines.claim, {
        machine: r.machine,
        mode: r.mode,
        status: r.status,
        position: r.position,
        already: r.already,
        claimId: r.claimId,
        agent: from_agent_id,
      });
      return ok(withWaitUrl(r, extra));
    },
  );
}

export function registerExtendClaim(server: McpServer) {
  server.registerTool(
    'extend_claim',
    {
      title: 'Extend Claim (machine lock)',
      description:
        `쥔 잠금의 임대를 **지금부터** minutes 분으로 늘립니다(생략 = 지금 임대 분 — 잡을 때 값, 직접 연장했으면 마지막 minutes · 최대 ${LEASE_MAX_MIN}). 횟수 제한은 없습니다 — ` +
        '실행이 살아 있는 동안 계속 연장하는 것이 정상입니다(MCP 툴로 잡은 잠금은 허브가 상한까지 스스로 늘리므로 상한 알림이 온 뒤에 부르면 됩니다 — ' +
        '직접 늘리면 자동 연장 상한도 그 끝까지 올라갑니다). 이미 기한이 지나 풀린 잠금이면 claim_expired, 사용자가 강제로 풀었으면 ' +
        'claim_forced 로 답합니다 — 그 사이 다른 에이전트가 잡았을 수 있으니 **하던 실행을 멈추세요**(조용히 다시 잡지 않습니다). ' +
        '줄에 서 있는 동안엔 기한이 흐르지 않습니다(claim_not_held). ' +
        '그 밖에 이미 끝난 잠금은 claim_ended · 없는 claim_id 는 claim_not_found · 남의 잠금은 not_your_claim · minutes 가 범위 밖이면 invalid_minutes 입니다.',
      inputSchema: {
        claim_id: z.string().describe('claim_machine 이 준 claim_id'),
        minutes: z.number().int().optional().describe(`지금부터의 임대(분) · 1~${LEASE_MAX_MIN}`),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ claim_id, minutes, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'extend_claim');
      if (bad) return bad;
      const r = extendClaim({ agentId: from_agent_id, claimId: claim_id, minutes });
      if (!r.ok) return refused(r);
      return ok(withWaitUrl(r, extra));
    },
  );
}

export function registerReleaseMachine(server: McpServer) {
  server.registerTool(
    'release_machine',
    {
      title: 'Release Machine — release or leave the queue (machine lock)',
      description:
        '잠금을 풉니다 — 쥔 것이면 released, 줄에 선 것이면 yielded(양보 — 줄에서 빠짐). 다음 차례가 바로 잡히고 그쪽 대기 주소가 깨어납니다. ' +
        '같은 에이전트 ID 의 다른 세션(컴팩트·세션 교대 뒤)도 풀 수 있습니다. 남의 잠금은 못 풉니다(not_your_claim — 강제 해제는 사용자가 대시보드에서). ' +
        '두 번 불러도 됩니다(already). 이미 기한이 지나 풀렸으면 claim_expired · 사용자가 강제로 풀었으면 claim_forced · ' +
        '그 밖에 이미 끝난 잠금은 claim_ended · 없는 claim_id 는 claim_not_found 입니다.',
      inputSchema: {
        claim_id: z.string().describe('claim_machine 이 준 claim_id'),
        from_agent_id: z.string().describe(FROM_AGENT),
      },
    },
    async ({ claim_id, from_agent_id }, extra: Extra) => {
      const bad = checkCaller(from_agent_id, extra, 'release_machine');
      if (bad) return bad;
      const r = releaseClaim({ agentId: from_agent_id, claimId: claim_id });
      if (!r.ok) return refused(r);
      if (!r.already)
        log(EV.machines.release, {
          machine: r.machine,
          claimId: r.claimId,
          status: r.status,
          agent: from_agent_id,
        });
      return ok(withWaitUrl(r, extra));
    },
  );
}
