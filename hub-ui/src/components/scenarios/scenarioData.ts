// What the Scenarios tab asks the hub (wire.ts). The list and the open scenario follow the change events (usePolledResource); the documents that
// the pictures of the list are drawn from are read once — a version never changes.
import axios from 'axios';
import { imageUrl } from '../kanban/kanbanView';
import type { CaptureReply, CaptureRequest, ScenarioCard, ScenarioDetail } from './wire';

/** One scenario with one of its versions · `origins` = who drew each object and what they made it from, where the hub tells */
export type Detail = ScenarioDetail & { version: { origins?: Record<string, { agent: string; source: string | null }> } };

const base = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}/scenarios`;
export const listUrl = (workspace: string, archived: boolean): string => `${base(workspace)}${archived ? '?archived=1' : ''}`;
export const scenarioUrl = (workspace: string, name: string, version: number | null): string => `${base(workspace)}/${name}${version === null ? '' : `?version=${version}`}`;
/** The address of an uploaded PNG in the hub's image store */
export const hubSheet = imageUrl;

const KEEP = 40;
const kept = new Map<string, Promise<ScenarioDetail>>();
/** One version of a scenario. The last few stay here, so that coming back to the list does not ask again. */
export function versionOf(workspace: string, name: string, version: number): Promise<ScenarioDetail> {
  const url = scenarioUrl(workspace, name, version);
  const have = kept.get(url);
  if (have) {
    kept.delete(url);
    kept.set(url, have);
    return have;
  }
  const ask = axios.get<ScenarioDetail>(url).then((r) => r.data);
  kept.set(url, ask);
  ask.catch(() => kept.delete(url));
  for (const old of kept.keys()) {
    if (kept.size <= KEEP) break;
    kept.delete(old);
  }
  return ask;
}

/** Keeps a moment at the hub, as one of its files */
export async function sendCapture(workspace: string, name: string, body: CaptureRequest): Promise<CaptureReply> {
  return (await axios.post<CaptureReply>(`${base(workspace)}/${name}/captures`, body)).data;
}

export async function setArchived(workspace: string, name: string, archived: boolean): Promise<ScenarioCard> {
  const r = await axios.post<{ scenario: ScenarioCard }>(`${base(workspace)}/${name}/archive`, { archived });
  return r.data.scenario;
}
