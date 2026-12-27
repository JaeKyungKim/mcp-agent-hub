// Kanban gates — a person decides (no agent approve · reject · drop), only the holder works a card, notes are required
// where the plan says so, outages do not count toward a stall, and a reject reaches the holder.
import type { MutationBundle } from './types';

const R = 'src/kanban/rules.ts';
const S = 'src/kanban/store.ts';

export default {
  about: 'Kanban — person-only decisions, holder-only work, drop proposals, required notes, stall uptime, reject notice, card numbers, images, the image choice',
  tests: ['test/kanban-rules.test.ts', 'test/kanban.test.ts', 'test/report-images-cap.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: 'an agent may approve · reject · drop',
      edits: [{ file: R, from: "if (forUser && actor.kind !== 'user')", to: 'if (false)' }],
      expect: [/person only/],
    },
    {
      id: 'K2',
      name: 'anyone may update · release · submit a card someone else holds',
      edits: [{ file: R, from: 'if (card.holder !== actor.id)', to: 'if (false)' }],
      expect: [/not_card_holder/],
    },
    {
      id: 'K3',
      name: 'reject · drop · reopen without a note',
      edits: [{ file: R, from: "new Set(['reject', 'drop', 'reopen'])", to: 'new Set([])' }],
      expect: [/note required/, /reject notice/],
    },
    {
      id: 'K4',
      name: 'hub outages count toward a stall',
      edits: [{ file: R, from: 'if (b > a) down += b - a;', to: '' }],
      expect: [/outage time does not count/],
    },
    {
      id: 'K5',
      name: 'a rejected card sends no notice to its holder',
      edits: [{ file: S, from: "if (action === 'reject' && r.holder) {", to: 'if (false) {' }],
      expect: [/reject notice/],
    },
    {
      id: 'K6',
      name: 'approving a drop proposal finishes the card',
      edits: [{ file: R, from: "        if (action === 'approve')\n", to: '        if (false)\n' }],
      expect: [/never approved/],
    },
    {
      id: 'K7',
      name: 'a kept card always goes to doing',
      edits: [{ file: R, from: 'return { ok: true, to: card.dropFrom };', to: "return { ok: true, to: 'doing' };" }],
      expect: [/goes back to the lane it came from/],
    },
    {
      id: 'K8',
      name: 'any agent of the workspace proposes dropping a card nobody claimed',
      edits: [{ file: R, from: " || (action === 'propose_drop' && lane === 'todo');", to: ';' }],
      expect: [/board participants/, /drop proposal — a participant/],
    },
    {
      id: 'K9',
      name: 'someone else proposes dropping a card an agent works on',
      edits: [{ file: R, from: "if (action === 'propose_drop' && card.lane === 'todo')", to: "if (action === 'propose_drop')" }],
      expect: [/propose a drop/, /drop proposal kept/],
    },
    {
      id: 'K10',
      name: 'the proposal mark stays on after a decision',
      edits: [{ file: S, from: 'dropFrom: dropFromAfter(action, state),', to: "dropFrom: dropFromAfter(action, state) ?? r.dropFrom," }],
      expect: [/drop proposal/],
    },
    {
      id: 'K11',
      name: 'an unknown card number is not a 404',
      edits: [{ file: S, from: "  if (!r) return no(404, 'card_not_found', tr`카드 #${id} 가 없습니다.`, { cardId: id });", to: "  if (!r) return { ok: true, workspace: '', card: null as unknown as CardSummary, board: null };" }],
      expect: [/a card by its number alone/],
    },
    {
      id: 'K12',
      name: 'an agent takes off an image a person added',
      edits: [{ file: R, from: "if (actor.kind === 'agent' && img.by !== actor.id)", to: 'if (false)' }],
      expect: [/takes off only what it added itself/],
    },
    {
      id: 'K13',
      name: 'a card takes any number of images',
      edits: [{ file: R, from: 'if (keep.length + fresh.length > IMAGE_LIMITS.perCard)', to: 'if (false)' }],
      expect: [/a card takes only so many/],
    },
    {
      id: 'K14',
      name: "a device's token reads any image of the hub through any card",
      edits: [{ file: S, from: 'if (!r || !imagesOf(r).some((i) => i.id === imageId)) return null;', to: 'if (!r) return null;' }],
      expect: [/images by an agent/],
    },
    {
      id: 'K15',
      name: 'an image that is only on a card counts as unused',
      edits: [{ file: 'src/reports/image-stats.ts', from: 'r.refVersions.length === 0 && r.cards.length === 0', to: 'r.refVersions.length === 0' }],
      expect: [/고아가 아니다/],
    },
    {
      id: 'K16',
      name: 'an agent leaves images blank and the card goes through',
      edits: [{ file: R, from: '  if (!blank) return { ok: true };\n', to: '  if (blank || !blank) return { ok: true };\n' }],
      expect: [/an agent chooses when it raises/, /blank changes nothing/, /in the tool schema/],
    },
    {
      id: 'K17',
      name: 'a person on the dashboard is asked for images too',
      edits: [{ file: R, from: "if (actor.kind === 'user' || !PICKS_IMAGES.has(action))", to: 'if (!PICKS_IMAGES.has(action))' }],
      expect: [/a person is not asked/],
    },
    {
      id: 'K18',
      name: 'a missing images stops at the schema — no way to upload in the answer',
      edits: [{ file: 'src/tools/kanban.ts', from: 'z.preprocess((v) => v ?? [], imageList).describe(IMAGES_PICK)', to: 'imageList.describe(IMAGES_PICK)' }],
      expect: [/in the tool schema/],
    },
  ],
} satisfies MutationBundle;
