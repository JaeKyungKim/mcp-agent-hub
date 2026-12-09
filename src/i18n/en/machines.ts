// English — machine lock (src/machines/* · machine tools · hub notices)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const machines: Msgs = {
  // src/machines/history.ts:64
  "한 번에 실으면 허브의 응답 한도를 넘는 크기라(한도 {0}자) ":
    "Loading it all at once would exceed the hub's response limit ({0} characters), so ",
  // src/machines/history.ts:65
  "사건(events)을 뺐고 ":
    "events were dropped; ",
  // src/machines/history.ts:67
  "잠금 {0}건까지만 실었습니다 — 이어 받기: 같은 machine · until 에 since=\"{1}\". ":
    "the locks were cut to the first {0} — to continue: the same machine · until, plus since=\"{1}\". ",
  // src/machines/history.ts:69
  "전부 한 번에 보려면 REST GET /machines/<이름>/history 를 쓰세요(이 한도가 없다).":
    "REST GET /machines/<name>/history returns everything at once (it has no such limit).",
  // src/machines/rules.ts:112
  "modes 는 모드 이름의 배열입니다.":
    "modes is an array of mode names.",
  // src/machines/rules.ts:118
  "모드 이름 {0} 은 소문자 a-z 0-9 - _ 1~32자여야 합니다.":
    "Mode name {0} must be lowercase a-z 0-9 - _, 1-32 characters.",
  // src/machines/rules.ts:120
  "모드 {0} 이 두 번 있습니다.":
    "Mode {0} appears twice.",
  // src/machines/rules.ts:125
  "{0} 는 모든 머신에 있어야 합니다(지울 수 없습니다).":
    "{0} must exist on every machine (it cannot be removed).",
  // src/machines/rules.ts:127
  "conflicts 는 [모드, 모드] 쌍의 배열입니다.":
    "conflicts is an array of [mode, mode] pairs.",
  // src/machines/rules.ts:131
  "충돌 쌍 {0} 은 [모드, 모드] 여야 합니다.":
    "Conflict pair {0} must be [mode, mode].",
  // src/machines/rules.ts:134
  "충돌 쌍 {0} 에 없는 모드가 있습니다.":
    "Conflict pair {0} has a mode that does not exist.",
  // src/machines/rules.ts:139
  "exclusive 는 충돌 쌍에 넣지 않습니다 — 배타는 무엇과도 겹치지 않는 불변식이라 표로 바꿀 수 없습니다.":
    "exclusive does not go into conflict pairs — exclusivity is an invariant (it overlaps with nothing), so the table cannot change it.",
  // src/machines/rules.ts:450
  "minutes 는 1~{0} 사이의 정수입니다(기본 {1}).":
    "minutes is an integer from 1 to {0} (default {1}).",
  // src/machines/rules.ts:461
  "expected_minutes 는 1~{0} 사이의 정수입니다.":
    "expected_minutes is an integer from 1 to {0}.",
  // src/machines/store.ts:302
  "임대 {0}분 — 2분 미만이라 허브가 늘리지 않습니다(extend_claim 으로 직접).":
    "Lease {0} min — under 2 minutes, so the hub does not extend it (extend it yourself with extend_claim).",
  // src/machines/store.ts:303
  "임대 {0}분 — 이 에이전트가 허브를 부르는 동안 허브가 늘립니다(상한 {1}).":
    "Lease {0} min — the hub extends it while this agent keeps calling the hub (cap {1}).",
  // src/machines/store.ts:306
  "{0} 잠금이 잡혔습니다({1})":
    "{0} lock granted ({1})",
  // src/machines/store.ts:307
  "줄에서 기다리던 {0} 가 {1} 에 잡혔습니다. {2}":
    "{0}, which was waiting in the queue, was granted at {1}. {2}",
  // src/machines/store.ts:308
  "실행을 시작하세요. 끝나면 release_machine(claim_id=\"{0}\") — 필요 없어졌으면 바로 푸세요.":
    "Start the run. When done, release_machine(claim_id=\"{0}\") — if you no longer need it, release it right away.",
  // src/machines/store.ts:311
  "{0} 잠금이 만료됐습니다({1})":
    "{0} lock expired ({1})",
  // src/machines/store.ts:312
  "{0} 가 {1} 에 끝났습니다 — {2}. 이제 다른 에이전트가 이 머신을 잡을 수 있습니다.":
    "{0} ended at {1} — {2}. Other agents can now claim this machine.",
  // src/machines/store.ts:313
  "아직 돌고 있는 실행이 있으면 멈추세요. 다시 쓰려면 claim_machine.":
    "If a run is still going, stop it. To use the machine again, claim_machine.",
  // src/machines/store.ts:318
  "{0} 잠금을 사용자가 강제로 풀었습니다({1})":
    "{0} lock force-released by the user ({1})",
  // src/machines/store.ts:319 (+1)
  "{0} · {1} · 이유: {2}":
    "{0} · {1} · reason: {2}",
  // src/machines/store.ts:319 (+1)
  "(적지 않음)":
    "(not given)",
  // src/machines/store.ts:320
  "실행을 멈추세요. 필요하면 다시 잡으세요(claim_machine).":
    "Stop the run. Claim again if needed (claim_machine).",
  // src/machines/store.ts:323
  "{0} 줄에서 사용자가 요청을 뺐습니다({1})":
    "The user removed your request from the {0} queue ({1})",
  // src/machines/store.ts:325
  "필요하면 다시 줄을 서세요(claim_machine).":
    "Queue again if needed (claim_machine).",
  // src/machines/store.ts:328
  "{0} 줄에서 빠졌습니다({1})":
    "Dropped from the {0} queue ({1})",
  // src/machines/store.ts:329
  "{0} 가 {1} 에 줄에서 빠졌습니다 — 10분 동안 이 에이전트의 허브 호출도 대기 주소 호출도 없었습니다.":
    "{0} was dropped from the queue at {1} — for 10 minutes there was neither a hub call from this agent nor a wait URL call.",
  // src/machines/store.ts:330
  "다시 쓰려면 claim_machine.":
    "To use the machine again, claim_machine.",
  // src/machines/store.ts:343
  "마지막 직접 연장 끝 {0}":
    "end of the last manual extension at {0}",
  // src/machines/store.ts:345
  "잡힌 {0} + 60분(예상을 밝히지 않음)":
    "granted {0} + 60 min (no expected time stated)",
  // src/machines/store.ts:346
  "잡힌 {0} + 예상 {1}분 + 여유 {2}분":
    "granted {0} + expected {1} min + margin {2} min",
  // src/machines/store.ts:349
  "{0} 잠금이 곧 끝납니다 — 자동 연장 상한({1})":
    "{0} lock ends soon — auto-extension cap ({1})",
  // src/machines/store.ts:350
  "{0} 는 {1} 에 끝납니다(약 {2}분 뒤) — 허브는 자동 연장 상한({3})까지만 늘립니다.":
    "{0} ends at {1} (in about {2} min) — the hub extends it only up to the auto-extension cap ({3}).",
  // src/machines/store.ts:351
  "계속 쓰면 extend_claim(claim_id=\"{0}\", minutes=…) · 끝났으면 release_machine(claim_id=\"{1}\").":
    "To keep using it, extend_claim(claim_id=\"{0}\", minutes=...) · if done, release_machine(claim_id=\"{1}\").",
  // src/machines/store.ts:358
  "감싸기 스크립트의 연장이 끊겼습니다(스크립트가 죽었거나 허브에 닿지 못했습니다)":
    "the wrapper script's extensions stopped (the script died or could not reach the hub)",
  // src/machines/store.ts:363
  "이 에이전트의 허브 호출이 임대({0}분) 동안 없었습니다(이 ID 를 아는 세션의 열린 스트림도 없었습니다 — 창이 끝났거나, 허브가 다시 뜬 뒤 또는 다시 붙을 때 툴이 간 세션과 스트림을 쥔 세션이 갈려 창의 스트림이 이 ID 를 모를 수 있습니다)":
    "there was no hub call from this agent during the lease ({0} min) (nor an open stream from a session that knows this ID — the window may have ended, or, after a hub restart or a reconnect, the session that the tool calls went to and the session holding the stream may have diverged, so the window's stream may not know this ID)",
  // src/machines/store.ts:365
  "임대({0}분)가 끝났습니다 — 2분 미만 임대는 허브가 늘리지 않습니다":
    "the lease ({0} min) ran out — the hub does not extend leases under 2 minutes",
  // src/machines/store.ts:366
  "자동 연장 상한({0})에 닿았습니다":
    "it reached the auto-extension cap ({0})",
  // src/machines/store.ts:714
  "{0} 는 등록된 에이전트가 아닙니다(register_agent 가 준 ID 를 쓰세요).":
    "{0} is not a registered agent (use the ID that register_agent gave you).",
  // src/machines/store.ts:722
  "이 지문은 **빈 값의 해시**입니다 — 머신 ID 를 못 읽은 채 해시한 것입니다(샌드박스·컨테이너일 수 있음). 그대로 등록하면 서로 다른 기계가 한 머신으로 묶입니다. 허브의 machine-id.sh 로 다시 계산하세요.":
    "This fingerprint is the **hash of an empty value** — it was hashed without reading the machine ID (possibly a sandbox · container). Registering it as is would group different computers into one machine. It has to be recomputed with the hub's machine-id.sh.",
  // src/machines/store.ts:723
  "fingerprint 는 64자 16진 소문자입니다 — 허브의 machine-id.sh 가 내는 값을 그대로 넣으세요.":
    "fingerprint is 64 lowercase hex characters — the exact value the hub's machine-id.sh prints.",
  // src/machines/store.ts:732
  "머신 이름은 소문자 a-z 0-9 - _ 1~32자입니다(예: mac · ubuntu-rig).":
    "A machine name is lowercase a-z 0-9 - _, 1-32 characters (e.g. mac · ubuntu-rig).",
  // src/machines/store.ts:748
  "이 컴퓨터(지문)는 이미 \"{0}\" 로 등록돼 있습니다 — 같은 컴퓨터면 name 을 \"{1}\" 로 하거나 생략하세요. 다른 컴퓨터인데 이 답이 나오면 **복제한 VM·디스크 이미지라 머신 ID 가 같을 수 있습니다**(그 기계의 머신 ID 를 새로 만들어야 합니다).":
    "This computer (fingerprint) is already registered as \"{0}\" — if it is the same computer, set name to \"{1}\" or omit it. If you get this answer on a different computer, **it may be a cloned VM · disk image with the same machine ID** (that computer needs a newly generated machine ID).",
  // src/machines/store.ts:755
  "\"{0}\" 은 다른 컴퓨터(지문이 다름)가 쓰는 이름입니다 — 다른 이름을 고르세요.":
    "\"{0}\" is a name used by another computer (different fingerprint) — choose another name.",
  // src/machines/store.ts:761
  "처음 등록하는 컴퓨터입니다 — name 을 주세요(소문자 a-z 0-9 - _ 1~32자 · 예: mac).":
    "This computer is being registered for the first time — pass name (lowercase a-z 0-9 - _, 1-32 characters · e.g. mac).",
  // src/machines/store.ts:808
  "머신 {0} 이 없습니다(get_machines 로 이름을 확인하세요).":
    "Machine {0} does not exist (check the name with get_machines).",
  // src/machines/store.ts:812
  "{0} 는 {1} 에 등록돼 있지 않습니다.":
    "{0} is not registered on {1}.",
  // src/machines/store.ts:819
  "{0} 에 쥐었거나 줄에 선 잠금이 있습니다 — 먼저 release_machine 으로 푸세요.":
    "You hold a lock on {0} or are queued for one — release it first with release_machine.",
  // src/machines/store.ts:1093 (+4)
  "머신 {0} 이 없습니다.":
    "Machine {0} does not exist.",
  // src/machines/store.ts:1099
  "since 에 날짜(YYYY-MM-DD = 허브 현지 자정) 또는 ISO 시각을 넣으세요(예: 2026-10-14 · 2026-10-14T13:40:00+09:00).":
    "since must be a date (YYYY-MM-DD = hub local midnight) or an ISO time (e.g. 2026-10-14 · 2026-10-14T13:40:00+09:00).",
  // src/machines/store.ts:1106
  "until 은 날짜(YYYY-MM-DD) 또는 ISO 시각입니다(생략 = 지금).":
    "until must be a date (YYYY-MM-DD) or an ISO time (omitted = now).",
  // src/machines/store.ts:1107
  "until 이 since 보다 뒤여야 합니다.":
    "until must be later than since.",
  // src/machines/store.ts:1246
  "reason 은 필수입니다 — 공용 머신의 규칙을 바꾼 흔적으로 남고 대시보드에 보입니다.":
    "reason is required — it stays as a record that the rules of a shared machine were changed, and it is shown on the dashboard.",
  // src/machines/store.ts:1249
  "reason 은 {0}자까지입니다.":
    "reason can be up to {0} characters.",
  // src/machines/store.ts:1254
  "base_version 에 지금 rules_version(get_machines 가 준 값)을 넣으세요.":
    "Put the current rules_version (the value get_machines gave) in base_version.",
  // src/machines/store.ts:1266
  "{0} 에 등록된 에이전트만 규칙을 바꿉니다 — 먼저 join_machine.":
    "Only agents registered on {0} can change its rules — join_machine first.",
  // src/machines/store.ts:1272
  "그 사이 규칙이 바뀌었습니다(지금 {0}) — 지금 규칙을 다시 읽고 고친 뒤 다시 부르세요(한쪽이 조용히 묻히지 않게).":
    "The rules changed in the meantime (now {0}) — read the current rules again, apply your change to them, and call again (so that neither side's change is silently lost).",
  // src/machines/store.ts:1285
  "지우려는 모드를 지금 쥐었거나 줄에 선 잠금이 씁니다: {0}":
    "Modes you are removing are used by locks currently held or queued: {0}",
  // src/machines/store.ts:1347
  "machines 에 머신 이름을 하나 넣으세요(배열 — 예: [\"mac\"]).":
    "Put one machine name in machines (an array — e.g. [\"mac\"]).",
  // src/machines/store.ts:1353
  "여러 머신을 한 번에 잡는 것은 아직 없습니다(첫 판은 하나만 — 설계 §6.4).":
    "Claiming several machines at once is not available yet (the first version supports only one — design §6.4).",
  // src/machines/store.ts:1360
  "note 는 글입니다.":
    "note must be a string.",
  // src/machines/store.ts:1363
  "note 는 {0}자까지입니다.":
    "note can be up to {0} characters.",
  // src/machines/store.ts:1365
  "{0} 는 등록된 에이전트가 아닙니다.":
    "{0} is not a registered agent.",
  // src/machines/store.ts:1372
  "머신 {0} 이 없습니다(get_machines 로 이름을 확인하거나 join_machine 으로 만드세요).":
    "Machine {0} does not exist (check the name with get_machines or create it with join_machine).",
  // src/machines/store.ts:1380
  "{0} 에 등록된 에이전트만 잡을 수 있습니다 — 먼저 join_machine(fingerprint, name=\"{1}\").":
    "Only agents registered on {0} can claim it — join_machine(fingerprint, name=\"{1}\") first.",
  // src/machines/store.ts:1384
  "{0} 에 그런 모드가 없습니다.":
    "{0} has no such mode.",
  // src/machines/store.ts:1432
  "이 잠금은 기한이 지나 풀렸습니다 — 그 사이 다른 에이전트가 이 머신을 잡았을 수 있습니다. 하던 실행을 멈추고, 필요하면 다시 잡으세요.":
    "This lock passed its deadline and was released — another agent may have claimed this machine in the meantime. Stop the run you were doing, and claim again if needed.",
  // src/machines/store.ts:1433
  "이 요청은 10분 넘게 소식이 없어(대기 주소 호출도 · MCP 로 줄을 섰으면 허브 호출도 없음) 줄에서 빠졌습니다 — 필요하면 다시 잡으세요.":
    "This request was dropped from the queue after more than 10 minutes with no sign of life (no wait URL call · and, if queued via MCP, no hub call either) — claim again if needed.",
  // src/machines/store.ts:1440
  "사용자가 대시보드에서 이 잠금을 강제로 풀었습니다 — 하던 실행을 멈추세요.":
    "The user force-released this lock in the dashboard — stop the run you were doing.",
  // src/machines/store.ts:1446
  "이 잠금은 이미 끝났습니다({0}).":
    "This lock has already ended ({0}).",
  // src/machines/store.ts:1458
  "잠금 {0} 가 없습니다.":
    "Lock {0} does not exist.",
  // src/machines/store.ts:1463
  "다른 에이전트의 잠금은 풀거나 연장할 수 없습니다(강제 해제는 사용자가 대시보드에서).":
    "You cannot release or extend another agent's lock (force release is done by the user in the dashboard).",
  // src/machines/store.ts:1488
  "아직 줄에 서 있습니다 — 줄에 있는 동안엔 기한이 흐르지 않습니다(대기 주소로 차례를 기다리세요).":
    "Still queued — the deadline does not run while you are in the queue (wait for your turn via the wait URL).",
  // src/machines/store.ts:1563 (+1)
  "{0} 에 잠금 {1} 가 없습니다.":
    "{0} has no lock {1}.",
  // src/machines/store.ts:1568
  "이미 끝난 잠금입니다({0}).":
    "This lock has already ended ({0}).",
  // src/machines/store.ts:1687
  "{0} 잠금을 잃은 동안 다른 잠금이 이 머신을 잡았습니다":
    "While your {0} lock was lost, another lock claimed this machine",
  // src/machines/store.ts:1689
  "{0}({1})는 {2} 에 {3}로 끝났고, ":
    "{0} ({1}) ended at {2} ({3}), and ",
  // src/machines/store.ts:1689
  "사용자 강제 해제":
    "force-released by the user",
  // src/machines/store.ts:1689
  "만료":
    "expired",
  // src/machines/store.ts:1690
  "그 뒤 같이 못 도는 모드로 이 머신을 잡은 잠금:\n":
    "after that, these locks claimed this machine in a mode that cannot run alongside yours:\n",
  // src/machines/store.ts:1694
  "지금 쥔 중":
    "still held",
  // src/machines/store.ts:1697
  "그 사이 이 머신에서 돌던 실행 결과는 겹쳤을 수 있습니다 — 무효로 보고, 필요하면 다시 잡아(claim_machine) 다시 돌리세요.":
    "Results of runs on this machine during that time may have overlapped — treat them as invalid, and if needed claim again (claim_machine) and rerun.",
  // src/tools/machines.ts:132
  "잠그려면 claim_machine(machines=[\"{0}\"], mode=…) — 모드는 {1}":
    "To lock it: claim_machine(machines=[\"{0}\"], mode=...) — modes: {1}",
  // src/tools/machines.ts:195
  "기간 이력(since·until·include_events)은 machine 과 함께 주세요.":
    "Pass the period-history arguments (since · until · include_events) together with machine.",
  // src/tools/machines.ts:198
  "기간 이력에는 since 가 필요합니다(예: 2026-10-14).":
    "The period history needs since (e.g. 2026-10-14).",
};
