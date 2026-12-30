// 영어 표 — 키 = 한국어 원문(tr`…` 의 고정 부분을 자리표 {0} {1} … 로 이은 글) · 값 = 영어 틀(같은 자리표) 또는 (자리 값들) => 글(복수형 등).
// 영역(파일)마다 표 하나 — 고르는 기준 = 그 글이 있는 src 폴더(같은 원문이 여러 곳에 있으면 한 영역에만 · 겹치면 시험이 잡는다).
// 용어 = test/i18n-exp/translate-guide.md(툴 설명 초안 · 대시보드 사전과 같은 말) · ⛔ 한글 · NFKC 로 바뀌는 글자(… ① 전각) 금지.
// 빠진 키 보기 = npx tsx scripts/i18n-msgs.ts missing [src/<폴더>] · 검사 = check(test/i18n-msgs.test.ts 와 같은 판정).
import { mcp } from './mcp';
import { messaging } from './messaging';
import { common } from './common';
import { tools } from './tools';
import { agents } from './agents';
import { context } from './context';
import { entries } from './entries';
import { reports } from './reports';
import { reportCatalog } from './reportCatalog';
import { guides } from './guides';
import { tech } from './tech';
import { files } from './files';
import { machines } from './machines';
import { rest } from './rest';
import { auth } from './auth';
import { search } from './search';
import { scripts } from './scripts';
import { kanban } from './kanban';
import { scenarios } from './scenarios';

export type Msg = string | ((...args: (string | number)[]) => string);
export type Msgs = Readonly<Record<string, Msg>>;

/** 영역 → 표(시험이 영역끼리 겹치는 키를 잡는다) */
export const EN_AREAS: Readonly<Record<string, Msgs>> = { mcp, messaging, common, tools, agents, context, entries, reports, reportCatalog, guides, tech, files, machines, rest, auth, search, scripts, kanban, scenarios };

/** 모든 영역을 합친 표(원형 없는 객체 — 키가 __proto__ 여도 안전) */
export const EN_MSGS: Msgs = Object.assign(Object.create(null) as Record<string, Msg>, ...Object.values(EN_AREAS));
