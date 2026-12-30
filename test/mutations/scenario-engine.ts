// The scenario engine (src/scenarios/engine · review-in-turns.ts) — test/scenario-engine.test.ts · scenario-samples.test.ts · hub-ui/test/scenario-engine.test.ts
// Guards: the same input gives the same result everywhere · the order of rules, once, and what stays after leaving · take · look · doors, sides, enemies ·
//   lists, faint buttons, the bottom row, commas, copied texts · the review that lets other work in between · one engine for the hub and the dashboard ·
//   what comes later, chance, using what is carried, strike, the hero's look and speed · no game can keep the hub busy
// Run = npm run mutate -- scenario-engine
import type { MutationBundle } from './types';

const G = 'src/scenarios/engine/game.ts';
const A = 'src/scenarios/engine/app.ts';
const V = 'src/scenarios/engine/values.ts';
const P = 'src/scenarios/engine/pilot.ts';
const R = 'src/scenarios/engine/rehearse.ts';
const T = 'src/scenarios/review-in-turns.ts';
const C = 'src/scenarios/engine/chance.ts';

export default {
  about: 'The scenario engine — the same result everywhere, the rules of a game and an app, one code for the hub and the dashboard',
  tests: ['test/scenario-engine.test.ts'],
  mutations: [
    {
      id: 'SE1',
      name: 'an enemy walks by chance instead of by the seed',
      edits: [{ file: C, from: '  st.seed = s || 1;\n  return st.seed / 4294967296;', to: '  st.seed = s || 1;\n  return Math.random();' }],
      expect: [/^① /, /in one go and in slices of any size/],
    },
    {
      id: 'SE2',
      name: 'a distance is computed with hypot — its last digit is not the same in every browser',
      edits: [{ file: G, from: 'const d = Math.sqrt(dx * dx + dy * dy);', to: 'const d = Math.hypot(dx, dy);' }],
      expect: [/^① /],
    },
    {
      id: 'SE3',
      name: 'the engine reaches outside its folder',
      edits: [{ file: R, from: "import { pilot, type Memory } from './pilot';", to: "import { pilot, type Memory } from './pilot';\nimport '../../util/limit';" }],
      expect: [/^① /],
    },
    {
      id: 'SE4',
      name: 'an order of the demo goes on in the memory of the one before when the slices end there',
      edits: [{ file: R, from: '  return (n) => {\n    for (let k = 0; k < n; k++) {\n      if (st.over && !st.over.win)', to: '  return (n) => {\n    mem = { fast: true };\n    for (let k = 0; k < n; k++) {\n      if (st.over && !st.over.win)' }],
      expect: [/in one go and in slices of any size/],
    },
    {
      id: 'SE5',
      name: 'an app hands out the items of the document itself — tapping changes the scenario',
      edits: [{ file: A, from: 'Array.isArray(v) ? v.map(copyRow) : v', to: 'v' }],
      expect: [/playing changes neither the document/],
    },
    {
      id: 'SE6',
      name: 'what one rule gives is already seen by the next rule',
      edits: [{ file: G, from: '    st.queue.push(...(late ? due(r.do, st.scene) : r.do));\n  }\n  drain(doc, st);', to: '    st.queue.push(...(late ? due(r.do, st.scene) : r.do));\n    drain(doc, st);\n  }' }],
      expect: [/every rule is judged by what the hero carried/],
    },
    {
      id: 'SE7',
      name: 'a rule whose condition did not hold has been used up',
      edits: [
        { file: G, from: '    if (!holds(r.if, get) ||', to: '    const before = done[i];\n    done[i] = true;\n    if (before && r.once !== false) continue;\n    if (!holds(r.if, get) ||' },
      ],
      expect: [/a rule happens once/],
    },
    {
      id: 'SE8',
      name: 'once: false is ignored',
      edits: [{ file: G, from: '(r.once !== false && done[i])', to: 'done[i]' }],
      expect: [/a rule happens once/],
    },
    {
      id: 'SE9',
      name: 'the rules go on behind a speech that nobody has read',
      edits: [{ file: G, from: 'while (st.queue.length && !st.say && !st.move && !st.over)', to: 'while (st.queue.length && !st.move && !st.over)' }],
      expect: [/speech holds back whatever comes after it/],
    },
    {
      id: 'SE10',
      name: 'a changed drawing is forgotten after leaving the scene',
      edits: [{ file: G, from: 'look: st.looks[st.scene]?.[id] ?? c.look,', to: 'look: c.look,' }],
      expect: [/what stays after leaving/],
    },
    {
      id: 'SE11',
      name: 'what a rule put there is gone after leaving the scene',
      edits: [{ file: G, from: '  for (const t of Object.values(put)) spawn(doc, st, t);\n', to: '' }],
      expect: [/what stays after leaving/],
    },
    {
      id: 'SE12',
      name: 'a defeated enemy is back after leaving the scene',
      edits: [{ file: G, from: '    kept(st.gone, st.scene)[f.id] = true;\n', to: '' }],
      expect: [/what stays after leaving/],
    },
    {
      id: 'SE13',
      name: 'take goes below zero',
      edits: [{ file: G, from: 'Math.max(0, Number(st.has[e.take] ?? 0) - (e.count ?? 1))', to: 'Number(st.has[e.take] ?? 0) - (e.count ?? 1)' }],
      expect: [/take lowers a number/],
    },
    {
      id: 'SE14',
      name: 'take turns what is only there or not into a number',
      edits: [{ file: G, from: "st.has[e.take] = typeof doc.has?.[e.take] === 'number' ? ", to: "st.has[e.take] = typeof doc.has?.[e.take] !== 'string' ? " }],
      expect: [/take lowers a number/],
    },
    {
      id: 'SE15',
      name: 'look changes the drawing only after the hero comes back',
      edits: [{ file: G, from: '        if (here === st.scene) for (const x of [...st.things, ...st.foes]) if (x.id === e.look) x.look = e.as;\n', to: '' }],
      expect: [/look changes the drawing and nothing else/],
    },
    {
      id: 'SE16',
      name: 'a thing that is put there again keeps the changed drawing',
      edits: [{ file: G, from: 'for (const all of [st.gone, st.placed, st.looks]) delete', to: 'for (const all of [st.gone, st.placed]) delete' }],
      expect: [/look changes the drawing and nothing else/],
    },
    {
      id: 'SE17',
      name: 'a locked door does not use up its key',
      edits: [{ file: G, from: '    pay(st, d.needs);\n', to: '' }],
      expect: [/a locked door stays shut without the key/],
    },
    {
      id: 'SE18',
      name: 'walking off a side ends in a wall of the next scene',
      edits: [{ file: G, from: '  return solidIn(doc, st, to, at[0], at[1]) ? null : { side, to, at };', to: '  return { side, to, at };' }],
      expect: [/a side is left only where the cell on the other side is open/],
    },
    {
      id: 'SE19',
      name: 'water stops what is thrown',
      edits: [{ file: G, from: '(c === WATER || !doc.solid.includes(c))', to: '!doc.solid.includes(c)' }],
      expect: [/one thing flies the way the enemy looks/],
    },
    {
      id: 'SE20',
      name: 'an enemy that is put there again is there twice',
      edits: [{ file: G, from: '  st.foes = st.foes.filter((x) => x.id !== id);\n', to: '' }],
      expect: [/an enemy that a rule puts there twice is there once/],
    },
    {
      id: 'SE21',
      name: 'the thrown things pile up without end',
      edits: [{ file: G, from: '  if (st.shots.length > MOST_SHOTS) st.shots.splice(0, st.shots.length - MOST_SHOTS);\n', to: '' }],
      expect: [/the thrown things have an end/],
    },
    {
      id: 'SE22',
      name: 'inside a repeated part the values of the app come first',
      edits: [{ file: A, from: 'const get = from(item?.row, st.data);', to: 'const get = from(st.data, item?.row);' }],
      expect: [/a list is drawn once for every item/],
    },
    {
      id: 'SE23',
      name: 'a tap inside an item changes the app instead of the item',
      edits: [{ file: A, from: '(row && Object.hasOwn(row, k) ? row : st.data);\n    if (', to: 'st.data;\n    if (' }],
      expect: [/a list is drawn once for every item/],
    },
    {
      id: 'SE24',
      name: 'a list grows without end',
      edits: [{ file: A, from: 'else if (listOf(st, k).length < MOST_ROWS)', to: 'else if (MOST_ROWS)' }],
      expect: [/add puts an item at the end/],
    },
    {
      id: 'SE25',
      name: 'a faint button can be pressed',
      edits: [{ file: A, from: 'live: Boolean(p.tap && p.id) && !dim,', to: 'live: Boolean(p.tap && p.id),' }],
      expect: [/a faint part is seen and cannot be pressed/],
    },
    {
      id: 'SE26',
      name: 'what stands inside something faint can still be pressed',
      edits: [{ file: A, from: 'const dim = faint || (p.dim !== undefined && holds(p.dim, get));', to: 'const dim = p.dim !== undefined && holds(p.dim, get);' }],
      expect: [/a faint part is seen and cannot be pressed/],
    },
    {
      id: 'SE27',
      name: 'in a list of conditions every one has to hold',
      edits: [{ file: V, from: 'return Array.isArray(cond) ? cond.some(all) : all(cond);', to: 'return Array.isArray(cond) ? cond.every(all) : all(cond);' }],
      expect: [/a faint part is seen and cannot be pressed/],
    },
    {
      id: 'SE28',
      name: 'the row at the bottom cannot be pressed',
      edits: [{ file: A, from: '    yield* walk(v.foot);\n', to: '' }],
      expect: [/the row at the bottom belongs to the screen/],
    },
    {
      id: 'SE29',
      name: 'the menu answers behind a window',
      edits: [{ file: A, from: "doc.device === 'hub' && !v.over && id", to: "doc.device === 'hub' && id" }],
      expect: [/the row at the bottom belongs to the screen/],
    },
    {
      id: 'SE30',
      name: 'commas are put into every number',
      edits: [{ file: V, from: "(comma && typeof v === 'number' ? commas(v)", to: "(typeof v === 'number' ? commas(v)" }],
      expect: [/has commas, \{price\} does not/],
    },
    {
      id: 'SE31',
      name: 'a copied number becomes a text',
      edits: [{ file: V, from: "  if (one.length === 1 && one[0][0] === v && !one[0][2]) return plain(get(one[0][1])) ?? '';\n", to: '' }],
      expect: [/set copies another value/],
    },
    {
      id: 'SE32',
      name: 'set writes one value before it has read the next',
      edits: [
        { file: A, from: '      const next = Object.entries(e.set).map(([k, x]): [string, Value] => [k, worth(x, get)]);\n', to: '' },
        { file: A, from: '      for (const [k, x] of next) home(k)[k] = x;', to: '      for (const [k, x] of Object.entries(e.set)) home(k)[k] = worth(x, get);' },
      ],
      expect: [/set copies another value/],
    },
    {
      id: 'SE33',
      name: 'every typed letter writes a line of the log',
      edits: [{ file: A, from: '  if (st.log.at(-1)?.id === id) st.log.pop();\n', to: '' }],
      expect: [/typing writes one line of the log/],
    },
    {
      id: 'SE34',
      name: 'the demo walks through a closed door to get somewhere else',
      edits: [{ file: P, from: 'if (!goal.has(k) && (shut.has(k) || solidAt(doc, st, nx, ny))) continue;', to: 'if (!goal.has(k) && shut.has(k)) continue;' }],
      expect: [/our-game|haiku-station|sonnet-station|opus-station/],
      tests: ['test/scenario-samples.test.ts'],
    },
    {
      id: 'SE35',
      name: 'the review never lets other work in between',
      edits: [{ file: T, from: '    await nextTurn();\n  }\n}', to: '    await undefined;\n  }\n}' }],
      expect: [/other work gets its turn/],
      tests: ['test/scenario-samples.test.ts'],
    },
    {
      id: 'SE36',
      name: 'after a review that failed no other one starts',
      edits: [{ file: T, from: 'last = mine.catch(() => undefined);', to: 'last = mine;' }],
      expect: [/one that fails does not stop the next/],
      tests: ['test/scenario-samples.test.ts'],
    },
    {
      id: 'SE40',
      name: 'what is kept for a scene may land in a record that every object inherits',
      edits: [{ file: G, from: '  if (!Object.hasOwn(all, scene)) all[scene] = {};\n  return all[scene];', to: '  return (all[scene] ??= {});' }],
      expect: [/names that every object already has are refused/],
      tests: ['test/scenario-check.test.ts'],
    },
    {
      id: 'SE41',
      name: 'an input that is faint can still be typed into',
      edits: [{ file: A, from: "  if (hit.dim) return { ok: false, why: ['faint', id] };\n", to: '' }],
      expect: [/a faint part is seen and cannot be pressed/],
    },
    {
      id: 'SE42',
      name: 'adding to a text that someone typed gives something that is no number',
      edits: [{ file: V, from: '(Number.isFinite(n) ? n : 0) + b', to: 'n + b' }],
      expect: [/has commas, \{price\} does not/],
    },
    {
      id: 'SE43',
      name: 'a value that is put into itself doubles with every tap, until the hub has no memory left',
      edits: [{ file: V, from: 'return fill(v, get).slice(0, MOST_CHARS);', to: 'return fill(v, get);' }],
      expect: [/a value that is put into itself stops growing/],
    },
    {
      id: 'SE44',
      name: 'a text grows by every value in it, however long they are',
      edits: [{ file: V, from: '.slice(0, left);', to: ';' }],
      expect: [/a value that is put into itself stops growing/],
    },
    {
      id: 'SE45',
      name: 'the still of the first scene shows what its rules have already done',
      edits: [{ file: G, from: 'const st = untouched(doc, 7);', to: 'const st = newGame(doc);' }],
      expect: [/a still shows a scene before anything happened/],
    },
    {
      id: 'SE46',
      name: 'a thing that a rule has just taken away is still touched',
      edits: [{ file: G, from: 'if (!st.things.includes(t) || !meets(h, t, half)', to: 'if (!meets(h, t, half)' }],
      expect: [/one of two: the thing that a rule takes away/],
    },
    {
      id: 'SE47',
      name: 'the second of two things is touched while the first one still speaks',
      edits: [{ file: G, from: '    if (st.say || st.over) break; // what else is touched here has its turn after that\n', to: '' }],
      expect: [/one of two: the thing that a rule takes away/],
    },
    {
      id: 'SE48',
      name: 'the hero walks into a thing of two by two cells as if it were a small one',
      edits: [{ file: G, from: 'const near = sizeOf(doc, t.cast) / 2 + 0.22;', to: 'const near = 0.72;' }],
      expect: [/a thing of two by two cells takes up all four/],
    },
    {
      id: 'SE49',
      name: 'the demo does not know that a large thing takes up four cells, and walks against it',
      edits: [{ file: P, from: 'return cellsFrom([t.x - size / 2, t.y - size / 2], size);', to: 'return cellsFrom([t.x - size / 2, t.y - size / 2]);' }],
      expect: [/a thing of two by two cells takes up all four/],
    },
    {
      id: 'SE50',
      name: 'the clock runs on while somebody speaks',
      edits: [{ file: G, from: '    st.say.t += DT;\n', to: '    st.say.t += DT;\n    for (const w of st.waits ?? []) w.left -= DT;\n' }],
      expect: [/the clock stands still/],
    },
    {
      id: 'SE51',
      name: 'what belongs to a scene happens wherever the hero is by then',
      edits: [{ file: G, from: 'const here = e.scene ?? st.scene;', to: "const here = e.scene === '' ? '' : st.scene;" }],
      expect: [/it goes on after the scene has been left/],
    },
    {
      id: 'SE52',
      name: 'something happens although its condition did not hold any more on the way',
      edits: [{ file: G, from: '  st.waits = st.waits.filter((w) => suits(w, get));\n', to: '  if (!get) st.waits = [];\n' }],
      expect: [/its condition has to hold all the while/],
    },
    {
      id: 'SE53',
      name: 'any number of things can be put off',
      edits: [{ file: G, from: "  if (st.waits.length >= MOST_WAITS) return log(st, ['waitsFull', MOST_WAITS]);\n", to: '' }],
      expect: [/forty at once and no more/],
    },
    {
      id: 'SE54',
      name: 'an order "wait 2" of the demo is at times too short for a wait of two',
      edits: [{ file: G, from: 'const SOON = 1.5 * DT;', to: 'const SOON = 0.01 * DT;' }],
      expect: [/an order "wait 2" of the demo is long enough/],
    },
    {
      id: 'SE55',
      name: 'what grows again is there twice after the hero has been away',
      edits: [{ file: G, from: 'if (!put[idOf(t, i)]?.instead) spawn(doc, st, { ...t, id: idOf(t, i) });', to: 'spawn(doc, st, { ...t, id: idOf(t, i) });' }],
      expect: [/what grows again is there once/],
    },
    {
      id: 'SE56',
      name: 'a demo depends on chance',
      edits: [{ file: C, from: '    if (!st.miss) return true;\n    st.miss -= 1;\n    return false;', to: '    if (st.miss) {\n      st.miss -= 1;\n      return false;\n    }' }],
      expect: [/a demo does not depend on chance/],
    },
    {
      id: 'SE57',
      name: 'after one miss everything goes wrong',
      edits: [{ file: C, from: '    st.miss -= 1;\n', to: '' }],
      expect: [/in a demo it comes true, unless/],
    },
    {
      id: 'SE58',
      name: 'the first chance of a game depends on how large its seed is',
      edits: [{ file: C, from: 'return ((s.seed % PRIME) * 48271) % PRIME < likely * PRIME;', to: 'return s.seed / 4294967296 < likely && PRIME > 0;' }],
      expect: [/for a person it is as likely as it says/],
    },
    {
      id: 'SE59',
      name: 'a strike tells the rules at once that the scene is clear — a rule that strikes then never ends',
      edits: [{ file: G, from: '  if (felled(doc, st)) st.clear = true;', to: "  if (felled(doc, st)) fire(doc, st, 'clear');" }],
      expect: [/no game can keep the hub busy/],
    },
    {
      id: 'SE60',
      name: 'the demo ends before the rules have heard that its last strike has cleared the scene',
      edits: [{ file: P, from: '  if (st.move || st.clear) return {};', to: '  if (st.move) return {};' }],
      expect: [/a demo that ends with the blow/],
    },
    {
      id: 'SE61',
      name: 'something can be used again at once',
      edits: [{ file: G, from: '  if (u.every !== undefined) (st.rest ??= {})[id] = u.every;\n', to: '' }],
      expect: [/a number is used up, true only has to be there/],
    },
    {
      id: 'SE62',
      name: 'something can be used without what it needs',
      edits: [{ file: G, from: 'if (!u || restOf(st, id) > 0 || lacking(st, u.needs).length) return;', to: 'if (!u || restOf(st, id) > 0) return;' }],
      expect: [/a number is used up, true only has to be there/],
    },
    {
      id: 'SE63',
      name: 'whatever is due at once happens in one step, however much it is',
      edits: [{ file: G, from: 'if (st.say || st.over || doneIn(st).all - before > MOST_AT_ONCE) return;', to: 'if (st.say || st.over || doneIn(st).all < before) return;' }],
      expect: [/a lot that is due at once is spread/],
    },
    {
      id: 'SE64',
      name: 'the hub plays rules that call each other for as long as the demo may last',
      edits: [{ file: R, from: "      if (now.late > MOST_LATE) return stop(['tooMuchLater', MOST_LATE]);\n", to: '' }],
      expect: [/no game can keep the hub busy/],
    },
    {
      id: 'SE65',
      name: 'a step in which a lot happens counts like any other',
      edits: [{ file: R, from: '      k += Math.floor((now.all - before.all) / AS_A_STEP);\n', to: '      if (now.all < before.all) k += AS_A_STEP;\n' }],
      expect: [/a step in which a lot happens counts for more/],
    },
    {
      id: 'SE66',
      name: 'a strike reaches only as far as the middle of an enemy',
      edits: [{ file: G, from: 'const half = sizeOf(doc, f.cast) / 2;\n    if (far2(', to: 'const half = 0 * sizeOf(doc, f.cast);\n    if (far2(' }],
      expect: [/it hits every enemy that is near enough/],
    },
    {
      id: 'SE67',
      name: 'the hero is drawn as something of the scene that has the same name',
      edits: [{ file: G, from: 'if (e.look === HERO && (!here || !ownsHero(sceneOf(doc, here)))) st.hero.look = e.as;', to: 'if (e.look === HERO) st.hero.look = e.as;' }],
      expect: [/look with "hero" is the hero/],
    },
    {
      id: 'SE68',
      name: 'a hero that a rule has made fast goes to and fro over its place in a demo',
      edits: [{ file: P, from: 'st.hero.speed === undefined ? least : Math.max(least, st.hero.speed * DT * 0.51)', to: 'st.hero.speed === undefined ? least : least' }],
      expect: [/a hero that a rule has made fast still finds its way/],
    },
    {
      id: 'SE69',
      name: 'more and more is carried until the number is no longer exact',
      edits: [{ file: G, from: 'Math.min(MOST_HELD, Number(st.has[e.give] ?? 0) + (e.count ?? 1))', to: 'Number(st.has[e.give] ?? 0) + (e.count ?? 1)' }],
      expect: [/up to a thousand million/],
    },
    {
      id: 'SE70',
      name: 'a moment from before the new fields cannot be played on',
      edits: [{ file: G, from: '  const waits = st.waits ?? [];\n', to: '  const waits = st.waits as NonNullable<GameState[\'waits\']>;\n' }],
      expect: [/a moment that was captured then goes on/],
      tests: ['test/scenario-samples.test.ts'],
    },
    {
      id: 'SE37',
      name: 'the hero walks a little faster — every saved scenario ends differently',
      edits: [{ file: G, from: 'const v = (h.speed ?? me.speed ?? 4.5) * DT;', to: 'const v = (h.speed ?? me.speed ?? 4.5) * 1.02 * DT;' }],
      expect: [/our-game/, /sonnet-bread/],
      tests: ['test/scenario-samples.test.ts'],
    },
    {
      id: 'SE38',
      name: 'the dashboard has an engine of its own for one of the functions',
      edits: [{ file: 'hub-ui/src/components/scenarios/engine.ts', from: "export * from '../../../../src/scenarios/engine';", to: "import { tap as hubTap } from '../../../../src/scenarios/engine';\nexport * from '../../../../src/scenarios/engine';\nexport const tap: typeof hubTap = (doc, st, id) => hubTap(doc, st, id);" }],
      expect: [/^① /],
      tests: ['hub-ui/test/scenario-engine.test.ts'],
    },
    {
      id: 'SE39',
      name: 'a part of the dashboard imports code of the hub that is not made for the browser',
      edits: [{ file: 'hub-ui/src/components/scenarios/loadPixi.ts', from: "import { noteChunkError } from '../../frame/newBuild';", to: "import { noteChunkError } from '../../frame/newBuild';\nimport '../../../../src/util/ports';" }],
      expect: [/^② /],
      tests: ['hub-ui/test/scenario-engine.test.ts'],
    },
  ],
} satisfies MutationBundle;
