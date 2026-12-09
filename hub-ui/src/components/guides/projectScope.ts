import type { GuideMeta } from './GuideTree';

// Project scoping helpers for the Guides tab (kept out of the component files so
// react-refresh/only-export-components stays clean). ALL_PROJECTS is the sentinel for the
// cross-project "전체" view; projectKey maps a guide to its project bucket (null → unassigned).
export const ALL_PROJECTS = '__all__';
const UNASSIGNED = '(unassigned)';

export function projectKey(g: GuideMeta): string {
  return g.project ?? UNASSIGNED;
}

// A project row (GET /workspaces/:ws/projects) — the authoritative project list, so the
// Project layer shows projects even before they have any feature guides.
export interface ProjectMeta {
  id: string;
  name: string;
  role: string | null;
  laptop: string | null;
}
