// 돌연변이 묶음의 꼴(#1117 ⑧) — 묶음 = 이 폴더의 <이름>.ts 하나(default export) · 실행기 = scripts/mutate.ts ·
// 목록이 낡지 않았는지(바꿀 글이 원본에 정확히 한 번)는 npm test 의 test/mutations-catalog.test.ts 가 늘 본다.

export interface MutationEdit {
  /** 저장소 기준 경로(슬래시) */
  file: string;
  /** 바꿀 글 — 원본(줄바꿈을 LF 로 맞춘 뒤)에 **정확히 한 번** 있어야 한다 · 정규식이면 맞는 곳이 정확히 하나 */
  from: string | RegExp;
  /** 넣을 글 — 글자 그대로 넣는다($& · $1 같은 바꾸기 패턴으로 읽지 않는다) */
  to: string;
}

export interface Mutation {
  /** 묶음 안에서 겹치지 않는 짧은 이름(M1 · L3 …) */
  id: string;
  /** 무엇을 망가뜨리나 — 한 줄 */
  name: string;
  edits: MutationEdit[];
  /** 이 돌연변이만 다른 시험으로 볼 때(없으면 묶음의 tests) */
  tests?: string[];
  /** 실패한 시험 이름이 이 정규식마다 하나 이상 맞아야 "잡음"(없으면 시험이 실패했는지만 본다) */
  expect?: RegExp[];
}

export interface MutationBundle {
  /** 무엇을 지키는 시험인가 — 한 줄 */
  about: string;
  /** 돌연변이마다 돌릴 시험 파일(저장소 기준) */
  tests: string[];
  mutations: Mutation[];
}
