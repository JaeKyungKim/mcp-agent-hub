// The checks before a scenario is saved (src/scenarios/engine/check.ts · review.ts · words.ts · guide-ko.ts) — test/scenario-check.test.ts · scenario-guide.test.ts
// Guards: a broken scenario is refused with the place and the reason · twenty enemies, three minutes · no passwords, links or outside addresses ·
//   whatever arrives, the checker answers · the guide explains every word and its examples can be saved
// Run = npm run mutate -- scenario-check
import type { MutationBundle } from './types';

const C = 'src/scenarios/engine/check.ts';
const R = 'src/scenarios/engine/review.ts';
const W = 'src/scenarios/engine/words.ts';
const H = 'src/scenarios/engine/rehearse.ts';
const GUIDE = 'src/scenarios/guide-ko.ts';

const TABLE = /each answer says where and why/;

export default {
  about: 'The checks before a scenario is saved — refusals with place and reason, limits, no passwords or addresses, and a guide that is right',
  tests: ['test/scenario-check.test.ts'],
  mutations: [
    {
      id: 'SC1',
      name: 'an unknown word is passed over in silence — a typo does nothing and nobody says so',
      edits: [{ file: C, from: "const odd = keys.some((k) => !place.has(k)) && unknown(v, at || 'scenario', r, fields);", to: 'const odd = false as boolean;' }],
      expect: [TABLE, /a link has no place/],
    },
    {
      id: 'SC2',
      name: 'two words in one step are accepted, and only the first happens',
      edits: [{ file: C, from: "    if (said.length > 1) return r.drop(at, ['oneAtATime', said.join(' · ')], v);\n", to: '' }],
      expect: [TABLE],
    },
    {
      id: 'SC3',
      name: 'the rows of a map are not measured',
      edits: [{ file: C, from: "      if (w && row.length !== w) r.no(x.call, ['mapRow', y + 1, w, row.length]);\n", to: '' }],
      expect: [TABLE, /the answers the plan shows/],
    },
    {
      id: 'SC4',
      name: 'letters without a colour are accepted',
      edits: [{ file: C, from: "      if (bare.length) r.no(here, ['noColorFor', bare.slice(0, 12).join(' ')]);\n", to: '' }],
      expect: [TABLE, /the answers the plan shows/],
    },
    {
      id: 'SC5',
      name: 'a locked door may stand open',
      edits: [{ file: C, from: "        else if (d.needs && shut(x, d.at) === false) r.no(at, ['lockedButOpen', letterAt(x, d.at) ?? '']);\n", to: '' }],
      expect: [TABLE],
    },
    {
      id: 'SC6',
      name: 'a side may lead into a wall',
      edits: [{ file: C, from: "    if (!through.length) r.no(x.call, ['sideBlocked', side, to]);\n    else if", to: '    if' }],
      expect: [TABLE],
    },
    {
      id: 'SC7',
      name: 'a condition may ask for something nobody can have',
      edits: [{ file: C, from: "if (!carried.has(k) && !r.mentions(k)) r.no(at, ['notCarried', k]);", to: 'void [k, at];' }],
      expect: [TABLE],
    },
    {
      id: 'SC8',
      name: 'twenty-one enemies in a scene are accepted',
      edits: [{ file: C, from: 'if (foes.size > MOST.foes)', to: 'if (foes.size > MOST.foes + 1)' }],
      expect: [/twenty enemies in a scene/],
    },
    {
      id: 'SC9',
      name: 'enemies that a rule puts there are not counted',
      edits: [{ file: C, from: 'const foes = new Set([...things, ...put].filter(', to: 'const foes = new Set([...things].filter(' }],
      expect: [/twenty enemies in a scene/],
    },
    {
      id: 'SC10',
      name: 'an enemy that is put there twice counts twice',
      edits: [
        { file: C, from: 'const foes = new Set([...things, ...put]', to: 'const foes = [...things, ...put]' },
        { file: C, from: "=== 'enemy').map((t) => t.id));\n    if (foes.size > MOST.foes) r.no(call, ['tooManyFoes', MOST.foes, foes.size]);", to: "=== 'enemy').map((t) => t.id);\n    if (foes.length > MOST.foes) r.no(call, ['tooManyFoes', MOST.foes, foes.length]);" },
      ],
      expect: [/twenty enemies in a scene/],
    },
    {
      id: 'SC11',
      name: 'a demo of more than three minutes is only a demo that stopped',
      edits: [{ file: R, from: "if (!demo.ok && demo.why[0] === 'demoTooLong')", to: "if (!demo.ok && demo.why[0] === 'orderTooLong' && demo.at < 0)" }],
      expect: [/three minutes of demo/],
    },
    {
      id: 'SC12',
      name: 'the demo of an app has no end',
      edits: [{ file: H, from: "      if (rests * APP_SECS + waited >= MOST_SECS) return stop(['demoTooLong', MOST_SECS]);\n", to: '' }],
      expect: [/three minutes of demo/],
    },
    {
      id: 'SC13',
      name: 'the size of a document is not looked at first — a deep one ends the hub’s stack',
      edits: [{ file: C, from: "    if (depth > MOST.depth) return ['tooDeep', MOST.depth];\n", to: '' }],
      expect: [/nested too deep is refused/],
    },
    {
      id: 'SC14',
      name: 'an input may ask for a password when the hint is harmless and the words in front of it are not',
      edits: [{ file: C, from: 'const asked = [p.input, p.id, tied, p.alt, others.length ? undefined : label,', to: 'const asked = [p.input, p.id, tied, p.alt,' }],
      expect: [/an input that asks for a password/],
    },
    {
      id: 'SC15',
      name: 'only the Korean word for password is known',
      edits: [{ file: C, from: "'pass\\\\s*-?(?:word|phrase|code)', 'passwd', ", to: '' }],
      expect: [/an input that asks for a password/],
    },
    {
      id: 'SC16',
      name: 'any word that contains "pin" or "pw" is taken for a password',
      edits: [{ file: C, from: '.some((w) => WORDS.has(w.toLowerCase()))', to: '.some((w) => [...WORDS].some((x) => w.toLowerCase().includes(x)))' }],
      expect: [/other questions may be asked/],
    },
    {
      id: 'SC17',
      name: 'an address may stand in a text',
      edits: [{ file: C, from: "    if (out) r.no(at, ['outside', quote(out[0])]);\n", to: '    void out;\n' }],
      expect: [/an address is refused wherever it stands/],
    },
    {
      id: 'SC18',
      name: 'the picture of an object may be an address or a path',
      edits: [{ file: C, from: '/^[\\w.-]{1,100}$/.test(v) ? v', to: 'v.length <= 100 ? v' }],
      expect: [TABLE],
    },
    {
      id: 'SC19',
      name: 'a value that is not in data is accepted — the screen shows nothing there',
      edits: [{ file: C, from: "if (!has(k) && dataKnown && !r.mentions(k)) r.no(at, ['noValue', k]);", to: 'void [k, at];' }],
      expect: [TABLE],
    },
    {
      id: 'SC20',
      name: 'a window without a condition is accepted — it covers the screen for good',
      edits: [{ file: C, from: "r.no(at, ['alwaysOpen']);", to: 'void at;' }],
      expect: [TABLE],
    },
    {
      id: 'SC21',
      name: 'the shape is right only at the top: nobody looks at the parts inside a part',
      edits: [
        { file: C, from: '  row: may(list((v, at, r) => part(v, at, r))),', to: '  row: may(list(() => undefined)),' },
        { file: C, from: '  col: may(list((v, at, r) => part(v, at, r))),', to: '  col: may(list(() => undefined)),' },
      ],
      expect: [TABLE, /a thousand samples with something torn out/],
    },
    {
      id: 'SC22',
      name: 'a number may be anything that is a number',
      edits: [{ file: C, from: '!(v >= low && v <= high)', to: 'Number.isNaN(v)' }],
      expect: [TABLE],
    },
    {
      id: 'SC23',
      name: 'the English answer to a wrong row is the Korean one',
      edits: [{ file: W, from: 'mapRow: (n, want, have) => `row ${n} has ${have} cells, not ${want}`,', to: 'mapRow: KO.mapRow,' }],
      expect: [/^⑤ everything has its words in both languages/],
    },
    {
      id: 'SC24',
      name: 'an answer leaves out what was found',
      edits: [{ file: W, from: 'mapRows: (want, have) => `the map has ${have} rows, not ${want}`,', to: 'mapRows: (want) => `the map does not have ${want} rows`,' }],
      expect: [/^⑤ everything has its words in both languages/],
    },
    {
      id: 'SC25',
      name: 'a scene that the demo never shows is not mentioned',
      edits: [{ file: R, from: 'const shown: Problem[] = missed.length ? [', to: 'const shown: Problem[] = missed.length > 99 ? [' }],
      expect: [TABLE],
    },
    {
      id: 'SC29',
      name: 'a scene may be called __proto__ — what happens in it is written into every object of the hub',
      edits: [{ file: C, from: ' && !(v in Object.prototype)', to: '' }],
      expect: [/names that every object already has are refused/],
    },
    {
      id: 'SC30',
      name: 'every one of a hundred thousand mistakes is looked up',
      edits: [{ file: C, from: 'return this.bad.length >= MOST.mistakes;', to: 'return this.bad.length >= MOST.chars;' }],
      expect: [/a document full of mistakes/],
    },
    {
      id: 'SC31',
      name: 'the first mistake hides all the others',
      edits: [{ file: C, from: "      if (d.kind === 'app') checkApp(d, r);", to: "      if (r.bad.length) void d;\n      else if (d.kind === 'app') checkApp(d, r);" }],
      expect: [/the first answer names them all/, /in three scenes/, /not swallowed by others/],
    },
    {
      id: 'SC32',
      name: 'something may be added to a text — the sum is no number, and the moment can no longer be stored',
      edits: [{ file: C, from: "            else if (has(k) && !mine(k, list) && typeof data[k] !== 'number') r.no(place, ['addNeedsNumber', k]);\n", to: '' }],
      expect: [TABLE],
    },
    {
      id: 'SC33',
      name: 'one tap may write as many values as it likes, and every order of the demo keeps them all',
      edits: [{ file: C, from: 'if (writes > MOST.writes)', to: 'if (writes > MOST.chars)' }],
      expect: [TABLE],
    },
    {
      id: 'SC34',
      name: 'a list that a tap makes longer counts only as long as it starts',
      edits: [{ file: C, from: '        longest.set(k, MOST_ROWS);\n', to: '' }],
      expect: [TABLE, /a list counts as long as it can get/],
    },
    {
      id: 'SC35',
      name: 'a name that begins with a digit is no value inside a text, and nobody says so',
      edits: [{ file: 'src/scenarios/engine/values.ts', from: 'export const SLOT = /\\{(@[xy]|[\\p{L}\\p{N}_]', to: 'export const SLOT = /\\{(@[xy]|[\\p{L}_]' }],
      expect: [TABLE],
    },
    {
      id: 'SC36',
      name: 'the letters nobody can walk through may be as long as a book — they are read hundreds of times in every step',
      edits: [{ file: C, from: 'v.length > MOST.letters ? r.drop(', to: 'v.length > MOST.chars ? r.drop(' }, { file: C, from: ': text(MOST.letters)(v, at, r))),', to: ': text(MOST.chars)(v, at, r))),' }],
      expect: [TABLE],
    },
    {
      id: 'SC37',
      name: 'the words in front of a row do not count for the input that the row begins with',
      edits: [{ file: C, from: 'i ? all[i - 1] : before', to: 'all[i - 1]' }],
      expect: [/asks for a password or a code/],
    },
    {
      id: 'SC38',
      name: 'a name that stands in something unreadable is called missing everywhere else',
      edits: [{ file: C, from: '    return this.words.has(name);', to: '    return this.words.has(name) && !name;' }],
      expect: [/is not called missing elsewhere/],
    },
    {
      id: 'SC39',
      name: 'what cannot be read at all is taken for something that is not there',
      edits: [{ file: C, from: 'doc.scenes.every((s) => s?.id !== undefined) && ', to: '' }],
      expect: [/nothing that follows from it/],
    },
    {
      id: 'SC40',
      name: 'a step that is no step is passed over — what it may have done is called missing',
      edits: [{ file: C, from: "      r.leave(at, undefined); // a text in the place of a step may have been meant as any of them\n", to: '' }],
      expect: [/nothing that follows from it/],
    },
    {
      id: 'SC41',
      name: 'a document that is refused does not say what is still to be drawn',
      edits: [{ file: C, from: '      missing = looksOf(d).filter(', to: '      if (!r.bad.length) missing = looksOf(d).filter(' }],
      expect: [/the drawings nobody has made yet/],
    },
    {
      id: 'SC42',
      name: 'the words of a broken drawing excuse names in the story',
      edits: [{ file: C, from: '  r.forget();\n', to: '' }],
      expect: [/a broken drawing does not hide/],
    },
    {
      id: 'SC43',
      name: 'nobody looks into what happens when a chance fails',
      edits: [{ file: 'src/scenarios/engine/steps.ts', from: '    everyStep((s as Holder<S>).else, all);\n', to: '' }],
      expect: [/whoever goes through a document looks inside every step/],
    },
    {
      id: 'SC44',
      name: 'what is wrong inside a wait is not found',
      edits: [{ file: 'src/scenarios/engine/steps.ts', from: '    eachStep((s as Holder<S>).do, `${here}.do`, look);\n', to: '' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC45',
      name: 'what is only there to be looked at may not stand on a tree',
      edits: [{ file: C, from: "const met = c.role === 'enemy' || (t.id !== undefined && touched.has(t.id));", to: 'const met = true || touched.has(t.id as string);' }],
      expect: [/what is only there to be looked at may stand on a blocked cell/],
    },
    {
      id: 'SC46',
      name: 'something that nobody can walk to may wait to be touched',
      edits: [{ file: C, from: "const met = c.role === 'enemy' || (t.id !== undefined && touched.has(t.id));", to: "const met = c.role === 'enemy' || touched.size > 1e9;" }],
      expect: [/what is only there to be looked at may stand on a blocked cell/],
    },
    {
      id: 'SC47',
      name: 'something that is used may change a scene, though it belongs to none',
      edits: [{ file: C, from: "r.no(place, ['needsScene', word]);", to: 'r.leave(place, word);' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC48',
      name: 'steps inside steps go as deep as anyone likes',
      edits: [{ file: C, from: "    if (r.inside >= MOST.nested) return r.drop(at, ['nestedTooDeep', MOST.nested], v);\n", to: '' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC49',
      name: 'any number of steps fits inside a wait',
      edits: [{ file: C, from: "  if (n > MOST.inside) r.no(at, ['tooManyInside', MOST.inside, n]);\n", to: '  if (n < 0) r.no(at, [\'emptyList\']);\n' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC50',
      name: 'the condition of a wait may be as long as a book — it is read whenever something changes',
      edits: [{ file: C, from: "  if (n > MOST.asked) r.no(at, ['listTooLong', MOST.asked, n]);\n", to: '' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC51',
      name: 'any text may be added — it counts as nothing, and nobody says so',
      edits: [{ file: C, from: "typeof v === 'string' && v.length <= 300 && PRODUCT.test(v) ? v :", to: "typeof v === 'string' && (v.length <= 300 || PRODUCT.test(v)) ? v :" }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC52',
      name: 'any part may ask where the picture was pressed',
      edits: [{ file: C, from: "else if (!spots) r.no(place, ['onlyOnImage', all]);", to: 'else if (!spots) r.leave(place, all);' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC53',
      name: 'a pin without a place is taken',
      edits: [{ file: C, from: "      if (isPin && !('at' in p) && whole) r.no(at, ['pinNeedsAt']);\n", to: '' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC54',
      name: 'words are held against the ground around them, not against their own',
      edits: [{ file: C, from: '      const ground = p.fill ?? under;\n', to: '      const ground = under;\n' }],
      expect: [/words and icons are held against the nearest ground/],
    },
    {
      id: 'SC55',
      name: 'a pin is judged as if there were no picture under it',
      edits: [{ file: C, from: '      for (const k of p.pins ?? []) look(k, null);\n', to: '      for (const k of p.pins ?? []) look(k, ground);\n' }],
      expect: [/on a picture nobody can say/],
    },
    {
      id: 'SC56',
      name: 'the pictures that a value holds are not looked for',
      edits: [{ file: C, from: '  if (!names.size) return all;\n', to: '  if (names.size >= 0) return all;\n' }],
      expect: [/the pictures of the hub that it shows/],
    },
    {
      id: 'SC57',
      name: 'the table of colours has a value the dashboard does not have',
      edits: [{ file: 'src/scenarios/engine/tones.ts', from: "  notice: ['#382420', 0.0221],", to: "  notice: ['#382420', 0.3221]," }],
      expect: [/^notice$/],
      tests: ['test/scenario-tones.test.ts'],
    },
    {
      id: 'SC58',
      name: 'nobody hears of the buttons a demo has never pressed',
      edits: [{ file: 'src/scenarios/engine/review.ts', from: '...warn, ...shown, ...passedBy(d, end)]', to: '...warn, ...shown, ...passedBy(d, end).slice(99)]' }],
      expect: [/⑧ what the demo has passed by/],
    },
    {
      id: 'SC59',
      name: 'a button counts as pressed when one of the same name was pressed on another screen',
      edits: [{ file: 'src/scenarios/engine/review.ts', from: '(id) => met.has(`${s.id} ${id}`)', to: '(id) => [...met].some((k) => k.endsWith(` ${id}`))' }],
      expect: [/every part that can be pressed and never was/],
    },
    {
      id: 'SC60',
      name: 'a list of a thousand buttons is written out',
      edits: [{ file: 'src/scenarios/engine/review.ts', from: 'const MOST_PASSED = 30;', to: 'const MOST_PASSED = 3000;' }],
      expect: [/thirty names are written out/],
    },
    {
      id: 'SC61',
      name: 'nobody hears that a demo presses beside the picture',
      edits: [{ file: C, from: "r.note(`demo[${i}]`, ['badSpot', quote(where)]);", to: 'r.leave(`demo[${i}]`, where);' }],
      expect: [/each answer says where and why/],
    },
    {
      id: 'SC26',
      name: 'the guide does not mention spread',
      edits: [{ file: GUIDE, from: 'spread 3 = 주인공 쪽으로 세 갈래', to: '주인공 쪽으로 세 갈래' }],
      expect: [/every word a document can use/],
      tests: ['test/scenario-guide.test.ts'],
    },
    {
      id: 'SC27',
      name: 'the example of the guide cannot be saved',
      edits: [{ file: GUIDE, from: '"goal": { "orders": 2, "count": 0 },', to: '"goal": { "order": 2, "count": 0 },' }],
      expect: [/^① the examples are whole scenarios/],
      tests: ['test/scenario-guide.test.ts'],
    },
    {
      id: 'SC28',
      name: 'the guide promises more enemies than the checker takes',
      edits: [{ file: GUIDE, from: '한 장면의 적은 ${MOST.foes}까지다', to: '한 장면의 적은 60까지다' }],
      expect: [/the limits are the numbers the engine uses/],
      tests: ['test/scenario-guide.test.ts'],
    },
  ],
} satisfies MutationBundle;
