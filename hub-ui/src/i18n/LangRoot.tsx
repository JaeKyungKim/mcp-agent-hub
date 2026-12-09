// 언어가 바뀌면 화면 전체를 새로 그린다(key) — 그릴 때 읽는 글 · useMemo 에 남은 옛 글 · 머리줄 문구까지 새 언어로.
// 탭(주소 #/<탭>)과 고른 워크스페이스(전역 저장소)는 그대로 · 화면 안의 펼침 · 입력 중인 글은 처음으로(언어를 바꾸는 일은 드물다).
import { Fragment, type ReactNode } from 'react';
import { useLang } from './useLang';

export function LangRoot({ children }: { children: ReactNode }) {
  const l = useLang();
  return <Fragment key={l}>{children}</Fragment>;
}
