// The user guide (docs/USER-GUIDE.md · docs/USER-GUIDE.ko.md) stays one guide in two languages:
// ① the same sections in the same order, and the same pictures — each exists, and no guide picture is left over
// ② every dashboard tab is in it, under the name the menu shows (hub-ui/src/i18n/<lang>/nav.ts) — a new or renamed tab turns this red
// The pictures come from test/user-guide/shots.ts.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(__dirname, '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const GUIDE = { en: read('docs/USER-GUIDE.md'), ko: read('docs/USER-GUIDE.ko.md') };
const LANGS = ['en', 'ko'] as const;

/** Section numbers and levels — `## 4. …` → "2:4", `### …` → "3:" */
const outline = (md: string) => Array.from(md.matchAll(/^(#{2,3}) (?:(\d+)\. )?/gm), (m) => `${m[1].length}:${m[2] ?? ''}`);
/** Picture names without the language — images/guide-flow-en.png → "flow" */
const pictures = (md: string, lang: string) => Array.from(md.matchAll(/images\/(guide-[\w-]+\.png)/g), (m) => m[1]).map((f) => {
  assert.ok(f.endsWith(`-${lang}.png`), `${f} in the ${lang} guide`);
  assert.ok(existsSync(join(ROOT, 'docs', 'images', f)), `${f} does not exist`);
  return f.slice('guide-'.length, -`-${lang}.png`.length);
});

test('① both guides have the same sections and the same pictures', () => {
  assert.ok(outline(GUIDE.en).length > 15, 'sections were read');
  assert.deepEqual(outline(GUIDE.ko), outline(GUIDE.en));
  const en = pictures(GUIDE.en, 'en');
  assert.deepEqual(pictures(GUIDE.ko, 'ko'), en);
  const files = readdirSync(join(ROOT, 'docs', 'images')).filter((f) => f.startsWith('guide-')).sort();
  assert.deepEqual(files, en.flatMap((n) => LANGS.map((l) => `guide-${n}-${l}.png`)).sort());
});

test('② every dashboard tab is in the guide under its menu name', () => {
  for (const lang of LANGS) {
    const block = /label: \{([^}]+)\}/.exec(read(`hub-ui/src/i18n/${lang}/nav.ts`))?.[1] ?? '';
    const labels = Array.from(block.matchAll(/^\s*(\w+): '([^']+)'/gm), (m) => ({ tab: m[1], label: m[2] }));
    assert.ok(labels.length > 8, `${lang}: tab names were read`);
    const heads = Array.from(GUIDE[lang].matchAll(/^## .+$/gm), (m) => m[0]).join('\n');
    // The search tab goes by its button in the top bar
    const button = /^ {2}search: '([^']+)'/m.exec(read(`hub-ui/src/i18n/${lang}/nav.ts`))?.[1];
    for (const { tab, label } of labels) {
      const name = tab === 'search' ? button : label;
      assert.ok(name && heads.includes(name), `${lang}: no section for the ${tab} tab (${name})`);
    }
  }
});
