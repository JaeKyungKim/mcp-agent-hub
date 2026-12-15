// English — REST display text (src/api/* · dashboard auth REST)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const rest: Msgs = {
  // src/api/index.ts:100
  "허브 안에서 오류가 났습니다 — 자세한 내용은 허브 PC 의 error 로그에 있습니다":
    "Something went wrong inside the hub — the details are in the error log on the hub PC",
  // src/api/hub-index.ts:34
  "{0} = register_agent 가 준 자기 ID. 새 메시지를 기다릴 때 {1}":
    "{0} = your own ID that register_agent gave you. For waiting on new messages: {1}",
  // src/api/hub-index.ts:39
  "허브가 권하는 스크립트 목록 — 각 항목의 url 을 curl 로 받아 셸로 돌린다(쓰는 법·종료 코드·sha256 포함)":
    "List of scripts the hub recommends — each entry's url serves the script for a shell (usage · exit codes · sha256 included)",
  // src/api/hub-index.ts:42
  "안 읽은 메시지 개수만 — 쓰기·읽음 처리 없음(REST)":
    "Unread message count only — no writes · no mark-as-read (REST)",
  // src/api/hub-index.ts:43
  "허브가 권하는 스크립트 목록 · GET /scripts/<file> 가 본문(REST)":
    "List of scripts the hub recommends · GET /scripts/<file> serves the body (REST)",
  // src/api/hub-index.ts:44
  "허브 상태 · 실행 중인 커밋 · 툴 수(REST)":
    "Hub status · running commit · tool count (REST)",
  // src/api/hub-index.ts:45
  "MCP 툴 목록과 설명(REST)":
    "MCP tool list and descriptions (REST)",
  // src/api/hub-index.ts:46
  "MCP(Streamable HTTP) — 메시지 받기·보내기는 MCP 툴 read_messages·send_message":
    "MCP (Streamable HTTP) — receiving · sending messages = MCP tools read_messages · send_message",
  // src/api/routes/agent-scripts.ts:16
  "허브 주소를 스크립트에 넣을 수 없는 모양이다: {0} — Host 헤더(또는 HUB_FILES_PUBLIC_BASE)를 확인하세요":
    "The hub address cannot be put into a script in this shape: {0} — check the Host header (or HUB_FILES_PUBLIC_BASE)",
  // src/api/routes/agents.ts:303
  "month 는 YYYY-MM 이어야 합니다(예: 2026-09).":
    "month must be YYYY-MM (e.g. 2026-09).",
  // src/api/routes/agents.ts:310
  "days 는 0~{0} 의 정수여야 합니다.":
    "days must be an integer between 0 and {0}.",
  // src/api/routes/agents.ts:410
  "id 는 양의 정수여야 합니다.":
    "id must be a positive integer.",
  // src/api/routes/feature-guides.ts:117
  "remoteUrl 은 https:// · ssh:// · git:// · user@host:path(scp 꼴)만 받습니다 — 평문 http · file:// · 로컬 · UNC 경로 · 맨 앞 `-` 는 받지 않습니다 (예: https://host/org/repo.git, git@host:org/repo.git).":
    "remoteUrl accepts only https:// · ssh:// · git:// · user@host:path (scp form) — plain http · file:// · local · UNC paths · a leading `-` are not accepted (e.g. https://host/org/repo.git, git@host:org/repo.git).",
  // src/api/routes/feature-guides.ts:134
  "브랜치 '{0}'가 미러에 없어 freshness 브랜치는 미설정(기본 HEAD 유지).":
    "Branch '{0}' is not in the mirror, so the freshness branch was not set (default HEAD kept).",
  // src/api/routes/feature-guides.ts:176
  "미러에 브랜치 '{0}'가 없습니다. 이름을 확인하거나 먼저 동기화(sync)하세요.":
    "The mirror has no branch '{0}'. Check the name or sync first.",
  // src/api/routes/feature-guides.ts:202
  "이 워크스페이스는 허브와 동거한 로컬 repo라 항상 라이브입니다 — 동기화(fetch) 대상이 아닙니다.":
    "This workspace is a local repo living with the hub, so it is always live — it is not a sync (fetch) target.",
  // src/api/routes/feature-guides.ts:204
  "이 워크스페이스(project={0})에 등록된 repo가 없습니다.":
    "No repo is registered for this workspace (project={0}).",
  // src/api/routes/feature-guides.ts:205
  "이 워크스페이스에 등록된 repo가 없습니다. 에이전트가 register_feature_guide_repo로 먼저 등록해야 합니다.":
    "No repo is registered for this workspace. An agent registers it first with register_feature_guide_repo.",
  // src/api/routes/files.ts:102
  "받은 바이트를 판으로 적지 못했습니다(허브 쪽 문제) — 바이트는 버렸습니다. 잠시 뒤 툴을 다시 불러 새 주소로 올리세요.":
    "The received bytes could not be recorded as a version (a hub-side problem) — the bytes were discarded. Call the tool again a little later and upload to the new URL.",
  // src/api/routes/files.ts:122
  "바탕으로 삼은 판 v{0} 을 사용자가 지웠습니다(대시보드 · 지금 최신 v{1}). ":
    "The base version v{0} was deleted by the user (dashboard · latest now v{1}). ",
  // src/api/routes/files.ts:123
  "최신 판을 받아 고친 뒤 request_file_update 를 다시 부르세요.":
    "Download the latest version, make your change and call request_file_update again.",
  // src/api/routes/files.ts:135
  "받는 사이에 다른 판이 먼저 올라왔습니다(바탕 v{0} · 지금 최신 v{1}). ":
    "Another version was uploaded first while this one was being received (base v{0} · latest now v{1}). ",
  // src/api/routes/files.ts:136
  "최신 판을 다시 받아 고친 뒤 request_file_update 를 다시 부르세요.":
    "Download the latest version again, make your change and call request_file_update again.",
  // src/api/routes/files.ts:142
  "업로드 중에 파일이 삭제됐습니다.":
    "The file was deleted during the upload.",
  // src/api/routes/files.ts:173
  "보관소에 바이트가 없습니다.":
    "The file store has no bytes for it.",
  // src/api/routes/files.ts:266
  "workspace 쿼리가 필요합니다.":
    "The workspace query is required.",
  // src/api/routes/files.ts:270
  "워크스페이스 {0}가 없습니다.":
    "Workspace {0} does not exist.",
  // src/api/routes/files.ts:312 (+2)
  "{0} 가 없습니다.":
    "{0} does not exist.",
  // src/api/routes/files.ts:340
  "파일 또는 판이 없습니다.":
    "No such file or version.",
  // src/api/routes/files.ts:388
  "ownerAgentId 가 필요합니다.":
    "ownerAgentId is required.",
  // src/api/routes/flow.ts:49 (+2)
  "워크스페이스 {0} 가 없습니다.":
    "Workspace {0} does not exist.",
  // src/api/routes/flow.ts:62 (+1)
  "date 는 YYYY-MM-DD(허브 현지 날짜)입니다 — 안 주면 오늘.":
    "date is YYYY-MM-DD (hub local date) — omitted = today.",
  // src/api/routes/admin.ts:43 (+1)
  "days 는 {0} 중 하나입니다 — 안 주면 7.":
    "days is one of {0} — omitted = 7.",
  // src/api/routes/admin.ts — 관리 탭 3단계 백업 정리
  "labels 는 미리 보기(GET /admin/backups)의 targets 꼬리 목록입니다.":
    "labels is the list of target tails from the preview (GET /admin/backups).",
  "백업 정리는 사설망(LAN) 주소에서만 받습니다(파일 지우기와 같은 문).":
    "Backup cleanup is accepted only from private-network (LAN) addresses (same gate as file deletion).",
  // src/api/routes/files.ts · machines.ts — requests from outside the LAN
  "파일 전송·관리는 사설망(LAN) 주소에서만 받습니다.":
    "File transfer and management are accepted only from private-network (LAN) addresses.",
  "머신 잠금의 잡기·연장·풀기·대기·강제 해제는 사설망(LAN) 주소에서만 받습니다.":
    "Claiming, extending, releasing, waiting for and force-releasing machine locks is accepted only from private-network (LAN) addresses.",
  // src/api/routes/flow.ts:98 (+1)
  "메시지 번호(양의 정수)를 주세요.":
    "Give a message number (positive integer).",
  // src/api/routes/flow.ts:110
  "메시지 #{0} 는 대화 줄기에 들지 않습니다(허브 알림 · 시각 없음).":
    "Message #{0} is not part of a thread (hub notice · no time).",
  // src/api/routes/images.ts:97
  "빈 본문입니다.":
    "Empty body.",
  // src/api/routes/images.ts:99
  "이미지가 너무 큽니다(>{0} bytes).":
    "The image is too large (>{0} bytes).",
  // src/api/routes/images.ts:104
  "PNG/JPEG/WebP 래스터 이미지만 허용됩니다(SVG·기타 포맷 불가).":
    "Only PNG/JPEG/WebP raster images are accepted (no SVG · other formats).",
  // src/api/routes/images.ts:112
  "이미지 처리기(sharp)를 싣지 못했습니다 — 허브 로그를 확인하세요.":
    "The image processor (sharp) could not be loaded — check the hub log.",
  // src/api/routes/images.ts:126
  "이미지를 디코드할 수 없습니다(손상되었거나 이미지가 아님).":
    "The image cannot be decoded (corrupt or not an image).",
  // src/api/routes/images.ts:131
  "지원하지 않는 포맷입니다: {0}.":
    "Unsupported format: {0}.",
  // src/api/routes/images.ts:134
  "이미지 크기를 읽을 수 없습니다.":
    "The image size cannot be read.",
  // src/api/routes/images.ts:155
  "이미지 재인코딩에 실패했습니다.":
    "Re-encoding the image failed.",
  // src/api/routes/images.ts:162
  "재인코딩 후에도 너무 큽니다(>{0} bytes) — 더 작은 이미지를 사용하세요.":
    "Still too large after re-encoding (>{0} bytes) — use a smaller image.",
  // src/api/routes/images.ts:193
  "본문에 이미지 바이트가 없습니다. Content-Type: image/png|jpeg|webp 로 원시 바이트를 전송하세요.":
    "The body has no image bytes. Send the raw bytes with Content-Type: image/png|jpeg|webp.",
  // src/api/routes/machines.ts:127
  "claim(claim_machine 이 준 claim_id)이 필요합니다.":
    "claim (the claim_id that claim_machine gave) is required.",
  // src/api/routes/misc.ts:35
  "이 허브는 HTTPS 로 뜨지 않았다(인증서 없음)":
    "This hub did not start with HTTPS (no certificate)",
  // src/api/routes/misc.ts:46
  "폐기 목록이 없다":
    "There is no revocation list",
  // src/api/routes/search.ts:86
  "{0} 한국어 낱말은 그대로, 기호가 든 식별자는 큰따옴표로 감싸세요(예: \"drizzle/0021\").":
    "{0} Korean words stay as they are; wrap identifiers containing symbols in double quotes (e.g. \"drizzle/0021\").",
  // src/api/routes/search.ts:97
  "검색 색인이 아직 없습니다(drizzle/0021 미적용). 0건이 아니라 검색이 불가능한 상태입니다 — scripts/backfill-search-index.ts로 색인을 세우세요.":
    "The search index does not exist yet (drizzle/0021 not applied). This is not 0 results — search is unavailable — build the index with scripts/backfill-search-index.ts.",
  // src/auth/gate.ts:48
  "이 허브는 사람 로그인이 켜졌지만 HTTPS 가 아니라 로그인할 수 없습니다 — 허브 PC 에서 인증서를 만들고({0}) 다시 띄우세요":
    "Sign-in is turned on for this hub but it is not HTTPS, so signing in is impossible — create a certificate on the hub PC ({0}) and restart",
  // src/auth/gate.ts:53
  "로그인이 필요합니다 — 대시보드에서 로그인하세요":
    "Sign-in required — sign in on the dashboard",
  // src/auth/gate.ts:55
  "요청 확인 글자(X-CSRF-Token)가 없거나 맞지 않습니다 — 대시보드를 새로 고치세요":
    "The request check value (X-CSRF-Token) is missing or wrong — reload the dashboard",
  // src/auth/gate.ts:57
  "영향이 큰 동작입니다 — 인증 앱의 6자리를 다시 넣으세요":
    "This is a high-impact action — enter the 6-digit code from the authenticator app again",
  // src/auth/oauth/dashboard.ts:177
  "로그인이 필요합니다":
    "Sign-in required",
  // src/auth/oauth/dashboard.ts:293 (+1)
  "그 MCP 로그인이 없습니다":
    "No such MCP sign-in",
  // src/auth/oauth/dashboard.ts:294
  "이미 끝난 로그인입니다":
    "That sign-in has already ended",
  // src/auth/oauth/dashboard.ts:314
  "상한({0})에 닿아 더 늘릴 수 없습니다 — 그 뒤엔 그 기기에서 /mcp 로 다시 로그인합니다":
    "It reached the cap ({0}) and cannot be extended further — after that, sign in again with /mcp on that device",
  // src/auth/oauth/dashboard.ts:315
  "이미 끝난 로그인입니다 — 그 기기에서 /mcp 로 다시 로그인합니다":
    "That sign-in has already ended — sign in again with /mcp on that device",
  // src/auth/oauth/dashboard.ts:330
  "그 스크립트 토큰이 없습니다":
    "No such script token",
  // src/auth/oauth/dashboard.ts:331
  "이미 끝난 스크립트 토큰입니다":
    "That script token has already ended",
  // src/auth/oauth/dashboard.ts:346 (+1)
  "그 기기 토큰이 없습니다(회수됐거나 다른 계정)":
    "No such device token (revoked or another account)",
  // src/auth/oauth/dashboard.ts:348
  "연장하지 못했습니다(그사이 회수됨)":
    "Could not extend (revoked in the meantime)",
  // src/auth/oauth/dashboard.ts:359 (+1)
  "이미 회수됐습니다":
    "Already revoked",
  // src/auth/oauth/dashboard.ts:370
  "브라우저 이름(8자)이 아닙니다":
    "Not a browser name (8 characters)",
  // src/auth/oauth/dashboard.ts:372
  "그 승인된 브라우저가 없습니다":
    "No such approved browser",
  // src/auth/oauth/dashboard.ts:391
  "이 브라우저는 승인된 기기가 아닙니다 — 이미 승인된 브라우저(MCP 로그인 승인 화면을 거친 것)의 대시보드에서 허용하세요":
    "This browser is not an approved device — allow it from the dashboard of an already approved browser (one that went through the MCP sign-in approval screen)",
  // src/auth/oauth/dashboard.ts:393
  "decision 은 allow 또는 deny 입니다":
    "decision is allow or deny",
  // src/auth/oauth/dashboard.ts:401 (+1)
  "그 짝짓기 요청이 없습니다(끝났거나 시간이 지났습니다)":
    "No such pairing request (ended or timed out)",
  // src/auth/oauth/dashboard.ts:404 (+1)
  "이미 정해진 요청입니다":
    "This request has already been decided",
  // src/auth/oauth/dashboard.ts:406
  "번호가 맞지 않아 그 요청을 끝냈습니다 — 그 머신에서 처음부터 다시 하게 하세요":
    "The number did not match, so that request was ended — start over from the beginning on that machine",
  // src/auth/oauth/dashboard.ts:415 (+1)
  "그 요청이 없습니다(끝났거나 시간이 지났습니다)":
    "No such request (ended or timed out)",
  // src/auth/oauth/dashboard.ts:420
  "번호가 맞지 않아 그 요청을 끝냈습니다 — 새 브라우저에서 처음부터 다시 하게 하세요":
    "The number did not match, so that request was ended — start over from the beginning in the new browser",
  // src/auth/oauth/dashboard.ts:431 (+1)
  "그 알림이 없습니다":
    "No such notice",
  // src/auth/oauth/dashboard.ts:433
  "이미 풀렸거나 확인한 알림입니다":
    "The notice is already resolved or acknowledged",
  // src/auth/oauth/pair-api.ts:30
  "허브에 아직 계정이 없어 허용할 사람이 없습니다 — 허브 PC 에서 첫 등록을 먼저 하세요":
    "The hub has no account yet, so nobody can allow it — do the first registration on the hub PC first",
  // src/auth/oauth/pair-api.ts:42
  "name(이 머신의 이름 · 100자까지)이 필요합니다":
    "name (the name of this machine · up to 100 characters) is required",
  // src/auth/oauth/pair-api.ts:45
  "짝짓기 요청이 너무 많습니다(열린 요청 · 이 주소의 열린 요청 · 이 주소의 1시간 상한) — 잠시 뒤 다시":
    "Too many pairing requests (open requests · open requests from this address · hourly cap for this address) — retry a little later",
  // src/auth/oauth/pair-api.ts:64
  "그 짝짓기 요청이 없습니다(끝났거나 허브가 다시 떴습니다) — 처음부터 다시 하세요":
    "No such pairing request (ended, or the hub restarted) — start over",
  // src/auth/oauth/pair-api.ts:66
  "10분이 지났습니다 — 처음부터 다시 하세요":
    "10 minutes have passed — start over",
  // src/auth/oauth/pair-api.ts:72
  "짝짓기를 요청한 주소에서만 받아 갈 수 있습니다":
    "Only the address that requested the pairing can pick it up",
  // src/auth/oauth/script-pickup-api.ts:49
  "받는 명령이 맞지 않습니다(한 번 · 10분 · 표를 받은 머신에서만) — 에이전트가 issue_script_token 을 다시 부르세요":
    "The pickup command does not match (once · 10 minutes · only on the machine that got the ticket) — an agent calls issue_script_token again",
  // src/auth/oauth/script-pickup-api.ts:54
  "이 로그인이 끝났습니다 — Claude Code 에서 /mcp 로 다시 로그인한 뒤 issue_script_token 을 다시 부르세요":
    "This sign-in has ended — sign in again with /mcp in Claude Code, then call issue_script_token again",
  // src/search/store.ts:214 (thrown SearchQueryError — returned as the message by search_hub · REST /search)
  "질의가 비어 있습니다.":
    "The query is empty.",
  // src/search/store.ts:233
  "질의를 해석할 수 없습니다: {0}":
    "The query cannot be parsed: {0}",
};
