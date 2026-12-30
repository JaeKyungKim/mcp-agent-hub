// The map of a scenario on the Scenarios tab — every line goes from picture to picture without running behind one, no words on a picture or on
// other words, to the right on a desk and down on a phone — and the lines of the objects.
import type { MutationBundle } from './types';

const M = 'hub-ui/src/components/scenarios/mapView.ts';
const V = 'hub-ui/src/components/scenarios/scenarioView.ts';
const VIEW = ['hub-ui/test/scenario-view.test.ts'];

export default {
  about: 'Scenarios tab — the map of the scenes: lines around pictures, words that cover nothing, both directions · the objects',
  tests: ['hub-ui/test/scenario-map.test.ts'],
  mutations: [
    {
      id: 'SM1',
      name: 'a line that jumps over a column runs straight through what stands there',
      edits: [{ file: M, from: "if (Math.abs(ca - cb) === 1) return 'straight';", to: "if (ca !== cb) return 'straight';" }],
      expect: [/any net of ways|the twelve scenarios/],
    },
    {
      id: 'SM2',
      name: 'the words stand in the middle of their line, whatever is there',
      edits: [{ file: M, from: '(boxes.find(({ box }) => !taken.some((t) => meets(box, t))) ?? boxes[0]).box', to: 'boxes[0].box' }],
      expect: [/any net of ways|the twelve scenarios/],
    },
    {
      id: 'SM3',
      name: 'words that have been placed do not count for the next ones',
      edits: [{ file: M, from: 'taken.push((l.at = room(l.path, wide(l.words), taken, aside)));', to: 'l.at = room(l.path, wide(l.words), taken, aside);' }],
      expect: [/any net of ways|the twelve scenarios/],
    },
    {
      id: 'SM4',
      name: 'a gap does not grow with the words in it',
      edits: [{ file: M, from: 'return Math.max(56, need(', to: 'return Math.min(56, need(' }],
      expect: [/a gap is as wide as the words|the twelve scenarios/],
    },
    {
      id: 'SM5',
      name: 'on a phone the map still goes to the right',
      edits: [{ file: M, from: 'down ? [v, u] : [u, v]', to: '[u, v]' }],
      expect: [/down on a phone|the twelve scenarios/],
    },
    {
      id: 'SM6',
      name: 'the pictures do not shrink to the window',
      edits: [{ file: M, from: 'Math.min(MOST, Math.max(LEAST, side))', to: 'MOST' }],
      expect: [/shrink to fit the window/],
    },
    {
      id: 'SM7',
      name: 'the pictures shrink to nothing',
      edits: [{ file: M, from: 'Math.min(MOST, Math.max(LEAST, side))', to: 'Math.min(MOST, side)' }],
      expect: [/never so far that they say nothing/],
    },
    {
      id: 'SM8',
      name: 'long words are cut without a sign of it',
      edits: [{ file: M, from: ".join('').trimEnd()}…`", to: ".join('').trimEnd()}`" }],
      expect: [/long words of a line are cut/],
    },
    {
      id: 'SM9',
      name: 'the whole words of a line are lost',
      edits: [{ file: M, from: 'words: l.words, full: l.full, at:', to: 'words: l.words, full: l.words, at:' }],
      expect: [/kept whole beside it|the twelve scenarios/],
    },
    {
      id: 'SM10',
      name: 'the scene it starts in is not marked',
      edits: [{ file: M, from: 'start: p.id === start', to: 'start: i === 1' }],
      expect: [/the twelve scenarios/],
    },
    {
      id: 'SM11',
      name: 'lines along a row lie on each other',
      edits: [{ file: M, from: ' + next(`v${r}`) * (down ? BESIDE : LETTERS + 2 * CLEAR)', to: '' }],
      expect: [/any net of ways|the twelve scenarios/],
    },
    {
      id: 'SM12',
      name: 'a short side is rounded by more than there is',
      edits: [{ file: M, from: 'Math.min(radius, long / 2) / long', to: 'radius / long' }],
      expect: [/never by more than half of a side/],
    },
    {
      id: 'SM13',
      name: 'only the first pose of an object is counted',
      tests: VIEW,
      edits: [{ file: V, from: 'Object.values<unknown[]>(o.poses).reduce((n, all) => n + all.length, 0)', to: 'Object.values<unknown[]>(o.poses)[0].length' }],
      expect: [/all its pictures counted/],
    },
    {
      id: 'SM14',
      name: 'what nobody has drawn is left out of the list',
      tests: VIEW,
      edits: [{ file: V, from: '  ...missing.map((name) => ({ name, how: null, frames: 0, from: null })),\n', to: '' }],
      expect: [/those nobody has drawn/],
    },
    {
      id: 'SM15',
      name: 'the pictures of a wide game are squeezed',
      tests: VIEW,
      edits: [{ file: V, from: "doc.kind === 'game' ? doc.size[0] / doc.size[1] : 16 / 11", to: '16 / 11' }],
      expect: [/the shape of the map of a game/],
    },
  ],
} satisfies MutationBundle;
