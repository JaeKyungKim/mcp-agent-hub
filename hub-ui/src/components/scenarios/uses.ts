// What a person can use in a game, as its button shows it: how often, how long it still rests, what is missing for it. The engine says what can be
// used (usesNow); here are the numbers and the words. GamePlay.tsx draws the buttons.
import { t } from '../../i18n';
import { fmtNum } from '../../i18n/format';
import { usesNow, type GameDoc, type GameState } from './engine';

export interface UseNow {
  id: string;
  label: string;
  /** pressing it does something now */
  ready: boolean;
  /** drawn faint: it cannot be used — but not for the moment in which only the scene changes */
  faint: boolean;
  /** how often what the hero carries is enough for it · null = it uses nothing up */
  times: number | null;
  /** whole seconds until it can be used again */
  rest: number;
  /** what is not as it needs it */
  lacks: string[];
}

const needsOf = (doc: GameDoc, id: string) => doc.use?.find((u) => u.id === id)?.needs ?? {};

/** In the order they are written. Without words, so that a run can tell when a button looks different (gameRun.ts). */
export const usesOf = (doc: GameDoc, st: GameState): UseNow[] =>
  usesNow(doc, st).map((u) => {
    const enough = Object.entries(needsOf(doc, u.id)).flatMap(([k, n]) => (typeof n === 'number' ? [Math.floor(Number(st.has[k] ?? 0) / n)] : []));
    return {
      ...u,
      faint: u.rest > 0 || u.lacks.length > 0 || st.say !== null || st.over !== null,
      times: enough.length ? Math.min(...enough) : null,
      rest: Math.ceil(u.rest),
    };
  });

export interface UseWords {
  /** "×2" */
  times: string;
  /** why it cannot be used now, where there is room for a line */
  note: string;
  /** what matters most now, where there is room for a few letters */
  brief: string;
  /** all of it, for someone who does not see the button */
  all: string;
}

export function wordsOf(doc: GameDoc, u: UseNow): UseWords {
  const L = t().scenarios.play;
  const needs = needsOf(doc, u.id);
  const nameOf = (k: string) => doc.names?.[k] ?? k;
  // short only where nothing is left away: whoever has 12,440 of 12,490 would read 12.4K twice and wonder
  const many = (n: number) => (L.times(n) === L.times(n - 1) ? `×${fmtNum(n)}` : L.times(n));
  const missing = u.lacks.filter((k) => needs[k] !== false).map((k) => (Number(needs[k]) > 1 ? `${nameOf(k)} ${many(Number(needs[k]))}` : nameOf(k)));
  // `false` = it works only while that is not carried
  const why = [missing.length > 0 && L.needs(missing.join(' · ')), ...u.lacks.filter((k) => needs[k] === false).map((k) => L.without(nameOf(k)))].filter(Boolean).join(' · ');
  const times = u.times === null ? '' : L.times(u.times);
  const rests = u.rest > 0 && L.restsFor(u.rest);
  const join = (by: string, ...all: (string | false)[]) => all.filter(Boolean).join(by);
  return {
    times,
    note: join(' · ', rests, why),
    brief: u.rest > 0 ? join(' · ', u.times ? times : '', t().scenarios.panel.secs(String(u.rest))) : why || times,
    all: join(', ', u.label, u.times ? L.usable(u.times) : '', rests, why),
  };
}
