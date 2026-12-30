// A new version written as what is different from the one before: whole scenes, and whatever stands beside them. An agent that fixes one cave
// sends that cave and not the other seven scenes. What comes out is a whole document again and is checked like any other.
import { tr } from '../i18n';
import { no, type Refusal } from './refusal';
import type { ScenarioDoc } from './engine';

export interface Change {
  /** whole scenes of a game or screens of an app: one whose id is there already takes its place, any other goes to the end */
  scenes?: unknown;
  /** ids of the scenes to take out */
  remove?: unknown;
  /** what stands beside the scenes — { title, demo, cast, data, … } — each as a whole; null takes it out */
  set?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Where a document keeps its scenes */
export const placesKey = (doc: Pick<ScenarioDoc, 'kind'>): 'scenes' | 'screens' => (doc.kind === 'game' ? 'scenes' : 'screens');

/** The document with the change in it. `base` is a version that was saved, the change is whatever came in: only as much of it is looked at here
 *  as it takes to put it in the right place. */
export function applyChange(base: ScenarioDoc, change: Change): { ok: true; doc: Record<string, unknown> } | Refusal {
  const key = placesKey(base);
  const places: Record<string, unknown>[] = (base as unknown as Record<string, Record<string, unknown>[]>)[key].slice();
  const at = (id: unknown) => places.findIndex((p) => p.id === id);

  const remove = change.remove ?? [];
  if (!Array.isArray(remove)) return no(400, 'invalid_change', tr`remove_scenes 는 뺄 장면의 id 를 적은 배열입니다.`);
  for (const id of remove) {
    if (at(id) < 0) return no(404, 'scene_not_found', tr`이 시나리오에 장면 "${String(id).slice(0, 60)}" 이 없습니다.`, { scenes: places.map((p) => p.id) });
    places.splice(at(id), 1);
  }

  const scenes = change.scenes ?? [];
  if (!Array.isArray(scenes) || !scenes.every((s) => isObject(s) && typeof s.id === 'string'))
    return no(400, 'invalid_change', tr`scenes 는 장면(웹앱은 화면)을 통째로 적은 배열입니다 — 장면마다 id 가 있어야 합니다.`);
  for (const s of scenes) {
    if (remove.includes(s.id)) return no(400, 'invalid_change', tr`장면 "${s.id}" 이 scenes 와 remove_scenes 에 함께 있습니다.`);
    if (at(s.id) < 0) places.push(s);
    else places[at(s.id)] = s;
  }

  const set = change.set ?? {};
  if (!isObject(set)) return no(400, 'invalid_change', tr`set 은 장면 밖의 칸을 적은 객체입니다 — 예: { "title": "새 제목", "demo": ["tap start"] }.`);
  const own = ['kind', 'scenes', 'screens'].find((k) => Object.hasOwn(set, k));
  if (own) return no(400, 'invalid_change', own === 'kind' ? tr`종류(kind)는 바꿀 수 없습니다 — 새 이름으로 만듭니다.` : tr`장면은 set 이 아니라 scenes 와 remove_scenes 로 고칩니다.`);

  const all = Object.entries({ ...base, ...set }).filter(([, v]) => v !== null);
  return { ok: true, doc: Object.fromEntries(all.map(([k, v]) => [k, k === key ? places : v])) };
}
