// Categories · templates (GET /reports/templates) — loaded once per language and kept in the module (no polling). The text is in
// the request language (Accept-Language), so each language has its own copy (langCache.ts · useStatusCatalog the same).
import { useEffect, useState } from 'react';
import axios from 'axios';
import type { TemplateCatalog } from './categoryView';
import { useLang } from '../../i18n/useLang';
import { loadForLang, newLangCache } from './langCache';

const cache = newLangCache<TemplateCatalog>();

export function useTemplateCatalog(): TemplateCatalog | null {
  const lang = useLang();
  const [cat, setCat] = useState<TemplateCatalog | null>(cache.done.get(lang) ?? null);
  useEffect(() => {
    // A language switch redraws the whole screen (LangRoot key), so the useState above starts from that language's copy.
    if (cache.done.has(lang)) return;
    let alive = true;
    loadForLang(cache, lang, () => axios.get<TemplateCatalog>('/api/reports/templates').then((r) => r.data))
      .then((c) => alive && setCat(c))
      .catch(() => {
        // loadForLang forgot the failed load — the next mount tries again
      });
    return () => {
      alive = false;
    };
  }, [lang]);
  return cat;
}
