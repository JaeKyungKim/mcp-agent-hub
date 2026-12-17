// Whether the section menu on the left of a report is folded away — remembered in this browser, for every report.
import { loadFlag, saveFlag } from '../../util/rememberedFlag';

const KEY = 'mcphub.reports.navFolded';
/** Below this width the menu (240px) takes too much of the report — folded until the user opens it */
export const NARROW_PX = 640;

type Store = Parameters<typeof loadFlag>[2];
/** The user's last choice · without one, folded only on a narrow screen */
export const loadNavFolded = (width: number, store?: Store): boolean => loadFlag(KEY, width < NARROW_PX, store);
export const saveNavFolded = (folded: boolean, store?: Store): void => saveFlag(KEY, folded, store);
