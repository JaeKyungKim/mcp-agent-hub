// 대분류 · 템플릿 표(GET /reports/templates) 받기 — 한 번 받아 모듈에 둔다(폴링하지 않는다 · useStatusCatalog 와 같은 결).
// 글은 요청 언어(Accept-Language)라 언어마다 따로 둔다(키 = 그때 언어 · 언어를 바꾸면 LangRoot 가 다시 그려 그 언어로 받는다).
import { useEffect, useState } from 'react';
import axios from 'axios';
import type { TemplateCatalog } from './categoryView';
import { useLang } from '../../i18n/useLang';

const cache = new Map<string, TemplateCatalog>();
const loading = new Map<string, Promise<TemplateCatalog>>();

export function useTemplateCatalog(): TemplateCatalog | null {
  const lang = useLang();
  const [cat, setCat] = useState<TemplateCatalog | null>(cache.get(lang) ?? null);
  useEffect(() => {
    // 언어를 바꾸면 LangRoot 가 화면 전체를 새로 그린다(key) — 그때 위 useState 가 그 언어의 캐시로 시작한다(여기서 setState 하지 않는다)
    if (cache.has(lang)) return;
    let alive = true;
    let p = loading.get(lang);
    if (!p) {
      p = axios.get<TemplateCatalog>('/api/reports/templates').then((r) => {
        cache.set(lang, r.data);
        return r.data;
      });
      loading.set(lang, p);
    }
    p.then((c) => alive && setCat(c)).catch(() => {
      loading.delete(lang); // 다음 마운트에 다시 시도
    });
    return () => {
      alive = false;
    };
  }, [lang]);
  return cat;
}
