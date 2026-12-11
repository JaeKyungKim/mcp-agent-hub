// The report status table (GET /reports/status-states) — fixed between hub deploys, so it is loaded once per language and kept
// in the module (no polling · the same shape as useTemplateCatalog). Its labels follow the request language (#3780 D-2).
import { useEffect, useState } from 'react';
import axios from 'axios';
import type { StatusCatalog } from './statusView';
import { useLang } from '../../i18n/useLang';
import { loadForLang, newLangCache } from './langCache';

const cache = newLangCache<StatusCatalog>();

export function useStatusCatalog(): StatusCatalog | null {
  const lang = useLang();
  const [cat, setCat] = useState<StatusCatalog | null>(cache.done.get(lang) ?? null);
  useEffect(() => {
    // A language switch redraws the whole screen (LangRoot key), so the useState above starts from that language's copy.
    if (cache.done.has(lang)) return;
    let alive = true;
    loadForLang(cache, lang, () => axios.get<StatusCatalog>('/api/reports/status-states').then((r) => r.data))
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
