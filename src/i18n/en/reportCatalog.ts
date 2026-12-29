// English — report block catalog (list_report_templates — src/reports/catalog.ts)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const reportCatalog: Msgs = {
  // src/reports/catalog.ts:13
  "다크테마 블록 리포트":
    "Dark-theme block report",
  // src/reports/catalog.ts:15
  "블록을 조합해 만드는 리포트(진행현황/테스트결과/설계 등 범용). 사이드바 nav는 section 블록에서 자동 생성됩니다.":
    "A report made by combining blocks (general purpose: progress/test results/design, etc.). The sidebar nav is generated automatically from section blocks.",
  // src/reports/catalog.ts:19
  "상단 타이틀 + 통계":
    "Top title + stats",
  // src/reports/catalog.ts:20
  "본문 섹션(번호+제목+설명+하위 블록). nav 자동 생성":
    "Body section (number+title+description+child blocks). Generates the nav automatically",
  // src/reports/catalog.ts:21
  "아이콘 그리드(핵심 축 등)":
    "Icon grid (key pillars, etc.)",
  // src/reports/catalog.ts:22
  "카드 그리드":
    "Card grid",
  // src/reports/catalog.ts:23
  "불릿 리스트(서브항목 가능)":
    "Bullet list (sub-items allowed)",
  // src/reports/catalog.ts:26
  "표(컬럼·로우 가변)":
    "Table (variable columns · rows)",
  // src/reports/catalog.ts:29
  "subTitle?, desc?, columns[], rows[row] — row = [cell, …] | {cells:[cell, …], tone?: {0}}(줄 색) · cell = \"문자열\" | {text?,code?,badge?{text,kind}} · 줄마다 칸 수 = columns 수":
    "subTitle?, desc?, columns[], rows[row] — row = [cell, ...] | {cells:[cell, ...], tone?: {0}}(row color) · cell = \"string\" | {text?,code?,badge?{text,kind}} · cells per row = number of columns",
  // src/reports/catalog.ts:34
  "강조 박스":
    "Highlight box",
  // src/reports/catalog.ts:35
  "단계 파이프라인(→로 연결)":
    "Step pipeline (connected by →)",
  // src/reports/catalog.ts:36
  "결론 박스":
    "Conclusion box",
  // src/reports/catalog.ts:36
  "title?, body: string | string[](문단)":
    "title?, body: string | string[](paragraphs)",
  // src/reports/catalog.ts:37
  "멀티라인 코드/명령 블록 (줄바꿈 보존, 마크다운 미적용). 다이어그램은 mermaid 블록 권장":
    "Multi-line code/command block (line breaks preserved, no Markdown). For diagrams, the mermaid block is recommended",
  // src/reports/catalog.ts:38
  "다이어그램(mermaid DSL → SVG: graph/flowchart/sequence/er 등). 그래프·아키텍처는 ASCII 대신 이 블록 사용":
    "Diagram (mermaid DSL → SVG: graph/flowchart/sequence/er, etc.). For graphs · architecture, use this block instead of ASCII",
  // src/reports/catalog.ts:39
  "진행률 막대(라벨 + 비율 막대). value/max(기본 100)를 %로 시각화":
    "Progress bars (label + ratio bar). Visualizes value/max (default 100) as %",
  // src/reports/catalog.ts:40
  "접이식 상세(요약 클릭 → 펼침). 네이티브 details라 JS 없이 다운로드 .html에서도 동작. 요약 table + 항목별 상세에 적합":
    "Collapsible details (click the summary → it expands). Native details, so it works without JS, even in the downloaded .html. Suits a summary table + per-item details",
  // src/reports/catalog.ts:40
  "subTitle?, items[{summary, detail: 문자열 | 문자열[](문단), open?}]":
    "subTitle?, items[{summary, detail: string | string[](paragraphs), open?}]",
  // src/reports/catalog.ts:41
  "네이티브 차트(line/bar). 다중 시리즈·축·범례·기준선을 인라인 SVG로 렌더 — 수치 추이/비교(학습곡선·벤치 등)에 mermaid xychart보다 풍부하고 다운로드 .html에서도 살아있음. x는 카테고리(균등간격, 시리즈가 xLabels 공유). 정밀 표는 table, 단순 비율은 progress와 역할 구분":
    "Native chart (line/bar). Renders multiple series · axes · legend · reference lines as inline SVG — for numeric trends/comparisons (learning curves · benchmarks, etc.) it is richer than mermaid xychart and keeps working in the downloaded .html. x is categorical (evenly spaced; series share xLabels). Role split: precise tables = table, simple ratios = progress",
  // src/reports/catalog.ts:41
  "kind: line|bar, series[{name, data:number[], tone?}], xLabels?, yAxis?{label?,min?,max?}, xAxisLabel?, legend?(시리즈>1이면 기본 표시), refLines?[{axis: x|y, value, label?, tone?}] — refLine y=데이터값(수평), x=0-based 카테고리 인덱스(수직, best-epoch 등). subTitle? 도 가능":
    "kind: line|bar, series[{name, data:number[], tone?}], xLabels?, yAxis?{label?,min?,max?}, xAxisLabel?, legend?(shown by default when series>1), refLines?[{axis: x|y, value, label?, tone?}] — refLine y=data value (horizontal), x=0-based category index (vertical, e.g. best-epoch). subTitle? is also allowed",
  // src/reports/catalog.ts:42
  "래스터 이미지(스크린샷 등 — 데이터로 재현 불가한 시각물). 블록에 바이트를 넣지 않고, 먼저 이미지를 REST 업로드해 받은 image_id를 ref에 적습니다(아래 imageUpload 참고). PNG/JPEG/WebP만 허용(magic-byte 검증) · SVG·외부 URL·애니메이션 금지(보안). 업로드 시 메타데이터 제거·재인코딩되며, 다운로드 .html에는 base64로 인라인되어 오프라인에서도 보입니다. 블록당 이미지 1장":
    "Raster image (screenshots, etc. — visuals that cannot be reproduced from data). Bytes do not go into the block: first upload the image via REST, then write the image_id you get back in ref (see imageUpload below). Only PNG/JPEG/WebP are allowed (magic-byte check) · no SVG · external URLs · animation (security). On upload, metadata is stripped and the image is re-encoded; in the downloaded .html it is inlined as base64, so it shows offline too. One image per block",
  // src/reports/catalog.ts:42
  "ref(=업로드가 돌려준 image_id) · alt(필수, 평문 대체텍스트) · caption?(굵게/코드/링크 지원) · maxWidth?(표시 px 상한) · align?: left|center|right":
    "ref(=the image_id the upload returned) · alt(required, plain-text alt text) · caption?(supports bold/code/links) · maxWidth?(display width cap in px) · align?: left|center|right",
  // src/reports/catalog.ts:43
  "세로 스텝 플로우(색점 rail + 연결선). 각 스텝 = 제목+설명+옵션 배지. 가로 pipeline의 세로·주석형 형제 — 추론 경로/빌드 파이프라인/결정 흐름 등 긴 시퀀스에 적합":
    "Vertical step flow (colored-dot rail + connecting line). Each step = title+description+optional badge. The vertical, annotated sibling of the horizontal pipeline — suits long sequences such as inference paths/build pipelines/decision flows",
  // src/reports/catalog.ts:43
  "subTitle?, steps[{name, desc?, tone?: {0}(점 색), badge?{text, tone?}}]":
    "subTitle?, steps[{name, desc?, tone?: {0}(dot color), badge?{text, tone?}}]",
  // src/reports/catalog.ts:44
  "2~N열 타입 비교(A vs B). 각 열 = 톤 헤더 + 옵션 mono 태그칩(파일/함수명) + 문단 본문. cards가 균질 그리드라면 이건 대비형 나란한 열":
    "Comparison of types in 2 to N columns (A vs B). Each column = tone header + optional mono tag chip (file/function name) + paragraph body. Where cards is a uniform grid, this is contrasting side-by-side columns",
  // src/reports/catalog.ts:44
  "subTitle?, columns[{header, tone?, tag?, body: 문자열|문자열[]}]":
    "subTitle?, columns[{header, tone?, tag?, body: string|string[]}]",
  // src/reports/catalog.ts:45
  "정의/요약 그리드 — term→value(+옵션 sub). 반응형으로 감기는 \"한눈에\" 스트립. hero.stats와 달리 term 주도·다중행":
    "Definition/summary grid — term→value (+optional sub). An \"at a glance\" strip that wraps responsively. Unlike hero.stats, term-led · multi-row",
  // src/reports/catalog.ts:46
  "강조 인사이트/함정 박스 — 톤 악센트 + 리드 문단(들) + 옵션 모노 인과체인(path, →로 연결). 시각적 무게가 필요한 단 하나의 핵심 발견용. 주석은 뒤에 callout 블록을 조합(중첩 없음)":
    "Highlighted insight/pitfall box — tone accent + lead paragraph(s) + optional mono causal chain (path, connected by →). For the single key finding that needs visual weight. For annotations, combine a callout block after it (no nesting)",
  // src/reports/catalog.ts:46
  "title?, tone?: {0}, body: 문자열|문자열[], path?: 문자열[]":
    "title?, tone?: {0}, body: string|string[], path?: string[]",
  // src/reports/catalog.ts:55
  "설명·본문 필드(subtitle/desc/sub/text/cell/callout/conclusion/summary/detail/question/reason/note)는 **굵게**·`코드`·[링크](url)(http/https/mailto)를 지원합니다. 같은 워크스페이스의 다른 리포트는 \"리포트 #<번호>\" 로 적으면 대시보드가 저절로 링크로 바꿉니다(글을 따로 달려면 [글](#/reports/<번호>) · 내려받은 파일에서는 평문). 짧은 라벨(title/subTitle/name/label/eyebrow/badge/표 columns 등)은 **굵게**·`코드` 두 가지만 — 링크·목록·제목 기호는 글자 그대로(줄 앞 \"1.\" 이 번호 목록으로 먹히지 않게). 차트 글(series name·xLabels·축)은 표시자를 뺀 평문. 그 외 마크업·위험 스킴은 보안상 무력화. 여러 줄 코드/명령은 code 블록을 쓰세요(content는 그대로 출력).":
    "Description · body fields (subtitle/desc/sub/text/cell/callout/conclusion/summary/detail/question/reason/note) support **bold**·`code`·[link](url) (http/https/mailto). Another report of the same workspace becomes a link on the dashboard when you write \"report #<number>\" (for your own link text use [text](#/reports/<number>) · plain text in the downloaded file). Short labels (title/subTitle/name/label/eyebrow/badge/table columns, etc.) support only two, **bold**·`code` — link · list · heading markers stay as literal text (so a \"1.\" at the start of a line is not swallowed into a numbered list). Chart text (series name · xLabels · axes) is plain text with the markers removed. Any other markup · dangerous schemes are neutralized for security. For multi-line code/commands, use the code block (content is output as is).",
  // src/reports/catalog.ts:56
  "meta(선택): { tag?, date?, footer?, layout?, theme? }. layout=\"full\"(기본, 좌측 nav 사이드바) | \"plain\"(사이드바 없는 중앙정렬 문서형 — 짧거나 읽기 중심 리포트). theme=\"dark\"(기본, 다크 대시보드) | \"paper\"(라이트 에디토리얼 — 모눈 배경·세리프 제목·네이비 악센트) | \"brief\"(결론과 확인할 일이 먼저 보이는 모양 — 어둡게 시작하고 읽는 사람이 밝기를 바꿈). layout×theme은 직교라 자유 조합(예: plain+paper=문서형 라이트). plain은 제목·푸터가 상/하단 인라인으로 표시됩니다.":
    "meta(optional): { tag?, date?, footer?, layout?, theme? }. layout=\"full\"(default, left nav sidebar) | \"plain\"(centered document style without a sidebar — for short or reading-focused reports). theme=\"dark\"(default, dark dashboard) | \"paper\"(light editorial — grid-paper background · serif headings · navy accent) | \"brief\"(the conclusion and the open questions first — starts dark, and the reader can switch to light). layout×theme are orthogonal, so they combine freely (e.g. plain+paper = light document style). In plain, the title · footer are shown inline at the top/bottom.",
  // src/reports/catalog.ts:58
  "image 블록은 2단계입니다(블록 JSON에 바이트 금지). ":
    "The image block takes 2 steps (no bytes in the block JSON). ",
  // src/reports/catalog.ts:59
  "(1) 이미지 바이트를 REST로 업로드: `curl -s -X POST --data-binary @shot.png -H \"Content-Type: image/png\" {hub_rest}/images`(HTTPS 허브면 `--cacert \"$NODE_EXTRA_CA_CERTS\"` 를 붙인다 — 허브 인증서) → 응답 `{ image_id, mime, width, height }`. ":
    "(1) Upload the image bytes via REST: `curl -s -X POST --data-binary @shot.png -H \"Content-Type: image/png\" {hub_rest}/images` (an HTTPS hub also needs `--cacert \"$NODE_EXTRA_CA_CERTS\"` — the hub certificate) → response `{ image_id, mime, width, height }`. ",
  // src/reports/catalog.ts:60
  "(2) 그 image_id를 image 블록의 ref에 기입해 register_report로 등록. ":
    "(2) Write that image_id in the image block's ref and register it with register_report. ",
  // src/reports/catalog.ts:61
  "PNG/JPEG/WebP만(magic-byte 검증, 확장자/mime 불신) · 업로드 시 sharp로 재인코딩되어 EXIF/메타데이터 제거·폴리글랏 무력화. ":
    "PNG/JPEG/WebP only (magic-byte check; extension/mime not trusted) · on upload, sharp re-encodes the image, stripping EXIF/metadata · neutralizing polyglots. ",
  // src/reports/catalog.ts:62
  "상한: 원본 ≤8MB, ≤24MP, 최장변 ≤4096px, 저장 ≤3MB. SVG·외부 URL 불가. ":
    "Limits: original ≤8MB, ≤24MP, longest side ≤4096px, stored ≤3MB. No SVG · external URLs. ",
  // src/reports/catalog.ts:63
  "로그인 모드 허브(HTTPS · 계정)는 머리가 있어야 한다(2a-3 — 없으면 401): 스크립트 토큰(`-H @<머리 파일>` — 토큰은 ~/.claude/hub-script-token · 허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · MCP issue_script_token 으로 받는다) · 짝지은 기기 = ~/.claude/mcphub-device-token · 허브 PC = 운영 토큰 머리. ":
    "A hub with sign-in on (HTTPS · with an account) requires the header (2a-3 — 401 without it): the script token (`-H @<header file>` — the token is ~/.claude/hub-script-token · a hub added later on a device attached to several hubs: ~/.claude/mcphub-ca.d/<label>.script-token · issued via MCP issue_script_token) · paired device = ~/.claude/mcphub-device-token · hub PC = the operator token header. ",
  // src/reports/catalog.ts:64
  "동일 바이트는 동일 id로 수렴(멱등). {hub_rest}=허브 REST 베이스(기본 :4001) — 본인 허브 주소로 대체하세요.":
    "Identical bytes converge to the same id (idempotent). {hub_rest} = the hub REST base (default :4001) — that is, your own hub's address.",
  // src/reports/catalog.ts:68
  "블록은 자유롭게 골라 조합하세요 — 고정된 순서나 필수 구성은 없습니다. 아래 samples는 각 블록의 \"형태(shape)\" 참고용이지 따라야 할 템플릿이 아닙니다. ":
    "Pick and combine blocks freely — there is no fixed order or required structure. The samples below are references for each block's \"shape\", not templates to follow. ",
  // src/reports/catalog.ts:69
  "(권장·옵션) 읽는 사람에 외부인이 섞여 있으면, 맨 위에 약어 없는 평문 요약(hero/callout)을 두고 약어·프로토콜 같은 깊은 디테일은 disclosure로 접으면 한 리포트로 내부자·외부인을 동시에 만족시킬 수 있습니다. 내부자 전용이면 간결하게 가도 됩니다 — 강제 아님. ":
    "(Recommended · optional) If the readers include outsiders, putting a plain-language summary without abbreviations at the top (hero/callout) and folding deep details such as abbreviations · protocols into disclosure lets one report serve insiders and outsiders at once. For insiders only, you may keep it concise — not mandatory. ",
  // src/reports/catalog.ts:70
  "작성 모드(선택·컨셉): 요청 시 \"○○ 모드\"로 독자/지향을 한마디로 전달할 수 있습니다. 모드는 고정 지침이 아니라 방향을 정하는 컨셉입니다 — 짧은 이름을 체크리스트로 받으면 설명이 얇아 품질이 떨어지니, 컨셉으로 해석해 표현·구성은 직접 판단하세요. (현재 2종) 기본(모드 미지정) = 콘텐츠·맥락·짐작 독자를 보고 자율 판단. 쉬움 모드 = \"비전문가가 읽는다\"는 지향: 비유·일상어, 약어/숫자 최소, 결론 먼저, callout으로 핵심만. 모드는 강제 아님 — 블록 자율 조합 원칙은 그대로.":
    "Authoring mode (optional · a concept): a request can name the reader/aim in a word as \"<name> mode\". A mode is not a fixed instruction but a concept that sets the direction — treating the short name as a checklist leaves the explanation thin and lowers quality, so read it as a concept and decide the wording · structure yourself. (Currently two) Default (no mode given) = decide on your own from the content · context · presumed readers. Easy mode = aimed at \"a non-expert reads it\": analogies · everyday words, minimal abbreviations/numbers, conclusion first, only the key points in callouts. Modes are not mandatory — the principle of combining blocks freely stays the same.",
  // src/reports/catalog.ts:74
  "제목":
    "Title",
  // src/reports/catalog.ts:74
  "강조":
    "Highlight",
  // src/reports/catalog.ts:74
  "한 줄 요약(평문)":
    "One-line summary (plain text)",
  // src/reports/catalog.ts:74
  "통과":
    "Passed",
  // src/reports/catalog.ts:75
  "섹션 제목":
    "Section title",
  // src/reports/catalog.ts:75
  "섹션 **설명**":
    "Section **description**",
  // src/reports/catalog.ts:75
  "section은 하위 블록을 중첩합니다(nav 자동 생성).":
    "section nests child blocks (nav generated automatically).",
  // src/reports/catalog.ts:76
  "핵심 축":
    "Key pillar",
  // src/reports/catalog.ts:76
  "보조 설명":
    "Supporting text",
  // src/reports/catalog.ts:77
  "카드":
    "Cards",
  // src/reports/catalog.ts:77
  "카드 제목":
    "Card title",
  // src/reports/catalog.ts:77 (+1)
  "설명":
    "Description",
  // src/reports/catalog.ts:78
  "항목 **굵게**·`코드`":
    "Item **bold**·`code`",
  // src/reports/catalog.ts:78
  "하위 항목":
    "Sub-item",
  // src/reports/catalog.ts:79
  "항목":
    "Item",
  // src/reports/catalog.ts:79
  "상태":
    "Status",
  // src/reports/catalog.ts:79
  "이름":
    "Name",
  // src/reports/catalog.ts:79
  "값 + ":
    "Value + ",
  // src/reports/catalog.ts:79
  "줄 색(tone)을 준 줄":
    "Row with a color (tone)",
  // src/reports/catalog.ts:80
  "정보 박스 — **굵게**·`코드` 지원":
    "Info box — supports **bold**·`code`",
  // src/reports/catalog.ts:81
  "단계":
    "Step",
  // src/reports/catalog.ts:81
  "다음":
    "Next",
  // src/reports/catalog.ts:82
  "결론":
    "Conclusion",
  // src/reports/catalog.ts:82
  "첫 문단.":
    "First paragraph.",
  // src/reports/catalog.ts:82
  "둘째 문단.":
    "Second paragraph.",
  // src/reports/catalog.ts:83
  "재현":
    "Reproduce",
  // src/reports/catalog.ts:83
  "npm run check\n# 줄바꿈 보존, 마크다운 미적용":
    "npm run check\n# line breaks preserved, no Markdown",
  // src/reports/catalog.ts:84
  "흐름":
    "Flow",
  // src/reports/catalog.ts:84
  "graph LR; 등록-->검증-->렌더":
    "graph LR; register-->validate-->render",
  // src/reports/catalog.ts:85
  "코어":
    "Core",
  // src/reports/catalog.ts:86
  "접이식 상세":
    "Collapsible details",
  // src/reports/catalog.ts:86
  "요약(클릭해 펼침)":
    "Summary (click to expand)",
  // src/reports/catalog.ts:86
  "상세 문단 1.":
    "Detail paragraph 1.",
  // src/reports/catalog.ts:86
  "**중첩** 디테일.":
    "**Nested** detail.",
  // src/reports/catalog.ts:86
  "두 번째":
    "Second",
  // src/reports/catalog.ts:86
  "한 줄 상세.":
    "One-line detail.",
  // src/reports/catalog.ts:99
  "img_<업로드한_image_id>":
    "img_<uploaded_image_id>",
  // src/reports/catalog.ts:99
  "대시보드 스크린샷":
    "Dashboard screenshot",
  // src/reports/catalog.ts:99
  "**그림 1.** 캡션은 **굵게**·`코드` 지원":
    "**Figure 1.** Captions support **bold**·`code`",
  // src/reports/catalog.ts:100
  "추론 경로":
    "Inference path",
  // src/reports/catalog.ts:100
  "사전 확률 출력":
    "Outputs prior probabilities",
  // src/reports/catalog.ts:100 (+1)
  "후보 확장":
    "Candidate expansion",
  // src/reports/catalog.ts:100
  "다양성":
    "Diversity",
  // src/reports/catalog.ts:100
  "방문수 축적":
    "Accumulates visit counts",
  // src/reports/catalog.ts:100
  "착수 & 학습 타깃":
    "Move & training target",
  // src/reports/catalog.ts:101
  "방문수 → 두 갈래":
    "Visit counts → two branches",
  // src/reports/catalog.ts:101
  "🎯 착수":
    "🎯 Move",
  // src/reports/catalog.ts:101
  "실제 둘 수. visit 가중 샘플.":
    "The move actually played. Visit-weighted sample.",
  // src/reports/catalog.ts:101
  "📚 학습 타깃":
    "📚 Training target",
  // src/reports/catalog.ts:101
  "mcts_probs — NN이 배울 분포.":
    "mcts_probs — the distribution the NN learns.",
  // src/reports/catalog.ts:102
  "한눈에":
    "At a glance",
  // src/reports/catalog.ts:102
  "최종 착수":
    "Final move",
  // src/reports/catalog.ts:102
  "MCTS 방문수":
    "MCTS visit counts",
  // src/reports/catalog.ts:102
  "NN은 prior·value":
    "NN gives prior·value",
  // src/reports/catalog.ts:103
  "⭐ fumble — 승부처의 함정":
    "⭐ fumble — the trap at the decisive moment",
  // src/reports/catalog.ts:103
  "다양성이 승부처에서 최선수를 흐트러뜨리면 **패착**이 된다.":
    "When diversity dilutes the best move at a decisive moment, it turns into a **losing move**.",
  // src/reports/catalog.ts:103
  "Stepped target_temp=1.0 → 승부처도 visit 비례":
    "Stepped target_temp=1.0 → visit-proportional even at decisive moments",
  // src/reports/catalog.ts:103
  "+ Dirichlet가 최선수 외 수를 후보로":
    "+ Dirichlet turns moves other than the best into candidates",
  // src/reports/catalog.ts:103
  "→ mcts_probs에 **다른 수**가 섞임":
    "→ **other moves** get mixed into mcts_probs",
  // src/reports/catalog.ts:103
  "→ NN이 오염된 prior 학습":
    "→ NN learns a polluted prior",
  // src/reports/catalog.ts:103
  "→ 실전 fumble → 배포 패배":
    "→ fumble in real play → loss after deployment",
  // src/reports/templates.ts — 대분류 · 템플릿(기획 #2785 · 11-23)
  "리포트":
    "Report",
  "기획서":
    "Plan",
  "설계":
    "Design",
  "운영/안내":
    "Ops/Guide",
  "일반":
    "General",
  "hero 블록 — 통계(stats)로 한 줄 요약":
    "hero block — a one-line summary with stats",
  "데일리 리포트":
    "Daily report",
  "오늘 한 일":
    "Done today",
  "스크럼 문서":
    "Scrum doc",
  "아침 데일리 스크럼 — 지난 작업일 결과 → 오늘 할 일 → 기다리는 것 · 막힌 것 → 사용자가 정할 것(데일리 리포트와 짝).":
    "The morning daily scrum — results of the last workday → today → waiting on · blocked → for the user to decide (the pair of the daily report).",
  "지난 작업일":
    "Last workday",
  "직전 결과":
    "Previous results",
  "오늘 할 일":
    "Today",
  "기다리는 것":
    "Waiting on",
  "막힌 것":
    "Blocked",
  "사용자가 정할 것":
    "For the user to decide",
  "순서 · 메모":
    "Order · notes",
  "밤사이 · 주말 사이 바뀐 것 · 지난 인계 뒤 바뀐 것":
    "What changed overnight · over the weekend · since the last handoff",
  "개발 기획서":
    "Development plan",
  "만들기 전에 쓰는 기획 — 배경과 목표 · 범위 · 정할 것 · 단계 · 위험 · 영향을 한 뼈대로.":
    "The plan written before building — background and goals · scope · decisions · phases · risks · impact in one skeleton.",
  "배경과 목표 / 비목표":
    "Background and goals / non-goals",
  "범위":
    "Scope",
  "정할 것":
    "Decisions",
  "안 · 권고 · 고르지 않은 안":
    "options · recommendation · options not chosen",
  "위험":
    "Risks",
  "영향":
    "Impact",
  "툴 · 알림 · 배포":
    "tools · notices · deploy",
  "맺음":
    "Closing",
  "conclusion 블록":
    "conclusion block",
  "실측 · 코드 근거 · 판 차이":
    "Measurements · code evidence · version differences",
  "아키텍처 구성도":
    "Architecture diagram",
  "시스템이 어떻게 짜였나 — 구성도(mermaid) · 구성 요소 · 흐름 · 설계 의도와 트레이드오프 · 한계 · 근거.":
    "How the system is put together — diagram (mermaid) · components · flow · design intent and trade-offs · limits · evidence.",
  "구성도":
    "Diagram",
  "mermaid 블록":
    "mermaid block",
  "구성 요소":
    "Components",
  "역할 · 위치 · 의존":
    "role · location · dependencies",
  "시퀀스":
    "sequence",
  "설계 의도와 트레이드오프":
    "Design intent and trade-offs",
  "한계":
    "Limits",
  "근거와 열린 질문":
    "Evidence and open questions",
  "실행 확인 · 증거 색인 · 사용할 때 주의할 점":
    "Run checks · evidence index · cautions when using it",
  // 변경 미리보기 · 절 사전의 새 절(12-03)
  "변경 미리보기":
    "Change preview",
  "바꾸기 전에 보여 주는 실행안 — 지금 상태 · 정할 것 · 바꾼 뒤 모습 · 자리별 절차(명령) · 주의 · 누가 · 순서 · 하지 않는 것(아직 아무것도 바꾸지 않은 때 쓴다).":
    "The run plan shown before changing anything — current state · decisions · how things look after · steps per place (commands) · cautions · who · order · what is not done (written while nothing has been changed yet).",
  "지금 상태 · 안 되는 이유":
    "Current state · why it does not work",
  "바꾼 뒤":
    "After the change",
  "절차":
    "Steps",
  "주의":
    "Cautions",
  "누가 · 순서":
    "Who · order",
  "이번에 하지 않는 것":
    "Not done this time",
  "hero — 날짜 · 아직 바꾸지 않았다는 한 줄 · 바꾸는 곳 수":
    "hero — date · one line saying nothing has been changed yet · number of places to change",
  "어디서 막히나 — 경로 그림(railPipeline 또는 mermaid)":
    "where it is blocked — a path diagram (railPipeline or mermaid)",
  "권장 · 사용자가 확인할 것(줄 색)":
    "recommendation · what the user must confirm (row color)",
  "누가 어디에 닿나 — 전후 표(새 줄 · 됨 / 안 됨)":
    "who reaches what — a before/after table (new rows · works / does not)",
  "바꾸는 자리마다 section · 단계마다 code 블록(code 블록이 있으면 있다고 본다)":
    "a section per place to change · a code block per step (counts as present when a code block exists)",
  "되돌리기 · 그만 쓸 때도 여기":
    "rollback · how to stop using it also goes here",
  "작업 · 내용 · 누가(에이전트 / 사용자)":
    "task · details · who (agent / user)",
  "화면 미리보기(image) · 확인 방법(점검 명령 · 지문 대조) · 실측":
    "Screen preview (image) · how to check (check commands · fingerprint comparison) · measurements",
  // src/reports/catalog.ts — 템플릿 목록 · 뼈대(기획 #2785 · 11-23)
  "권장 절 없음 — 블록 자유 조합(경고도 없음).":
    "No recommended sections — blocks are freely combined (no warnings either).",
  "권장 절은 이 순서로 — section 블록의 title(또는 블록의 subTitle · conclusion 의 title)에 절 이름의 낱말이 들어 있으면 있다고 봅니다(counts_as 의 블록이 있어도). ":
    "Recommended sections, in this order — a section counts as present when a word of its name appears in a section block's title (or a block's subTitle · a conclusion's title), or when a block from counts_as is present. ",
  "빠지면 등록 응답 warnings 의 missing_sections 로 알릴 뿐 판은 그대로 들어갑니다(막지 않음) · 순서는 경고하지 않습니다. ":
    "If one is missing, the registration response only flags it as missing_sections in warnings and the version still goes in (not blocked) · the order is not warned about. ",
  "템플릿을 고르면 대분류(category)가 따라옵니다 — register_report(template=<id>). 뼈대(권장 절 · 순서 · 주로 쓰는 블록) = list_report_templates(template=<id>). ":
    "Picking a template brings its category with it — register_report(template=<id>). The skeleton (recommended sections · order · common blocks) = list_report_templates(template=<id>). ",
  "template 을 빼면 같은 name 의 직전 판 템플릿을 이어받고(처음이면 {0} = 일반) · 목록 밖 값은 그대로 받고 경고(unknown_template) + 일반.":
    "If template is omitted, the previous version of the same name passes its template on (the first time, {0} = General) · a value not in the list is accepted as is, with a warning (unknown_template) + General.",
  "(전문 템플릿) 권장 절(순서)이 있는 템플릿 = {0} — 빠지면 등록 응답 warnings 로 알릴 뿐 막지 않고, 자유 절 · 블록 더 넣기는 그대로 자유입니다(뼈대 = list_report_templates(template=<id>)). ":
    "(Specialized templates) Templates with recommended sections (in order) = {0} — a missing one is only flagged in the registration response's warnings, not blocked, and free sections · extra blocks stay free (skeleton = list_report_templates(template=<id>)). ",
  // src/reports/schema.ts · catalog.ts — asks · track · dayline · tally
  "지금 하는 단계(kind=now)는 하나만 둡니다.":
    "Only one step can be the current one (kind=now).",
  "시각은 하루 안의 HH:MM 입니다(00:00 ~ 24:00).":
    "A time is HH:MM within one day (00:00 to 24:00).",
  "줄마다 points 나 spans 가 하나는 있어야 합니다 — 시각을 모르는 일은 그리지 않습니다.":
    "Every lane needs at least one of points or spans — work whose time is not known is not drawn.",
  "to 는 from 보다 뒤여야 합니다.":
    "to must be later than from.",
  "count 가 모두 0 이면 그릴 것이 없습니다.":
    "There is nothing to draw when every count is 0.",
  "확인할 일 — 사람이 정하거나 할 일의 목록(누가 · 언제까지). 하나라도 있으면 리포트 맨 앞(hero 다음)에 둡니다":
    "What needs an answer — the list of things a person decides or does (who · by when). With at least one of them, it goes at the very front of the report (after the hero)",
  "subTitle?, items[{question, reason?, who, when?, kind?: {0}}] — kind: decide = 정할 것(기본) · do = 할 것 · when 을 모르면 뺍니다":
    "subTitle?, items[{question, reason?, who, when?, kind?: {0}}] — kind: decide = something to decide (default) · do = something to do · leave when out if it is not known",
  "단계 줄 — 전체 단계 중 지금 어디인지. 단계가 넷에서 일곱일 때 머리(hero 다음)에 하나 · 단계마다 설명이 길면 railPipeline":
    "Step line — where the work is among all its steps. One at the top (after the hero) when there are four to seven steps · with long text per step, railPipeline",
  "title(그림이 말하는 결론 한 문장), steps[{name, desc?, kind?: {0}}]({1}~{2}개 · 기본 next · now 는 하나까지), note?":
    "title(the one sentence the picture says), steps[{name, desc?, kind?: {0}}]({1}~{2} of them · default next · at most one now), note?",
  "하루 흐름 — 하루의 일을 시각 위에 줄로 놓습니다. 시각이 적힌 일이 여섯 건 이상일 때 · 시각을 모르는 일은 넣지 않습니다(지어내지 않음)":
    "The day on a clock — one day's events in lanes over the hours. For six or more events with a time · an event whose time is not known stays out (times are not made up)",
  "title(결론 한 문장), lanes[{name, kind?: {0}, points?[{at: \"HH:MM\", text, label?, kind?: {1}}], spans?[{from, to, label}]}]({2}줄까지 · 줄마다 points 나 spans), note? — label = 그림에 보이는 짧은 글 · tick = 답을 받은 때처럼 짧은 일 · key = 하루를 가른 일":
    "title(the one sentence it says), lanes[{name, kind?: {0}, points?[{at: \"HH:MM\", text, label?, kind?: {1}}], spans?[{from, to, label}]}](up to {2} lanes · points or spans in each), note? — label = the short text shown in the picture · tick = a short event such as an answer · key = the event that turned the day",
  "판정 묶음 — 확인한 것이 판정마다 몇 건인지. 검증 표의 줄이 다섯 이상일 때 그 표 바로 위에, 표와 같은 수로":
    "Verdict counts — how many checks ended in each verdict. Right above a verification table of five or more rows, with the same numbers as the table",
  "title(결론 한 문장), items[{label, count, kind: {0}}], note? — unseen = 아직 안 봄 · na = 해당 없음":
    "title(the one sentence it says), items[{label, count, kind: {0}}], note? — unseen = not looked at yet · na = does not apply",
  "새 결제 화면을 언제 배포할까요?":
    "When should the new checkout screen go live?",
  "시험이 통과하면 언제든 됩니다.":
    "Any time once the tests pass.",
  "사용자":
    "User",
  "이번 주 안":
    "This week",
  "시험용 카드 받기":
    "Get a test card",
  "네 단계 중 둘을 마쳤고, 지금은 스테이징 시험입니다.":
    "Two of the four steps are done; the staging test is running now.",
  "구현":
    "Build",
  "오늘 11:40":
    "Today 11:40",
  "스테이징 시험":
    "Staging test",
  "내일":
    "Tomorrow",
  "배포":
    "Release",
  "날짜 미정":
    "No date yet",
  "11:40 에 문구를 정한 뒤, 고침 둘이 오후에 들어갔습니다.":
    "After the wording was settled at 11:40, two fixes went in during the afternoon.",
  "사용자 답":
    "User answers",
  "범위 확인":
    "Scope confirmed",
  "오류 문구 정함":
    "Error wording settled",
  "문구 정함":
    "Wording",
  "들어간 변경":
    "Merged changes",
  "오류 문구 12개":
    "12 error messages",
  "목록 빨라짐":
    "Faster list",
  "환불 화면":
    "Refund screen",
  "만드는 중":
    "In progress",
  "다섯 가지 중 둘은 아직 아무도 보지 않았습니다.":
    "Nobody has looked at two of the five yet.",
  "일부":
    "partial",
  "안 봄":
    "not seen",
  // src/reports/templates.ts · catalog.ts — the daily report in the "brief" look
  "확인할 일":
    "Needs an answer",
  "문제와 조치":
    "Problems and fixes",
  "검증":
    "Verification",
  "결정 기록":
    "Decision log",
  "다음 할 일":
    "Next",
  "부록":
    "Appendix",
  "하루를 마치며 쓰는 보고 — 결론 → 확인할 일 → 한 일 · 문제 · 검증 · 결정 · 다음(저녁 · 스크럼 문서와 짝).":
    "The report written at the end of the day — conclusion → what needs an answer → done · problems · verification · decisions · next (evening · paired with the scrum document).",
  "hero 블록 — title 은 어느 팀의 며칠 보고인지(절 이름이 아니라) · subtitle 은 두세 문장, 그중 첫 문장만 **굵게** = 오늘의 결론 · stats 는 넷까지 · 단계가 넷에서 일곱인 일이면 바로 뒤에 track":
    "hero block — title says whose report of which day this is (not the name of a section) · subtitle is two or three sentences, only the first in **bold** = the conclusion of the day · up to four stats · for work of four to seven steps, a track right after it",
  "asks 블록 — 사람이 정하거나 할 일 · 누가 · 언제까지(모르면 뺌) · 답이 없으면 무엇이 멈추는지":
    "asks block — what a person decides or does · who · by when (left out if not known) · what stops without an answer",
  "table — 한 일 · 무엇이 달라졌나 · 번호 · 상태, 중요한 차례로 · 시각이 적힌 일이 여섯 건 이상이면 위에 dayline":
    "table — what was done · what is different now · number · state, most important first · with six or more events that have a time, a dayline above it",
  "무엇이 잘못됐고 · 어떻게 했고 · 무엇이 남았나":
    "what went wrong · what was done about it · what is left",
  "table — 본 것 · 결과 · 판정(안 본 것도 적는다) · 줄이 다섯 이상이면 위에 tally, 표와 같은 수로":
    "table — what was checked · result · verdict (what was not checked is listed too) · with five or more rows, a tally above it with the same numbers",
  "무엇을 · 누가 · 까닭 · 사용자가 정한 것은 말 그대로":
    "what · who · why · what the user decided is quoted as said",
  "무엇을 · 누가 · 언제":
    "what · who · when",
  "disclosure — 커밋 · 명령 · 긴 목록처럼 찾아볼 것":
    "disclosure — things to look up, such as commits · commands · long lists",
  "팀 고유 절(트랙 · 값 · 새로 안 것 · 다시 재는 법 · 배포 대기열 등)":
    "Sections of your team (tracks · values · what was learned · how to measure again · deploy queue, etc.)",
  "읽는 사람은 앞 문서를 보지 않았다 — 결론과 확인할 일은 줄임말 · 번호 없이도 뜻이 통하는 문장으로.":
    "The reader has not seen earlier documents — the conclusion and what needs an answer are sentences that make sense without abbreviations · numbers.",
  "길이 — 문서 제목 {0}자 · 머리 부제목 {1}자 · 절 제목 {2}자 · 숫자 이름표 {3}자 · 표 한 칸 {4}자까지. 등록하기 전에 세어 보고 줄인다.":
    "Lengths — document title {0} characters · subtitle of the hero {1} · section title {2} · label of a number {3} · one table cell {4} at most (twice that in text without Hangul). Count and shorten before registering.",
  "기록에 없는 담당 · 날짜 · 까닭은 지어내지 않고 모른다고 적는다 — 확인할 일에는 사람의 답을 정말로 기다리는 것만, 없으면 그 절을 뺀다.":
    "Who, when and why are never made up when the notes do not say — write that it is not known. Only what truly waits for a person's answer goes into what needs an answer; with nothing to ask, leave that section out.",
  "그래픽(track · dayline · tally · chart · progress)은 한 리포트에 넷까지, 실제 값이 있을 때만 — 모르는 시각 · 수는 지어내지 않고 그 그림을 뺀다.":
    "Up to four pictures (track · dayline · tally · chart · progress) in one report, and only from real values — a time · a number that is not known is not made up; that picture stays out.",
  "그래픽의 title 은 이름표가 아니라 그림이 말하는 한 문장(\"검증 결과\"가 아니라 \"다섯 중 둘은 아직 안 봤습니다\").":
    "The title of a picture is the one sentence it says, not a label (not \"Verification results\" but \"Two of the five have not been looked at yet\").",
  "자유 절은 권장 절 사이 어디든 · 블록을 더 넣는 것도 자유 · 겉모양(meta.theme · layout)은 비워 두면 look 의 값으로 등록됩니다":
    "Free sections go anywhere between the recommended ones · extra blocks are fine too · the look (meta.theme · layout) takes the values of look when left out",
  " · optional 인 절은 그날 있을 때만 쓰고, 빠져도 알리지 않습니다.":
    " · a section marked optional is for days that have it, and leaving it out is not reported.",
};
