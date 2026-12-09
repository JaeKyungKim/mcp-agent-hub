// 짧은 라벨(절 제목 · subTitle · 카드 제목 · 표 머리 · 리포트 제목 …) 전용 렌더러 — `코드` 와 **굵게** 두 가지만 읽는다.
//
// 왜 <Md> 가 아닌가(B14 · 2026-10-20 라이브 최신본 478 읽기 전용 실측): 라벨 칸은 평문으로 그려 와서 에이전트가 넣은
// 백틱 · ** 가 글자 그대로 보였다(48 리포트 137곳). 그런데 같은 칸들을 <Md>(react-markdown 전체)로 바꾸면 줄 문법이
// 먹힌다 — "1. touchAgent" 47곳은 번호 목록으로 읽혀 번호가 사라지고, "+ 결정" · "> 99%" 는 앞 글자가 사라지고,
// "Option<TwinEntity>" 는 HTML 로 읽혀 skipHtml 이 지운다. 그래서 라벨은 줄 문법 · HTML · 링크 · 밑줄 · 별 하나를
// 읽지 않고 두 가지만 읽는다. 짝이 없으면 글자 그대로.
//
// 안전: 글은 JSX 텍스트로만 나간다(자동 이스케이프 · innerHTML 없음) — 만드는 요소는 <strong> · <code> 뿐이다.
//
// 모양: 마크업이 없으면 **글 그대로**(예전과 바이트까지 같다) · 있으면 <span class="lbl"> 하나로 감싼다 — 라벨 자리 중
// flex 상자(.sub-title · 목차 nav a)는 자식마다 간격을 넣어서, 글 · <code> · 글 조각이 따로 놓이면 사이가 벌어진다.
import type { ReactNode } from 'react';
import { labelParts } from './labelParts';

/** codeClassName — 리포트 밖(Tailwind 화면)에서 코드 조각 모양을 줄 때 · 리포트 안은 .report-root .lbl code(reportCss) */
export default function Label({ children, codeClassName = 'lbl-code' }: { children: string; codeClassName?: string }) {
  const parts = labelParts(children);
  if (parts.every((p) => p.kind === 'text')) return <>{children}</>; // 빈 글도 여기(감싸지 않는다)
  const code = (text: string, key: number): ReactNode => (
    <code className={codeClassName} key={key}>
      {text}
    </code>
  );
  return (
    <span className="lbl">
      {parts.map((p, i) =>
        p.kind === 'text' ? (
          p.text
        ) : p.kind === 'code' ? (
          code(p.text, i)
        ) : (
          <strong key={i}>{p.parts.map((q, j) => (q.kind === 'code' ? code(q.text, j) : q.text))}</strong>
        ),
      )}
    </span>
  );
}
