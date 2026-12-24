// The news in the dashboard build (../src/news/entries.ts) — mutations: npm run mutate -- dashboard-news
// Guards: every released version has its news, with the date of the changelog · both languages, really in that language ·
//   pictures exist for both, none is left over, and their total stays small (they ship in every package) · ids and order.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { NEWS, PUBLIC_SINCE, REPO_URL, type InBoth } from '../src/news/entries';
import { isRelease } from '../src/news/newsView';

const ROOT = new URL('../../', import.meta.url);
const IMAGES = new URL('../src/news/images/', import.meta.url);
/** All pictures together — a third of a megabyte per release with new screens leaves room for years */
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_ONE_IMAGE = 200 * 1024;
const HANGUL = /[가-힣]/;

const released = [...readFileSync(new URL('CHANGELOG.md', ROOT), 'utf8').matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm)].map((m) => ({ version: m[1], date: m[2] }));
const releases = NEWS.filter(isRelease);

/** Every text of an entry in one language, by where it stands */
function texts(lang: 'ko' | 'en'): [string, string][] {
  const out: [string, string][] = [];
  const add = (at: string, v?: InBoth<string | readonly string[]>) => {
    if (!v) return;
    const x = v[lang];
    if (typeof x === 'string') out.push([at, x]);
    else x.forEach((s, i) => out.push([`${at}[${i}]`, s]));
  };
  for (const e of NEWS) {
    add(`${e.id} title`, e.title);
    add(`${e.id} lead`, e.lead);
    e.shots?.forEach((s, i) => add(`${e.id} shot ${i}`, s.caption));
    if (isRelease(e)) {
      add(`${e.id} added`, e.added);
      add(`${e.id} changed`, e.changed);
      add(`${e.id} fixed`, e.fixed);
      add(`${e.id} todo`, e.todo);
      add(`${e.id} database`, e.database);
    } else {
      add(`${e.id} points`, e.points?.title);
      add(`${e.id} points`, e.points?.items);
      add(`${e.id} status`, e.status);
      add(`${e.id} note`, e.note);
    }
  }
  return out;
}

describe('every release has its news', () => {
  test('the changelog was really read', () => {
    assert.ok(released.length >= 7, `versions found: ${released.length}`);
  });
  test('each released version of CHANGELOG.md has one entry, on the same day', () => {
    assert.deepEqual(
      releases.map((e) => ({ version: e.version, date: e.date })),
      released,
      'write the news of a release when you prepare it (hub-ui/src/news/entries.ts)',
    );
  });
  test('the version of package.json has one too — a package never ships without its own news', () => {
    const { version } = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8')) as { version: string };
    assert.ok(releases.some((e) => e.version === version), version);
  });
  test('a release says what it brought', () => {
    for (const e of releases) assert.ok(e.added || e.changed || e.fixed, e.id);
  });
});

describe('ids and order', () => {
  test('ids are unique, fit an address and the remembered list, and a release has its version as id', () => {
    assert.equal(new Set(NEWS.map((e) => e.id)).size, NEWS.length);
    for (const e of NEWS) assert.match(e.id, /^[a-z0-9.-]+$/);
    for (const e of releases) assert.equal(e.id, e.version);
  });
  test('newest first', () => {
    const days = NEWS.map((e) => e.date);
    for (const d of days) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
    // work done before the hub was public stands at the end
    assert.deepEqual(days, [...days].sort().reverse());
  });
  test('the day the hub became public is the day of its milestone and of the first release', () => {
    assert.equal(NEWS.find((e) => e.id === 'public')?.date, PUBLIC_SINCE);
    assert.equal(releases[releases.length - 1].date, PUBLIC_SINCE);
  });
});

describe('both languages', () => {
  test('the same texts in both, none empty', () => {
    const [ko, en] = [texts('ko'), texts('en')];
    assert.ok(ko.length > 60, `texts: ${ko.length}`);
    assert.deepEqual(ko.map(([at]) => at), en.map(([at]) => at));
    for (const [at, s] of [...ko, ...en]) assert.ok(s.trim() === s && s !== '', at);
  });
  test('no Korean in the English texts, and the Korean ones are Korean', () => {
    for (const [at, s] of texts('en')) assert.ok(!HANGUL.test(s), `${at}: ${s}`);
    for (const [at, s] of texts('ko')) assert.ok(HANGUL.test(s), `${at}: ${s}`);
  });
});

describe('pictures', () => {
  const used = NEWS.flatMap((e) => (e.shots ?? []).flatMap((s) => [s.file.ko, s.file.en]));
  test('every picture is there in both languages, and none is left over', () => {
    for (const e of NEWS)
      for (const s of e.shots ?? []) {
        assert.match(s.file.ko, /-ko\.(png|webp)$/);
        assert.match(s.file.en, /-en\.(png|webp)$/);
      }
    assert.deepEqual(readdirSync(fileURLToPath(IMAGES)).sort(), [...new Set(used)].sort());
  });
  test('they stay small — every install package carries them all', () => {
    const sizes = used.map((f) => ({ f, bytes: statSync(new URL(f, IMAGES)).size }));
    for (const { f, bytes } of sizes) assert.ok(bytes <= MAX_ONE_IMAGE, `${f}: ${bytes} bytes`);
    const total = sizes.reduce((n, s) => n + s.bytes, 0);
    assert.ok(total <= MAX_IMAGE_BYTES, `all pictures: ${total} bytes`);
  });
});

describe('links and wording', () => {
  test('links go to GitHub or GeekNews over https', () => {
    assert.match(REPO_URL, /^https:\/\/github\.com\//);
    for (const e of NEWS) if (!isRelease(e) && e.link) assert.match(e.link.href, /^https:\/\/(github\.com|news\.hada\.io)\//, e.id);
  });
  test('no address or letter of a person', () => {
    for (const [at, s] of [...texts('ko'), ...texts('en')]) assert.doesNotMatch(s, /@/, at);
  });
});
