// 글 안에 요소 끼우기 — 사전 글의 `{이름}` 자리에 React 요소를 넣는다(언어마다 자리 순서가 달라도 된다).
//   rich('총 {n}개', { n: <b>3</b> }) → 총 <b>3</b>개
// 사전 글은 그대로 글자다(HTML 로 읽지 않는다 · dangerouslySetInnerHTML 없음). 모르는 자리표는 글자 그대로 둔다.
import { createElement, Fragment, type ReactNode } from 'react';

const SLOT = /\{(\w+)\}/;

export function rich(template: string, slots: Record<string, ReactNode>): ReactNode {
  const parts = template.split(SLOT); // 홀수 칸 = 자리표 이름
  const out: ReactNode[] = [];
  parts.forEach((p, i) => {
    if (i % 2 === 0) {
      if (p) out.push(p);
    } else out.push(Object.hasOwn(slots, p) ? slots[p] : `{${p}}`);
  });
  return createElement(Fragment, null, ...out);
}
