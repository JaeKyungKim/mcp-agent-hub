// The category list for the Tech tab's taxonomy panel (GET /api/tech/categories) — kept apart from the panel
// (TaxonomyManager.tsx) so the node tests can load it without JSX.
import axios from 'axios';

export type Cat = { category: string; count: number; title: string | null };

/** The category list, sorted — or 'failed' when it cannot be read (#3780 D-6: a read failure used to look like "no categories"). */
export const fetchCats = (): Promise<Cat[] | 'failed'> =>
  axios
    .get<{ data: Cat[] }>('/api/tech/categories')
    .then(({ data }) => [...data.data].sort((a, b) => a.category.localeCompare(b.category)))
    .catch(() => 'failed' as const);
