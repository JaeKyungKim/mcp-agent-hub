// Feature Guide Repo registry tools — let agents self-register a workspace's git repo so the
// hub can compute freshness for repos that live on other machines (cross-machine).
//
// register_feature_guide_repo: record the remote URL (+ do an initial bare --mirror clone).
// sync_feature_guide_repo:     the "patch" op — clone-if-missing else fetch, to pull the
//                              latest pushed commits into the hub's copy.
// set_feature_guide also auto-syncs once when an anchor isn't found (see feature-guide.ts),
// so the normal flow collapses to "push → set_feature_guide".
//
// Safety: the hub only ever clones/fetches (bare mirror, no working tree) — it never checks
// out or executes repo code. URLs are passed as argv (execFile, no shell) — no shell, but git
// itself reads a leading '-' as an option, so only the accepted forms reach git (https · ssh ·
// git · scp; looksLikeGitUrl in feature-guides/repo-registry.ts · report #2211 중-14).
// 공개 전 위험 셋(#3466 1b — repo-registry.ts 머리): ① 남의 등록 덮어쓰기 거절(repo_registered_by_other · from_agent_id 는 세션 신원과
// 대조) ② 켜지지 않은 전송(공개 기본 = https 만) 거절(remote_protocol_disabled) ③ 첫 복제가 크기 상한을 넘으면 등록을 되돌린다.
import { z } from 'zod';
import { db } from '../db';
import { workspaces } from '../db/schema';
import { eq } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import {
  resolveRegisteredRepo,
  registerRepo,
  ensureCloneAndFetch,
  setRepoBranch,
  mirrorHasBranch,
  looksLikeGitUrl,
  protocolRefusal,
  overwriteRefusal,
} from '../feature-guides/repo-registry';
import { refuseCaller } from './caller-check';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

// ─── register_feature_guide_repo ──────────────────────────
export function registerRegisterFeatureGuideRepo(server: McpServer) {
  server.registerTool(
    'register_feature_guide_repo',
    {
      title: 'Register Feature Guide Repo',
      description:
        '워크스페이스의 git repo(remote URL)를 허브에 등록합니다 — 원격 워크스페이스(다른 랩탑)의 feature_guide freshness를 허브가 계산할 수 있게 하는 사전 단계. ' +
        '허브는 이 URL을 bare --mirror로 clone/fetch만 합니다(워킹트리 없음·코드 실행 안 함, read-only). 등록 즉시 초기 클론을 시도합니다. ' +
        '이후 sync_feature_guide_repo로 최신화하거나, set_feature_guide가 anchor 미도달 시 자동 fetch합니다. ' +
        '한 워크스페이스에 repo가 다른 project가 여럿이면 project를 지정해 project별로 등록하세요. ' +
        'project를 생략하면 "워크스페이스 기본 repo"(project="")에 등록/덮어쓰기됩니다 — 그 워크스페이스에 이미 다른 project들이 이 기본 repo로 fallback 중이면 그들의 freshness가 깨질 수 있으니, 별도 repo면 반드시 project를 지정하세요. ' +
        '이미 등록된 bucket 의 주소를 다른 주소로 바꾸는 것은 처음 등록한 에이전트(from_agent_id)만 됩니다(다른 에이전트 = repo_registered_by_other · 같은 주소로 다시 등록은 됨 · 사람은 대시보드에서 바꿈). ' +
        '받는 주소는 https:// 이고, ssh(ssh:// · user@host:path) · git:// 는 허브 설정이 켰을 때만 받습니다(remote_protocol_disabled). 미러 하나에 크기 상한이 있어 넘으면 받기를 멈추고 지웁니다(repo_too_large · 첫 등록이면 등록도 되돌림). ' +
        '허브가 접근 가능한 URL이어야 하며(public이거나 허브에 자격증명), freshness 기준은 branch 를 주면 그 브랜치 tip, 아니면 미러의 기본 브랜치 HEAD 입니다. ' +
        '첫 클론이 실패해도(크기 상한으로 되돌린 때 말고) 등록은 남습니다(응답 registered · initial_sync — 고친 뒤 sync_feature_guide_repo). ' +
        '허브 설정(FEATURE_GUIDE_REPOS)이 로컬 경로를 이미 준 워크스페이스는 등록이 필요 없습니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID (이미 존재해야 함)'),
        project: z
          .string()
          .optional()
          .describe('project 키(선택). 같은 워크스페이스에 repo가 다른 project가 여럿일 때 project별 미러. 생략 시 워크스페이스 기본 repo(project=""). set_feature_guide는 작성 에이전트의 project로 resolve→없으면 이 기본으로 fallback'),
        remote_url: z.string().describe('git clone URL (https://...). ssh(git@host:org/repo.git · ssh://...) · git:// 는 허브 설정이 켰을 때만. 허브가 접근 가능해야 함'),
        branch: z
          .string()
          .optional()
          .describe('freshness 기준 브랜치(선택, 생략/""=미러 기본 HEAD). 예 "dev" — 이 project가 dev를 주로 쓰면 지정. 재등록 없이 나중에 바꾸려면 set_feature_guide_repo_branch. refs/heads/ 접두는 붙이지 마세요'),
        from_agent_id: z.string().optional().describe('등록 에이전트 ID(선택) — 이 워크스페이스의 자기 ID. 처음 등록한 에이전트만 나중에 주소를 바꿀 수 있습니다'),
      },
    },
    async ({ workspace, project, remote_url, branch, from_agent_id }, extra) => {
      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      const url = remote_url.trim();
      if (!looksLikeGitUrl(url)) {
        return err(
          'invalid_remote_url',
          tr`remote_url 은 https:// · ssh:// · git:// · user@host:path(scp 꼴)만 받습니다 — 평문 http · file:// · 로컬 · UNC 경로 · 맨 앞 \`-\` 는 받지 않습니다 (예: https://host/org/repo.git, git@host:org/repo.git).`,
        );
      }
      const off = protocolRefusal(url); // ② 공개 기본 = https 만
      if (off) return err('remote_protocol_disabled', off);
      // ① 신원 — 밝힌 from_agent_id 가 그 워크스페이스의 에이전트이고 이 세션 신원과 같아야(남의 ID 로 주인 행세를 못 하게)
      const refused = refuseCaller({ tool: 'register_feature_guide_repo', agentId: from_agent_id, extra, ws: workspace });
      if (refused) return refused;
      // liveness only after the identity checks — a refused call must not mark someone else online (caller-check.ts head · audit #3780 C1-4)
      if (from_agent_id) touchAgent(from_agent_id);
      const proj = project ?? ''; // '' = 워크스페이스 기본 repo (approved design: 생략='')
      const taken = overwriteRefusal(workspace, proj, url, from_agent_id ?? null); // ① 남의 등록 덮어쓰기
      if (taken) {
        return err(
          'repo_registered_by_other',
          tr`(${workspace}${proj ? ` · project=${proj}` : ''}) 에는 다른 주소가 이미 등록돼 있습니다(등록한 에이전트: ${taken.registeredBy ?? tr`알 수 없음`}) — 다른 에이전트의 등록은 덮어쓰지 않습니다. 같은 주소로 다시 등록하는 것은 됩니다 · 주소를 바꾸는 것은 등록한 에이전트(from_agent_id) 또는 사람(대시보드 ⚙ repo)만 · 다른 repo 면 project 를 정해 따로 등록하세요.`,
          { workspace, project: proj, registered_by: taken.registeredBy },
        );
      }

      // initial clone for immediate feedback (URL reachable?). Failure keeps the registration — 크기 상한(③)만 되돌린다(registerRepo).
      const sync = await registerRepo(workspace, proj, url, from_agent_id);

      // optional freshness branch — set AFTER the clone so mirrorHasBranch can validate against the
      // fresh mirror. Absent branch ⇒ warn and keep default HEAD (don't silently pin a bad ref).
      const b = (branch ?? '').trim();
      let branchWarning: string | undefined;
      if (b && !sync.reverted) {
        if ((await mirrorHasBranch(workspace, proj, b)) === false) {
          branchWarning = tr`⚠️ 브랜치 '${b}'가 미러에 없어 freshness 브랜치는 설정하지 않았습니다(기본 HEAD 유지). 이름 확인 후 set_feature_guide_repo_branch로 지정하세요.`;
        } else {
          setRepoBranch(workspace, proj, b); // true(present) or null(no mirror yet — accept)
        }
      }
      const branchApplied = !!b && !branchWarning && !sync.reverted;

      log(sync.ok ? EV.guides.repoRegistered : EV.guides.repoCloneFailed, {
        workspace,
        proj,
        url,
        result: sync.ok ? sync.action : 'clone failed',
        branchApplied,
        b,
      });
      return ok({
        workspace,
        project: proj,
        remote_url: url,
        registered: !sync.reverted,
        freshness_branch: branchApplied ? b : '',
        initial_sync: sync.ok
          ? { action: sync.action, head: sync.head, local_path: sync.localPath }
          : { ok: false, error: sync.error, ...(sync.code ? { code: sync.code } : {}) },
        note:
          (sync.ok
            ? tr`등록 + 초기 클론 완료(project="${proj || tr`(기본)`}"). 이제 이 project의 에이전트가 set_feature_guide를 쓸 수 있습니다(anchor는 push된 값) — set은 작성 에이전트 project로 이 미러를 resolve합니다(project별 등록이 없으면 기본으로 fallback). 최신화=sync_feature_guide_repo.`
            : sync.reverted
              ? tr`첫 복제가 크기 상한을 넘어 등록을 되돌렸습니다(새 등록은 지움 · 있던 등록은 옛 주소) — initial_sync.error 를 보세요.`
              : tr`등록은 됐지만 초기 클론 실패 — URL/자격증명/네트워크를 확인하고 sync_feature_guide_repo로 재시도하세요.`) +
          (branchWarning ? ` ${branchWarning}` : branchApplied ? tr` freshness 기준 브랜치='${b}'.` : ''),
      });
    },
  );
}

// ─── sync_feature_guide_repo ──────────────────────────────
export function registerSyncFeatureGuideRepo(server: McpServer) {
  server.registerTool(
    'sync_feature_guide_repo',
    {
      title: 'Sync Feature Guide Repo',
      description:
        '등록된 워크스페이스 repo의 허브 미러를 최신화합니다. 복제본이 없거나 복제본의 origin 이 등록 주소와 다르면 지우고 bare --mirror clone, ' +
        '아니면 fetch --prune(체크아웃 · 실행 없음 · read-only). 미러가 크기 상한을 넘으면 받기를 멈추고 미러를 지웁니다(repo_too_large). ' +
        '응답 = action(cloned|fetched) · changed · previous_head · head · new_commits. 오류 = repo_not_registered · remote_protocol_disabled · repo_too_large · sync_failed. ' +
        'push된 커밋을 허브로 당겨와 freshness가 최신 HEAD를 반영하고, set_feature_guide의 anchor 검증이 통과하게 합니다. ' +
        '보통은 set_feature_guide가 anchor 미도달 시 자동으로 이걸 호출하므로 수동 호출은 사전 워밍/명시 갱신용입니다.',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID (register_feature_guide_repo로 먼저 등록돼 있어야 함)'),
        project: z
          .string()
          .optional()
          .describe('project 키(선택, 생략=워크스페이스 기본 repo ""). 해당 project 미러를 fetch — project별 등록이 없으면 워크스페이스 기본 미러를 동기화(2단 fallback)'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch)'),
      },
    },
    async ({ workspace, project, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);
      const proj = project ?? '';
      // resolve the governing bucket: exact (ws,proj) or the (ws,'') default — sync WHAT read resolves.
      const reg = resolveRegisteredRepo(workspace, proj);
      if (!reg) {
        return err(
          'repo_not_registered',
          tr`워크스페이스 ${workspace}${proj ? `(project=${proj})` : ''}에 등록된 repo가 없습니다. register_feature_guide_repo(workspace, remote_url${proj ? ', project' : ''})로 먼저 등록하세요.`,
        );
      }
      const sync = await ensureCloneAndFetch(workspace, reg.project);
      log(sync.ok ? EV.guides.repoSynced : EV.guides.repoSyncFailed, {
        workspace,
        proj: reg.project,
        result: sync.ok ? sync.action + ' → ' + sync.head : 'FAILED: ' + sync.error,
      });
      if (!sync.ok) return err(sync.code ?? 'sync_failed', tr`동기화 실패: ${sync.error}`, { workspace, project: reg.project });
      return ok({
        workspace,
        project: reg.project,
        action: sync.action,
        changed: sync.changed ?? false,
        previous_head: sync.previousHead ?? null,
        head: sync.head,
        new_commits: sync.newCommits,
        local_path: sync.localPath,
        note: sync.changed
          ? tr`변경 반영됨 — ${sync.action === 'cloned' ? tr`초기 클론` : tr`${sync.newCommits ?? 0}개 새 커밋(${sync.previousHead}→${sync.head})`}. freshness는 이 HEAD 기준으로 read-time 재계산됩니다.`
          : tr`변경 없음 — 원격에 새 커밋이 없어 미러가 이미 최신입니다.`,
      });
    },
  );
}

// ─── set_feature_guide_repo_branch (재등록-free freshness 브랜치 교체) ──
// 미러는 bare --mirror라 전 브랜치를 이미 보유 → 브랜치 교체는 재클론·재등록·fetch 없이 설정값(컬럼) 하나만
// 바꾸면 되고, freshness가 read-time에 refs/heads/<branch> tip 기준으로 재계산된다. register와 달리 임의 URL을
// 받지 않으므로(등록된 bucket만 대상) 게이트 없이 개방(LAN 셀프서비스, register 툴과 동일 정책).
export function registerSetFeatureGuideRepoBranch(server: McpServer) {
  server.registerTool(
    'set_feature_guide_repo_branch',
    {
      title: 'Set Feature Guide Repo Branch',
      description:
        '등록된 repo bucket의 freshness 기준 브랜치를 바꿉니다 — 재등록/재클론 없이(설정값만 변경). ' +
        '미러는 bare --mirror라 이미 전 브랜치를 담고 있어, 이 값만 바꾸면 freshness가 read-time에 refs/heads/<branch> tip 기준으로 재계산됩니다. ' +
        '예: 이 project가 dev를 주로 쓰면 branch="dev" — dev에 앵커한 가이드를 미러 기본 HEAD(=main) 대신 그 브랜치 기준으로 잽니다. ' +
        'branch를 빈 문자열("")로 주면 미러 기본 HEAD 기준으로 되돌립니다. ' +
        '브랜치 전환 ≠ 최신화 — 그 브랜치가 미러에서 오래됐으면 sync_feature_guide_repo로 fetch하세요(이 툴은 re-point만, fetch 안 함). ' +
        '미러가 있는데 그 브랜치가 없으면 branch_not_in_mirror 로 거절합니다(아무것도 안 바꿈) · 미러가 아직 없으면 확인 없이 받습니다. ' +
        'project를 지정하면 그 project 전용 bucket을 대상으로 합니다(없으면 거부 — 공유 기본 bucket을 실수로 덮어써 형제 project들의 freshness를 흔들지 않도록). 생략 시 워크스페이스 기본 bucket(project="").',
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID (repo가 등록돼 있어야 함)'),
        branch: z.string().describe('기준 브랜치명 (예: "dev"). ""=미러 기본 HEAD로 복귀. refs/heads/ 접두는 붙이지 마세요'),
        project: z.string().optional().describe('project 키(선택, 생략=워크스페이스 기본 bucket ""). 그 project 전용 bucket을 대상 — 없으면 거부(register 먼저). fallback 안 함(공유 기본 clobber 방지)'),
        from_agent_id: z.string().optional().describe('수행 에이전트 ID(선택, touch)'),
      },
    },
    async ({ workspace, branch, project, from_agent_id }) => {
      if (from_agent_id) touchAgent(from_agent_id);
      const proj = project ?? '';
      const b = branch.trim();
      // reject a typo/absent branch when a mirror exists; allow when it can't be checked (no clone yet).
      if (b && (await mirrorHasBranch(workspace, proj, b)) === false) {
        return err(
          'branch_not_in_mirror',
          tr`미러에 브랜치 '${b}'가 없습니다 — 이름을 확인하거나 sync_feature_guide_repo로 먼저 fetch하세요.`,
          { workspace, project: proj, branch: b },
        );
      }
      const r = setRepoBranch(workspace, proj, b);
      if (!r.ok) return err('repo_not_registered', r.error ?? tr`등록된 repo가 없습니다.`, { workspace, project: proj });
      log(EV.guides.repoBranchSet, { workspace, proj: r.project, b });
      return ok({
        workspace,
        project: r.project,
        branch: b,
        basis: b ? `refs/heads/${b}` : tr`HEAD(미러 기본)`,
        note: b
          ? tr`freshness 기준이 '${b}' 브랜치로 바뀌었습니다(재등록/재클론 없음). 이 bucket의 가이드는 이제 refs/heads/${b} tip 대비로 신선도가 계산됩니다. 그 브랜치가 오래됐으면 sync_feature_guide_repo로 최신화하세요.`
          : tr`freshness 기준이 미러 기본 HEAD로 되돌아갔습니다.`,
      });
    },
  );
}
