// The map of a scenario: which scene leads where and what takes you there — worked out from the document, never written by the agent.
import { everyStep } from './steps';
import type { AppDoc, GameDoc, Part, ScenarioDoc, Side } from './types';
import type { Note } from './words';

export interface Link {
  from: string;
  to: string;
  /** what takes you there: a door, a side, or the words of the part that is pressed */
  by: Note;
  /** you can come back the same way */
  both: boolean;
}

export const startOf = (doc: ScenarioDoc): string => (doc.kind === 'game' ? doc.start.scene : doc.start);
export const placesOf = (doc: ScenarioDoc): { id: string; name?: string; about?: string }[] => (doc.kind === 'game' ? doc.scenes : doc.screens);

/** One line for each pair of scenes */
export function links(doc: ScenarioDoc): Link[] {
  const out: Link[] = [];
  const add = (from: string, to: string, by: Note) => {
    if (from === to) return;
    const back = out.find((l) => l.from === to && l.to === from);
    if (back) back.both = true;
    else if (!out.some((l) => l.from === from && l.to === to)) out.push({ from, to, by, both: false });
  };
  if (doc.kind === 'game') gameLinks(doc, add);
  else appLinks(doc, add);
  return out;
}

type Add = (from: string, to: string, by: Note) => void;

function gameLinks(doc: GameDoc, add: Add): void {
  for (const s of doc.scenes) {
    for (const d of s.doors ?? []) {
      const needs = Object.entries(d.needs ?? {}).map(([k, v]) => `${doc.names?.[k] ?? k}${typeof v === 'number' ? ` ${v}` : ''}`);
      const shut = doc.solid.includes(s.map[d.at[1]]?.[d.at[0]] ?? ' ');
      add(s.id, d.to, needs.length ? ['byLockedDoor', needs.join(' · ')] : shut ? ['byShutDoor'] : ['byDoor']);
    }
    for (const [side, to] of Object.entries(s.sides ?? {}) as [Side, string][]) add(s.id, to, ['bySide', side]);
  }
}

/** The parts that stand inside this one, without itself and without what is inside of them */
const inside = (p: Part): Part[] => [...(p.row ?? p.col ?? []), ...(p.show ? [p.show] : [])];
/** A part with everything inside it, and the pins on a picture with everything inside of those */
export const partsIn = (p: Part): Part[] => [p, ...[...inside(p), ...(p.pins ?? [])].flatMap(partsIn)];

/** What a person would call the part: its button, else its bold words, else any words. What is pinned on a picture is no name for it. */
function wordsOf(p: Part): string {
  const said = (k: Part): Part[] => [k, ...inside(k).flatMap(said)];
  const all = said(p);
  return p.button ?? all.find((k) => k.text && k.bold)?.text ?? all.find((k) => k.text)?.text ?? all.find((k) => k.tag)?.tag ?? p.id ?? '';
}

function appLinks(doc: AppDoc, add: Add): void {
  for (const s of doc.screens)
    for (const p of [s.body, ...(s.foot ? [s.foot] : []), ...(s.over ?? [])].flatMap(partsIn))
      for (const e of everyStep(p.tap)) if ('go' in e) add(s.id, e.go, ['byPart', wordsOf(p)]);
}

/** Where each scene stands on the map: columns = steps from the start, rows = the order they were found in */
export function lay(doc: ScenarioDoc): Record<string, [column: number, row: number]> {
  const all = links(doc);
  const depth = new Map([[startOf(doc), 0]]);
  for (const [id, d] of depth)
    for (const l of all) {
      const to = l.from === id ? l.to : l.both && l.to === id ? l.from : null;
      if (to !== null && !depth.has(to)) depth.set(to, d + 1);
    }
  const last = Math.max(...depth.values()) + 1;
  const rows: Record<number, number> = {};
  return Object.fromEntries(
    placesOf(doc).map((s) => {
      const x = depth.get(s.id) ?? last;
      rows[x] = (rows[x] ?? -1) + 1;
      return [s.id, [x, rows[x]]];
    }),
  );
}
