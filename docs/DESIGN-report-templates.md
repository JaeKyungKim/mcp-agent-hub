# DESIGN — 블록 기반 리포트 등록/렌더 (방향 (나): 클라이언트 네이티브 렌더)

> 상태: **구현 완료·라이브 배포** — 2026-06-20 설계 / 2026-06-22 (나)안 재구성 / 2026-06-24 progress·disclosure·plain 레이아웃·catalog samples 반영 / 2026-06-28 **chart 블록(네이티브 SVG line/bar) 추가 — feat/report-chart-block, 게이트 그린·배포 대기(미배포)**.
> 컨셉: 에이전트가 작업 산출물(진행현황/테스트결과/설계)을 **블록 데이터(JSON)** 로 허브에 등록 → 허브 대시보드 **Reports 탭**이 블록을 **React로 네이티브 렌더**해 열람 + **자기완결 .html 다운로드**.
> 레퍼런스 리포트: `reference/Team_Custom_Report.html` (블록 어휘 + 디자인시스템 CSS 출처).

## 0. 방향 결정 — (가) 서버렌더 vs ★(나) 클라이언트 렌더
초기 P1은 **서버 Mustache 렌더**(`GET /reports/:id` → HTML)로 구현했으나, 논의 끝에 **(나) 확정**:

| | (가) 서버 Mustache 렌더 | ★(나) 클라이언트 네이티브 렌더 (채택) |
|---|---|---|
| 렌더 위치 | 서버가 HTML 문자열 생성 | hub-ui(React)가 블록 JSON을 컴포넌트로 렌더 |
| 대시보드 임베드 | iframe 필요 (사용자 거부) | 동일 React 트리에 직접 렌더 (iframe 없음) |
| XSS 방어 | 수동 이스케이프(esc/mdInline) | **JSX 자동 이스케이프** + react-markdown(raw HTML 차단) |
| 서버 의존성 | mustache + 템플릿 파일 | 없음 (데이터만 저장·반환) |
| 다운로드 | 서버 HTML 저장 | **클라이언트 export**(.report-root outerHTML + 스코프 CSS + 폰트 → Blob) |

→ 서버 Mustache 렌더(`src/reports/render.ts`, `templates/*.mustache`, mustache 의존성)는 **제거**. 데이터 계층(스키마/카탈로그/등록도구/테이블/목록 API)은 **유지**.

## 1. 목표 / 비목표
**목표**
- 에이전트가 **데이터(JSON)** 만 등록하면 대시보드가 **준비된 블록 컴포넌트로 렌더**해 열람.
- 진행현황·테스트결과·설계 등 **여러 리포트 타입을 하나의 블록 라이브러리**로 커버.
- 열람자가 리포트를 **자기완결 .html 파일로 다운로드**(오프라인 공유).

**비목표(이번 범위 아님)**
- 에이전트가 임의 HTML/템플릿을 등록 (XSS 위험 → 금지. 에이전트는 데이터만).
- 대용량 바이너리 첨부 (백로그 B: 파일전송).
- 리포트 열람 인증/공개 (전역 인증은 백로그 A에서 전 엔드포인트 일괄 — reports는 다른 Explorer API처럼 OPEN).

## 2. 핵심 원칙 — 왜 안전한가 (클라이언트 렌더)
- **에이전트는 데이터만** 제출, 블록 컴포넌트/CSS는 **허브 소유(신뢰)** — 레포로 버전관리·리뷰.
- **JSX 자동 이스케이프**: 모든 에이전트 텍스트는 `{text}`(React children) 또는 `<Md>`로 렌더 → `<script>`를 데이터로 넣어도 **텍스트로 표시**(실행 불가). `dangerouslySetInnerHTML` 미사용.
- **리치 텍스트 = 안전 마크다운 부분집합**: `**굵게**`, `` `코드` ``, `[링크](url)`(http/https/mailto만). `Md` 컴포넌트가 **react-markdown**을 `skipHtml` + `allowedElements=[p,br,strong,code,a]` + `unwrapDisallowed`로 제한 → 이미지/헤딩 등은 텍스트로 무력화, raw HTML 통과 불가(rehype-raw 미사용). 링크는 urlTransform + 스킴 정규식 이중검사 후 `target=_blank rel=noopener`로 렌더(위험 스킴은 텍스트). 다른 리포트로 가는 링크는 따로 허용한다 — `[글](#/reports/<번호>)` 와, 허브가 확인해 준 번호(`GET /reports/:id` 의 `reportLinks` · `src/reports/report-links.ts`) · 주소는 번호로 다시 만든다 · 내려받은 파일에서는 평문. 여러 줄 코드는 `code` 블록. **적용 범위** = 설명·본문 필드(subtitle/desc/sub/text/cell/callout/conclusion/summary/detail); 짧은 라벨(title/subTitle/name/label/eyebrow/badge/표 머리)은 ~~평문~~ → **`코드`·`**굵게**` 두 가지만**(2026-10-20 B14 · `hub-ui/src/components/reports/Label.tsx` — 평문으로 그려 라이브 48 리포트 137곳에서 표시자가 글자 그대로였다 · `Md` 를 안 쓰는 까닭은 `hub-ui/CLAUDE.md` "리포트 라벨 칸"). 차트 SVG 글은 표시자를 뺀 평문.
- **다이어그램 = mermaid(strict)**: `mermaid` 블록의 DSL은 클라이언트에서 `securityLevel:'strict'`(DOMPurify)로 SVG 렌더 → 라벨 HTML·클릭·스크립트 비활성. 라이브러리는 동적 import(코드 분할), 파싱 실패 시 소스 코드로 폴백.
- **enum 매핑**: badge/tone/callout kind는 에이전트가 의미값(enum)만 보내고 `src/.../blocks.tsx`가 **고정 CSS 클래스로 변환** → 임의 클래스/스타일 주입 차단.
- **스코프 격리**: 디자인시스템 CSS는 전부 `.report-root` 하위로 한정(`reportCss.ts`) → 대시보드 크롬과 상호 오염 없음.
- **다운로드 = 스크립트 없는 DOM 스냅샷**(outerHTML + CSS + 폰트). 따라서 인터랙티브 블록은 **JS 없이 동작**해야 함 → `disclosure`는 네이티브 `<details>`(JS 불요), `progress`/`code`/`table`은 정적. JS(onClick/state) 기반 상호작용은 다운로드 .html에서 얼어붙으므로 도입하지 않음.

## 3. 블록 어휘 (레퍼런스 리포트에서 도출) — 14블록 (code·mermaid·progress·disclosure·chart 포함)
리포트 = 메타 + **블록 배열**. 각 블록 = `{ type, ...data }`. `BlockNode` 디스패처가 type별 컴포넌트로 렌더.

| type | 데이터 | enum/비고 |
|---|---|---|
| `hero` | eyebrow?, title, titleEm?, subtitle?, stats?[{value,label,tone?}] | tone: teal\|yellow\|red |
| `pillars` | items[{icon?,name,sub?}] | 상단 그리드 |
| `section` | num?, title, desc?, blocks[] | 본문 컨테이너(중첩). nav는 여기서 자동 도출 |
| `cards` | subTitle?, items[{icon?,title,desc?,badge?{text,kind}}] | kind: done\|wip\|block\|defer\|next |
| `bullets` | subTitle?, items[{text, subItems?[]}] | text는 안전 마크다운 |
| `table` | subTitle?, desc?, columns[], rows[[cell]] | cell: "문자열" \| {text?, code?, badge?{text,kind}} |
| `callout` | kind(info\|warn\|defer), text | 박스 3종 변형 |
| `pipeline` | subTitle?, steps[{label?,name,desc?}] | →로 연결 |
| `conclusion` | title?, body(string\|string[]) | 결론 박스(body=안전 마크다운) |
| `code` | subTitle?, lang?, content | 멀티라인 코드/명령(verbatim, 마크다운 미적용·JSX 이스케이프) |
| `mermaid` | subTitle?, content | 다이어그램(mermaid DSL → SVG, securityLevel strict, 동적 import). 축 차트는 `xychart-beta` |
| `progress` | subTitle?, items[{label, sub?, value, max?, tone?}] | 진행률 막대(value/max를 %로 시각화). tone: teal\|yellow\|red\|muted |
| `disclosure` | subTitle?, items[{summary, detail(string\|string[]), open?}] | 접이식 상세(요약 클릭→펼침). 네이티브 `<details>` — JS 없이 다운로드 .html에서도 동작. summary/detail=안전 마크다운 |
| `chart` | subTitle?, kind(line\|bar), series[{name,data:number[],tone?}], xLabels?, yAxis?{label?,min?,max?}, xAxisLabel?, legend?, refLines?[{axis(x\|y),value,label?,tone?}] | 네이티브 차트 — **의존성 0 인라인 SVG, 동기 렌더**라 다운로드 스냅샷·`renderToStaticMarkup` 정적검증에 모두 생존(mermaid는 async라 정적엔 빈칸). 다중 시리즈·축·범례·기준선(refLine: y=데이터값 수평, x=카테고리 인덱스 수직). tone(enum→고정 hex): teal\|green\|yellow\|red\|purple\|muted. x=카테고리(균등간격), 다중 시리즈는 xLabels 공유 |

- **nav(사이드바)**: `section` 블록들의 num·title에서 **자동 생성**(`ReportView`가 top-level section에 `s1,s2…` 앵커 id 부여) → 에이전트 입력 불요.
- 디자인시스템(색/레이아웃/컴포넌트 CSS) = **공용 신뢰 자산**(`reportCss.ts`, `.report-root` 스코프).

## 4. 데이터 계약 (등록 페이로드)
```jsonc
{
  "workspace": "team-a",
  "template":  "design-report",     // 레이아웃/블록셋 식별자 (초기 1종)
  "name":      "phase2.5-features", // 안정 식별자(선택) — 최신본 포인터용
  "title":     "Custom Simulation — 필수 기능 설계 리포트",
  "meta":      { "tag": "proj-a / phase2_5", "date": "2026-06-18", "footer": "...", "layout": "full" }, // layout: full(기본,좌측 nav) | plain(사이드바 없는 중앙정렬 문서형)
  "blocks": [
    { "type": "hero", "eyebrow": "Feature Design Report", "title": "...", "stats": [ ... ] },
    { "type": "pillars", "items": [ ... ] },
    { "type": "section", "num": "01", "title": "통신 레이어", "desc": "...", "blocks": [
      { "type": "cards", "items": [ ... ] },
      { "type": "table", "columns": ["단계","구분","내용","상태"], "rows": [ ... ] }
    ] }
  ]
}
```
- 각 블록 데이터는 **zod 스키마로 검증**(`src/reports/schema.ts`, 필드/enum). 검증 실패 시 명확한 에러 반환.

## 5. 저장 / 렌더 (데이터 저장 + 클라이언트 렌더)
- DB 테이블 `reports`: `id, workspace_id, agent_id, template, name, title, data(JSON text), created_at` (`drizzle/0006_reports.sql`).
- **저장 = 데이터(JSON)** (`{ meta?, blocks[] }`), HTML 아님. 블록 컴포넌트 개선이 기존 리포트에 소급 적용, 용량 작음.
- **시점 스냅샷 + name 최신본**: 리포트는 불변 데이터(등록 시점 스냅샷) — stats 등 지표는 "현재 값" 자동 갱신이 아님(라이브 현황은 Explorer/Flow 탭의 역할). 같은 `name`으로 재등록하면 행은 누적되되, **목록/조회는 최신본**으로 동작(아래 6. REST `/latest`, 목록의 `versions` 카운트).
- 렌더 파이프라인 (클라이언트):
  1. 대시보드 Reports 탭에서 리포트 선택 → `GET /api/reports/:id`로 **블록 JSON** 수신
  2. `ReportView`가 top-level에서 `hero`/`section`을 분리, section에 앵커 id 부여, nav 구성
  3. `BlockNode`가 블록을 React 컴포넌트로 렌더(텍스트는 `Md`로 안전 렌더), `.report-root` 스코프 CSS를 `<style>`로 주입
- **다운로드**: `ReportView`가 `.report-root`의 `outerHTML` + `REPORT_CSS` + Google Fonts 링크를 묶어 **자기완결 .html Blob** 생성 → 브라우저 저장. (열람 중 렌더된 DOM을 그대로 박제 — 서버 왕복 없음.)
- **레이아웃 (`meta.layout`)**: 기본 `full`(좌측 nav 사이드바 — top-level `section`에서 자동) / `plain`(사이드바 없는 중앙정렬 "문서형" — 짧거나 읽기중심 리포트; 제목·푸터는 `main` 인라인). opt-in·하위호환이며 `ReportBody`가 분기. nav·사이드바는 `full`에서만. 백엔드 `meta`는 passthrough(`z.record`)라 **UI(ReportBody)만 해석**.

## 6. 인터페이스
**MCP (쓰기/탐색)** — 유지
- `list_report_templates()` → template + **blocks(필드·enum) · richText · meta(layout) · authoring(옵션 가이드) · samples(블록별 형태 샘플 — 타입당 1개, 통짜 예시 리포트 아님)**. 에이전트가 형태를 확인하고 **자율 구성**하도록(따라야 할 템플릿 아님), `src/reports/catalog.ts`
- `register_report(workspace, title, blocks, template?, name?, meta?, from_agent_id?)` → zod 검증 → 저장 → `{ id, path }`

**REST (읽기)** — OPEN (showcase처럼 토큰 게이트 제거; 전역 인증은 백로그 A)
- `GET /workspaces/:ws/reports` → 목록(메타만, camelCase, ISO+Z). **같은 name은 최신본으로 접힘**(`versions` 카운트 포함), 무명 리포트는 각각 노출.
- `GET /workspaces/:ws/reports/latest?name=X` → 해당 name의 **최신 리포트**(블록 JSON). name 누락 400 / 없음 404.
- `GET /reports/:id` → **블록 JSON**(`{ id, workspaceId, agentId, template, name, title, meta, blocks, createdAt }`). ※ HTML 아님

**Web UI (hub-ui)**
- 헤더 4번째 탭 **Reports** → `ReportsPage` 드릴다운(workspaces → reports → report). `WorkspaceCardList` 재사용, `ReportCardList`(목록), `ReportView`(네이티브 렌더 + 다운로드).

## 7. 라이브러리
- **react-markdown** (이미 hub-ui 의존) — 안전 인라인 마크다운(굵게/코드). 추가 의존 없음.
- 서버 **mustache 의존성 제거**(`package.json`에서 `mustache`, `@types/mustache` 삭제).

## 8. 단계
- **P1 (코어) — 완료**: `reports` 테이블 + zod 스키마/카탈로그 + `register_report`/`list_report_templates` + `GET /reports/:id`(JSON)·목록 + **13개 블록 React 컴포넌트 + Reports 탭 + 드릴다운 + 다운로드 + `meta.layout`(full/plain)**.
- **P2 — 완료**: 라이브 DB에 `0006_reports.sql` 적용 + 배포 + 스모크(목록·렌더·다운로드). 이후 progress·disclosure·plain 레이아웃·catalog samples(통짜 example→블록별)도 라이브 배포.
- **P3**: 자주 쓰는 구성의 **프리셋**(예: test-result), 대용량은 REST 업로드(백로그 B와 합류).

## 9. 키 파일 (구현 위치)
| 영역 | 파일 |
|---|---|
| 데이터(zod/카탈로그) | `src/reports/schema.ts`(14블록 — chart 포함), `src/reports/catalog.ts`(blocks·meta·authoring·samples[블록별]) |
| MCP 도구 | `src/tools/report.ts` (`register_report`, `list_report_templates`) |
| REST | `src/api/routes/reports.ts` (목록 + JSON 단건, open) |
| DB | `src/db/schema.ts`(reports), `drizzle/0006_reports.sql` |
| UI 스코프 CSS | `hub-ui/src/components/reports/reportCss.ts` (`.report-root` 스코프 + `.plain` 레이아웃, export 공용) |
| UI 블록 | `hub-ui/src/components/reports/blocks.tsx` (13블록 + `BlockNode`), `Md.tsx` |
| UI 페이지 | `hub-ui/src/components/reports/{ReportsPage,ReportCardList,ReportView}.tsx` (ReportView=full/plain 분기) |
| UI 탭 | `hub-ui/src/App.tsx` |

## 10. 검증 계획 (P2 배포 후 스모크)
- 레퍼런스 리포트(`reference/Team_Custom_Report.html`)를 블록 JSON으로 추출 → `register_report` → Reports 탭에서 렌더가 원본과 시각/구조적으로 일치하는지 확인.
- 다운로드 .html을 브라우저로 열어 **자기완결**(폰트·CSS 포함, 스크립트 없이 표시) 확인.
- 그 JSON은 스모크 픽스처로 재활용(데이터계층 테스트는 `test/reports.test.ts`에 존재).

## 11. 도그푸딩 백로그 (선택 — 우선순위 낮음)
> 실제 리포트를 직접 변환하며 나온 표현 갭. **반영 완료**: `code` 블록 · 안전 링크 · `name` 최신본 · 설명필드 마크다운 통일 · **mermaid** · **progress**(진행률 막대) · **disclosure**(접이식 드릴다운) · **catalog samples**(통짜 example→블록별, 자율 가이드) · **`meta.layout: plain`**(사이드바 없는 문서형). 아래는 남은 선택 항목 — YAGNI로 보류, 필요 시 착수.

| 항목 | 비고 |
|---|---|
| 번호(정렬) 리스트 | `bullets`는 무순서(▸)만. `table`+pri-tag로 대체 가능 |
| `bullets` 2단계+ 중첩 | 현재 `subItems` 1단까지 |
| meta 구조화 필드 | `layout` 추가됨(full/plain). author/owner/version/status는 아직 (현재 tag/date/footer/layout) |
| ~~hero 밖 KPI/지표 블록~~ | ✅ **`progress`로 부분 해소**(라벨+비율 막대). 정밀 수치는 `table`, 아이콘 지표는 `cards` |
| `callout` 종류 확대 | 현재 info/warn/defer. success/danger 추가 여지 |
| badge 위치 확대 | 현재 cards/table 셀만 (section 헤더·bullets엔 불가) |
| 날짜 타임라인/체인지로그 블록 | `pipeline`은 무날짜, `table`은 타임라인 의미 약함 |
| 리스트/단계 안에 블록 중첩 | bullet 항목에 `code`/`table`을 못 넣음 — README "설명→코드" 단계 구조가 평평해짐 (★ README 도그푸딩) |
| 넓은 표 컬럼 손실 | 긴 셀이 많은 표는 좁은 레이아웃에 안 맞아 컬럼을 빼야 함 (★ README 도그푸딩) |
| H3/H4 하위 제목 | `section`은 `subTitle`까지 — 제목+설명 있는 하위 섹션 표현 약함 |
| 코드 구문 강조 | `code` 블록은 단색 모노스페이스(syntax highlight 없음) |
| ~~이미지/다이어그램~~ | ✅ **mermaid 블록으로 해결**(DSL→SVG, securityLevel strict). 정적 래스터 이미지는 여전히 비목표(보안) |
