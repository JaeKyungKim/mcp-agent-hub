// English dictionary — Files tab (components/files/*)
import type { Dict } from '..';
import { pl } from './plural';

export const files: Dict['files'] = {
  page: {
    loadFail: 'Failed to load the file list',
    loading: 'Loading…',
    thisWorkspace: 'This workspace',
    hubWide: 'Hub-wide',
    perFile: (size: string) => `Per-file limit ${size} · old versions count toward storage`,
    refresh: 'Refresh',
    notice:
      "Delete and owner change are {only} (agent tools don't have them). Until sign-in arrives this is kept by convention, and changes are recorded in the hub log. Nothing expires automatically — when storage fills up, agent uploads are refused, so clean up here.",
    noticeOnly: 'user-only',
    empty: "No files in this workspace's store.",
    agentsFail: 'Failed to load agents',
    historyTitle: 'Version history',
    noVersion: 'No version',
    versions: (n: number) => `${n} ${pl(n, 'version', 'versions')}`,
    uploading: (n: number) => `Uploading ${n}`,
    ownerTitle: 'Owner (identity the agent declared — not authenticated)',
    owner: (who: string) => `Owner ${who}`,
    changeOwner: 'Change owner',
    deleteFile: 'Delete file',
    deleteConfirm: (name: string, n: number) =>
      `Deletes all ${n} ${pl(n, 'version', 'versions')} of ${name}. This can't be undone.`,
    deleteFail: 'Failed to delete the file',
    confirmDelete: 'Delete',
    cancel: 'Cancel',
    newOwner: 'New owner',
    pick: '— choose —',
    ownerFail: 'Failed to change the owner',
    change: 'Change',
    ownerHint:
      'Use when an agent outside the lineage takes over via handoff (parent ↔ child carries over automatically).',
    tagFilter: 'Tags',
    tagAll: 'All',
    tagEmpty: (tag: string) => `No files tagged ${tag}.`,
    tagFail: 'Failed to change tags',
    tagPickTitle: 'Filter by this tag',
    tagRemoveTitle: (tag: string) => `Remove tag ${tag}`,
    addTag: '+ Tag',
    newTag: 'New tag',
    tagAdd: 'Add',
    tagHint: "Only people add tags, here (agent tools don't see them).",
  },
  versions: {
    loadFail: 'Failed to load version history',
    deleteFail: 'Failed to delete the version',
    stoppedAt: (version: number, why: string) => `Stopped at v${version}: ${why}`,
    pruned: (done: number, total: number, size: string) =>
      `Deleted ${done}/${total} old ${pl(total, 'version', 'versions')} (${size}).`,
    loading: 'Loading version history…',
    pruneLead: 'Clean up old versions: keep the latest',
    pruneTail: 'only',
    pruneButton: (n: number) => `Delete ${n} old ${pl(n, 'version', 'versions')}`,
    pruneConfirm: (n: number) => `Delete ${n}`,
    cancel: 'Cancel',
    pruning: (done: number, total: number) =>
      `Deleting ${done}/${total}… (closing the window stops here — what remains is the latest)`,
    empty: 'No versions uploaded yet.',
    colVersion: 'Version',
    colStatus: 'Status',
    colSize: 'Size',
    colUploader: 'Uploaded by',
    colBase: 'Base',
    colTime: 'Time',
    colNote: 'Note',
    latest: 'latest',
    deletedAt: (when: string) => `Deleted ${when}`,
    uploaderTitle: 'Identity the agent declared (from_agent_id) — not authenticated',
    deleteVersion: 'Delete version',
    confirmDelete: 'Delete',
    pending: (n: number) => `${n} ${pl(n, 'upload', 'uploads')} in progress (not a version yet)`,
  },
  view: {
    scopeWorkspace: 'Shared',
    scopeWorkspaceTitle: 'Any agent in the workspace can view, download, and upload new versions',
    scopeAgent: 'Private',
    scopeAgentTitle:
      'Owner and their lineage (parent/child) only — hidden from other agents, even in lists',
    scopeUnknownTitle: 'Unknown scope',
    nothingToPrune: (left: number, keep: number) =>
      `No old versions to delete (${left} left — at most the latest ${keep}).`,
    pruneWarn: (
      n: number,
      lo: number,
      hi: number,
      size: string,
      keptN: number,
      keptLo: number,
      keptHi: number,
    ) =>
      `Deletes the bytes of ${n} old ${pl(n, 'version', 'versions')} (v${lo}~v${hi} · ${size}) ` +
      `and keeps the latest ${keptN} (v${keptLo}~v${keptHi}). History records stay. This can't be undone.`,
    lastVersionWarn: (version: number) =>
      `v${version} is the last remaining version — deleting it deletes the file too. This can't be undone.`,
    versionWarn: (version: number) =>
      `Deletes the bytes of v${version} (the history record stays). This can't be undone.`,
  },
};
