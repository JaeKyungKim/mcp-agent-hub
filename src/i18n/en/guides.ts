// English — feature guides · git freshness (src/feature-guides/* · src/git/* · guide tools)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const guides: Msgs = {
  // src/feature-guides/guide-view.ts:28
  "📁 폴더 노드(구조 전용) — 자체 콘텐츠 없음. 하위 가이드를 여세요.":
    "📁 Folder node (structure only) — no content of its own. Open the child guides.",
  // src/feature-guides/guide-view.ts:110
  " (기준 브랜치={0})":
    " (basis branch={0})",
  // src/feature-guides/guide-view.ts:115
  "아직 없음":
    "none yet",
  // src/feature-guides/guide-view.ts:116
  " · 🔭 미러 기준(마지막 동기화 {0}) — 원격의 미push/미sync 커밋은 안 보임, 최신은 동기화 후 재확인.":
    " · 🔭 Based on the mirror (last sync: {0}) — unpushed/unsynced commits on the remote are not visible; for the latest state, re-check after a sync.",
  // src/feature-guides/guide-view.ts:131
  "✅ 검증({0}) 이후 key_files 변화 없음 — 지도 신뢰 가능.":
    "✅ No key_files changes since verification ({0}) — the map can be trusted.",
  // src/feature-guides/guide-view.ts:133
  "⚠️ 검증({0}) 이후 key_files {1}개 변경: {2} — 재검증 필요.":
    "⚠️ {1} of the key_files changed since verification ({0}): {2} — re-verification needed.",
  // src/feature-guides/guide-view.ts:135
  "⚠️ 검증({0}) 이후 감시 경로 {1}개 이동/삭제: {2} — 지도+검증 갱신 필요.":
    "⚠️ {1} of the watched paths moved/deleted since verification ({0}): {2} — the map + verification need updating.",
  // src/feature-guides/guide-view.ts:137
  "⚠️ 검증 커밋({0})이 현재 히스토리에 없음(롤백/브랜치전환/rewrite 추정) — 재검증 필요.":
    "⚠️ The verification commit ({0}) is not in the current history (likely a rollback/branch switch/rewrite) — re-verification needed.",
  // src/feature-guides/guide-view.ts:139
  "⚠️ 검증 커밋({0})이 repo에서 확인되지 않음 — 재검증 필요.":
    "⚠️ The verification commit ({0}) could not be found in the repo — re-verification needed.",
  // src/feature-guides/guide-view.ts:141
  "검증 신선도를 계산할 수 없음(repo 접근 불가).":
    "Verification freshness cannot be computed (repo not accessible).",
  // src/feature-guides/guide-view.ts:143
  "⚪ 검증 신선도 판정 불가 — git {0}로 검증({1}) 이후 변화를 재지 못함(신뢰 표시 아님). 잠시 뒤 다시 조회.":
    "⚪ Verification freshness undetermined — git {0}, so changes since verification ({1}) could not be measured (not a trust signal). Look it up again shortly.",
  // src/feature-guides/guide-view.ts:143
  "시간 초과":
    "timed out",
  // src/feature-guides/guide-view.ts:143
  "실패":
    "failed",
  // src/feature-guides/repo-registry.ts:237
  "({0}, project=\"{1}\") 전용 repo bucket이 없습니다 — project별 freshness 브랜치는 그 project를 register_feature_guide_repo로 먼저 등록해야 지정할 수 있습니다(워크스페이스 기본 bucket을 바꾸려면 project를 비우세요).":
    "There is no dedicated repo bucket for ({0}, project=\"{1}\") — a per-project freshness branch can be set only after that project is registered with register_feature_guide_repo (to change the workspace default bucket, leave project empty).",
  // src/feature-guides/repo-registry.ts:238
  "워크스페이스 {0}에 등록된 기본 repo가 없습니다. register_feature_guide_repo로 먼저 등록하세요.":
    "Workspace {0} has no registered default repo. Register one with register_feature_guide_repo first.",
  // src/feature-guides/repo-registry.ts:310
  "워크스페이스 {0}{1}에 등록된 repo가 없습니다. 먼저 register_feature_guide_repo로 remote_url을 등록하세요.":
    "Workspace {0}{1} has no registered repo. Register its remote_url with register_feature_guide_repo first.",
  // src/feature-guides/repo-registry.ts:318
  "등록된 주소가 허브가 받는 꼴이 아닙니다(https:// · ssh:// · git:// · user@host:path 만) — git 을 부르지 않았습니다. ":
    "The registered URL is not in a form the hub accepts (only https:// · ssh:// · git:// · user@host:path) — git was not called. ",
  // src/feature-guides/repo-registry.ts:319
  "받는 꼴로 다시 등록하세요(register_feature_guide_repo · workspace={0}{1}).":
    "Register it again in an accepted form (register_feature_guide_repo · workspace={0}{1}).",
  // src/feature-guides/repo-registry.ts:349
  "clone 실패({0}): {1}":
    "clone failed ({0}): {1}",
  // src/feature-guides/repo-registry.ts:355
  "fetch 실패: {0}":
    "fetch failed: {0}",
  // src/git/freshness.ts:352
  "🟢 최신 — 작성 앵커({0}) 이후 key_files 변화 없음. 단, 내용의 정확성 자체를 보장하진 않음(참고용).":
    "🟢 Fresh — no key_files changes since the authoring anchor ({0}). However, this does not guarantee that the content itself is accurate (for reference).",
  // src/git/freshness.ts:354
  "🟡 드리프트 — key_files {0}개가 앵커({1})→HEAD({2}) 사이 변경됨: {3}. 해당 파일 중심으로 재확인 필요.":
    "🟡 Drift — {0} of the key_files changed between anchor ({1}) → HEAD ({2}): {3}. Re-check needed, focusing on those files.",
  // src/git/freshness.ts:356
  "🟠 경로 없음 — key_files {0}개가 현재 tip({1})에 없음: {2}. 파일 이동·이름변경·삭제 또는 경로 오타 추정 → 감시 경로 갱신 필요(set_feature_guide 재작성).{3}":
    "🟠 Path missing — {0} of the key_files not found in the current tip ({1}): {2}. Likely a file move · rename · deletion or a path typo → the watched paths need updating (rewrite with set_feature_guide).{3}",
  // src/git/freshness.ts:356
  " 그 외 변경: {0}.":
    " Other changes: {0}.",
  // src/git/freshness.ts:358
  "🔴 이탈 — 작성 앵커({0})가 현재 HEAD({1}) 히스토리에 없음(롤백/브랜치전환/rewrite 추정). 전체 재검증 필요, 맹신 금지.":
    "🔴 Diverged — the authoring anchor ({0}) is not in the history of the current HEAD ({1}) (likely a rollback/branch switch/rewrite). Full re-verification needed; never trust it blindly.",
  // src/git/freshness.ts:360
  "🔴 앵커 없음 — 작성 앵커({0})가 repo에서 확인되지 않음(history rewrite?). 전체 재검증 필요, 맹신 금지.":
    "🔴 Anchor missing — the authoring anchor ({0}) could not be found in the repo (history rewrite?). Full re-verification needed; never trust it blindly.",
  // src/git/freshness.ts:362
  "🔴 검증 불가 — 이 워크스페이스는 허브에서 git repo에 접근할 수 없어 freshness를 계산할 수 없음. 내용은 참고만 하고 맹신 금지.":
    "🔴 Cannot verify — the hub cannot access this workspace's git repo, so freshness cannot be computed. Use the content for reference only; never trust it blindly.",
  // src/git/freshness.ts:365
  "⚪ 판정 불가 — git 명령이 시간 안에 끝나지 않아 freshness를 재지 못함(초록 아님). 잠시 뒤 다시 조회하고, 그때까지 맹신 금지.":
    "⚪ Undetermined — the git command did not finish in time, so freshness could not be measured (not green). Look it up again shortly; until then, never trust it blindly.",
  // src/git/freshness.ts:366
  "⚪ 판정 불가 — git 명령이 실패해 freshness를 재지 못함(초록 아님 · 저장소 객체 누락·손상 추정 → 허브 운영자 확인). 맹신 금지.":
    "⚪ Undetermined — the git command failed, so freshness could not be measured (not green · repository objects likely missing/corrupt → for the hub operator to check). Never trust it blindly.",
  // src/tools/feature-guide/patch.ts:65
  "{0}/{1}는 재앵커 대상 guide 노드가 아닙니다(folder이거나 anchor 없음).":
    "{0}/{1} is not a guide node that can be re-anchored (it is a folder or has no anchor).",
  // src/tools/feature-guide/patch.ts:101
  "앵커만 갱신했습니다 — 콘텐츠·title·related·author·verified는 불변. 내용이 실제로 바뀌었으면 set_feature_guide로 갱신하세요. freshness는 읽을 때 재계산됩니다.":
    "Only the anchor was updated — content · title · related · author · verified are unchanged. If the content actually changed, update it with set_feature_guide. freshness is recomputed on read.",
  // src/tools/feature-guide/patch.ts:138
  "검증 에이전트 {0}가 존재하지 않습니다(register_agent 필요).":
    "Verifying agent {0} does not exist (register_agent required).",
  // src/tools/feature-guide/patch.ts:142
  "{0}/{1}는 검증 대상 guide 노드가 아닙니다(folder이거나 anchor 없음).":
    "{0}/{1} is not a guide node that can be verified (it is a folder or has no anchor).",
  // src/tools/feature-guide/patch.ts:159
  "commit 미지정 + 현재 tip을 확인할 수 없습니다(repo 접근 불가). commit을 명시하거나 register_feature_guide_repo로 repo를 등록하세요.":
    "commit not specified + the current tip cannot be determined (repo not accessible). Specify commit, or register the repo with register_feature_guide_repo.",
  // src/tools/feature-guide/patch.ts:185
  "검증하는 사이 {0}/{1} 가 바뀌었습니다(편집 · 이동 · 링크 · 앵커 · 다른 검증 · 삭제) — 검증하지 않았습니다. get_feature_guide 로 지금 내용을 확인한 뒤 다시 부르세요.":
    "{0}/{1} changed during verification (edit · move · link · anchor · another verification · deletion) — it was not verified. Check the current content with get_feature_guide, then call again.",
  // src/tools/feature-guide/patch.ts:99
  "앵커를 확인하는 사이 {0}/{1} 가 바뀌었습니다(편집 · 이동 · 링크 · 다른 재앵커 · 검증 · 삭제) — 앵커를 바꾸지 않았습니다. get_feature_guide 로 지금 내용을 확인한 뒤 다시 부르세요.":
    "{0}/{1} changed while the anchor was being checked (edit · move · link · another re-anchor · verification · deletion) — the anchor was not changed. Check the current content with get_feature_guide, then call again.",
  // src/tools/feature-guide/patch.ts:205
  "검증 완료 — 콘텐츠·anchor·author·related는 불변. read-time에 이 커밋 대비 key_files 변화로 \"검증 신선도\"를 계산합니다. 콘텐츠를 편집(set_feature_guide)하면 검증은 리셋됩니다.":
    "Verified — content · anchor · author · related are unchanged. At read time, \"verification freshness\" is computed from key_files changes against this commit. Editing the content (set_feature_guide) resets the verification.",
  // src/tools/feature-guide/patch.ts:238 (+1)
  "feature guide를 찾을 수 없습니다 (workspace={0}, feature_key={1}). 목록=list_feature_guides(workspace=\"{2}\").":
    "Feature guide not found (workspace={0}, feature_key={1}). List = list_feature_guides(workspace=\"{2}\").",
  // src/tools/feature-guide/patch.ts:274
  "링크만 갱신했습니다 — 콘텐츠·anchor·author·freshness는 불변. 링크는 node id로 저장되어 대상 이동에도 유지됩니다.":
    "Only the links were updated — content · anchor · author · freshness are unchanged. Links are stored as node ids, so they persist even when the target moves.",
  // src/tools/feature-guide/read.ts:110
  "이 기능 가이드":
    "this feature guide",
  // src/tools/feature-guide/read.ts:111
  "대시보드 Guides 탭(REST GET /workspaces/{0}/feature-guides/{1}) · 하위 · 관련 가이드는 그 feature_key 로 get_feature_guide":
    "the dashboard Guides tab (REST GET /workspaces/{0}/feature-guides/{1}) · for child · related guides, get_feature_guide with their feature_key",
  // src/tools/feature-guide/structure.ts:53
  "new_parent 또는 new_slug 중 하나는 지정해야 합니다.":
    "Specify at least one of new_parent or new_slug.",
  // src/tools/feature-guide/structure.ts:56
  "new_slug는 \"/\" 없는 단일 세그먼트여야 합니다. 경로 이동은 new_parent를 쓰세요.":
    "new_slug must be a single segment without \"/\". To move to another path, use new_parent.",
  // src/tools/feature-guide/structure.ts:115
  "id와 related 링크는 불변입니다. 이 노드를 가리키던 다른 가이드의 링크는 자동으로 새 경로로 렌더됩니다.":
    "The id and related links are unchanged. Links in other guides that pointed to this node render with the new path automatically.",
  // src/tools/feature-guide/structure.ts:141
  "feature guide를 찾을 수 없습니다 (workspace={0}, feature_key={1}).":
    "Feature guide not found (workspace={0}, feature_key={1}).",
  // src/tools/feature-guide/structure.ts:149
  "자식 {0}개가 있어 삭제를 거부합니다(Block). 서브트리째 지우려면 cascade:true를 지정하세요.":
    "Deletion is rejected (Block) because the node has {0} child node(s). To delete the whole subtree, specify cascade:true.",
  // src/tools/feature-guide/write.ts:95
  "feature_key(경로)가 비어 있습니다. 예: \"report/blocks\"":
    "feature_key (path) is empty. e.g. \"report/blocks\"",
  // src/tools/feature-guide/write.ts:194
  "등록 완료(미검증 — 콘텐츠 편집은 검증을 리셋합니다). 검증은 verify_feature_guide로. 조회=get_feature_guide(workspace=\"{0}\", feature_key=\"{1}\"). 이동/이름변경=move_feature_guide, 삭제=delete_feature_guide. freshness는 읽을 때 git으로 재계산됩니다(저장 안 함).":
    "Registered (unverified — editing content resets verification). Verify with verify_feature_guide. Lookup = get_feature_guide(workspace=\"{0}\", feature_key=\"{1}\"). Move/rename = move_feature_guide, delete = delete_feature_guide. freshness is recomputed with git on read (not stored).",
  // src/tools/feature-guide/_shared.ts:70
  "git repo에 접근할 수 없습니다 — 이 워크스페이스({0})는 허브 호스트에 repo가 없어 freshness를 검증할 수 없습니다. (원격 워크스페이스면 register_feature_guide_repo로 repo를 먼저 등록하세요)":
    "The git repo is not accessible — this workspace ({0}) has no repo on the hub host, so freshness cannot be verified. (For a remote workspace, register the repo with register_feature_guide_repo first)",
  // src/tools/feature-guide/_shared.ts:85
  "anchor_commit({0})을 못 찾아 자동 fetch를 시도했으나 실패했습니다: {1}":
    "anchor_commit ({0}) was not found, so an automatic fetch was attempted, but it failed: {1}",
  // src/tools/feature-guide/_shared.ts:96
  "anchor_commit({0})이 repo에서 확인되지 않습니다 — {1}.":
    "anchor_commit ({0}) could not be found in the repo — {1}.",
  // src/tools/feature-guide/_shared.ts:96
  "자동 fetch 후에도 없습니다. push 됐는지 확인하세요":
    "it is still absent after an automatic fetch. Check that it has been pushed",
  // src/tools/feature-guide/_shared.ts:96
  "오타이거나 push되지 않았을 수 있습니다. git rev-parse HEAD 값을 push된 상태로 넣으세요":
    "it may be a typo or not pushed yet. Pass the git rev-parse HEAD value of a pushed commit",
  // src/tools/feature-guide-repos.ts:61
  "remote_url 은 https:// · ssh:// · git:// · user@host:path(scp 꼴)만 받습니다 — 평문 http · file:// · 로컬 · UNC 경로 · 맨 앞 `-` 는 받지 않습니다 (예: https://host/org/repo.git, git@host:org/repo.git).":
    "remote_url accepts only https:// · ssh:// · git:// · user@host:path (scp form) — plain http · file:// · local · UNC paths · a leading `-` are not accepted (e.g. https://host/org/repo.git, git@host:org/repo.git).",
  // src/feature-guides/repo-registry.ts:210 · 자리 2
  "이 허브는 {0} 주소를 받지 않습니다 — 기본은 https:// 만입니다(ssh · git 은 허브 운영자가 환경 변수 FEATURE_GUIDE_REPO_PROTOCOLS 로 켭니다 · 지금 켜진 것: {1}).":
    "This hub does not accept {0} addresses — the default is https:// only (the hub operator enables ssh · git with the environment variable FEATURE_GUIDE_REPO_PROTOCOLS · enabled now: {1}).",
  // src/feature-guides/repo-registry.ts:430 · 자리 1
  "미러가 크기 상한 {0}MB 를 넘어 받기를 멈추고 지웠습니다 — 상한은 허브 운영자가 환경 변수 FEATURE_GUIDE_REPO_MAX_MB 로 바꿉니다(0 = 끔).":
    "The mirror exceeded the size limit of {0}MB, so the download was stopped and the mirror deleted — the hub operator changes the limit with the environment variable FEATURE_GUIDE_REPO_MAX_MB (0 = off).",
  // src/feature-guides/repo-registry.ts:474 · 자리 1
  "{0} git 을 부르지 않았습니다.":
    "{0} git was not called.",
  // src/tools/feature-guide-repos.ts:88 · 자리 3
  "({0}{1}) 에는 다른 주소가 이미 등록돼 있습니다(등록한 에이전트: {2}) — 다른 에이전트의 등록은 덮어쓰지 않습니다. 같은 주소로 다시 등록하는 것은 됩니다 · 주소를 바꾸는 것은 등록한 에이전트(from_agent_id) 또는 사람(대시보드 ⚙ repo)만 · 다른 repo 면 project 를 정해 따로 등록하세요.":
    "({0}{1}) already has a different address registered (registered by agent: {2}) — another agent's registration is not overwritten. Registering the same address again is fine · only the registering agent (from_agent_id) or a person (dashboard ⚙ repo) can change the address · if it is a different repo, register it separately with its own project.",
  // src/tools/feature-guide-repos.ts:88
  "알 수 없음":
    "unknown",
  // src/tools/feature-guide-repos.ts:130
  "첫 복제가 크기 상한을 넘어 등록을 되돌렸습니다(새 등록은 지움 · 있던 등록은 옛 주소) — initial_sync.error 를 보세요.":
    "The first clone exceeded the size limit, so the registration was rolled back (a new registration is removed · an existing one keeps its old address) — see initial_sync.error.",
  // src/tools/feature-guide-repos.ts:81
  "⚠️ 브랜치 '{0}'가 미러에 없어 freshness 브랜치는 설정하지 않았습니다(기본 HEAD 유지). 이름 확인 후 set_feature_guide_repo_branch로 지정하세요.":
    "⚠️ Branch '{0}' is not in the mirror, so the freshness branch was not set (default HEAD kept). Check the name, then set it with set_feature_guide_repo_branch.",
  // src/tools/feature-guide-repos.ts:105
  "등록 + 초기 클론 완료(project=\"{0}\"). 이제 이 project의 에이전트가 set_feature_guide를 쓸 수 있습니다(anchor는 push된 값) — set은 작성 에이전트 project로 이 미러를 resolve합니다(project별 등록이 없으면 기본으로 fallback). 최신화=sync_feature_guide_repo.":
    "Registered + initial clone done (project=\"{0}\"). Agents of this project can now use set_feature_guide (anchor = a pushed value) — set resolves this mirror by the authoring agent's project (falls back to the default when there is no per-project registration). Refresh = sync_feature_guide_repo.",
  // src/tools/feature-guide-repos.ts:105
  "(기본)":
    "(default)",
  // src/tools/feature-guide-repos.ts:106
  "등록은 됐지만 초기 클론 실패 — URL/자격증명/네트워크를 확인하고 sync_feature_guide_repo로 재시도하세요.":
    "Registered, but the initial clone failed — check the URL/credentials/network and retry with sync_feature_guide_repo.",
  // src/tools/feature-guide-repos.ts:107
  " freshness 기준 브랜치='{0}'.":
    " Freshness basis branch='{0}'.",
  // src/tools/feature-guide-repos.ts:140
  "워크스페이스 {0}{1}에 등록된 repo가 없습니다. register_feature_guide_repo(workspace, remote_url{2})로 먼저 등록하세요.":
    "Workspace {0}{1} has no registered repo. Register it first with register_feature_guide_repo(workspace, remote_url{2}).",
  // src/tools/feature-guide-repos.ts:149
  "동기화 실패: {0}":
    "Sync failed: {0}",
  // src/tools/feature-guide-repos.ts:160
  "변경 반영됨 — {0}. freshness는 이 HEAD 기준으로 read-time 재계산됩니다.":
    "Changes applied — {0}. freshness is recomputed at read time against this HEAD.",
  // src/tools/feature-guide-repos.ts:160
  "초기 클론":
    "initial clone",
  // src/tools/feature-guide-repos.ts:160
  "{0}개 새 커밋({1}→{2})":
    "{0} new commit(s) ({1}→{2})",
  // src/tools/feature-guide-repos.ts:161
  "변경 없음 — 원격에 새 커밋이 없어 미러가 이미 최신입니다.":
    "No changes — the remote has no new commits, so the mirror is already up to date.",
  // src/tools/feature-guide-repos.ts:198
  "미러에 브랜치 '{0}'가 없습니다 — 이름을 확인하거나 sync_feature_guide_repo로 먼저 fetch하세요.":
    "Branch '{0}' is not in the mirror — check the name, or fetch it first with sync_feature_guide_repo.",
  // src/tools/feature-guide-repos.ts:203
  "등록된 repo가 없습니다.":
    "No repo is registered.",
  // src/tools/feature-guide-repos.ts:209
  "HEAD(미러 기본)":
    "HEAD (mirror default)",
  // src/tools/feature-guide-repos.ts:211
  "freshness 기준이 '{0}' 브랜치로 바뀌었습니다(재등록/재클론 없음). 이 bucket의 가이드는 이제 refs/heads/{1} tip 대비로 신선도가 계산됩니다. 그 브랜치가 오래됐으면 sync_feature_guide_repo로 최신화하세요.":
    "The freshness basis changed to branch '{0}' (no re-registration/re-clone). Freshness for guides in this bucket is now computed against the refs/heads/{1} tip. If that branch is stale, bring it up to date with sync_feature_guide_repo.",
  // src/tools/feature-guide-repos.ts:212
  "freshness 기준이 미러 기본 HEAD로 되돌아갔습니다.":
    "The freshness basis was reverted to the mirror's default HEAD.",
  // src/tools/feature-guide/structure.ts:82 (thrown refusal — returned as the error message)
  "이동할 수 없습니다 — 노드를 자기 자신 또는 그 자손 아래로 옮길 수 없습니다(사이클).":
    "Cannot move — a node cannot be moved under itself or its own descendant (cycle).",
  // src/tools/feature-guide/structure.ts:88
  "이동 위치에 이미 \"{0}\" 형제가 있습니다(충돌). 다른 이름(new_slug)을 쓰거나 대상을 먼저 정리하세요.":
    "A sibling \"{0}\" already exists at the target (conflict). Use another name (new_slug) or clean up the target first.",
};
