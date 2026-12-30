// What an agent gets back after saving (src/scenarios/still.ts · outline.ts · shown.ts · src/tools/scenarios.ts).
// Guards: the hub's picture has the points PixiJS has · only what looks different is sent · what is written in brackets can be pressed · where a
//   demo stopped is shown · a picture that cannot be made does not undo a save · others are answered meanwhile.
import type { MutationBundle } from './types';

const S = 'src/scenarios/still.ts';
const O = 'src/scenarios/outline.ts';
const W = 'src/scenarios/shown.ts';
const T = 'src/tools/scenarios.ts';
const STILL = ['test/scenario-still.test.ts'];

export default {
  about: 'What an agent sees of its scenario — the same points as PixiJS, the screens of an app in words, only what changed, where a demo stopped',
  tests: ['test/scenario-shown.test.ts'],
  mutations: [
    // ── the picture ──
    { id: 'P1', name: 'the hero stands a little lower than on the page', edits: [{ file: S, from: 'st.hero.x, st.hero.y - 0.1);', to: 'st.hero.x, st.hero.y);' }], tests: STILL, expect: [/① the same points/] },
    { id: 'P2', name: 'places between two points are cut off, not rounded', edits: [{ file: S, from: 'Math.round(x * cell), Math.round(y * cell)', to: 'Math.floor(x * cell), Math.floor(y * cell)' }], tests: STILL, expect: [/moments in the middle/] },
    { id: 'P3', name: 'a small drawing is blown up to a whole cell', edits: [{ file: S, from: 'f.w <= POINTS ? (f.w * cell) / POINTS : cell * size', to: 'cell * size' }], tests: STILL, expect: [/odd-room|moments/] },
    { id: 'P4', name: 'a point exactly between two gets the other one', edits: [{ file: S, from: 'Math.floor(((2 * i + 1) * w - start) / (2 * wide))', to: 'Math.max(0, Math.ceil(((2 * i + 1) * w - start) / (2 * wide)) - 1)' }], tests: STILL, expect: [/odd-room/] },
    { id: 'P5', name: 'the hero always looks at us', edits: [{ file: S, from: 'show(st.hero.look ?? doc.cast.hero.look, st.hero.dir,', to: "show(st.hero.look ?? doc.cast.hero.look, 'idle'," }], tests: STILL, expect: [/① the same points/] },
    { id: 'P6', name: 'what flies is left out', edits: [{ file: S, from: "  for (const s of st.shots) show(s.look, 'idle', s.x, s.y);\n", to: '' }], tests: STILL, expect: [/moments in the middle/] },
    { id: 'P7', name: 'half-transparent points cover the ground', edits: [{ file: S, from: 'a === 255 ? f.rgba[s + i] :', to: 'a > 0 ? f.rgba[s + i] :' }], tests: STILL, expect: [/half-transparent/] },
    { id: 'P8', name: 'the box of a large thing covers one cell', edits: [{ file: S, from: '[box(1), box(2)]', to: '[box(1), box(1)]' }], tests: STILL, expect: [/nobody has drawn it/] },
    { id: 'P9', name: 'rows and columns of the sheet are mixed up', edits: [{ file: S, from: '[(i % across) * w, Math.floor(i / across) * h]', to: '[Math.floor(i / down) * w, (i % down) * h]' }], tests: STILL, expect: [/they stand where the names say/] },
    { id: 'P10', name: 'a sheet may be longer than a model sees', edits: [{ file: S, from: 'export const MOST_SIDE = 1568;', to: 'export const MOST_SIDE = 3000;' }], tests: STILL, expect: [/scenes there is no room for/] },
    { id: 'P11', name: 'nobody hears of the scenes that had no room', edits: [{ file: W, from: 'left: moments.slice(shown.length).map((m) => m.name), png', to: 'left: [], png' }], tests: STILL, expect: [/scenes there is no room for/] },
    { id: 'P12', name: 'a PNG without colours is read as if it had them', edits: [{ file: W, from: ".toColourspace('srgb').ensureAlpha()", to: ".toColourspace('b-w').ensureAlpha()" }], tests: STILL, expect: [/④|① the same points/] },
    // ── only what changed ──
    { id: 'C1', name: 'every scene comes after every change', edits: [{ file: W, from: "  if (before?.doc.kind === 'game') ids = await", to: "  if (before?.doc.kind === 'app') ids = await" }, { file: W, from: 'changed(ids, [doc, looks], [before.doc,', to: 'changed(ids, [doc, looks], [before.doc as never,' }], tests: STILL, expect: [/one cell, one thing, one drawing/] },
    { id: 'C2', name: 'the version before is drawn with the drawings of today', edits: [{ file: T, from: 'before: before && { doc: before.doc, objects: objectsAt(ws, before.used) }', to: 'before: before && { doc: before.doc, objects }' }], expect: [/drawings of its time/] },
    { id: 'C3', name: 'an earlier version is shown as the newest one', edits: [{ file: T, from: 'looks({ doc: v.doc, objects: objectsAt(workspace, v.used) }', to: 'looks({ doc: v.doc, objects: objectsAt(workspace, Object.fromEntries(Object.keys(v.used).map((n) => [n, 2]))) }' }], expect: [/drawings of its time|a game: a picture/] },
    { id: 'C4', name: 'every screen comes after every change', edits: [{ file: W, from: ' && !was.some((w) => w.screen === b.screen && w.window === b.window && w.text === b.text)', to: '' }, { file: W, from: 'const was = before', to: 'const _was = before' }], expect: [/an app: its screens in words/] },
    // ── the screens in words ──
    { id: 'O1', name: 'what is faint looks as if it could be pressed', edits: [{ file: O, from: "${s.dim ? '~' : ''}`;", to: '`;' }], expect: [/each part in its own sign/, /what is in brackets/] },
    { id: 'O2', name: 'the screen behind an open window is described too', edits: [{ file: O, from: 'v.over ? said(v.over, now) : [', to: '[...said(v.over, now), ' }], expect: [/② every screen once/, /what is in brackets/] },
    { id: 'O3', name: 'what stays at the bottom is left out', edits: [{ file: O, from: ', ...said(v.foot, now)];', to: '];' }], expect: [/what is in brackets/] },
    { id: 'O4', name: 'a long list is written out', edits: [{ file: O, from: 'const COPIES = 3;', to: 'const COPIES = 300;' }], expect: [/a list is written out three times/] },
    { id: 'O5', name: 'columns run into each other', edits: [{ file: O, from: 'lines.length <= 2) ?', to: 'lines.length <= 99) ?' }], expect: [/below each other = lines/] },
    { id: 'O6', name: 'a window that opens in front is not noticed', edits: [{ file: O, from: 'b.screen === now.screen && b.window === window)) found', to: 'b.screen === now.screen)) found' }], expect: [/② every screen once/] },
    { id: 'O7', name: 'a screen the demo leaves out is left out here too', edits: [{ file: O, from: '.filter((id) => !found.some((b) => b.screen === id));', to: '.filter(() => false);' }], expect: [/a screen the demo does not come to/] },
    { id: 'O8', name: 'the message that comes up is not mentioned', edits: [{ file: O, from: '  if (v.toast) lines.push(tr`(알림: ${short(v.toast)})`);\n', to: '' }], expect: [/the example of the guide/] },
    { id: 'O10', name: 'nobody is told what a person sees as chosen', edits: [{ file: O, from: "${s.picked ? '*' : ''}", to: '' }], expect: [/each part in its own sign/] },
    { id: 'O11', name: 'what is pinned on a picture is not mentioned', edits: [{ file: O, from: 'return p.image === undefined ? whole : [...whole, ...kidsOf(s, now).flat()];', to: 'return whole;' }], expect: [/a picture of the hub by its number/] },
    { id: 'O12', name: 'where a pin stands is not told', edits: [{ file: O, from: "return s.at ? [`@ ${s.at.join(',')} ${lines.join(' / ')}`] : lines;", to: 'return lines;' }], expect: [/a picture of the hub by its number/] },
    { id: 'O13', name: 'only the words of a picture are told, not which one it is', edits: [{ file: O, from: 'if (text === undefined || !isPicture(text)) return', to: 'if (text !== undefined || !isPicture(text)) return' }], expect: [/a picture of the hub by its number/] },
    { id: 'O9', name: 'the descriptions have no end', edits: [{ file: W, from: 'const MOST_TEXT = 12_000;', to: 'const MOST_TEXT = 12_000_000;' }], expect: [/all descriptions together have an end/] },
    // ── the answer ──
    { id: 'A1', name: 'the moment a demo stopped at is not in the picture', edits: [{ file: W, from: "...(stopped && 'hero' in stopped ?", to: "...(stopped && 'nobody' in stopped && 'hero' in stopped ?" }], expect: [/④ where and why/] },
    { id: 'A2', name: 'the screen a demo stopped at is not described', edits: [{ file: W, from: "...(stopped && 'screen' in stopped ?", to: "...(stopped && 'nobody' in stopped && 'screen' in stopped ?" }], expect: [/what was on the screen at that moment/] },
    { id: 'A3', name: 'where a demo stopped is not told', edits: [{ file: T, from: 'demo: stopped ? { ...(demo as object), moment: momentFacts(doc, stopped) } : demo,', to: 'demo,' }, { file: T, from: 'function momentFacts(', to: 'function _momentFacts(' }], expect: [/④ where and why/] },
    { id: 'A4', name: 'a picture that cannot be made is the answer to the save', edits: [{ file: T, from: '    log(EV.scenarios.notShown, {', to: '    if (e) throw e;\n    log(EV.scenarios.notShown, {' }], expect: [/a picture that cannot be made/] },
    { id: 'A5', name: 'the hub answers nobody until it has drawn everything', edits: [{ file: 'src/scenarios/review-in-turns.ts', from: '    await nextTurn();\n  }\n}', to: '  }\n}' }], expect: [/others are answered while/] },
    { id: 'A6', name: 'a look at one scene shows all of them', edits: [{ file: T, from: '{ only: scene }', to: '{}' }], expect: [/③ what the tools answer/] },
  ],
} satisfies MutationBundle;
