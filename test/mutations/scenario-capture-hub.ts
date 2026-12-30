// The moment a person captures, the hub's side of it (src/scenarios/captures.ts · src/files/store.ts keepFile · POST …/captures · get_scenario with capture).
// Guards: the number leads to the same picture, scene and state · the file belongs to the agent that wrote the version · what is no moment, or
//   too large, or has no room, leaves nothing behind · what a person typed goes when they delete the file.
import type { MutationBundle } from './types';

const C = 'src/scenarios/captures.ts';
const F = 'src/files/store.ts';
const T = 'src/tools/scenarios.ts';
const R = 'src/api/routes/scenarios.ts';

export default {
  about: 'A captured moment — one number for the picture, the scene and the state; nothing left behind when it is refused or deleted',
  tests: ['test/scenario-capture.test.ts'],
  mutations: [
    { id: 'K1', name: 'a deleted file leaves what the person typed', edits: [{ file: F, from: '      forgetCapture(tx, file.id);\n      invalidateTokens(\n', to: '      invalidateTokens(\n' }], expect: [/the whole file, or the version that was captured/] },
    { id: 'K2', name: 'the deleted version leaves what the person typed', edits: [{ file: F, from: '      if (version === 1) forgetCapture(tx, file.id);\n', to: '' }], expect: [/the whole file, or the version that was captured/] },
    { id: 'K3', name: 'the moment goes with any version of the file', edits: [{ file: F, from: 'if (version === 1) forgetCapture', to: 'forgetCapture' }], expect: [/not when only a later version/] },
    { id: 'K4', name: 'a full store takes one more', edits: [{ file: F, from: "        if (size > wsLeft) return storageFullRefusal('workspace', wsLeft);\n", to: '' }], expect: [/no room in the store/] },
    { id: 'K5', name: 'a file that has no room leaves its bytes on the disk', edits: [{ file: F, from: '    if (full !== null) discardBytes(cfg, versionId);\n', to: '' }], expect: [/no room in the store/] },
    { id: 'K6', name: 'the moment is written although the file is not', edits: [{ file: F, from: '        also(tx, fileId);\n        return null;', to: '        return null;' }], expect: [/① by its number|get_scenario opens the scene/] },
    { id: 'K7', name: 'the file belongs to the agent of the newest version', edits: [{ file: C, from: '      by: v.agent,', to: "      by: (versionOf(ws, name) as typeof v).agent," }], expect: [/the file tools give the same picture/] },
    { id: 'K8', name: 'the note is in the language of the browser', edits: [{ file: C, from: 'note: (id) => inHubLang(() => tr`', to: 'note: (id) => (<T>(f: () => T) => f())(() => tr`' }], expect: [/the file tools give the same picture/] },
    { id: 'K9', name: 'the state of another scene is taken', edits: [{ file: C, from: "if (!state || ('scene' in state ? state.scene : state.screen) !== place)", to: 'if (!state)' }], expect: [/a request that is none/] },
    { id: 'K10', name: 'a state without some of its fields is taken', edits: [{ file: C, from: '  if (!fields.every(([k, kind]) => (Object.hasOwn(v, k) ? isA(v[k], kind) : Object.hasOwn(LATER[doc.kind], k)))) return null;\n', to: '' }], expect: [/a request that is none/] },
    { id: 'K11', name: 'a state that nobody can read later is taken', edits: [{ file: C, from: '  } catch {\n    return null;\n  }\n  return st;', to: '  } catch {\n    return st;\n  }\n  return st;' }], expect: [/a request that is none/] },
    { id: 'K12', name: 'anything that comes with the state is kept', edits: [{ file: C, from: 'const st = Object.fromEntries(fields.filter(([k]) => Object.hasOwn(v, k)).map(([k]) => [k, v[k]]))', to: 'const st = { ...v }' }], expect: [/what does not belong to the moment/] },
    { id: 'K13', name: 'the length of a state is not looked at', edits: [{ file: C, from: '  if (JSON.stringify(body.state ?? null).length > MAX_STATE) return tooLarge();\n', to: '' }], expect: [/a request that is none/] },
    { id: 'K14', name: 'a picture of another kind is taken for a PNG', edits: [{ file: C, from: "    if (p.img.mime !== 'image/png') return invalid(", to: "    if (p.img.mime === 'nothing') return invalid(" }], expect: [/a request that is none/] },
    { id: 'K15', name: 'a body that is too large gets an answer the page does not know', edits: [{ file: R, from: "if (err.code !== 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.send(err);", to: 'if (err) return reply.send(err);' }], expect: [/a request that is none/] },
    { id: 'K16', name: 'pictures larger than one megabyte never arrive', edits: [{ file: R, from: '      bodyLimit: CAPTURE_MAX_BYTES,\n', to: '' }, { file: R, from: "import { CAPTURE_MAX_BYTES } from '../../scenarios/wire';\n", to: '' }], expect: [/a request that is none|a long state/] },
    { id: 'K17', name: 'a capture of another workspace can be opened', edits: [{ file: C, from: 'and(eq(scenarioCaptures.fileId, fileId), eq(scenarios.workspaceId, ws))', to: 'eq(scenarioCaptures.fileId, fileId)' }, { file: C, from: "import { and, eq } from 'drizzle-orm';", to: "import { eq } from 'drizzle-orm';" }], expect: [/not from another workspace/] },
    { id: 'K18', name: 'the scene comes from the newest version', edits: [{ file: T, from: 'const v = versionOf(ws, c.name, c.version);', to: 'const v = versionOf(ws, c.name);' }], expect: [/get_scenario opens the scene as it was/] },
    { id: 'K19', name: 'what was on the screen is not told', edits: [{ file: T, from: "doc.kind === 'app' ? [howToRead(), `# ${tr`그때의 화면`}`, outline(doc as AppDoc, c.state as AppState, sizesOf(doc))] : []", to: "doc.kind === 'app' ? [howToRead(), tr`그때의 화면`, outline(doc as AppDoc, c.state as AppState, sizesOf(doc))].slice(3) : []" }], expect: [/an app: what the person typed/] },
    { id: 'K20', name: 'a game without a picture stays without one', edits: [{ file: T, from: "    else if (doc.kind === 'game') ({ blocks }", to: "    else if (doc.kind === 'app') ({ blocks }" }], expect: [/a game: the file is the moment/] },
    { id: 'K21', name: 'the picture comes with every piece', edits: [{ file: T, from: '  if (offset === 0) {\n    if (c.png)', to: '  if (offset >= 0) {\n    if (c.png)' }], expect: [/a long state comes in pieces/] },
    { id: 'K22', name: 'a moment that lacks what the engine got later is refused', edits: [{ file: C, from: ': Object.hasOwn(LATER[doc.kind], k)', to: ': false' }], expect: [/a moment as an older page sends it/] },
  ],
} satisfies MutationBundle;
