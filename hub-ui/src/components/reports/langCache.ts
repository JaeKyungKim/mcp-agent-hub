// One load per language for the report catalogs (status states · templates) — the hub writes their labels in the request
// language (Accept-Language), so each language keeps its own copy. Before #3780 D-2 the status table kept one copy for every
// language and still showed the old language after a switch.
export type LangCache<T> = { done: Map<string, T>; loading: Map<string, Promise<T>> };

export function newLangCache<T>(): LangCache<T> {
  return { done: new Map(), loading: new Map() };
}

/** The copy for `lang`: the cached one, the load already under way, or a new load. A failed load is forgotten (the next call tries again). */
export function loadForLang<T>(c: LangCache<T>, lang: string, load: () => Promise<T>): Promise<T> {
  const hit = c.done.get(lang);
  if (hit !== undefined) return Promise.resolve(hit);
  let p = c.loading.get(lang);
  if (!p) {
    p = load().then(
      (v) => {
        c.done.set(lang, v);
        c.loading.delete(lang);
        return v;
      },
      (e: unknown) => {
        c.loading.delete(lang);
        throw e;
      },
    );
    c.loading.set(lang, p);
  }
  return p;
}
