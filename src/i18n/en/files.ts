// English — file store (src/files/* · file tools)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const files: Msgs = {
  // src/files/store.ts:711
  "주소가 만료됐습니다 — 툴을 다시 불러 새 주소를 받으세요.":
    "The URL has expired — call the tool again to get a new URL.",
  // src/files/store.ts:722 (+1)
  "전송 주소가 올바르지 않습니다.":
    "Invalid transfer URL.",
  // src/files/store.ts:730
  "이미 쓴 주소입니다 — 툴을 다시 불러 새 주소를 받으세요.":
    "This URL has already been used — call the tool again to get a new URL.",
  // src/files/store.ts:747 (+1)
  "파일이 없습니다.":
    "The file does not exist.",
  // src/files/store.ts:752
  "이 업로드 자리는 이미 {0} 입니다 — 새로 요청하세요.":
    "This upload slot is already {0} — request a new one.",
  // src/files/store.ts:756
  "이 판은 내줄 수 없습니다(상태 {0}).":
    "This version cannot be served (status {0}).",
  // src/files/store.ts:860
  "이미 쓴 주소입니다 — 끊긴 받기라면 request_file_download 를 다시 불러 **같은 명령**을 실행하세요(이미 받은 만큼은 건너뜁니다).":
    "This URL has already been used — if it was an interrupted download, call request_file_download again and run the **same command** (the part already downloaded is skipped).",
  // src/files/store.ts:896
  "지우기는 사용자가 대시보드에서 합니다(에이전트는 지울 수 없습니다).":
    "Deletion is done by the user in the dashboard (agents cannot delete).",
  // src/files/store.ts:900
  "워크스페이스 보관소가":
    "The workspace file store",
  // src/files/store.ts:900
  "허브 보관소 전체가":
    "The hub-wide file store",
  // src/files/store.ts:901
  "{0} 찼습니다(남은 {1}B). {2}":
    "{0} is full ({1}B left). {2}",
  // src/files/store.ts:918
  "허브가 받은 바이트를 디스크에 쓰지 못했습니다(허브 쪽 문제 — 다시 보내도 같을 수 있습니다). 허브 운영자에게 알리세요.":
    "The hub could not write the received bytes to disk (a hub-side problem — sending again may give the same result). Fixing it is up to the hub operator.",
  // src/files/store.ts:947
  "파일당 상한({0}B)을 넘었습니다.":
    "The upload exceeded the per-file limit ({0}B).",
  // src/files/store.ts:960
  "요청 때 밝힌 크기({0}B)보다 많이 왔습니다.":
    "More bytes arrived than the size declared in the request ({0}B).",
  // src/files/store.ts:1022
  "업로드가 도중에 끊겼습니다 — 새 주소를 받아 다시 보내세요.":
    "The upload was cut off midway — get a new URL and send it again.",
  // src/files/store.ts:1031
  "빈 업로드입니다 — 파일 경로를 확인하세요.":
    "Empty upload — check the file path.",
  // src/files/store.ts:1035
  "받은 크기가 요청 때 밝힌 크기와 다릅니다.":
    "The received size differs from the size declared in the request.",
  // src/files/store.ts:1042
  "받은 바이트의 sha256 이 요청 때 밝힌 값과 다릅니다.":
    "The sha256 of the received bytes differs from the value declared in the request.",
  // src/files/store.ts:1163 (+1)
  "{0} 에 판 {1} 이 없습니다.":
    "{0} has no version {1}.",
  // src/files/store.ts:1165
  "판 {0} 은 이미 {1} 입니다.":
    "Version {0} is already {1}.",
  // src/files/store.ts:1216 (+1)
  "이미 {0} 인 파일입니다.":
    "This file is already {0}.",
  // src/files/store.ts:1262
  "{0} 는 {1} 에 등록된 에이전트가 아닙니다.":
    "{0} is not an agent registered in {1}.",
  // src/tools/files.ts:54
  "삭제는 사용자가 대시보드에서 합니다(에이전트 툴에는 삭제가 없습니다).":
    "Deletion is done by the user in the dashboard (agent tools have no delete).",
  // src/tools/files.ts:81
  "{0} 에 {1} 가 없거나 볼 수 없습니다.":
    "{1} does not exist in {0} or is not visible to you.",
  // src/tools/files.ts:83
  "{0} 는 사용자가 지운 파일입니다.":
    "{0} is a file the user deleted.",
  // src/tools/files.ts:104
  "아직 올라온 판이 없습니다 — 업로드가 끝난 뒤에 받으세요.":
    "No version has been uploaded yet — download it after the upload finishes.",
  // src/tools/files.ts:107
  "판 {0} 은 사용자가 지웠습니다(이력만 남음).":
    "Version {0} was deleted by the user (only its history remains).",
  // src/tools/files.ts:112
  "판을 내줄 수 없습니다(상태 {0}).":
    "The version cannot be served (status {0}).",
  // src/tools/files.ts:128
  "sha256 은 16진 64자여야 합니다(예: sha256sum 출력의 앞부분).":
    "sha256 must be 64 hex characters (e.g. the first part of the sha256sum output).",
  // src/tools/files.ts:130
  "파일당 상한({0}B)을 넘습니다.":
    "size exceeds the per-file limit ({0}B).",
  // src/tools/files.ts:134
  "보관소 용량이 모자랍니다(남은 {0}B). {1}":
    "Not enough space in the file store ({0}B left). {1}",
  // src/tools/files.ts:162
  "워크스페이스":
    "workspace",
  // src/tools/files.ts:163
  "허브 전체":
    "hub-wide",
  // src/tools/files.ts:177
  "{0} 보관소가 {1}% 찼습니다({2}B / {3}B{4}). ":
    "The {0} file store is {1}% full ({2}B / {3}B{4}). ",
  // src/tools/files.ts:177
  " · 밝힌 크기 포함":
    " · including the declared size",
  // src/tools/files.ts:178
  "차면 올리기가 storage_full 로 거부됩니다 — 자동 만료가 없어 정리는 사용자가 대시보드 Files 탭에서 합니다":
    "When it is full, uploads are rejected with storage_full — there is no automatic expiry, so cleanup is done by the user in the dashboard Files tab",
  // src/tools/files.ts:179
  "(판 삭제 · 옛 판 정리). 사용자에게 알려 주세요.":
    ": Delete version · Clean up old versions. Agent tools cannot free space.",
  // src/tools/files.ts:192
  "`<FILE>` 을 올릴 파일의 로컬 경로로 바꿔 셸에서 실행하세요(파일 내용을 대화에 붙이지 마세요). ":
    "Replace `<FILE>` with the local path of the file to upload and run the command in a shell (do not paste the file content into the conversation). ",
  // src/tools/files.ts:193
  "성공하면 JSON 으로 file_id·version·size·sha256 이 옵니다. 주소는 한 번만 쓸 수 있습니다.":
    "On success, file_id · version · size · sha256 come back as JSON. The URL can be used only once.",
  // src/tools/files.ts:242
  "scope 는 workspace(공용) 또는 agent(자신만)입니다.":
    "scope is workspace (shared) or agent (private).",
  // src/tools/files.ts:322
  "아직 첫 판이 올라오지 않았습니다 — 첫 업로드가 끝난 뒤에 고치세요.":
    "The first version has not been uploaded yet — update the file after the first upload finishes.",
  // src/tools/files.ts:328
  "바탕으로 삼은 판({0})이 최신이 아닙니다 — 지금 최신은 {1}(올린 이 {2}). ":
    "The version you based this on ({0}) is not the latest — the latest is now {1} (uploaded by {2}). ",
  // src/tools/files.ts:329
  "그 판을 다시 받아 고친 뒤 base_version={0} 으로 부르세요.":
    "Download that version again, make your change, and call with base_version={0}.",
  // src/tools/files.ts:405
  "`<FILE>` 을 저장할 로컬 경로로 바꿔 셸에서 실행하세요. 받은 파일의 sha256 이 위 `sha256` 과 같아야 합니다. ":
    "Replace `<FILE>` with the local path to save to and run the command in a shell. The downloaded file's sha256 must equal `sha256` above. ",
  // src/tools/files.ts:406
  "curl 명령은 끊기거나 30초 넘게 멈추면 스스로 다시 시도하며 이어받습니다(최대 6번 · `<FILE>.<sha 앞 8>.part` 에 받다가 끝까지 받으면 `<FILE>` 로 이름을 바꿈 · 끝내 실패하면 종료 코드가 0 이 아님). ":
    "The curl command retries and resumes by itself if the transfer is cut off or stalls for more than 30 seconds (up to 6 tries · it downloads into `<FILE>.<first 8 of sha256>.part` and renames it to `<FILE>` once complete · if it finally fails, the exit code is not 0). ",
  // src/tools/files.ts:407
  "그래도 실패하면 이 툴을 다시 불러 **같은 명령**을 실행하세요 — 이미 받은 만큼은 건너뜁니다. ":
    "If it still fails, call this tool again and run the **same command** — the part already downloaded is skipped. ",
  // src/tools/files.ts:408
  "주소는 한 번만 쓸 수 있고(같은 기계가 30분 안에 끊긴 받기를 이어받는 것만 예외) 곧 만료됩니다.":
    "The URL can be used only once (the only exception: the same machine resuming an interrupted download within 30 minutes) and expires soon.",
  // src/tools/files.ts:486
  "설명(note)은 앞 {0}자만 실었습니다(전체는 list_file_versions). ":
    "only the first {0} characters of each description (note) are included (full text: list_file_versions). ",
  // src/tools/files.ts:487
  "이어 받기: 같은 조건 + offset={0}(최근 갱신 순이라 그 사이 새 판이 올라오면 한두 개 밀릴 수 있습니다). ":
    "To continue: the same conditions + offset={0} (sorted by most recent update, so if new versions are uploaded in the meantime, one or two items may shift). ",
  // src/tools/files.ts:488
  "limit 을 줄이면 설명 전체를 받습니다.":
    "A smaller limit returns the full descriptions.",
  // src/files/tags.ts — 관리 탭 3단계 파일 꼬리표(사람만 대시보드)
  "꼬리표는 글이어야 합니다.":
    "A tag must be text.",
  "꼬리표에 보이지 않는 글자(제어 · 방향 · 줄 나눔)가 있습니다.":
    "The tag contains invisible characters (control · direction · line separator).",
  "빈 꼬리표는 달 수 없습니다.":
    "An empty tag can't be added.",
  "꼬리표는 {0}자까지입니다({1}자).":
    "Tags are up to {0} characters ({1} given).",
  "add · remove 는 꼬리표 글의 배열입니다.":
    "add · remove are arrays of tag text.",
  "add 나 remove 에 꼬리표를 하나 이상 주세요.":
    "Give at least one tag in add or remove.",
  "한 번에 {0}개까지 바꿀 수 있습니다.":
    "Up to {0} changes at a time.",
  "같은 꼬리표({0})를 더하고 빼려 합니다.":
    "The same tag ({0}) is both added and removed.",
  "파일 하나에 꼬리표는 {0}개까지입니다(바꾸면 {1}개).":
    "A file can have up to {0} tags (this change would make {1}).",
};
