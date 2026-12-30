// What the hub and the dashboard tell each other about scenarios (REST). The routes answer with these types and the pages read them,
// so a change here is a change for both sides.
//
//   GET  /scenarios[?archived=1]                          → HubScenarios      every workspace in one list — what the tab and the picker read
//   GET  /workspaces/:ws/scenarios[?archived=1]           → ScenarioList      archived=1 adds the archived ones, after the others
//   GET  /workspaces/:ws/scenarios/:name[?version=<n>]    → ScenarioDetail    the newest version unless one is asked for
//   POST /workspaces/:ws/scenarios/:name/archive          { archived: boolean } → { scenario: ScenarioCard }
//   POST /workspaces/:ws/scenarios/:name/captures         CaptureRequest → 201 CaptureReply
//
// A refusal is { error, message } with its status: scenario_not_found · version_not_found (404), invalid_capture (400), capture_too_large (413).
// These are a person's addresses. An agent writes and reads through its tools; both call the same functions of ./store.
import type { AppState, GameState, LookObject, Note, ScenarioDoc, Series } from './engine';

/** Unique in a workspace, part of the address: small letters, digits and "-", 2 to 60 of them, a letter or digit at both ends */
export const SCENARIO_NAME = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])$/;

/** The most a capture may weigh as it is sent: picture and state together. The page looks before it sends — where the hub stops reading halfway, a
 *  browser gets a broken connection and not capture_too_large. */
export const CAPTURE_MAX_BYTES = 8 * 1024 * 1024;

/** How the demo went when the hub played it at saving — the engine's Rehearsal without its log */
export type DemoResult = { seen: string[]; secs: number } & (
  | { ok: true; hearts?: number; taps?: number }
  | { ok: false; at: number; cmd: string | null; why: Note }
);

/** One line of the list. Everything about the content is that of the newest version. */
export interface ScenarioCard {
  name: string;
  kind: 'game' | 'app';
  /** an app's frame */
  device?: 'hub' | 'phone' | 'window';
  title: string;
  about?: string;
  /** one of several scenarios that belong together: the name they share, and which of them it is */
  series?: Series;
  version: number;
  /** who wrote the newest version */
  agent: string;
  /** how many scenes or screens it has, and how many objects it uses */
  places: number;
  objects: number;
  /** null = it has no demo */
  demo: DemoResult | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface ScenarioList {
  /** newest change first */
  scenarios: ScenarioCard[];
  /** how many are archived, whether or not they are in the list */
  archived: number;
}

/** A line of the list of every workspace: a name is unique only in its own */
export interface HubScenarioCard extends ScenarioCard {
  workspace: string;
}

/** The same list for the whole hub: in the same order, whatever the workspace */
export interface HubScenarios extends ScenarioList {
  scenarios: HubScenarioCard[];
}

/** A line of the version list */
export interface VersionLine {
  number: number;
  agent: string;
  note: string | null;
  createdAt: string;
  /** null = no demo */
  demoOk: boolean | null;
}

export interface ScenarioDetail {
  scenario: ScenarioCard;
  version: Omit<VersionLine, 'demoOk'> & {
    doc: ScenarioDoc;
    /** the objects this version uses, as they were when it was saved */
    objects: LookObject[];
    /** the name of each of these objects → who put it there, and where the drawing comes from when that was said */
    origins: Record<string, { agent: string; source: string | null }>;
    /** the names nobody has drawn yet — shown as a box with the name in it */
    missing: string[];
    /** the pictures an app shows, by their numbers in the hub's image store: points across and down, as they were uploaded */
    pictures: Record<string, [width: number, height: number]>;
    demo: DemoResult | null;
  };
  /** newest first */
  versions: VersionLine[];
}

/** The moment a person captured. What they typed into an app is in `state`, so the page shows it before it is sent. */
export interface CaptureRequest {
  version: number;
  /** the scene or screen */
  place: string;
  state: GameState | AppState;
  /** a PNG in base64, without the "data:" in front — null where the browser cannot make one; the moment is kept all the same */
  png: string | null;
}

export interface CaptureReply {
  /** the number a person tells the agent: a hub file, the picture or else the moment as JSON */
  fileId: string;
  fileName: string;
  version: number;
  place: string;
  createdAt: string;
}
