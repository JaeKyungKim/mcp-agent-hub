// Dark or light, for the reports that have both grounds (the "brief" look) — remembered in this browser, for all of them.
import { loadFlag, saveFlag } from '../../util/rememberedFlag';

/** The brief look has two grounds — it opens dark */
export type ReportScheme = 'dark' | 'light';

const KEY = 'mcphub.reports.light';

type Store = Parameters<typeof loadFlag>[2];
export const loadScheme = (store?: Store): ReportScheme => (loadFlag(KEY, false, store) ? 'light' : 'dark');
export const saveScheme = (scheme: ReportScheme, store?: Store): void => saveFlag(KEY, scheme === 'light', store);
