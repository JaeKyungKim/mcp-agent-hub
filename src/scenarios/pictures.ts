// The pictures of the hub's image store that scenarios are drawn with: the PNG sheets of objects, and what an app shows. A document holds their
// numbers only, so whether they are there and how large they are is looked up here — for a refusal, for the page and for the words agents read.
import { inArray } from 'drizzle-orm';
import { db } from '../db';
import { reportImages } from '../db/schema';
import { tr } from '../i18n';
import { picturesIn, type ScenarioDoc } from './engine';

export interface PictureFacts {
  mime: string;
  width: number;
  height: number;
}

/** Those of these numbers that the hub has */
export function picturesHere(ids: string[]): Map<string, PictureFacts> {
  if (!ids.length) return new Map();
  const rows = db
    .select({ id: reportImages.id, mime: reportImages.mime, width: reportImages.width, height: reportImages.height })
    .from(reportImages)
    .where(inArray(reportImages.id, [...new Set(ids)]))
    .all();
  return new Map(rows.map(({ id, ...facts }) => [id, facts]));
}

/** What an agent is told of a number that nobody has uploaded a picture under · `at` = where it is written */
export const pictureMissing = (at: string, id: string): string => tr`${at}: 허브에 없는 이미지 "${id}" — 먼저 POST /images 로 올리고 받은 image_id 를 적는다`;

/** number → points across and down */
export type Sizes = Record<string, [number, number]>;
/** The pictures an app shows, as large as they were uploaded. A game has none: its objects are cut from sheets. */
export function sizesOf(doc: ScenarioDoc): Sizes {
  if (doc.kind !== 'app') return {};
  return Object.fromEntries([...picturesHere(picturesIn(doc).map((p) => p.image))].map(([id, { width, height }]) => [id, [width, height]]));
}
