// What the hub says about an open scenario besides its document — for whatever is drawn of it, however deep inside. Given once: by the open
// scenario (ScenarioScreen.tsx) and by every picture of the list (ScenarioList.tsx).
import { createContext } from 'react';
import type { ScenarioDetail } from './wire';

export interface Extras {
  /** how large the pictures of an app were uploaded, by their numbers in the image store */
  pictures: ScenarioDetail['version']['pictures'];
}
export const NO_EXTRAS: Extras = { pictures: {} };
export const Extras = createContext(NO_EXTRAS);
