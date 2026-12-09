// Cancelling the reason prompt stops a force release (audit #3780 M11 · hub-ui/src/components/machines/machinesView.ts forceReasonOrStop).
// Guards: the helper answers "stop" on cancel · the page returns on it before the force-release request (wiring, from source).
// Run: npm run mutate -- machines-force-cancel
import type { MutationBundle } from './types';

export default {
  about: 'Force release: cancelling the reason prompt stops it',
  tests: ['hub-ui/test/machines-ends.test.ts'],
  mutations: [
    {
      id: 'F1',
      name: 'cancel becomes an empty reason (the old behaviour)',
      edits: [{ file: 'hub-ui/src/components/machines/machinesView.ts', from: "  return answer === null ? { go: false } : { go: true, reason: answer };", to: "  return { go: true, reason: answer ?? '' };" }],
      expect: [/^⭐ force release /],
    },
    {
      id: 'F2',
      name: 'the page ignores the stop',
      edits: [{ file: 'hub-ui/src/components/machines/MachinesPage.tsx', from: '    if (!asked.go) return; // cancel = stop (audit #3780 M11)\n', to: '' }],
      expect: [/^⭐ force release /],
    },
  ],
} satisfies MutationBundle;
