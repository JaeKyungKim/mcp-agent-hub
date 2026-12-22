// Workspace picker — pure helpers (kanban plan v4 · M10): the rows of the picker in the top bar of the Flow and Kanban tabs,
// what a search shows, what is folded and how the keys move. The component is WorkspacePicker.tsx.
//
// Kanban mode counts boards and cards waiting for a person per workspace (from GET /kanban/boards); workspaces without a board
// fold under one line unless a search is typed. Flow mode lists every workspace by name.

export type PickerMode = 'flow' | 'kanban';

/** What the picker needs from a board of GET /kanban/boards */
export interface PickerBoard {
  workspace: string;
  archived: boolean;
  counts: { review: number };
  stalledCount: number;
}

export interface PickerRow {
  id: string;
  /** open boards */
  boards: number;
  /** cards in review on those boards */
  review: number;
  /** stalled cards on those boards */
  stalled: number;
}

/** One row per workspace, by name — counts from the open boards (archived boards are read only and do not count). */
export function pickerRows(workspaces: readonly string[], boards: readonly PickerBoard[] | null): PickerRow[] {
  const by = new Map<string, PickerRow>(workspaces.map((id) => [id, { id, boards: 0, review: 0, stalled: 0 }]));
  for (const b of boards ?? []) {
    if (b.archived) continue;
    const r = by.get(b.workspace) ?? { id: b.workspace, boards: 0, review: 0, stalled: 0 };
    r.boards += 1;
    r.review += b.counts.review;
    r.stalled += b.stalledCount;
    by.set(b.workspace, r);
  }
  return [...by.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Totals of the "every workspace" row */
export function totalsOf(rows: readonly PickerRow[]): { boards: number; review: number } {
  return rows.reduce((t, r) => ({ boards: t.boards + r.boards, review: t.review + r.review }), { boards: 0, review: 0 });
}

/**
 * What the list shows: a search (any part of the name, any case) shows every match; without one, kanban mode folds the
 * workspaces that have no board.
 */
export function splitRows(rows: readonly PickerRow[], query: string, mode: PickerMode): { shown: PickerRow[]; folded: PickerRow[] } {
  const q = query.trim().toLowerCase();
  const hits = q ? rows.filter((r) => r.id.toLowerCase().includes(q)) : [...rows];
  if (mode === 'flow' || q) return { shown: hits, folded: [] };
  return { shown: hits.filter((r) => r.boards > 0), folded: hits.filter((r) => r.boards === 0) };
}

/** ↑ ↓ move the active option and wrap around; an empty list has none (-1). */
export function moveActive(index: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  if (index < 0) return delta > 0 ? 0 : length - 1;
  return (((index + delta) % length) + length) % length;
}

/** The options in list order: "every workspace" (null · Kanban, no search) · the shown rows · the folded rows once unfolded. */
export function pickerOptions(rows: readonly PickerRow[], query: string, mode: PickerMode, unfold: boolean): (PickerRow | null)[] {
  const { shown, folded } = splitRows(rows, query, mode);
  const withAll = mode === 'kanban' && !query.trim();
  return [...(withAll ? [null] : []), ...shown, ...(unfold ? folded : [])];
}
