// What the panel beside a running scenario shows: hearts, what the hero carries and the enemies left — or the values of an app, called by the
// names the agent gave them.
import { countdowns, nameOf } from './game';
import { commas } from './values';
import { tell, type Lang } from './words';
import type { AppDoc, AppState, GameDoc, GameState, Row, Value } from './types';

export interface StatusLine {
  key: string;
  name: string;
  value: string;
}

/** Without `names` an app shows this many of its values */
const UNNAMED = 6;

const word = (v: Value | Row[] | undefined, lang: Lang): string => {
  if (Array.isArray(v)) return tell(['items', v.length], lang);
  if (typeof v === 'boolean') return tell([v ? 'yes' : 'no'], lang);
  return String(v ?? '');
};

export function gameStatus(doc: GameDoc, st: GameState, lang: Lang = 'ko'): StatusLine[] {
  const carried = Object.keys(doc.has ?? {}).map((k): StatusLine => {
    const v = st.has[k];
    return { key: k, name: nameOf(doc, k), value: typeof v === 'number' ? commas(v) : tell([v ? 'there' : 'notThere'], lang) };
  });
  return [
    { key: ':hearts', name: tell(['hearts'], lang), value: `${st.hero.hp} / ${st.hero.max}` },
    ...countdowns(st).map(({ text, secs }, i): StatusLine => ({ key: `:wait-${i + 1}`, name: text, value: tell(['secsLeft', secs], lang) })),
    ...carried,
    { key: ':foes', name: tell(['foesLeft'], lang), value: String(st.foes.length) },
  ];
}

export function appStatus(doc: AppDoc, st: AppState, lang: Lang = 'ko'): StatusLine[] {
  const names = doc.names ?? {};
  const keys = Object.keys(names).length ? Object.keys(names) : Object.keys(doc.data ?? {}).slice(0, UNNAMED);
  return keys.map((key) => {
    const n = names[key];
    const v = st.data[key];
    const said = typeof n === 'object' && !Array.isArray(v) && n.values && Object.hasOwn(n.values, String(v)) ? n.values[String(v)] : undefined;
    return { key, name: typeof n === 'object' ? n.name : (n ?? key), value: said ?? word(v, lang) };
  });
}
