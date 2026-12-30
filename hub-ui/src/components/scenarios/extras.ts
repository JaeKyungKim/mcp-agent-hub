// What the hub says about an open scenario besides its document — for whatever is drawn of it, however deep inside. Given once: by the open
// scenario (ScenarioScreen.tsx) and by every picture of the list (ScenarioList.tsx).
import { createContext } from 'react';
import type { HubScenarioCard, ScenarioDetail } from './wire';

export interface Extras {
  /** how large the pictures of an app were uploaded, by their numbers in the image store */
  pictures: ScenarioDetail['version']['pictures'];
  /** the part of the story that comes after this one */
  next: HubScenarioCard | null;
}
export const NO_EXTRAS: Extras = { pictures: {}, next: null };
export const Extras = createContext(NO_EXTRAS);
