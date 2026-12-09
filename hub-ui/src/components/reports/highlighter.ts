// 리포트 code 블록 강조기(2026-10-29) — blocks.tsx 가 import() 로만 싣는다(따로 떨어진 묶음 · 처음 화면에 안 실린다). 규칙 = ./codeHighlight 머리.
// lowlight 는 highlight.js 의 결과를 HTML 문자열이 아닌 hast 나무로 준다 → 여기서 React 노드로 바꾼다(span + 허용한 class 만 · 그 밖은 글만).
import { createElement, Fragment, type ReactNode } from 'react';
import { createLowlight } from 'lowlight';
import type { ElementContent, RootContent } from 'hast';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import glsl from 'highlight.js/lib/languages/glsl';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const lowlight = createLowlight({
  bash,
  c,
  cpp,
  css,
  diff,
  dockerfile,
  glsl,
  go,
  ini,
  javascript,
  json,
  markdown,
  powershell,
  python,
  rust,
  shell,
  sql,
  typescript,
  xml,
  yaml,
});

/** 실은 문법 이름 — codeHighlight 의 표와 맞는지 시험이 본다. */
export const LOADED_LANGS: readonly string[] = lowlight.listLanguages();

const CLASS_OK = /^[A-Za-z0-9_-]+$/;

function toReact(nodes: readonly (RootContent | ElementContent)[], prefix: string): ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${prefix}${i}`;
    if (n.type === 'text') return n.value;
    if (n.type !== 'element') return null;
    const children = toReact(n.children, `${key}.`);
    if (n.tagName !== 'span') return createElement(Fragment, { key }, children);
    const raw = n.properties?.className;
    const cls = (Array.isArray(raw) ? raw : [])
      .filter((x): x is string => typeof x === 'string' && CLASS_OK.test(x))
      .join(' ');
    return createElement('span', { key, className: cls || undefined }, children);
  });
}

/** 강조한 React 노드 — 모르는 문법 · 실패면 null(부르는 쪽은 예전 글 그대로 그린다). 글자는 바뀌지 않는다(나무의 글을 이으면 원문). */
export function highlightToReact(lang: string, code: string): ReactNode[] | null {
  try {
    if (!lowlight.registered(lang)) return null;
    return toReact(lowlight.highlight(lang, code).children, '');
  } catch {
    return null;
  }
}
