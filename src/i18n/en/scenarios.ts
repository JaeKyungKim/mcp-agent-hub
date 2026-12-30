// English — scenarios (src/scenarios/* · scenario tools and routes). What the engine says about a document is not here: src/scenarios/engine/words.ts.
// Keys = the Korean originals (tr`…` · {0} {1} … = values) · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const scenarios: Msgs = {
  // src/scenarios/change.ts
  "remove_scenes 는 뺄 장면의 id 를 적은 배열입니다.":
    "remove_scenes is an array of the ids of the scenes to take out.",
  "이 시나리오에 장면 \"{0}\" 이 없습니다.":
    "This scenario has no scene \"{0}\".",
  "scenes 는 장면(웹앱은 화면)을 통째로 적은 배열입니다 — 장면마다 id 가 있어야 합니다.":
    "scenes is an array of whole scenes (screens of an app) — each needs its id.",
  "장면 \"{0}\" 이 scenes 와 remove_scenes 에 함께 있습니다.":
    "Scene \"{0}\" is in both scenes and remove_scenes.",
  "set 은 장면 밖의 칸을 적은 객체입니다 — 예: { \"title\": \"새 제목\", \"demo\": [\"tap start\"] }.":
    "set is an object with what stands beside the scenes — for example { \"title\": \"New title\", \"demo\": [\"tap start\"] }.",
  "종류(kind)는 바꿀 수 없습니다 — 새 이름으로 만듭니다.":
    "The kind cannot be changed — create it under a new name.",
  "장면은 set 이 아니라 scenes 와 remove_scenes 로 고칩니다.":
    "Scenes are changed with scenes and remove_scenes, not with set.",
  // src/scenarios/store.ts
  "워크스페이스 {0} 에 시나리오 \"{1}\" 가 없습니다.":
    "Workspace {0} has no scenario \"{1}\".",
  "시나리오 {0} 에 판 {1} 이 없습니다 — 지금 판은 {2} 입니다.":
    "Scenario {0} has no version {1} — the newest is {2}.",
  "시나리오 {0} 는 보관되어 있습니다 — 사람이 대시보드에서 꺼내면 고칠 수 있습니다.":
    "Scenario {0} is archived — it can be changed again once a person takes it out on the dashboard.",
  "시나리오에 틀린 곳이 있어 저장하지 않았습니다 — problems 에 어디가 왜 틀렸는지 있습니다.":
    "The scenario has mistakes and was not saved — problems says where and why.",
  "오브젝트에 틀린 곳이 있어 하나도 저장하지 않았습니다 — problems 에 어디가 왜 틀렸는지 있습니다.":
    "The objects have mistakes and none was saved — problems says where and why.",
  "note 는 {0}자까지의 글입니다.":
    "note is a text of at most {0} characters.",
  "시나리오 \"{0}\" 는 이미 있습니다(지금 판 {1}) — 고치려면 update_scenario, 다른 이야기면 다른 이름으로 만듭니다.":
    "Scenario \"{0}\" already exists (newest version {1}) — update_scenario changes it; a different story takes a different name.",
  "시나리오 \"{0}\" 는 이미 있고 보관되어 있습니다 — 다른 이름으로 만듭니다.":
    "Scenario \"{0}\" already exists and is archived — take a different name.",
  "시나리오 {0} 의 지금 판은 {1} 입니다({2} 가 씀) — base_version {3} 를 바탕으로는 저장하지 않습니다. 지금 판을 get_scenario 로 읽고 그 위에 고칩니다.":
    "The newest version of scenario {0} is {1} (written by {2}) — nothing is saved on top of base_version {3}. Read the newest with get_scenario and make the change on it.",
  "이름은 영어 소문자 · 숫자 · - 로 2 ~ 60자이고 처음과 끝은 글자나 숫자입니다(주소에 쓰입니다) — \"{0}\".":
    "A name is 2 to 60 small letters, digits and \"-\", with a letter or digit at both ends (it is part of the address) — \"{0}\".",
  "판 {0} 와 다른 곳이 없어 새 판을 만들지 않았습니다.":
    "Nothing is different from version {0}, so no new version was made.",
  "archived 는 true 나 false 입니다.":
    "archived is true or false.",
  "{0}.image: PNG 여야 한다 — 이 이미지는 {1}":
    "{0}.image: has to be a PNG — this image is {1}",
  "{0}.{1}[{2}]: 칸 [{3}, {4}] 이 그림 밖이다 — 그림은 {5}×{6}점":
    "{0}.{1}[{2}]: cell [{3}, {4}] is outside the picture — it has {5}×{6} points",
  "source 는 {0}자까지의 글입니다.":
    "source is a text of at most {0} characters.",
  "objects 가 비었습니다.":
    "objects is empty.",
  "다른 에이전트가 올린 오브젝트와 이름이 같습니다 — 하나도 저장하지 않았습니다. 다른 그림이면 다른 이름을 쓰고, 그 그림을 고치는 것이면 replace 에 이름을 적습니다: {0}":
    "Another agent put objects under these names — none was saved. A different drawing takes a different name; to change that drawing, write its name in replace: {0}",
  // src/scenarios/captures.ts
  "캡처가 너무 큽니다 — 그림과 상태를 합쳐 {0}MB, 상태는 글자 {1}자까지입니다.":
    "The capture is too large — {0} MB for the picture and the state together, {1} characters for the state.",
  "본문은 { version, place, state, png } 입니다 — version 은 판 번호입니다.":
    "The body is { version, place, state, png } — version is the number of a version.",
  "place 는 이 판에 있는 장면(웹앱은 화면)의 id 입니다.":
    "place is the id of a scene (screen of an app) of this version.",
  "png 는 base64 로 적은 PNG 이거나 null 입니다.":
    "png is a PNG in base64, or null.",
  "state 가 그 장면의 순간이 아닙니다.":
    "state is not a moment of that scene.",
  "png 를 그림으로 읽을 수 없습니다 — {0}":
    "png cannot be read as a picture — {0}",
  "사람이 대시보드에서 캡처했습니다 — 시나리오 {0} · {1}판 · 장면 {2}. 그 순간의 장면과 상태 = get_scenario(capture=\"{3}\")":
    "Captured by a person on the dashboard — scenario {0} · version {1} · scene {2}. The scene and the state at that moment = get_scenario(capture=\"{3}\")",
  "워크스페이스 {0} 에 캡처 \"{1}\" 가 없습니다 — 사람이 지웠거나, 캡처가 아닌 파일입니다(파일은 request_file_download).":
    "Workspace {0} has no capture \"{1}\" — a person has deleted it, or it is a file but not a capture (request_file_download opens a file).",
  // src/scenarios/pictures.ts
  "{0}: 허브에 없는 이미지 \"{1}\" — 먼저 POST /images 로 올리고 받은 image_id 를 적는다":
    "{0}: the hub has no image \"{1}\" — upload it with POST /images first and write the image_id it answers",
  // src/scenarios/outline.ts · shown.ts
  "[글 → id] 누를 수 있다 · <안내 글 = 적힌 글 → id> 적을 수 있다 · ~ 지금은 흐려서 쓸 수 없다 · * 고른 것으로 보인다 · (글) 꼬리표나 그림 · @ 가로,세로 그림 위의 그 자리(0 ~ 100) · | 오른쪽 옆 칸":
    "[words → id] can be pressed · <hint = typed text → id> can be typed into · ~ faint now, cannot be used · * shown as chosen · (words) a tag or a picture · @ across,down at this place on the picture (0 to 100) · | the column to the right",
  "(빈 자리)":
    "(an empty space)",
  "(알림: {0})":
    "(message: {0})",
  "(같은 것 {0}개 더)":
    "({0} more like it)",
  "시연이 지나지 않음 — 처음 값":
    "not in the demo — with the first values",
  "처음":
    "at the start",
  "시연 {0}번째 줄 뒤":
    "after demo line {0}",
  "앞에 뜬 창 {0}":
    "window {0} in front",
  "{0}(시연이 멈춘 순간)":
    "{0} (where the demo stopped)",
  "{0}(창 {1})":
    "{0} (window {1})",
  // src/tools/scenarios.ts
  "{0}개 · 다음 것은 {1}초 뒤":
    "{0} · the next one in {1} s",
  "캡처 {0} 는 이 시나리오가 아니라 \"{1}\" 의 것입니다.":
    "Capture {0} is not of this scenario but of \"{1}\".",
  "그때의 화면":
    "the screen at that moment",
  "name(시나리오 이름)이나 capture(캡처의 파일 번호) 가운데 하나를 적습니다.":
    "Write one of name (of the scenario) and capture (the file number of a capture).",
  "보이는 모습을 만들지 못했습니다(허브 로그에 까닭이 있습니다) — 자료에는 문제가 없습니다.":
    "What it looks like could not be made (the hub log says why) — nothing is wrong with the document.",
  "{0} 를 JSON 으로 읽을 수 없습니다 — {1}":
    "{0} cannot be read as JSON — {1}",
  "응답의 image_id 를 오브젝트의 image 에 적습니다 · PNG · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다":
    "the image_id it answers goes in image of the object · PNG · up to 8 MB · on a device without the token file, issue_script_token creates it",
  "그림을 보이려면 응답의 image_id 를 부품의 image 에 적습니다 · PNG · JPEG · WebP · 8MB 까지 · 토큰 파일이 없는 기기는 issue_script_token 이 만듭니다":
    "to show a picture, write the image_id it answers in image of a part · PNG · JPEG · WebP · up to 8 MB · on a device without the token file, issue_script_token creates it",
  "scenario(전체)는 scenes · remove_scenes · set 과 함께 쓰지 않습니다.":
    "scenario (the whole document) is not used together with scenes · remove_scenes · set.",
  // src/util/secret-shapes.ts
  "시나리오의 판과 오브젝트는 지울 수 없습니다(append-only) — 새 판에서 빼도 이 판에는 남습니다":
    "Versions and objects of a scenario cannot be deleted (append-only) — taking it out of a new version leaves it in this one",
};
