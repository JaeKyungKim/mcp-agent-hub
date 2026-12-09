import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ok, err } from './_response';
import { resolvePrincipal } from '../auth/principal';
import { issuePickup, PICKUP_MS } from '../auth/oauth/script-pickup';
import { familyEndsAt, familyLive, getFamily } from '../auth/oauth/store';
import { CLIENT_CA_BASH, filesConfig, restBase } from '../files/store';
import { caLabel, hubTls } from '../util/hub-tls';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { inKo, tr } from '../i18n';

// ─── issue_script_token (2a-2 ② · docs/DESIGN-auth-2a-2.md 5 절) ──────────
//
// 왜: 2a-1 은 사람이 앉은 Claude Code 를 로그인(가족)에 묶었다. MCP 를 직접 부르는 스크립트(hub_mcp · hub_mcp.py · sims-* …)와
//   셸 쓰기(머신 감싸기 · 이미지 올리기)는 브라우저 로그인을 못 한다 → 로그인한 세션의 에이전트가 이 툴로 **스크립트 토큰**을 받아
//   파일에 두고, 스크립트는 부를 때마다 그 파일을 읽어 `Authorization: Bearer` 로 싣는다(D1 · 2a 2-3).
// Q1(11-06 소유자 "권장대로"): 토큰 원문을 응답에 싣지 않는다 — 1회용 받는 명령(10분 · 한 번 · 이 세션 주소에서만)만 주고, 그 명령이 받은
//   응답을 곧바로 파일에 쓴다 → 토큰 원문이 대화 기록에 0(받는 표는 남지만 한 번 쓰면 끝 · I4).
// Q2 = 가족과 함께 끝(2a 5 절 ④) · Q3 = 짝지은 머신 · 허브 PC 운영 · 로그인 안 한 세션은 새 토큰 없이 안내만.
// ⛔ 스크립트 토큰으로 연 세션은 받을 수 없다(스크립트가 스스로 새 토큰을 받지 못하게 — 사람 · 에이전트가 앉은 세션만).
// 신원 = 해석기(principal.ts)의 login(세션 → 로그인 · src/mcp/session-auth.ts) — 툴이 세션 표를 직접 읽지 않는다.

export const SCRIPT_TOKEN_FILE = '~/.claude/hub-script-token';

/** 스크립트가 토큰을 싣는 법(툴 응답 · /help/login · 참고판 스크립트가 같은 글) */
export const scriptTokenUse = (): string =>
  tr`스크립트는 부를 때마다 ${SCRIPT_TOKEN_FILE} 를 읽어 머리 Authorization: Bearer <그 값> 으로 싣는다 — /mcp(4000) · 셸 쓰기(머신 감싸기 · POST /images · 4001). ` +
  tr`머리는 curl -H @<0600 임시 파일> 꼴로(명령 인자 · 로그 · 화면에 토큰을 찍지 않는다) · 파일이 없으면 로그인 모드 허브(HTTPS · 계정)는 401(2a-3).`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용) — 응답은 scriptTokenUse() */
export const SCRIPT_TOKEN_USE = inKo(scriptTokenUse);

/** /mcp 가 401 일 때 스크립트가 할 일 */
export const scriptTokenOn401 = (): string =>
  tr`/mcp 가 401 이면 토큰이 끝났다(로그인 끝 · 회수 · 새로 받아 옛것이 됨) — "허브 스크립트 토큰이 끝났습니다 · 에이전트가 issue_script_token 을 다시 부르면 이어집니다"를 찍고 멈춘다(401 되풀이 금지).`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용) — 응답은 scriptTokenOn401() */
export const SCRIPT_TOKEN_ON_401 = inKo(scriptTokenOn401);

/** 한 기기가 허브 여럿이면(설정 스크립트 setup-hub-tls 의 "토큰" · 11-28) 그 기기에 나중에 더한 허브의 스크립트 토큰 자리 — 이름표 = 이 허브의 CA 지문 앞 8자 */
export const scriptTokenFilePerHub = (label: string): string => `~/.claude/mcphub-ca.d/${label}.script-token`;

/** 받는 명령(sh 한 줄 — 맥 · 리눅스 · Windows Git Bash) — 받는 표는 printf(셸 안)로 curl 의 표준 입력 머리에 실어 명령 인자에 안 남긴다 ·
 *  0600 임시 파일에 받고 이름을 바꾼다(반쯤 쓴 파일을 스크립트가 읽지 않게).
 *  ⭐ 토큰을 둘 자리(11-28 · D17 남은 것): 그 기기가 이 허브를 허브별로 두었으면(설정 스크립트가 붙인 표시 `~/.claude/mcphub-ca.d/<이름표>.own-tokens`
 *  — 다른 허브가 이미 있는 기기에 나중에 더한 허브) `<이름표>.script-token` · 아니면 옛 자리 그대로(허브 하나뿐인 기기 = 옛 판과 같은 파일).
 *  허브는 제 CA 지문을 알아 자리를 정한다 — 이름표가 없으면(HTTP 허브) 옛 명령 그대로(바이트까지). */
export function pickupCommand(
  base: string,
  ticket: string,
  label: string | null = base.startsWith('https://') ? caLabel(hubTls()?.fingerprint256) : null,
): string {
  const ca = base.startsWith('https://') ? ` --cacert ${CLIENT_CA_BASH}` : '';
  const split = label
    ? `s="${SCRIPT_TOKEN_FILE}" && { [ ! -f "$HOME/.claude/mcphub-ca.d/${label}.own-tokens" ] || ` +
      `{ f="$HOME/.claude/mcphub-ca.d/${label}.script-token"; s="${scriptTokenFilePerHub(label)}"; }; } && `
    : '';
  return (
    `( umask 077; mkdir -p "$HOME/.claude" && f="$HOME/.claude/hub-script-token" && ${split}` +
    `printf 'Authorization: Bearer %s\\n' '${ticket}' | curl -fsS${ca} -X POST -H @- "${base}/script-token" -o "$f.new" && ` +
    `mv -f "$f.new" "$f" && echo "saved ${label ? '$s' : SCRIPT_TOKEN_FILE}" )`
  );
}

type Extra = { requestInfo?: { url?: URL }; sessionId?: string } | undefined;

export function registerIssueScriptToken(server: McpServer) {
  server.registerTool(
    'issue_script_token',
    {
      title: 'Issue Script Token (스크립트가 허브를 부를 토큰)',
      description:
        '스크립트(MCP 를 직접 부르는 스크립트 · 머신 잠금 감싸기 · 이미지 올리기)가 허브를 부를 때 실을 **스크립트 토큰**을 받는 명령을 줍니다 — 로그인(OAuth)한 세션에서만. ' +
        `토큰 원문은 응답에 없습니다: pickup.command 를 셸에서 그대로 돌리면(10분 안 · 한 번 · 이 세션과 같은 머신) 토큰이 ${SCRIPT_TOKEN_FILE}(그 사용자만)에 저장됩니다. ` +
        '허브 여럿에 붙은 기기에 나중에 더한 허브면 ~/.claude/mcphub-ca.d/<이름표>.script-token 에 저장됩니다(응답의 token_file_per_hub · 실제 자리 = 받는 명령이 찍는 saved 줄). ' +
        '스크립트는 부를 때마다 그 파일을 읽어 Authorization: Bearer 로 싣습니다 · 토큰은 이 로그인이 끝나면 같이 끝나고 다시 받으면 옛것은 끝납니다 · 스크립트가 401 을 받으면 이 툴을 다시 부르세요. ' +
        '짝지은 머신 · 허브 PC 운영 · 로그인하지 않은 세션이면 새 토큰 없이 그 머신에서 쓸 길만 알려 줍니다.',
      inputSchema: {
        from_agent_id: z.string().optional().describe('받는 에이전트 ID(자기신고 · 대시보드에 보인다)'),
        note: z.string().max(60).optional().describe('무슨 스크립트인지(예: hub_mcp · 60자 · 대시보드에 보인다)'),
      },
    },
    async ({ from_agent_id, note }, extra: Extra) => {
      const p = resolvePrincipal({ sessionId: extra?.sessionId, claimedAgent: from_agent_id });
      const login = p.login;
      if (!login || login.kind === 'none')
        return ok({
          issued: false,
          reason: 'not_logged_in',
          use: tr`이 세션은 로그인하지 않았습니다 — 이 허브는 로그인 없는 연결을 받는 허브(루프백 · 평문 · 계정 0개)라 스크립트도 토큰 없이 붙습니다. 로그인이 켜진 허브(HTTPS + 계정 · 2a-3)에선 로그인 없이 붙을 수 없고, 그때 = 설정 스크립트 --oauth → Claude Code /mcp 로그인 → 이 툴.`,
        });
      if (login.kind === 'device')
        return ok({
          issued: false,
          reason: 'paired_machine',
          use: tr`이 머신은 짝지은 머신(기기 토큰)입니다 — 새 토큰 없이 스크립트는 ~/.claude/mcphub-device-token 을 읽어 같은 머리(Authorization: Bearer)로 싣습니다(그 기기 토큰은 짝지은 주소에서만 통한다 · 허브 여럿에 붙은 기기가 이 허브를 허브별로 두었으면 ~/.claude/mcphub-ca.d/<이름표>.device-token — 허브가 권하는 스크립트는 스스로 고른다).`,
        });
      if (login.kind === 'ops')
        return ok({
          issued: false,
          reason: 'hub_pc_ops',
          use: tr`허브 PC 운영 세션입니다 — 허브 PC 의 운영 스크립트는 키 폴더의 운영 토큰 파일(ops-token.txt · 기동마다 새로)을 같은 머리로 싣습니다(루프백에서만 통한다).`,
        });
      if (login.kind === 'script')
        return err('script_session', tr`스크립트 토큰으로 연 세션은 새 스크립트 토큰을 받을 수 없습니다 — 로그인한 Claude Code 세션의 에이전트가 부르세요`);
      const family = login.familyId ? getFamily(login.familyId) : undefined;
      if (!family || !familyLive(family))
        return err('login_ended', tr`이 세션의 로그인이 끝났습니다 — Claude Code 에서 /mcp 로 다시 로그인한 뒤 부르세요`);
      const agent = p.agent.kind === 'declared' ? p.agent.id : null;
      const r = issuePickup({ familyId: family.id, ip: login.ip, agent, note: note ?? null });
      if (!r.ok) {
        log(EV.auth.scriptPickupLimited, { reason: r.reason, ip: login.ip }, { group: login.ip });
        return err('pickup_limited', tr`스크립트 토큰 받는 표를 너무 많이 받았습니다(열린 표 · 이 로그인의 열린 표 3 · 이 주소의 1시간 30) — 받은 명령을 먼저 돌리거나 잠시 뒤 다시`, {
          reason: r.reason,
          retry_after_s: Math.ceil(r.retryAfterMs / 1000),
        });
      }
      log(EV.auth.scriptPickupIssued, { family: family.id, ip: login.ip, agent: agent ?? '-' });
      const base = restBase(filesConfig(), extra?.requestInfo?.url);
      const label = base.startsWith('https://') ? caLabel(hubTls()?.fingerprint256) : null;
      return ok({
        issued: true,
        pickup: {
          command: pickupCommand(base, r.ticket, label),
          expires_at: new Date(r.expiresAt).toISOString(),
          valid_minutes: PICKUP_MS / 60_000,
          once: true,
        },
        token_file: SCRIPT_TOKEN_FILE,
        // 한 기기가 허브 여럿이면(설정 스크립트 setup-hub-tls · 11-28) 그 기기에 나중에 더한 허브는 제 자리 — 실제 자리 = 받는 명령이 찍는 saved 줄
        ...(label
          ? {
              token_file_per_hub: scriptTokenFilePerHub(label),
              token_file_note: tr`이 기기가 이 허브를 허브별로 두었으면(허브 여럿에 붙은 기기에 나중에 더한 허브 — ~/.claude/mcphub-ca.d/${label}.own-tokens) 받는 명령이 token_file_per_hub 에 둡니다 · 아니면 token_file · 실제 자리 = 받는 명령이 찍는 saved 줄 · 허브가 권하는 스크립트(wait-inbox · run-on-machine)는 스스로 고릅니다 — 직접 짠 스크립트는 그 자리를 읽으세요.`,
            }
          : {}),
        token_ends_at: familyEndsAt(family),
        use: scriptTokenUse(),
        on_401: scriptTokenOn401(),
      });
    },
  );
}
