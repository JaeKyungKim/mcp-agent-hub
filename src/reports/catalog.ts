// Human-readable catalog returned by list_report_templates — how an agent
// learns what to send (block types, fields, enums, per-block samples) without
// parsing a raw JSON schema.
import {
  ASK_KINDS,
  BADGE_KINDS,
  CALLOUT_KINDS,
  CHART_TONES,
  DAYLINE_LANE_KINDS,
  DAYLINE_LANES_MAX,
  DAYLINE_POINT_KINDS,
  PROGRESS_TONES,
  SEMANTIC_TONES,
  TALLY_KINDS,
  TONES,
  TRACK_KINDS,
  TRACK_STEPS,
} from './schema';
import { DEFAULT_TEMPLATE, REPORT_CATEGORIES, TEMPLATE_RULES, categoryLabel, templateRuleOf, templateText } from './templates';
import { inKo, tr } from '../i18n';

/**
 * 템플릿 목록 — 이름 · 대분류 · 한 줄만(작게 · 기획 #2785 06 절 "카탈로그 크기"). 뼈대(권장 절)는 종류 하나씩 = `templateSkeleton(id)`.
 * list_report_templates(인자 없이)와 REST GET /reports/templates(대시보드 대분류 칩)가 같은 함수를 쓴다.
 */
export function templateList() {
  return TEMPLATE_RULES.map((t) => {
    const x = templateText(t.id);
    return { id: t.id, category: t.category, title: x?.title ?? t.id, description: x?.description ?? '' };
  });
}

/** 권장 절이 있는 템플릿의 이름(그때 언어 · 표 순서) — 작성 안내 글이 목록을 다시 적지 않게(12-03 · 템플릿이 늘 때 글이 낡지 않게) */
function specialTemplateTitles(): string {
  return TEMPLATE_RULES.filter((t) => t.sections.length > 0)
    .map((t) => templateText(t.id)?.title ?? t.id)
    .join(' · ');
}

/** 대분류 표 — 이름 · 글(그때 언어) · 순서 = 화면 칩 순서 */
export function categoryList() {
  return REPORT_CATEGORIES.map((id) => ({ id, label: categoryLabel(id) }));
}

/** 한 템플릿의 뼈대 — 권장 절(순서) · 자유 절 예 · 주로 쓰는 블록 · 겉모양 기본값 · 맞추는 규칙. 모르는 id = null */
export function templateSkeleton(id: string) {
  const rule = templateRuleOf(id);
  const text = templateText(id);
  if (!rule || !text) return null;
  return {
    id: rule.id,
    category: rule.category,
    categoryLabel: categoryLabel(rule.category),
    title: text.title,
    description: text.description,
    sections: rule.sections.map((s) => ({
      key: s.key,
      title: text.sections[s.key]?.title ?? s.key,
      ...(text.sections[s.key]?.hint ? { hint: text.sections[s.key].hint } : {}),
      ...(s.blocks ? { counts_as: s.blocks } : {}),
      ...(s.optional ? { optional: true } : {}),
    })),
    free_sections: text.free,
    ...(text.guide ? { guide: text.guide } : {}),
    blocks: rule.blocks,
    look: { ...rule.look, themes: rule.themes },
    rules:
      rule.sections.length === 0
        ? tr`권장 절 없음 — 블록 자유 조합(경고도 없음).`
        : tr`권장 절은 이 순서로 — section 블록의 title(또는 블록의 subTitle · conclusion 의 title)에 절 이름의 낱말이 들어 있으면 있다고 봅니다(counts_as 의 블록이 있어도). ` +
          tr`빠지면 등록 응답 warnings 의 missing_sections 로 알릴 뿐 판은 그대로 들어갑니다(막지 않음) · 순서는 경고하지 않습니다. ` +
          tr`자유 절은 권장 절 사이 어디든 · 블록을 더 넣는 것도 자유 · 겉모양(meta.theme · layout)은 비워 두면 look 의 값으로 등록됩니다` +
          (rule.sections.some((s) => s.optional) ? tr` · optional 인 절은 그날 있을 때만 쓰고, 빠져도 알리지 않습니다.` : '.'),
  };
}

// 부를 때마다 만든다 — 글은 그 자리 한국어에 tr 태그(다국어 2단계 · src/i18n): 툴 응답은 허브 언어.
export function reportCatalog() {
  return {
    templates: templateList(),
    categories: categoryList(),
    templateNote:
      tr`템플릿을 고르면 대분류(category)가 따라옵니다 — register_report(template=<id>). 뼈대(권장 절 · 순서 · 주로 쓰는 블록) = list_report_templates(template=<id>). ` +
      tr`template 을 빼면 같은 name 의 직전 판 템플릿을 이어받고(처음이면 ${DEFAULT_TEMPLATE} = 일반) · 목록 밖 값은 그대로 받고 경고(unknown_template) + 일반.`,
    blocks: [
      { type: 'hero', desc: tr`상단 타이틀 + 통계`, fields: 'eyebrow?, title, titleEm?, subtitle?, stats?[{value,label,tone?}]' },
      { type: 'section', desc: tr`본문 섹션(번호+제목+설명+하위 블록). nav 자동 생성`, fields: 'num?, title, desc?, blocks[]' },
      { type: 'pillars', desc: tr`아이콘 그리드(핵심 축 등)`, fields: 'items[{icon?,name,sub?}]' },
      { type: 'cards', desc: tr`카드 그리드`, fields: 'subTitle?, items[{icon?,title,desc?,badge?{text,kind}}]' },
      { type: 'bullets', desc: tr`불릿 리스트(서브항목 가능)`, fields: 'subTitle?, items[{text,subItems?[]}]' },
      {
        type: 'table',
        desc: tr`표(컬럼·로우 가변)`,
        // 줄은 두 꼴 — 스키마(schema.ts tableRow)가 받는 것을 다 적는다. {cells, tone} 이 빠져 있어 그 꼴을 읽는 판독기가
        // 셀 목록만 기대하고 걸렸다(anchor #7591 · 2026-10-19).
        fields: tr`subTitle?, desc?, columns[], rows[row] — row = [cell, …] | {cells:[cell, …], tone?: ${SEMANTIC_TONES.join('|')}}(줄 색) · cell = "문자열" | {text?,code?,badge?{text,kind}} · 줄마다 칸 수 = columns 수`,
      },
      // ⚠️ enum 나열은 **상수에서 파생**시킨다. 손으로 적어두면 갈라진다 — 실제로 이 줄이
      // `info|warn|defer` 로 굳어 있어서, good/acc 가 추가된 뒤에도 카탈로그를 읽은 쪽은
      // 유효한 값을 못 썼다(2026-08-15 발견). 아래 railPipeline·spotlight 도 같은 이유로 파생한다.
      { type: 'callout', desc: tr`강조 박스`, fields: `kind: ${CALLOUT_KINDS.join('|')}, text` },
      { type: 'pipeline', desc: tr`단계 파이프라인(→로 연결)`, fields: 'subTitle?, steps[{label?,name,desc?}]' },
      { type: 'conclusion', desc: tr`결론 박스`, fields: tr`title?, body: string | string[](문단)` },
      { type: 'code', desc: tr`멀티라인 코드/명령 블록 (줄바꿈 보존, 마크다운 미적용). 다이어그램은 mermaid 블록 권장`, fields: 'subTitle?, lang?, content' },
      { type: 'mermaid', desc: tr`다이어그램(mermaid DSL → SVG: graph/flowchart/sequence/er 등). 그래프·아키텍처는 ASCII 대신 이 블록 사용`, fields: 'subTitle?, content' },
      { type: 'progress', desc: tr`진행률 막대(라벨 + 비율 막대). value/max(기본 100)를 %로 시각화`, fields: `subTitle?, items[{label, sub?, value, max?, tone?: ${PROGRESS_TONES.join('|')}}]` },
      { type: 'disclosure', desc: tr`접이식 상세(요약 클릭 → 펼침). 네이티브 details라 JS 없이 다운로드 .html에서도 동작. 요약 table + 항목별 상세에 적합`, fields: tr`subTitle?, items[{summary, detail: 문자열 | 문자열[](문단), open?}]` },
      { type: 'chart', desc: tr`네이티브 차트(line/bar). 다중 시리즈·축·범례·기준선을 인라인 SVG로 렌더 — 수치 추이/비교(학습곡선·벤치 등)에 mermaid xychart보다 풍부하고 다운로드 .html에서도 살아있음. x는 카테고리(균등간격, 시리즈가 xLabels 공유). 정밀 표는 table, 단순 비율은 progress와 역할 구분`, fields: tr`kind: line|bar, series[{name, data:number[], tone?}], xLabels?, yAxis?{label?,min?,max?}, xAxisLabel?, legend?(시리즈>1이면 기본 표시), refLines?[{axis: x|y, value, label?, tone?}] — refLine y=데이터값(수평), x=0-based 카테고리 인덱스(수직, best-epoch 등). subTitle? 도 가능` },
      { type: 'image', desc: tr`래스터 이미지(스크린샷 등 — 데이터로 재현 불가한 시각물). 블록에 바이트를 넣지 않고, 먼저 이미지를 REST 업로드해 받은 image_id를 ref에 적습니다(아래 imageUpload 참고). PNG/JPEG/WebP만 허용(magic-byte 검증) · SVG·외부 URL·애니메이션 금지(보안). 업로드 시 메타데이터 제거·재인코딩되며, 다운로드 .html에는 base64로 인라인되어 오프라인에서도 보입니다. 블록당 이미지 1장`, fields: tr`ref(=업로드가 돌려준 image_id) · alt(필수, 평문 대체텍스트) · caption?(굵게/코드/링크 지원) · maxWidth?(표시 px 상한) · align?: left|center|right` },
      { type: 'railPipeline', desc: tr`세로 스텝 플로우(색점 rail + 연결선). 각 스텝 = 제목+설명+옵션 배지. 가로 pipeline의 세로·주석형 형제 — 추론 경로/빌드 파이프라인/결정 흐름 등 긴 시퀀스에 적합`, fields: tr`subTitle?, steps[{name, desc?, tone?: ${SEMANTIC_TONES.join('|')}(점 색), badge?{text, tone?}}]` },
      { type: 'branchCompare', desc: tr`2~N열 타입 비교(A vs B). 각 열 = 톤 헤더 + 옵션 mono 태그칩(파일/함수명) + 문단 본문. cards가 균질 그리드라면 이건 대비형 나란한 열`, fields: tr`subTitle?, columns[{header, tone?, tag?, body: 문자열|문자열[]}]` },
      { type: 'defGrid', desc: tr`정의/요약 그리드 — term→value(+옵션 sub). 반응형으로 감기는 "한눈에" 스트립. hero.stats와 달리 term 주도·다중행`, fields: 'subTitle?, items[{term, value, sub?}]' },
      { type: 'spotlight', desc: tr`강조 인사이트/함정 박스 — 톤 악센트 + 리드 문단(들) + 옵션 모노 인과체인(path, →로 연결). 시각적 무게가 필요한 단 하나의 핵심 발견용. 주석은 뒤에 callout 블록을 조합(중첩 없음)`, fields: tr`title?, tone?: ${SEMANTIC_TONES.join('|')}, body: 문자열|문자열[], path?: 문자열[]` },
      {
        type: 'asks',
        desc: tr`확인할 일 — 사람이 정하거나 할 일의 목록(누가 · 언제까지). 하나라도 있으면 리포트 맨 앞(hero 다음)에 둡니다`,
        fields: tr`subTitle?, items[{question, reason?, who, when?, kind?: ${ASK_KINDS.join('|')}}] — kind: decide = 정할 것(기본) · do = 할 것 · when 을 모르면 뺍니다`,
      },
      {
        type: 'track',
        desc: tr`단계 줄 — 전체 단계 중 지금 어디인지. 단계가 넷에서 일곱일 때 머리(hero 다음)에 하나 · 단계마다 설명이 길면 railPipeline`,
        fields: tr`title(그림이 말하는 결론 한 문장), steps[{name, desc?, kind?: ${TRACK_KINDS.join('|')}}](${TRACK_STEPS.min}~${TRACK_STEPS.max}개 · 기본 next · now 는 하나까지), note?`,
      },
      {
        type: 'dayline',
        desc: tr`하루 흐름 — 하루의 일을 시각 위에 줄로 놓습니다. 시각이 적힌 일이 여섯 건 이상일 때 · 시각을 모르는 일은 넣지 않습니다(지어내지 않음)`,
        fields: tr`title(결론 한 문장), lanes[{name, kind?: ${DAYLINE_LANE_KINDS.join('|')}, points?[{at: "HH:MM", text, label?, kind?: ${DAYLINE_POINT_KINDS.join('|')}}], spans?[{from, to, label}]}](${DAYLINE_LANES_MAX}줄까지 · 줄마다 points 나 spans), note? — label = 그림에 보이는 짧은 글 · tick = 답을 받은 때처럼 짧은 일 · key = 하루를 가른 일`,
      },
      {
        type: 'tally',
        desc: tr`판정 묶음 — 확인한 것이 판정마다 몇 건인지. 검증 표의 줄이 다섯 이상일 때 그 표 바로 위에, 표와 같은 수로`,
        fields: tr`title(결론 한 문장), items[{label, count, kind: ${TALLY_KINDS.join('|')}}], note? — unseen = 아직 안 봄 · na = 해당 없음`,
      },
    ],
    enums: {
      badgeKind: BADGE_KINDS,
      tone: TONES.filter((t) => t !== 'default'),
      calloutKind: CALLOUT_KINDS,
      chartTone: CHART_TONES,
      semanticTone: SEMANTIC_TONES,
    },
    richText: tr`설명·본문 필드(subtitle/desc/sub/text/cell/callout/conclusion/summary/detail/question/reason/note)는 **굵게**·\`코드\`·[링크](url)(http/https/mailto)를 지원합니다. 같은 워크스페이스의 다른 리포트는 "리포트 #<번호>" 로 적으면 대시보드가 저절로 링크로 바꿉니다(글을 따로 달려면 [글](#/reports/<번호>) · 내려받은 파일에서는 평문). 짧은 라벨(title/subTitle/name/label/eyebrow/badge/표 columns 등)은 **굵게**·\`코드\` 두 가지만 — 링크·목록·제목 기호는 글자 그대로(줄 앞 "1." 이 번호 목록으로 먹히지 않게). 차트 글(series name·xLabels·축)은 표시자를 뺀 평문. 그 외 마크업·위험 스킴은 보안상 무력화. 여러 줄 코드/명령은 code 블록을 쓰세요(content는 그대로 출력).`,
    meta: tr`meta(선택): { tag?, date?, footer?, layout?, theme? }. layout="full"(기본, 좌측 nav 사이드바) | "plain"(사이드바 없는 중앙정렬 문서형 — 짧거나 읽기 중심 리포트). theme="dark"(기본, 다크 대시보드) | "paper"(라이트 에디토리얼 — 모눈 배경·세리프 제목·네이비 악센트) | "brief"(결론과 확인할 일이 먼저 보이는 모양 — 어둡게 시작하고 읽는 사람이 밝기를 바꿈). layout×theme은 직교라 자유 조합(예: plain+paper=문서형 라이트). plain은 제목·푸터가 상/하단 인라인으로 표시됩니다.`,
    imageUpload:
      tr`image 블록은 2단계입니다(블록 JSON에 바이트 금지). ` +
      tr`(1) 이미지 바이트를 REST로 업로드: \`curl -s -X POST --data-binary @shot.png -H "Content-Type: image/png" {hub_rest}/images\`(HTTPS 허브면 \`--cacert "$NODE_EXTRA_CA_CERTS"\` 를 붙인다 — 허브 인증서) → 응답 \`{ image_id, mime, width, height }\`. ` +
      tr`(2) 그 image_id를 image 블록의 ref에 기입해 register_report로 등록. ` +
      tr`PNG/JPEG/WebP만(magic-byte 검증, 확장자/mime 불신) · 업로드 시 sharp로 재인코딩되어 EXIF/메타데이터 제거·폴리글랏 무력화. ` +
      tr`상한: 원본 ≤8MB, ≤24MP, 최장변 ≤4096px, 저장 ≤3MB. SVG·외부 URL 불가. ` +
      tr`로그인 모드 허브(HTTPS · 계정)는 머리가 있어야 한다(2a-3 — 없으면 401): 스크립트 토큰(\`-H @<머리 파일>\` — 토큰은 ~/.claude/hub-script-token · 허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · MCP issue_script_token 으로 받는다) · 짝지은 기기 = ~/.claude/mcphub-device-token · 허브 PC = 운영 토큰 머리. ` +
      tr`동일 바이트는 동일 id로 수렴(멱등). {hub_rest}=허브 REST 베이스(기본 :4001) — 본인 허브 주소로 대체하세요.`,
    // 작성 가이드 — 강제가 아니라 옵션. 에이전트가 블록을 자유롭게 골라 자기 콘텐츠·청중에
    // 맞게 구성하도록 둔다. 아래 samples는 "이렇게 쓰라"는 템플릿이 아니라 블록별 "형태" 참고용.
    authoring:
      tr`블록은 자유롭게 골라 조합하세요 — 고정된 순서나 필수 구성은 없습니다. 아래 samples는 각 블록의 "형태(shape)" 참고용이지 따라야 할 템플릿이 아닙니다. ` +
      tr`(전문 템플릿) 권장 절(순서)이 있는 템플릿 = ${specialTemplateTitles()} — 빠지면 등록 응답 warnings 로 알릴 뿐 막지 않고, 자유 절 · 블록 더 넣기는 그대로 자유입니다(뼈대 = list_report_templates(template=<id>)). ` +
      tr`(권장·옵션) 읽는 사람에 외부인이 섞여 있으면, 맨 위에 약어 없는 평문 요약(hero/callout)을 두고 약어·프로토콜 같은 깊은 디테일은 disclosure로 접으면 한 리포트로 내부자·외부인을 동시에 만족시킬 수 있습니다. 내부자 전용이면 간결하게 가도 됩니다 — 강제 아님. ` +
      tr`작성 모드(선택·컨셉): 요청 시 "○○ 모드"로 독자/지향을 한마디로 전달할 수 있습니다. 모드는 고정 지침이 아니라 방향을 정하는 컨셉입니다 — 짧은 이름을 체크리스트로 받으면 설명이 얇아 품질이 떨어지니, 컨셉으로 해석해 표현·구성은 직접 판단하세요. (현재 2종) 기본(모드 미지정) = 콘텐츠·맥락·짐작 독자를 보고 자율 판단. 쉬움 모드 = "비전문가가 읽는다"는 지향: 비유·일상어, 약어/숫자 최소, 결론 먼저, callout으로 핵심만. 모드는 강제 아님 — 블록 자율 조합 원칙은 그대로.`,
    // 블록별 최소 샘플(타입당 1개, 중복 없음). 통짜 예시 리포트 대신 "형태"만 보여줘
    // 에이전트가 특정 구성에 갇히지 않게 한다. 새 블록 추가 시 여기에 샘플 1개 추가.
    samples: [
      { type: 'hero', eyebrow: 'Status', title: tr`제목`, titleEm: tr`강조`, subtitle: tr`한 줄 요약(평문)`, stats: [{ value: '12', label: tr`통과`, tone: 'teal' }] },
      { type: 'section', num: '01', title: tr`섹션 제목`, desc: tr`섹션 **설명**`, blocks: [{ type: 'bullets', items: [{ text: tr`section은 하위 블록을 중첩합니다(nav 자동 생성).` }] }] },
      { type: 'pillars', items: [{ icon: '📡', name: tr`핵심 축`, sub: tr`보조 설명` }] },
      { type: 'cards', subTitle: tr`카드`, items: [{ icon: '✅', title: tr`카드 제목`, desc: tr`설명`, badge: { text: 'done', kind: 'done' } }] },
      { type: 'bullets', items: [{ text: tr`항목 **굵게**·\`코드\``, subItems: [tr`하위 항목`] }] },
      { type: 'table', columns: [tr`항목`, tr`상태`], rows: [[tr`이름`, { badge: { text: 'pass', kind: 'done' } }], { cells: [{ text: tr`값 + `, code: 'inline' }, tr`줄 색(tone)을 준 줄`], tone: 'good' }] },
      { type: 'callout', kind: 'info', text: tr`정보 박스 — **굵게**·\`코드\` 지원` },
      { type: 'pipeline', steps: [{ label: '1', name: tr`단계`, desc: tr`설명` }, { label: '2', name: tr`다음` }] },
      { type: 'conclusion', title: tr`결론`, body: [tr`첫 문단.`, tr`둘째 문단.`] },
      { type: 'code', subTitle: tr`재현`, lang: 'bash', content: tr`npm run check\n# 줄바꿈 보존, 마크다운 미적용` },
      { type: 'mermaid', subTitle: tr`흐름`, content: tr`graph LR; 등록-->검증-->렌더` },
      { type: 'progress', items: [{ label: 'Phase 1', sub: tr`코어`, value: 93, tone: 'teal' }, { label: 'Phase 2', value: 55, tone: 'yellow' }] },
      { type: 'disclosure', subTitle: tr`접이식 상세`, items: [{ summary: tr`요약(클릭해 펼침)`, detail: [tr`상세 문단 1.`, tr`**중첩** 디테일.`], open: true }, { summary: tr`두 번째`, detail: tr`한 줄 상세.` }] },
      {
        type: 'chart',
        subTitle: 'val loss / epoch',
        kind: 'line',
        series: [
          { name: 'control', data: [4.04, 3.52, 3.49, 3.48], tone: 'teal' },
          { name: 'treatment', data: [4.06, 3.37, 3.33, 3.32], tone: 'purple' },
        ],
        xLabels: ['1', '5', '10', '15'],
        yAxis: { label: 'val loss' },
        refLines: [{ axis: 'y', value: 3.4, label: 'target', tone: 'muted' }],
      },
      { type: 'image', ref: tr`img_<업로드한_image_id>`, alt: tr`대시보드 스크린샷`, caption: tr`**그림 1.** 캡션은 **굵게**·\`코드\` 지원`, maxWidth: 720 },
      { type: 'railPipeline', subTitle: tr`추론 경로`, steps: [{ name: 'NN policy (225)', desc: tr`사전 확률 출력`, tone: 'neutral' }, { name: 'apply_dirichlet_noise', desc: tr`후보 확장`, tone: 'accent', badge: { text: tr`다양성`, tone: 'accent' } }, { name: 'MCTS 3000 sims', desc: tr`방문수 축적`, tone: 'good' }, { name: tr`착수 & 학습 타깃`, tone: 'accent' }] },
      { type: 'branchCompare', subTitle: tr`방문수 → 두 갈래`, columns: [{ header: tr`🎯 착수`, tone: 'accent', tag: 'sample_action(visits, τ)', body: tr`실제 둘 수. visit 가중 샘플.` }, { header: tr`📚 학습 타깃`, tone: 'good', tag: 'temperature_distribution', body: tr`mcts_probs — NN이 배울 분포.` }] },
      { type: 'defGrid', subTitle: tr`한눈에`, items: [{ term: tr`최종 착수`, value: tr`MCTS 방문수`, sub: tr`NN은 prior·value` }, { term: tr`후보 확장`, value: 'Dirichlet', sub: '60% policy + 40% noise' }] },
      { type: 'spotlight', title: tr`⭐ fumble — 승부처의 함정`, tone: 'danger', body: [tr`다양성이 승부처에서 최선수를 흐트러뜨리면 **패착**이 된다.`], path: [tr`Stepped target_temp=1.0 → 승부처도 visit 비례`, tr`+ Dirichlet가 최선수 외 수를 후보로`, tr`→ mcts_probs에 **다른 수**가 섞임`, tr`→ NN이 오염된 prior 학습`, tr`→ 실전 fumble → 배포 패배`] },
      { type: 'asks', items: [{ question: tr`새 결제 화면을 언제 배포할까요?`, reason: tr`시험이 통과하면 언제든 됩니다.`, who: tr`사용자`, when: tr`이번 주 안` }, { question: tr`시험용 카드 받기`, who: tr`사용자`, kind: 'do' }] },
      { type: 'track', title: tr`네 단계 중 둘을 마쳤고, 지금은 스테이징 시험입니다.`, steps: [{ name: tr`설계`, kind: 'done' }, { name: tr`구현`, desc: tr`오늘 11:40`, kind: 'done' }, { name: tr`스테이징 시험`, desc: tr`내일`, kind: 'now' }, { name: tr`배포`, desc: tr`날짜 미정` }] },
      {
        type: 'dayline',
        title: tr`11:40 에 문구를 정한 뒤, 고침 둘이 오후에 들어갔습니다.`,
        lanes: [
          { name: tr`사용자 답`, kind: 'tick', points: [{ at: '09:12', text: tr`범위 확인` }, { at: '11:40', text: tr`오류 문구 정함`, label: tr`문구 정함`, kind: 'key' }] },
          { name: tr`들어간 변경`, points: [{ at: '13:10', text: tr`오류 문구 12개`, label: '#121' }, { at: '16:05', text: tr`목록 빨라짐`, label: '#123' }] },
          { name: tr`환불 화면`, spans: [{ from: '15:10', to: '17:20', label: tr`만드는 중` }] },
        ],
      },
      { type: 'tally', title: tr`다섯 가지 중 둘은 아직 아무도 보지 않았습니다.`, items: [{ label: tr`통과`, count: 2, kind: 'pass' }, { label: tr`일부`, count: 1, kind: 'partial' }, { label: tr`안 봄`, count: 2, kind: 'unseen' }] },
    ],
  };
}

/** 한국어로 굳힌 같은 표(시험 · 견줌용) — 응답은 reportCatalog() */
export const REPORT_CATALOG = inKo(reportCatalog);
